// The clouds of the picture. Every frame follows one ray in nine (or sixteen) through the real cloud field, from where the camera really stands; the others are taken over from the frames before,
// each moved to where its cloud is seen now. A camera that stands still has the whole picture after nine frames, a jump draws it at once. No cloud is ever stretched, from whatever height it is seen.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { MARCH_GLSL, WEATHER_TILE } from './clouds.js';
import { SHAPE_TILE } from './noise.js';
import { AIR_KEYS } from './atmosphere.js';

const EARTH = 6.371e6, f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
// The view as a pyramid: three directions, the sideways ones scaled by the tangents of the half angles
const VIEW = /* glsl */`
uniform vec3 uRight, uUp, uFwd;            // now
uniform vec3 uRight0, uUp0, uFwd0;         // in the frame before, divided by the squares of the tangents: dot products give screen coordinates
vec2 before(vec3 p, out float z) { z = dot(p, uFwd0); return vec2(dot(p, uRight0), dot(p, uUp0)) / max(z, 1e-6) * 0.5 + 0.5; }
`;
const TRACE_FS = MARCH_GLSL + VIEW + /* glsl */`
uniform vec2 uFull, uOffset; uniform float uCells, uPhase; uniform sampler2D uDepth; uniform vec3 uLens; uniform bool uHide;      // uLens: near and far plane of the frame before, height of the cloud base above the viewer
layout(location = 0) out vec4 oLight; layout(location = 1) out vec4 oAt;
void main() {
  vec2 p = floor(gl_FragCoord.xy) * uCells + uOffset + 0.5; p = min(p, uFull - 0.5); vec2 q = p / uFull * 2.0 - 1.0; vec3 v = uFwd + uRight * q.x + uUp * q.y, d = normalize(v); float far, cover;
  // Behind mountains there is nothing to do. The depth picture is one frame old, so a place counts as hidden only if everything around it was.
  if (uHide) {
    float z; vec2 u = before(d, z); vec2 e = 1.5 * uCells / uFull; bool hidden = z > 0.0;
    for (int i = 0; i < 9 && hidden; i++) {
      vec2 s = u + vec2(i % 3 - 1, i / 3 - 1) * e; if (any(lessThan(s, vec2(0))) || any(greaterThan(s, vec2(1)))) { if (i == 4) hidden = false; continue; }
      float b = textureLod(uDepth, s, 0.0).r; if (b >= 1.0 || b <= 0.0) { hidden = false; break; }
      float r = uLens.x * uLens.y / (uLens.y - b * (uLens.y - uLens.x)) / max(z, 0.1); if (r * d.y + r * r * INV2R > uLens.z - 150.0) hidden = false;       // the mountain reaches up to the clouds: some of them may stand in front
    }
    if (hidden) { oLight = vec4(0, 0, 0, 1); oAt = vec4(0, 0, 0, 0); return; }
  }
  float grain = fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))) + uPhase); march(d, uFull.y > 0.0 ? 2.0 * length(uUp) / uFull.y : 0.001, grain, oLight, far, cover);
  oAt = vec4(far * 1e-3 * (1.0 - oLight.a), 1.0 - oLight.a, 0.0, 1.0);        // distance (km) weighted with what it covers; w = 1: known
}`;
const BLEND_FS = VIEW + /* glsl */`
uniform sampler2D uNew, uNewAt, uOld, uOldAt; uniform vec2 uFull, uOffset; uniform float uCells, uSmear; uniform vec3 uShift; uniform bool uAfresh;
layout(location = 0) out vec4 oLight; layout(location = 1) out vec4 oAt;
vec4 sharp(vec2 p) {        // Catmull-Rom in five reads, or the clouds would soften a little with every frame the camera turns
  vec2 i = 1.0 / uFull, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2, a = (c - 1.0) * i, b = (c + w2 / w12) * i, d = (c + 2.0) * i;
  vec4 r = textureLod(uOld, vec2(b.x, a.y), 0.0) * (w12.x * w0.y) + textureLod(uOld, vec2(a.x, b.y), 0.0) * (w0.x * w12.y) + textureLod(uOld, b, 0.0) * (w12.x * w12.y) + textureLod(uOld, vec2(d.x, b.y), 0.0) * (w3.x * w12.y) + textureLod(uOld, vec2(b.x, d.y), 0.0) * (w12.x * w3.y);
  r /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y; return vec4(max(r.rgb, vec3(0)), clamp(r.a, 0.0, 1.0));
}
void main() {
  vec2 px = floor(gl_FragCoord.xy), cell = floor(px / uCells), local = px - cell * uCells; ivec2 n = textureSize(uNew, 0), c = min(ivec2(cell), n - 1); bool mine = local == uOffset;
  vec4 now = texelFetch(uNew, c, 0), at = texelFetch(uNewAt, c, 0);
  if (uAfresh) { oLight = mine ? now : texelFetch(uOld, ivec2(px), 0); oAt = mine ? at : texelFetch(uOldAt, ivec2(px), 0); return; }     // a whole new picture, one ray after another
  // How far are the clouds here? From the new rays around this place
  vec2 far = at.xy * 2.0; for (int i = 0; i < 4; i++) far += texelFetch(uNewAt, clamp(c + ivec2(i & 1, i >> 1) * 2 - 1, ivec2(0), n - 1), 0).xy;
  vec2 q = (px + 0.5) / uFull * 2.0 - 1.0; vec3 d = normalize(uFwd + uRight * q.x + uUp * q.y); float z, D = far.y > 1e-3 ? far.x / far.y * 1e3 : 2e4; vec2 u = before(d * D + uShift, z);
  bool known = z > 0.0 && all(greaterThan(u, vec2(0))) && all(lessThan(u, vec2(1))); vec4 oldAt = known ? textureLod(uOldAt, u, 0.0) : vec4(0); known = known && oldAt.w > 0.9;
  if (!known) {
    if (mine) { oLight = now; oAt = at; return; }      // seen for the first time: between the new rays, leaving out those that ended behind a mountain
    vec4 rough = vec4(0), roughAt = vec4(0); vec2 g = (px - uOffset) / uCells, b = floor(g), t = g - b; float sum = 0.0;
    for (int k = 0; k < 4; k++) { ivec2 o = ivec2(k & 1, k >> 1), m = clamp(ivec2(b) + o, ivec2(0), n - 1); vec4 a = texelFetch(uNewAt, m, 0); float w = (o.x == 0 ? 1.0 - t.x : t.x) * (o.y == 0 ? 1.0 - t.y : t.y) * a.w; if (w <= 0.0) continue; rough += w * texelFetch(uNew, m, 0); roughAt += w * a; sum += w; }
    if (sum > 1e-3) { oLight = rough / sum; oAt = vec4(roughAt.xyz / sum, 1.0); } else { oLight = now; oAt = at; } return;
  }
  vec4 old = sharp(u * uFull);
  if (uSmear > 0.05) {      // while the camera moves, light that no new ray around confirms is dropped
    vec4 lo = vec4(1e9), hi = vec4(-1e9); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { ivec2 k = clamp(c + ivec2(i, j), ivec2(0), n - 1); if (texelFetch(uNewAt, k, 0).w < 0.5) continue; vec4 l = texelFetch(uNew, k, 0); lo = min(lo, l); hi = max(hi, l); }
    if (hi.a >= 0.0) { vec4 room = (hi - lo) * 0.35 + vec4(0.02 * hi.rgb + 0.01, 0.02); vec4 mid = 0.5 * (lo + hi), gap = old - mid, part = abs(gap) / (0.5 * (hi - lo) + room); /* each colour cut off by itself left dark blue flecks: the whole step is shortened */ old = mix(old, mid + gap / max(max(max(part.r, part.g), max(part.b, part.a)), 1.0), uSmear); }
  }
  if (mine && at.w > 0.5) { float k = mix(0.34, 0.75, uSmear); oLight = mix(old, now, k); oAt = mix(oldAt, at, k); } else { oLight = old; oAt = oldAt; }
}`;

// For the background and for the final pass: the cloud picture at a place on the screen
export const CLOUD_VIEW_GLSL = /* glsl */`
uniform sampler2D uCloudLight, uCloudAt; uniform vec2 uCloudFull;
vec4 cloudAt(vec2 uv) {
  vec4 q = textureLod(uCloudLight, uv, 0.0); if (q.a > 0.9995) return q; vec2 p = uv * uCloudFull, i = 1.0 / uCloudFull, c = floor(p - 0.5) + 0.5, f = p - c, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2, a = (c - 1.0) * i, b = (c + w2 / w12) * i, d = (c + 2.0) * i;
  vec4 r = textureLod(uCloudLight, vec2(b.x, a.y), 0.0) * (w12.x * w0.y) + textureLod(uCloudLight, vec2(a.x, b.y), 0.0) * (w0.x * w12.y) + textureLod(uCloudLight, b, 0.0) * (w12.x * w12.y) + textureLod(uCloudLight, vec2(d.x, b.y), 0.0) * (w3.x * w12.y) + textureLod(uCloudLight, vec2(b.x, d.y), 0.0) * (w12.x * w3.y);
  r /= w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y; return vec4(max(r.rgb, vec3(0)), clamp(r.a, 0.0, 1.0));
}`;

// rows: height of the cloud picture (it never has more than the screen); cells: one ray per cells x cells places and frame; step: finest step in a cloud (m)
const SIZE = { high: { rows: 880, cells: 3, step: 14, most: 125 }, medium: { rows: 760, cells: 4, step: 13, most: 110 }, low: { rows: 480, cells: 4, step: 18, most: 90 } };
const wrap = v => v - Math.floor(v / WEATHER_TILE) * WEATHER_TILE;
export class CloudView {
  constructor(renderer, quality, clouds, reach = 90000) {
    this.renderer = renderer; this.size = SIZE[quality]; this.clouds = clouds; const U = v => ({ value: v }), V = () => new THREE.Vector3(), m = clouds.marchPass.uniforms, { cells, step, most } = this.size;
    const view = this.view = { uRight: U(V()), uUp: U(V()), uFwd: U(V()), uRight0: U(V()), uUp0: U(V()), uFwd0: U(V()), uFull: U(new THREE.Vector2(1, 1)), uOffset: U(new THREE.Vector2()), uCells: U(cells) };
    this.trace = new Pass(TRACE_FS, { ...m, ...view, uCloud: U(new THREE.Vector4(800, 0, 1, 1)), uCloudOff: U(V()), uFineSteps: U(step), uMostSteps: U(most), uReach: U(reach), uLowest: U(0), uClear: U(new THREE.Vector3(0, 1, 2)), uFar: U(false), uPhase: U(0), uDepth: U(null), uLens: U(V()), uHide: U(false) });
    this.blend = new Pass(BLEND_FS, { ...view, uNew: U(null), uNewAt: U(null), uOld: U(null), uOldAt: U(null), uSmear: U(0), uShift: U(V()), uAfresh: U(true) });
    this.uniforms = { uCloudLight: U(null), uCloudAt: U(null), uCloudFull: view.uFull }; this.passes = [this.trace, this.blend]; this.flip = 0; this.count = 0; this.eye = null; this.on = false; this.fresh = true;
    // Order in which the places of a cell get their rays: far apart from one frame to the next
    this.order = cells === 3 ? [0, 4, 8, 2, 6, 1, 5, 7, 3] : [0, 10, 2, 8, 5, 15, 7, 13, 1, 11, 3, 9, 4, 14, 6, 12]; this.old = { right: V(), up: V(), fwd: V(), tx: 1, ty: 1, near: 1, far: 1 }; this.s = V();
    const one = target(1, 1); renderer.setRenderTarget(one); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.setRenderTarget(null); this.blank = one; this.#show(one.texture, one.texture);
  }
  #show(light, at) { this.uniforms.uCloudLight.value = light; this.uniforms.uCloudAt.value = at; }
  resize(w, h) {
    const k = Math.min(1, this.size.rows / h), W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k)); if (this.w === W && this.h === H) return; this.w = W; this.h = H; this.free(); const n = this.size.cells, o = { count: 2 }, lin = { ...o, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.ray = target(Math.ceil(W / n), Math.ceil(H / n), o); this.full = [target(W, H, lin), target(W, H, lin)]; this.view.uFull.value.set(W, H); this.fresh = true;
  }
  free() { for (const t of [this.ray, ...(this.full ?? [])]) t?.dispose(); this.ray = this.full = null; }
  // camera: as it will draw this frame; at: place in the cloud field over the camera (m, doubles); moved: way of the camera against the clouds since the last frame (m); depth: {texture, near, far} of the last frame or null
  update(air, camera, look, eye, at, moved, time, depth) {
    const u = this.trace.uniforms, b = this.blend.uniforms, v = this.view, e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, tx = 1 / p[0], ty = 1 / p[5], o = this.old, m = this.clouds.marchPass.uniforms.uCloud.value; this.on = m.y > 0; if (!this.on || !this.full) { this.#show(this.blank.texture, this.blank.texture); this.fresh = true; return; }
    for (const k of AIR_KEYS) u[k].value = air.uniforms[k].value; u.uCloud.value.set(look.base - eye, m.y, m.z, m.w); u.uCloudOff.value.set(wrap(at[0]), (time * 0.7) % SHAPE_TILE, wrap(at[1])); this.#clear(eye - look.base, time, moved); u.uClear.value.set(this.thin, 1200, 6500); u.uLowest.value = -Math.sqrt(2 * Math.max(eye, 0) / EARTH) * 0.93;
    v.uRight.value.set(e[0], e[1], e[2]).multiplyScalar(tx); v.uUp.value.set(e[4], e[5], e[6]).multiplyScalar(ty); v.uFwd.value.set(-e[8], -e[9], -e[10]);
    const turn = this.eye === null ? 9 : o.fwd.angleTo(v.uFwd.value), way = Math.hypot(moved.x, moved.y, moved.z), jump = this.fresh || turn > 0.5 || way > 400 && way > 3 * (this.way || 0) || Math.abs(tx / o.tx - 1) > 0.3;
    this.way = way;      // a quick swipe gathers speed and is no leap: nine parts in one picture would hold it up
    v.uRight0.value.copy(o.right).divideScalar(o.tx); v.uUp0.value.copy(o.up).divideScalar(o.ty); v.uFwd0.value.copy(o.fwd); b.uShift.value.copy(moved);
    const pix = 2 * ty / this.h, speed = (turn + way / 6000 + Math.abs(tx - o.tx)) / pix; const sun = Math.abs(look.elevation - (this.sunAt ?? look.elevation)); this.sunAt = look.elevation; b.uSmear.value = Math.min(1, Math.max(speed / 1.5, sun * 400));      // the sun in a drag of the hour changes the light of the clouds as fast as a turn does: kept, the old rays stood between the new ones as a grid of dots
    u.uHide.value = !jump && !!depth && look.base - eye > 60; u.uDepth.value = depth ? depth.texture : null;      // never keep an old one: it would be made anew after a change of the resolution, and nobody frees it
    if (depth) { u.uLens.value.set(depth.near, depth.far, look.base - eye); }
    const n = this.size.cells, all = n * n; b.uAfresh.value = jump; for (let i = jump ? all : 1; i > 0; i--) {
      const k = this.order[this.count++ % all]; v.uOffset.value.set(k % n, Math.floor(k / n)); u.uPhase.value = (this.count * 0.61803399) % 1; this.trace.render(this.renderer, this.ray);
      const from = this.full[this.flip], to = this.full[this.flip ^= 1]; b.uNew.value = this.ray.textures[0]; b.uNewAt.value = this.ray.textures[1]; b.uOld.value = from.textures[0]; b.uOldAt.value = from.textures[1]; this.blend.render(this.renderer, to);
    }
    this.#show(this.full[this.flip].textures[0], this.full[this.flip].textures[1]); this.fresh = false; this.eye = eye; o.right.set(e[0], e[1], e[2]); o.up.set(e[4], e[5], e[6]); o.fwd.copy(v.uFwd.value); o.tx = tx; o.ty = ty;
  }
  // A camera near the bases would look into a ceiling, so the clouds around it are thinned out. This takes its time, however fast the camera climbs or sinks: clouds dissolve and form, they never jump.
  #clear(over, time, moved) {
    const goal = Math.min(1, Math.max(0, (over + 500) / 300)), dt = Math.min(Math.max(time - (this.clearAt ?? time), 0), 0.1); this.clearAt = time;
    this.thin = this.fresh || this.thin === undefined || Math.hypot(moved.x, moved.y, moved.z) > 2500 ? goal : this.thin + Math.min(dt / 3, Math.max(-dt / 8, goal - this.thin));      // quicker away than back: a flight goes up through the bases in a second
  }
  dispose() { this.free(); this.blank.dispose(); for (const p of this.passes) p.dispose(); }
}
