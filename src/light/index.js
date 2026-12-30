// The light of the valley: sun by clock and date, sky and clouds, air, shadows of mountains, forest and near things, bounced light, snow, and the way from scene to screen.
//   const light = new Light(); light.renderer = r; await light.load(); every frame: light.setTime(date); light.update(frame); light.render(scene, camera, target); light.present(target);
//   Materials: uniforms: { ...light.uniforms, ... } and LIGHT_GLSL in the shader. The objects in light.uniforms never change, only their values.
//   light.shadowCasters.add(object): meshes with a `shadowMaterial` (or userData.shadowMaterial) are drawn into the shadows near the camera (to about 350 m; beyond that the forest map takes over).
//     An object may have onShadow({camera, index, radius, centre, sun}) to choose what it draws. Call light.casterChanged() when something in it appears, disappears or moves.
//   light.sky.uniforms + SKY_GLSL (one more sampler) give the sky as a blurred mirror image, for water.
import * as THREE from 'three'; import { shadowDepth } from '../gpu/compare.js';
import { frameUniforms } from '../core/frame.js'; import { FINER } from '../core/small.js';
import { Sky } from '../sky/sky.js';
import { SUN_IRRADIANCE, SUN_RADIUS, sunTransmittance } from '../sky/atmosphere.js';
import { WEATHER_TILE } from '../sky/clouds.js';
import { Post } from '../gpu/post.js';
import { sunAt, swissToUTC, meltSun, direction } from './sun.js';
import { Ground } from './ground.js';
import { ValleyShadow } from './valley.js';
import { NearShadow } from './near.js';
import { AirView } from './airview.js';
import { SoftLight } from './soft.js';
export { LIGHT_GLSL } from './glsl.js';
export { SKY_GLSL } from '../sky/sky.js';
export { passes as sunPasses, sunAt } from './sun.js';

const DEG = Math.PI / 180, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, wrap1 = v => v - Math.floor(v), U = v => ({ value: v });
// Curve through the year: [day, value] points, round and round
const year = (pts, d) => { let i = pts.findIndex(p => p[0] > d); const b = pts[i < 0 ? 0 : i], a = pts[i <= 0 ? pts.length - 1 : i - 1], span = (b[0] - a[0] + 365) % 365 || 365; return a[1] + (b[1] - a[1]) * smooth(((d - a[0] + 365) % 365) / span); };
const HAZE = [[15, 0.08], [75, 0.20], [130, 0.26], [205, 0.32], [260, 0.24], [300, 0.14], [340, 0.08]], LAYER = [[15, 0.006], [100, 0.009], [205, 0.015], [265, 0.014], [310, 0.009]], CLOUDS = [[15, 0.04], [110, 0.12], [195, 0.16], [260, 0.10], [300, 0.04]], SNOW_PACK = [[20, 1.5], [75, 2.1], [130, 1.7], [170, 1.2], [270, 0.45], [310, 0.55], [345, 0.95]];
const K = [Math.PI * 0.282095, 2.094395 * 0.488603, 2.094395 * 0.488603, 2.094395 * 0.488603, 0.785398 * 1.092548, 0.785398 * 1.092548, 0.785398 * 1.092548, 0.785398 * 0.315392, 0.785398 * 0.546274];     // cosine lobe times harmonic, see Ramamoorthi & Hanrahan 2001
// Measured skylight at this height has about 15000 to 20000 K (blue : red 2.3 to 2.9 in linear sRGB); the clear-air model gives 3.7. This share of grey brings it there.
const SKY_GREY = 0.25;
const DIV = { high: 1, medium: 2, low: FINER ? 2 : 4 };      // 2 shows darker edges of woods and clearer feet of cliffs, but each turn of the clock takes three times as long and the maps 53 MB more: only where the phone was chosen for it

function placeholder(depth) {
  if (depth) { const t = new THREE.DepthTexture(1, 1); shadowDepth(t); t.needsUpdate = true; return t; }
  const t = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true; return t;
}
export class Light {
  constructor() {
    this.sun = { dir: new THREE.Vector3(0.5, 0.7, 0.5), color: new THREE.Color(16, 15, 14), elevation: 0.8, azimuth: 2 }; this.shadowCasters = new Set(); this.weather = { haze: null, clouds: null, mist: 0, type: 'cumulus', cirrus: null, layer: null }; this.exposure = 0; this.quality = 'high'; this.time = 0; this.dt = 0; this.jump = true; this.near = null;
    this.uniforms = {
      ...frameUniforms, uSunDir: U(this.sun.dir), uSunColor: U(this.sun.color), uSeason: U(new THREE.Vector4(0, 1, 0, 1)), uSnowLine: U(3400),
      uLtGround: U(placeholder()), uLtSun: U(placeholder()), uLtSoft: U(placeholder()), uLtCover: U(null), uLtAir: U(null), uLtNear: U(placeholder(true)),
      uLtGrain: U(1), uLtRay: U(new THREE.Vector4(0, -1, 1, 0.01)), uLtCloud: U(new THREE.Vector4(0, 0, 1, 0)), uLtSwitch: U(new THREE.Vector4(0, 1, 1, 1)), uLtNearR: U(new THREE.Matrix3()), uLtNearC: U([0, 1, 2, 3].map(() => new THREE.Vector4())), uLtNearZ: U([0, 1, 2, 3].map(() => new THREE.Vector2(0, 1))),
      uLtAirVP: U(new THREE.Matrix4()), uLtAirAt: U(new THREE.Vector4(0, 0, 0, 0.0005)), uLtTint: U([new THREE.Vector3(), new THREE.Vector3()]), uLtSky: U(Array.from({ length: 9 }, () => new THREE.Vector3())), uLtBounce: U(new THREE.Vector4(0, 0, 0, 0)), uLtHaze: U(new THREE.Vector4(0.05, 0, 1.9, 0.22)), uLtMelt: U(new THREE.Vector4(0, 0.2, 0, 1)),
    };
  }
  async load(progress = () => {}) {
    if (!this.asked) this.quality = this.ctx?.quality ?? this.quality; this.base = (this.ctx?.assets ?? './assets/') + 'light/'; let set = null; while (!set) set = await this.#build(this.quality, progress); this.#use(set); this.scene?.add(this.sky.background); this.ready = true;
  }
  // Everything that depends on the quality, as one set
  async #build(q, progress = () => {}) {
    const r = this.renderer, u = this.uniforms, ground = new Ground(r, DIV[q]); await ground.load(this.base, progress); if (q !== this.quality) { ground.dispose(); return null; } const sky = new Sky(r, { quality: q }); sky.anchor = [-300, -300]; sky.onshade = first => this.#shade(first); sky.background.name = 'sky';
    return { ground, sky, valley: new ValleyShadow(r, ground, q), soft: new SoftLight(r, u), near: new NearShadow(r, q), airview: new AirView(r, q, u, sky), post: new Post(r, q) };
  }
  // The new set takes over between two frames; the old one was in use until now
  #use(set) {
    const u = this.uniforms, old = this.parts, { ground } = set; Object.assign(this, set); this.parts = set;
    u.uLtGround.value = ground.height; u.uLtCover.value = ground.cover; u.uLtSun.value = this.valley.map.texture; u.uLtSoft.value = this.soft.map.texture; u.uLtNear.value = this.near.texture; u.uLtAir.value = this.airview.sum.texture; u.uLtSwitch.value.set(0, ground.smooth ? 1 : 0, this.trees === false ? 0 : 1, ground.div); u.uLtNearR.value = this.near.R; u.uLtNearC.value = this.near.C; u.uLtNearZ.value = this.near.Z; u.uLtBounce.value.w = 0; this.jump = true; this.newWeather = 'now'; this.sizeW = 0;
    if (old) { old.sky.background.removeFromParent(); for (const d of Object.values(old)) d.dispose(); }
  }
  // date carries the Swiss clock in its local fields
  setTime(date) { this.date = date; const s = this.goal = sunAt(date), utc = this.utc = swissToUTC(date), day = Math.floor(utc / 864e5); if (day !== this.meltDay) { this.meltDay = day; this.melt = meltSun(utc, this.melt ?? new THREE.Vector3()); } direction(s, this.goalDir ??= new THREE.Vector3()); if (!this.shown) this.#follow(); }
  #follow() { const s = this.position = this.goal; this.sun.elevation = s.elevation; this.sun.azimuth = s.azimuth; this.sun.dir.copy(this.goalDir); }
  // haze 0..1 (clear north wind to hazy August), clouds 0..1 (cover), mist 0..1 (fog in the valley), type 'cumulus' | 'broken' | 'overcast', cirrus 0..1, mistTop (m). null = what fits the season
  setWeather(w = {}) { Object.assign(this.weather, w); this.newWeather = true; }
  // The forest may be switched off to see the ground: then it must not shade it either
  setForest(on) { this.trees = !!on; this.uniforms.uLtSwitch.value.z = on ? 1 : 0; const c = this.ctx?.app?.modules?.forest?.casters; if (c) c.visible = !!on; this.casterChanged(); }
  casterChanged() { this.near?.invalidate(); }
  casterMoved(at) { if (this.camera) this.near?.moved(at, this.camera); }                              // at: where (x, y, z); for something small that moves often

  update(frame) {
    this.time = frame.time; this.dt = frame.dt; if (!this.ready) return; const u = this.uniforms, s = frame.season, day = s?.day ?? 200, w = this.weather, cam = frame.camera;
    if (s) { u.uSeason.value.set(s.autumn, s.green, s.larchGold, s.leaves); u.uSnowLine.value = s.snowLine; } u.uLtMelt.value.set(this.melt.x, this.melt.y, this.melt.z, year(SNOW_PACK, day));
    // The sun. A small step is followed piece by piece, a leap redraws everything at once, at most four times a second. Until its turn comes the whole light stays where it was:
    // never a new sun under an old sky, and no leap is forgotten.
    // Somebody who turns the clock takes larger steps the slower the pictures come. Those are no leaps, or one slow picture makes the next one slower still: 0.3 s each, all through a drag at low sun.
    // What was left out then is made good in one go once the sun rests: at dusk the valley stayed a hundred times too bright for seconds
    const now = performance.now(), moved = this.shown ? this.shown.angleTo(this.goalDir) : 9, still = now - (this.turned ?? -1e9), low = Math.abs(this.goal.elevation) < 0.17, step = (low ? 1.2 : 4) * DEG, settle = moved < 1e-6 && still > 150 && (this.owes || (low && this.measured?.angleTo(this.goalDir) > step)), turning = still < 600 && !settle, far = moved > step * (turning ? 3 : 1),      // near the horizon a small step changes everything
      leap = this.jump || settle || (far && now - (this.leapt ?? -1e9) > 250); if (leap) { this.leapt = now; this.jump = false; } if (moved > 1e-6) this.turned = now;
    if (turning && moved > step) this.owes = true; else if (leap) { this.owes = false; (this.measured ??= new THREE.Vector3()).copy(this.goalDir); }
    if (leap || !far) this.#follow(); this.shown = (this.shown ?? new THREE.Vector3()).copy(this.sun.dir); const e = this.position.elevation;
    const noon = smooth((e / DEG - 8) / 25), haze = w.haze ?? year(HAZE, day), layer = w.layer ?? year(LAYER, day) * (1.35 - 0.5 * noon) * (0.45 + 1.8 * haze * haze), clouds = w.clouds ?? year(CLOUDS, day) * (0.25 + 0.75 * noon);
    this.sky.sun(e, this.position.grid, leap, leap && turning, settle); this.sky.set({ haze, layer, layerTop: 1.95, cloudCover: Math.round(clouds * 50) / 50, cloudType: w.type, cirrus: w.cirrus ?? 0 }, leap || this.newWeather === 'now'); this.newWeather = false; if (this.utc) this.sky.stars(this.utc);
    this.sky.update(frame.time, frame.dt, null, cam.position); this.#colours(e, haze, layer, leap); const C = u.uLtCloud.value, F = this.sky.field; C.set(wrap1(F[0] / WEATHER_TILE), wrap1(F[1] / WEATHER_TILE), this.sky.phase === 'fade' ? smooth(this.sky.fade) : 1, smooth((this.sky.through[1] - 0.25) / 0.35) * smooth((this.sun.dir.y - 0.03) / 0.08) * (this.sky.look.cover > 0 ? 1 : 0));
    const M = this.airview.own.uMist.value, top = w.mistTop ?? 1620; M.set(w.mist > 0 ? 0.0012 * Math.pow(12, w.mist) : 0, top, 90, 0); this.airview.own.uDrift.value.set(this.time * 0.8, this.time * 0.1, this.time * -0.5); { const E = this.sky.irradiance, l = 0.2126 * E.r + 0.7152 * E.g + 0.0722 * E.b, g = 0.55, S = this.sun.color, m = 0.05 * smooth((this.sun.dir.y - 0.02) / 0.2); this.airview.own.uMistLight.value.set((E.r + (l - E.r) * g + S.r * m) / Math.PI * 0.85, (E.g + (l - E.g) * g + S.g * m) / Math.PI * 0.85, (E.b + (l - E.b) * g + S.b * m) / Math.PI * 0.85); }      // light goes round in a bank until its colours have mixed; the sunny slopes above it add their share
    // Shadows and bounced light follow the sun
    const l = Math.hypot(this.sun.dir.x, this.sun.dir.z) || 1, t = this.sun.dir.y / l; u.uLtRay.value.set(this.sun.dir.x / l, this.sun.dir.z / l, t, SUN_RADIUS * (1 + t * t));
    if (s) this.valley.season(s.leaves); const V = this.valley, busy = V.update(this.sun.dir, leap); u.uLtSun.value = V.shown.map.texture; u.uLtGrain.value = V.shown.div; if ((busy && V.next >= V.jobs.length) || leap || this.bounceDay !== day || Math.abs(Math.log((this.sky.irradiance.g + 1e-6) / (this.bounceSky ?? 1))) > 0.07) { this.bounceDay = day; this.bounceSky = this.sky.irradiance.g + 1e-6; this.soft.begin(); } this.soft.run(leap); u.uLtBounce.value.w = this.soft.ready ? 1 : 0;
    if (!this.airview.key) this.#air(cam, (frame.view?.h ?? 1000) * (frame.view?.dpr ?? 1));      // others light their things before the first picture is drawn
  }
  #air(camera, height) { const u = this.uniforms, p = camera.position; u.uLtAirAt.value.set(p.x, p.y, p.z, 2 * Math.tan(camera.fov * DEG / 2) / height); this.airview.update(camera, u, this.sun.dir); }
  #colours(e, haze, layer, leap) {
    const u = this.uniforms, sky = this.sky, L = sky.air.uniforms.uLayer.value, mu = Math.sin(e), T = h => { const t = sunTransmittance(mu, sky.mie, [0, 0, 0], h, L); for (let i = 1; i < 3; i++) t[i] = Math.max(t[i], 0.01 * t[0]); return t; }, a = T(1.5), b = T(0.75), c = T(3), beam = SUN_IRRADIANCE * sky.through[1], ln = v => Math.log(Math.max(v, 1e-7)); this.sun.color.setRGB(a[0] * beam, a[1] * beam, a[2] * beam);
    // Without the floor of 1 % of red the curve through three heights overshoots just before blue dies out (sun at 2 degrees): rock turned pink. With it the curve keeps within 4 % of the exact value from 1 to 3 km.
    for (let i = 0; i < 3; i++) { const l0 = ln(a[i]), lo = ln(b[i]) - l0, hi = ln(c[i]) - l0, q = Math.min((lo + 0.5 * hi) / 0.75, 0); u.uLtTint.value[0].setComponent(i, hi - q); u.uLtTint.value[1].setComponent(i, q); }
    u.uLtHaze.value.set(sky.mie, layer, 1.95, 0.22); const k = leap ? 1 : 1 - Math.exp(-this.dt * 5), now = sky.clear, old = this.clear ?? now, turn = (this.turn ??= new THREE.Vector3()).set(...now.map((v, i) => v / old[i])); this.clear = now; for (let i = 0; i < 9; i++) { const v = (this.tmp ??= new THREE.Vector3()).copy(sky.sh[i]), l = 0.2126 * v.x + 0.7152 * v.y + 0.0722 * v.z, g = SKY_GREY; v.set(v.x + (l - v.x) * g, v.y + (l - v.y) * g, v.z + (l - v.z) * g).multiplyScalar(K[i]); u.uLtSky.value[i].multiply(turn).lerp(v, k); }
    const E = sky.irradiance, S = this.sun.color, m = Math.max(mu, 0), B = u.uLtBounce.value; B.set((E.r + S.r * m) * 0.14, (E.g + S.g * m) * 0.14, (E.b + S.b * m) * 0.11, B.w);
  }
  #shade(first) { this.soft ??= null; if (!this.soft) return; const raw = this.sky.clouds.shadeRaw?.texture; if (!raw) return; this.soft.clouds(raw, [0, 0], 1, 1); if (first) this.soft.clouds(raw, [0, 0], 1, 1); }

  // Draws the scene into the target: near shadows first, then the air of this view, then everything
  render(scene, camera, target) {
    const r = this.renderer, u = this.uniforms; if (this.ready && this.sky.background.parent !== scene) scene.add(this.sky.background); if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    if (this.ready) { this.near.update(this.shadowCasters, camera, this.sun.dir, this.leapt === this.nearLeap ? false : true, this.ctx?.app?.above ?? 0); this.nearLeap = this.leapt; u.uLtSwitch.value.x = this.near.any ? 1 : 0; this.#air(camera, target ? target.height : 1000); if (target) { const d = this.lastDepth; this.sky.draw(camera, target.width, target.height, d && d.texture === target.depthTexture ? d : null); } }
    // In the binocular only the square round the round picture is drawn (a quarter less of a wide window, half of a phone held upright). The rest lies under the black sheet and gets an even grey as bright as the valley, so that glow and light meter find no black there
    const G = target && (globalThis.nav ?? this.ctx?.app?.nav)?.glass, R = G?.raised === 1 ? (G.r + 3) * target.height / this.ctx.app.frame.view.h : 0, hw = Math.min(Math.ceil(R), target?.width / 2), hh = Math.min(Math.ceil(R), target?.height / 2), part = R > 0 && (hw < target.width / 2 || hh < target.height / 2); this.part = part ? { x: hw / target.width, y: hh / target.height } : null; if (target) target.scissorTest = false;
    if (part) { const a = this.post?.anchor ?? -1.3, key = [target.texture.uuid, hw, hh, a.toFixed(1)].join(); if (key !== this.partOf) { this.partOf = key; r.setRenderTarget(target); r.setClearColor((this.grey ??= new THREE.Color()).setScalar(2 ** (a - 1.5)), 1); r.clear(); r.render(this.bare ??= new THREE.Scene(), camera); } target.scissor.set(Math.floor(target.width / 2 - hw), Math.floor(target.height / 2 - hh), hw * 2, hh * 2); target.scissorTest = true; } else this.partOf = null;      // smoothing the edges copies only what lies in the square, so the grey is written once for good
    r.setRenderTarget(target); r.setClearColor(0x000000, 1); r.clear(); r.render(scene, camera); this.camera = camera;
    if (target?.depthTexture) { const d = this.lastDepth ??= { texture: null, near: 1, far: 1 }; d.texture = target.depthTexture; d.near = camera.near; d.far = camera.far; }
  }
  // From the scene's light to the screen
  present(target) {
    if (!this.ready) return; const p = this.post; p.fade = this.ctx?.app?.fade ?? 0; p.part = this.part; if (this.sizeW !== target.width || this.sizeH !== target.height) { this.sizeW = target.width; this.sizeH = target.height; p.resize(target.width, target.height); }      // the light meter goes on: a change of the resolution must not be seen as a step in brightness
    const v = (this.screen ??= new THREE.Vector3()).copy(this.sun.dir).multiplyScalar(1e4).add(this.camera.position).project(this.camera), on = v.z < 1 && this.sun.dir.dot(this.camera.getWorldDirection(this.look ??= new THREE.Vector3())) > 0; if (this.leapt !== this.seen) { this.seen = this.leapt; p.instant = true; }
    // A camera makes snow grey; as one corrects for it by hand, the picture is opened by up to half a stop in the snowy months
    { const g = Math.max(0, this.uniforms.uSeason.value.y * 2 - 1), k = p.tone.uniforms.look.value; k.z = 1.18 - 0.09 * g; k.w = 0.8 - 0.32 * g; }      // the green months need less of the extra colour; the gold of October and the blue of winter have all of it
    const hint = this.exposureHint; p.slow = hint?.indoor ?? 0; p.quick = hint?.quick ?? 0; p.exposureBias = this.exposure + (hint?.stops ?? 0) +      // in a hut the eyes open further, and take their time
      0.45 * smooth((2300 - this.uniforms.uSnowLine.value) / 1000);
    // What the light meter in the hand would say, and the white balance: a camera takes out a good half of the colour of the light, less at dusk
    const S = this.sun.color, E = this.sky.irradiance, mu = Math.max(this.sun.dir.y, 0), lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], fall = ['r', 'g', 'b'].map(k => S[k] * (0.6 * mu + 0.06) + E[k]), snowy = 1 + 0.6 * smooth((2300 - this.uniforms.uSnowLine.value) / 1000), all = Math.max(lum(fall), 1e-6), snow = (snowy - 1) / 0.6, wb = 0.22 + 0.36 * smooth((mu + 0.02) / 0.3) + 0.22 * snow * smooth((mu - 0.02) / 0.15);
    p.anchor = Math.log2(Math.max(all * 0.0414 * snowy, 1e-5)); p.white.set(...fall.map((c, i) => Math.min(Math.max(c / all, 0.3), 3) ** -wb * [1.012, 1, 0.985][i]));
    const cool = ['r', 'g', 'b'].map(k => S[k] * (0.05 * mu + 0.02) + E[k]), most = Math.max(lum(cool), 1e-6); p.whiteShade.set(...cool.map(c => Math.min(Math.max(c / most, 0.3), 3) ** -(wb + 0.16 * smooth((mu + 0.02) / 0.15)))); if (hint?.white) { p.white.multiply(hint.white); p.whiteShade.multiply(hint.white); }      // in a room a camera balances for the light that came in off grass and wood
    const V = this.sky.view, P = this.camera.projectionMatrix.elements, before = V.on && target.depthTexture && this.camera.position.y > this.sky.look.base - 900 ? Object.assign(this.before ??= {}, { uniforms: V.uniforms, near: this.camera.near, far: this.camera.far, tx: 1 / P[0], ty: 1 / P[5] }) : null;
    p.render(target, this.dt, this.time, { x: v.x * 0.5 + 0.5, y: v.y * 0.5 + 0.5, on, color: this.sun.color, radius: SUN_RADIUS / (2 * Math.tan(this.camera.fov * DEG / 2)) }, before);
  }
  // Resolves when the new quality is on show. A later call overtakes an earlier one.
  async setQuality(q) { this.asked = true; if (q === this.quality) return; this.quality = q; if (!this.ready) return; const set = await this.#build(q); if (set) this.#use(set); }
  dispose() { this.ready = false; if (!this.parts) return; this.sky.background.removeFromParent(); for (const d of Object.values(this.parts)) d.dispose(); this.parts = null; }
}
