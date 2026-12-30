// All trees of the valley. Near ones are meshes in three steps of detail, all others one quad each with pictures baked from the same meshes.
import { once } from '../core/small.js'; import * as THREE from 'three';
import { Trees, HBINS, ROW } from './trees.js'; import { LOOK, loadSpecies, taper } from './species.js'; import { Pictures, FORMATS } from './bake.js'; import * as S from './shaders.js'; import { NEAR_SUN_TO, calm } from './config.js'; import { Shrubs } from './shrubs.js'; import { Needles } from './needles.js'; import { Floor, REACH } from './floor.js'; import { seasonUniforms } from '../core/season.js'; import { pathBelow } from './room.js';

// fine: pixels per metre at the near side of the crown above which a tree uses the finest mesh, whose twigs are drawn one by one (the pictures of the next step hold 220 per metre); step: size on screen in pixels (sizeOf in trees.js) above which it uses detail 1 and 2 (below the last one it is an impostor); small: height in pixels below which one picture per pixel is enough (beyond the sharp shadows); min: smallest tree worth drawing
const FORCED = [[1e-3, 0.5, 0.2], [1e9, 1, 0.5], [2e9, 1e9, 1], [4e9, 2e9, 1e9], [4e9, 2e9, 1e9]];       // for tests: everything at one step of detail
const LEVELS = { high: { step: [125, 640, 262], small: 150, min: 1.2 }, medium: { step: [170, 800, 230], small: 130, min: 1.4 }, low: { step: [Infinity, 900, 200], small: 110, min: 1.8 } };
const WIND = 0.6;                                            // 0 calm to 1 strong
const YOUNG = { high: 200, medium: 130, low: 0 };                // m: the invented undergrowth is drawn up to here
const WIDTH = 0.06;                                          // the change of detail happens over +-6 % of the distance, dithered

const EARLY = [1, 0.75, 1, 0.42, 1, 1, 0.55];                 // larches, broad leaves and dead trees keep their finest step longer: it costs little, and their coarser one shows it close by

export class Forest {
  static LEVELS = LEVELS; static fallback = null; static lightModule = null; static url = null;                                                // for tests: species that are not delivered yet, a light module, another list of trees
  constructor(ctx, opts = {}) { this.ctx = ctx; this.quality = ctx.quality; this.young = YOUNG[this.quality]; this.object = new THREE.Group(); this.object.name = 'forest'; this.object.matrixAutoUpdate = false; this.loaded = false; this.jobs = []; this.stats = { cells: 0, quads: 0, meshes: [0, 0, 0], cpu: 0 }; }
  get idle() { return !!(this.loaded && this.trees.done) && !this.jobs.length; }

  async load(progress = () => {}) {
    const { ctx } = this, L = this.light = ctx.light, url = Forest.url || ctx.assets + 'forest/', { LIGHT_GLSL } = await (Forest.lightModule || import('../light/index.js')), F = this.format = FORMATS[this.quality], per = F.az * F.el, hasLight = LIGHT_GLSL.includes('vec2 ltMountains(');
    const species = this.species = await loadSpecies(ctx.renderer, ctx.assets + 'forest/species/', this.quality !== 'high', Forest.fallback); progress(0.4);
    // The pictures of all shapes lie in one array of textures, which a graphics chip limits (2048 layers on most): the species with the most shapes give some up if there are too many
    { const gl = ctx.renderer.getContext(), room = Math.floor(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) / per), all = [...new Set(species)]; while (all.reduce((n, s) => n + s.variants.length, 0) > room) all.sort((a, b) => b.variants.length - a.variants.length)[0].variants.pop(); }
    const trees = this.trees = await new Trees().load(url, species.map(s => s.variants), (x, z) => { const g = (a, b) => ctx.tiles.heightAt(a, b); return Math.atan2(g(x, z - 4) - g(x, z + 4), g(x - 4, z) - g(x + 4, z)); }, undefined, ctx.assets); progress(0.6);
    const v4 = n => Array.from({ length: n }, () => new THREE.Vector4()), U = this.uniforms = { ...L.uniforms, uTrees: { value: trees.texture }, uLook: { value: v4(8) }, uBark: { value: v4(32) }, uTurf: seasonUniforms.uTurf, uBox: { value: v4(32) }, uTie: { value: v4(32) }, uForm: { value: v4(32) }, uView: { value: new THREE.Vector4(1, 1, WIDTH, 0) }, uSunLocal: { value: new THREE.Vector4(1, 0, 0.6, 0) }, uTune: { value: new THREE.Vector4(1.3, 0.9, 1.4, 0) }, uTaper: { value: null }, uKnob: { value: new THREE.Vector4(1, 0.6, 2.2, F.cut) }, uPicA: { value: null }, uPicB: { value: null }, uToSun: { value: L.sun.dir }, uCasters: { value: 0 }, uLit0: { value: null }, uLit1: { value: null }, uLit2: { value: null } };
    // Pictures: every variant that trees use gets its layers; species that borrow another one share them
    const narrow = new Float32Array(F.el * 32); let layer = 0; species.forEach((s, i) => { const k = LOOK[i]; U.uLook.value[i].set(k.cone, k.ext, k.kind, k.through);
      s.variants.forEach((v, j) => { if (v.first === undefined) { v.first = layer; layer += per; v.narrow = Array.from({ length: F.el }, (_, e) => taper(v, F.el0 + F.dEl * e)); } U.uBox.value[i * 4 + j].copy(v.box); U.uBark.value[i * 4 + j].set(...v.bark, k.moss ?? 1); U.uTie.value[i * 4 + j].set(v.first, 0, 0, 0); U.uForm.value[i * 4 + j].set(v.box.w, v.base, k.wild ?? 0, k.dead ?? 0); narrow.set(v.narrow, (i * 4 + j) * F.el); }); });
    const t = U.uTaper.value = new THREE.DataTexture(narrow, F.el, 32, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; this.pictures = new Pictures(ctx.renderer, F, layer); U.uPicA.value = this.pictures.A; U.uPicB.value = this.pictures.B; this.season = null; this.bake(); for (const all = this.jobs.length; this.jobs.length;) { this.work(6 * F.az); progress(0.6 + 0.2 * (1 - this.jobs.length / all)); await new Promise(ok => setTimeout(ok)); }

    // Impostors: one index buffer over all trees; every visible cell is one range of it
    const n = trees.count, ix = new Uint32Array(n * 6); for (let i = 0, o = 0; i < n; i++) { const a = i * 4; ix[o++] = a; ix[o++] = a + 1; ix[o++] = a + 2; ix[o++] = a + 2; ix[o++] = a + 1; ix[o++] = a + 3; }
    const g = this.quads = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(ix, 1)); once(g.index); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7); const cells = trees.cells.length, a2c = this.quality !== 'low';
    const quads = (mode, extra) => { const m = this.ranges(new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexShader: S.impostorVertex(LIGHT_GLSL, F, mode), fragmentShader: S.impostorFragment(LIGHT_GLSL, F, mode), side: THREE.DoubleSide, alphaToCoverage: a2c && mode !== 'shadow' && mode !== 'mid', ...extra })), cells); m.name = 'forest ' + mode; return m; };
    this.mid = quads('mid', { depthFunc: THREE.EqualDepth, depthWrite: false }); this.cut = quads('depth', { colorWrite: false }); this.far = quads('far'); this.cut._multiDrawStarts = this.mid._multiDrawStarts; this.cut._multiDrawCounts = this.mid._multiDrawCounts; this.cut.renderOrder = -2; this.mid.renderOrder = -1; this.object.add(this.cut, this.mid, this.far); this.shadow = quads('shadow'); this.shadow.shadowMaterial = this.shadow.material; this.casters = new THREE.Group(); this.casters.matrixAutoUpdate = false; this.casters.add(this.shadow); this.casters.onShadow = i => this.cast(i); L.shadowCasters?.add(this.casters);

    // Meshes: one instanced draw per species, variant, step of detail and part; the instance attribute is only the number of the tree
    const rows = trees.texture.image.height, target = count => new THREE.WebGLRenderTarget(ROW, rows, { count, type: THREE.UnsignedIntType, format: THREE.RGBAIntegerFormat, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false }); let lt = this.litTargets = [target(3)];
    { const r = ctx.renderer, gl = r.getContext(), old = r.getRenderTarget(); r.setRenderTarget(lt[0]); const whole = !(globalThis.__two) && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; r.setRenderTarget(old); if (!whole) { lt[0].dispose(); lt = this.litTargets = [target(2), target(1)]; } }
    { const u = { ...U }; for (let k = 0; k < 3; k++) { delete u['uLit' + k]; U['uLit' + k].value = lt.flatMap(t => t.textures)[k]; } const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)); q.setDrawRange(0, n); q.boundingSphere = g.boundingSphere;
      const writer = some => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, vertexShader: S.lightVertex(LIGHT_GLSL, hasLight, rows), fragmentShader: S.lightFragment(some), depthTest: false, depthWrite: false, blending: THREE.NoBlending }); this.writers = lt.length > 1 ? [writer([0, 1]), writer([2])] : [writer([0, 1, 2])]; this.lit = this.ranges(new THREE.Points(q, this.writers[0]), cells); this.litCam = new THREE.Camera(); this.litAt = new Float32Array(cells * 3).fill(1e9); this.litAge = new Uint16Array(cells); }
    this.steps = []; this.twigs = { value: 0 }; U.uTime = { value: 0 }; U.uKnobWind = this.twigs;
    try { this.needles = (await new Needles().load(ctx.assets + 'forest/species/')).build(species, U, LIGHT_GLSL, this.quality); this.object.add(this.needles.object); } catch (e) { this.needles = null; console.warn('Twigs close to the camera stay pictures', e); }
    species.forEach((s, i) => s.variants.forEach((v, j) => v.lods.forEach((d, k) => {
      const ids = new THREE.InstancedInterleavedBuffer(new Float32Array([384, 1024, 4096][k] * 16), 16).setUsage(THREE.DynamicDrawUsage), slot = this.steps[(i * 4 + j) * 3 + k] = { ids, n: 0, step: k, range: { start: 0, count: 0 }, parts: [], species: i };
      const uniformsOf = (p, k) => ({ ...U, uTex: { value: p.map }, uNor: { value: p.normal || p.map }, uMean: { value: v.mean }, uOwn: { value: U.uForm.value[i * 4 + j] }, uCard: { value: new THREE.Vector4(p.map.image.width, p.map.image.height, p.gain, 1) }, uShift: { value: new THREE.Vector2() }, uFoot: { value: p.wood ? 0.07 : 0 }, uNeedles: k === 0 && this.needles?.from[i] || { value: 0 }, uTwigs: k < 2 ? this.twigs : { value: 0 }, uNeedly: { value: i < 3 ? 1 : 0 } });
      const make = (p, uniforms, buffer, vertexShader, fragmentShader, extra) => { const q = new THREE.InstancedBufferGeometry(); q.setIndex(p.geometry.index); for (const a of ['position', 'normal', 'uv', 'color']) q.setAttribute(a, p.geometry.attributes[a]); for (let a = 0; a < 4; a++) q.setAttribute('tree' + a, new THREE.InterleavedBufferAttribute(buffer, 4, a * 4)); q.instanceCount = 0; q.boundingSphere = g.boundingSphere;
          const m = new THREE.Mesh(q, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide, ...extra })); m.name = `${s.name} ${j} L${k}`; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; return m; };
      for (const p of d.parts) {
        const uniforms = uniformsOf(p, k), m = make(p, uniforms, ids, S.meshVertex(LIGHT_GLSL, 'color'), S.meshFragment(LIGHT_GLSL, !p.wood, !!p.normal), p.wood ? {} : { depthFunc: THREE.EqualDepth, depthWrite: false }); m.renderOrder = p.wood ? -3 : -1 - 0.1 * (3 - k) / 3; slot.parts.push(m); this.object.add(m); slot.leaf ||= p.wood ? null : m; m.wood = p.wood;
        if (!p.wood) { const z = make(p, uniforms, ids, S.meshVertex(LIGHT_GLSL, 'depth'), S.meshDepth(false), { colorWrite: false, alphaToCoverage: a2c }); z.renderOrder = -2 - 0.1 * (3 - k); slot.parts.push(z); this.object.add(z); }
      }
      // Shadows come from the next coarser step: 1 in the smallest square, 2 in the second
      if (k < 2) { slot.castIds = new THREE.InstancedInterleavedBuffer(new Float32Array((k ? 2048 : 256) * 16), 16).setUsage(THREE.DynamicDrawUsage); slot.castRange = { start: 0, count: 0 }; slot.casters = []; for (const p of v.lods[k + 1].parts) { const c = make(p, uniformsOf(p, k), slot.castIds, S.meshVertex(LIGHT_GLSL, 'shadow'), S.meshDepth(true), {}); c.shadowMaterial = c.material; c.wood = p.wood; slot.casters.push(c); this.casters.add(c); } }
    })));
    this.cand = new Uint32Array(16384); this.candBin = new Uint8Array(16384); this.candAt = new Uint32Array(257); this.sorted = new Uint32Array(16384); this.order = new Uint16Array(cells); for (let i = 0; i < cells; i++) this.order[i] = i; this.dist = new Float32Array(cells); this.pv = new THREE.Matrix4(); this.planes = new Float32Array(24); for (const s of new Set(species)) this.dress(s, s.baked ?? 1); this.far.renderOrder = 1; progress(0.9);
    // Heath and green alder have their own lists and their own way of drawing
    this.shrubs = []; const plant = async (name, late, H = new Shrubs(ctx, name)) => { try { await H.load(url, LIGHT_GLSL, trees.trails); const w = ctx.app?.warm; if (late) { await Promise.all([w.compile(H.object), w.compile(H.casters, true)]); await w.draw(); H.setQuality(this.quality); } this.shrubs.push(H); this.object.add(H.object); L.shadowCasters?.add(H.casters); L.casterChanged?.(); } catch (e) { console.error('Shrubs are missing: ' + name, e); } };
    await plant('alder'); const heath = new Shrubs(ctx, 'heath'); this.heath = late => this.sown ??= plant('heath', late, heath); await (ctx.app?.high ? heath.grow().catch(() => {}) : this.heath());      // seen from high above there is no heath: the list of its plants can wait for the first picture
    // Stumps, fallen trunks and dead branches under the trees
    { const p = species[0].variants[0].lods[0].parts.find(p => p.wood); if (hasLight && p) { const huts = await fetch(ctx.assets + 'huts/huts.json').then(r => r.json()).then(j => (j.huts || j).map(q => [q.anchor[0] - 2740800, 1129300 - q.anchor[1]])).catch(() => []); this.floor = new Floor(ctx, trees, p, LIGHT_GLSL, huts); this.object.add(this.floor.object); L.shadowCasters?.add(this.floor.casters); } }
    this.loaded = true; progress(1);
  }
  // A mesh whose draw is a list of index ranges (WEBGL_multi_draw through the renderer's batched path)
  ranges(m, cap) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.isBatchedMesh = true; m._multiDrawInstances = m._colorsTexture = m._matricesTexture = m._indirectTexture = null; m._multiDrawStarts = new Int32Array(cap); m._multiDrawCounts = new Int32Array(cap); m._multiDrawCount = 0; return m; }

  // ---- Pictures: baked again when needles or leaves fall ----
  share(kind) { const s = this.season; return !s ? 1 : kind === 1 ? s.larchNeedles ?? 1 : kind === 2 ? s.leaves : 1; }
  bake() { this.species.forEach((s, i) => { if (this.species.indexOf(s) !== i) return; const leaf = Math.round(this.share(LOOK[i].kind) * 12) / 12; if (s.baked === leaf) return; s.baked = leaf; this.dress(s, leaf); this.jobs = this.jobs.filter(j => j.s !== s); for (const v of s.variants) for (let e = 0; e < this.format.el; e++) this.jobs.push({ s, v, e, leaf, at: 0 }); this.ranked = false; }); }
  // The same share of leaves on the meshes. Bare trees show the twigs that lie elsewhere in the same texture
  dress(s, leaf) { const bare = s.shift && leaf < 0.04; this.species.forEach((o, i) => { if (o === s) for (let j = 0; j < s.variants.length; j++) { this.uniforms.uTie.value[i * 4 + j].y = bare || i === 6 ? 1 : 0; this.uniforms.uBark.value[i * 4 + j].set(...(bare ? LOOK[i].twigs : s.variants[j].bark), LOOK[i].moss ?? 1); } }); for (const m of this.steps || []) if (m && this.species[m.species] === s) for (const p of m.casters ? [...m.parts, ...m.casters] : m.parts) if (!p.wood) { p.material.uniforms.uCard.value.w = bare ? 1 : leaf; p.material.uniforms.uShift.value.set(bare ? s.shift[0] : 0, bare ? s.shift[1] : 0); } this.light.casterChanged?.(); }
  // Redraws the pictures of the distant trees once the date has rested: at every step of a drag they cost a freeze of a third of a second. What the camera sees comes first, trees at its own height by the side, those far below from above.
  // Two rows a picture as long as nothing else moves, a quarter of one when the camera does
  redraw(cam) {
    if (performance.now() < this.rested) return; const { el0, dEl, az } = this.format, w = this.stood ??= { p: new THREE.Vector3(), q: new THREE.Quaternion() }, still = w.p.distanceToSquared(cam.position) < 1e-6 && Math.abs(w.q.dot(cam.quaternion)) > 1 - 1e-9; w.p.copy(cam.position); w.q.copy(cam.quaternion);
    if (!this.ranked) { this.ranked = true; const seen = -Math.asin(cam.getWorldDirection(new THREE.Vector3()).y), off = j => Math.abs(el0 + dEl * j.e - seen); this.jobs.sort((a, b) => off(a) - off(b)); } this.work(still ? 2 * az : 4);
  }
  // n: directions to draw
  work(n) { const all = this.format.az; while (n > 0 && this.jobs.length) { const j = this.jobs[0], to = Math.min(j.at + n, all); this.pictures.row(j.v, j.v.first, j.e, j.leaf, j.s.shift, j.at, to); n -= to - j.at; j.at = to; if (to === all) this.jobs.shift(); } if (!this.jobs.length) { this.pictures.done(); this.light.casterChanged?.(); } }

  update(frame) {
    if (!this.loaded) return; const t0 = performance.now(), { trees, uniforms: U, order, dist, stats } = this, cam = frame.camera, P = cam.position, L0 = LEVELS[this.quality], q = this.force == null ? L0 : (this.forced ??= { ...L0 }), K = frame.view.h * (this.fineness = calm(this.fineness, frame.view.fine ?? frame.view.dpr, frame.dt)) / (2 * Math.tan(cam.fov * Math.PI / 360)), season = frame.season;
    if (this.force != null) { q.step = FORCED[this.force]; q.small = this.force === 4 ? 1e9 : this.force === 3 ? 0 : L0.small; } if (this.force !== this.wasForced) { this.wasForced = this.force; }
    U.uView.value.set(K, q.step[2], WIDTH, frame.time); const s = this.light.sun.dir, flat = Math.max(Math.hypot(s.x, s.z), 1e-4); U.uToSun.value = s; U.uSunLocal.value.set(s.y / flat, (Math.atan2(s.z, s.x) / (Math.PI / 4) + 16) % 8, 0, 0); U.uTime.value = this.time = frame.time % 3600; this.twigs.value = WIND * 0.03;
    const fresh = !this.sunWas || this.sunWas.distanceToSquared(s) > 1e-6; (this.sunWas ||= new THREE.Vector3()).copy(s);
    if (season && season !== this.season) { this.rested = this.season ? t0 + 250 : 0; this.season = season; this.bake(); } if (this.jobs.length) this.redraw(cam);
    // Frustum planes from the camera of this frame
    const e = this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements, F = this.planes; for (let k = 0; k < 3; k++) for (let g = 0; g < 2; g++) { const o = (k * 2 + g) * 4, z = g ? -1 : 1; for (let c = 0; c < 4; c++) F[o + c] = e[c * 4 + 3] + z * e[c * 4 + k]; const l = 1 / Math.hypot(F[o], F[o + 1], F[o + 2]); for (let c = 0; c < 4; c++) F[o + c] *= l; }
    const C = trees.cells, n = C.length; for (let i = 0; i < n; i++) { const c = C[i], m = c.rMax, dx = Math.max(c.x0 - m - P.x, P.x - c.x1 - m, 0), dz = Math.max(c.z0 - m - P.z, P.z - c.z1 - m, 0), dy = Math.max(c.minY - P.y, P.y - c.maxY, 0); dist[i] = Math.sqrt(dx * dx + dy * dy + dz * dz); }
    for (let i = 1; i < n; i++) { const a = order[i], d = dist[a]; let j = i - 1; while (j >= 0 && dist[order[j]] > d) { order[j + 1] = order[j]; j--; } order[j + 1] = a; }                // nearest first; almost sorted from the last frame
    for (const m of this.steps) if (m) m.n = 0; this.nc = 0; const lit = this.lit, far = this.far, mid = this.mid, T2 = q.step[2] * (1 - WIDTH) * 0.86; const young = this.young * Math.min(Math.max(0.26 / Math.tan(cam.fov * Math.PI / 360), 1), 8) /* the glass brings the undergrowth closer as well */; let nf = 0, nm = 0, nl = 0, points = 0, quads = 0;
    for (let a = 0; a < n; a++) {
      const i = order[a], c = C[i], m = c.rMax; let out = false, whole = true; for (let k = 0; k < 6 && !out; k++) { const o = k * 4, x = F[o], y = F[o + 1], z = F[o + 2], w = F[o + 3]; out = x * (x > 0 ? c.x1 + m : c.x0 - m) + y * (y > 0 ? c.maxY + 1 : c.minY - 1) + z * (z > 0 ? c.z1 + m : c.z0 - m) + w < 0; whole &&= x * (x > 0 ? c.x0 : c.x1) + y * (y > 0 ? c.minY : c.maxY) + z * (z > 0 ? c.z0 : c.z1) + w > 0; } if (out) { this.litAge[i] = 999; continue; }
      const d = Math.max(dist[i], 1), hMin = q.min * d / K; let k = trees.above[i * HBINS + Math.min(hMin | 0, HBINS - 1)]; if (!k) continue; const all = d < young && k === c.count; if (all) k += c.young; quads += k;
      // The light of a tree is worked out again when the camera has moved by a noticeable part of the distance, and every few frames for clouds and the sun; at the rim of the picture always, because the air is only known inside it
      const A = this.litAt, j = i * 3, mx = A[j] - P.x, my = A[j + 1] - P.y, mz = A[j + 2] - P.z; if (!whole || fresh || this.litAge[i]++ > 6 + (i & 7) || mx * mx + my * my + mz * mz > d * d * 4e-6) { lit._multiDrawStarts[nl] = c.first; lit._multiDrawCounts[nl++] = k; points += k; A[j] = P.x; A[j + 1] = P.y; A[j + 2] = P.z; this.litAge[i] = whole ? 0 : 999; }
      const top = c.eMax * K / d;
      if (top > q.small || (d < NEAR_SUN_TO[1] && q.small < 1e8)) { mid._multiDrawStarts[nm] = c.first * 24; mid._multiDrawCounts[nm++] = k * 6; if (top > T2) this.near(c, P, K, q, T2, all); } else { far._multiDrawStarts[nf] = c.first * 24; far._multiDrawCounts[nf++] = k * 6; }
    }
    if (this.nc) this.assign(P, K, q); this.needles?.update(P, this.steps, this.shareOf ||= sp => this.share(LOOK[sp].kind));
    far._multiDrawCount = nf; far.visible = nf > 0; mid._multiDrawCount = this.cut._multiDrawCount = nm; mid.visible = this.cut.visible = nm > 0; stats.cells = nf + nm; stats.quads = quads; stats.meshes[0] = stats.meshes[1] = stats.meshes[2] = 0;
    for (const m of this.steps) if (m) { stats.meshes[m.step] += m.n; for (const p of m.parts) { p.visible = m.n > 0; p.geometry.instanceCount = m.n; } if (m.n) { m.range.count = m.n * 16; m.ids.updateRanges.length = 0; m.ids.updateRanges.push(m.range); m.ids.needsUpdate = true; } }
    if (nl) { lit._multiDrawCount = nl; stats.lit = points; const r = this.ctx.renderer, old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; this.litTargets.forEach((t, k) => { lit.material = this.writers[k]; r.setRenderTarget(t); r.render(lit, this.litCam); }); r.setRenderTarget(old); r.autoClear = auto; }
    for (const H of this.shrubs) H.update(frame); this.floor?.update(frame); stats.cpu += (performance.now() - t0 - stats.cpu) * 0.1;
  }
  // The trees of one near cell that are large enough on screen for a mesh
  near(c, P, K, q, T2, all) {      // all: the young ones too. Those beyond their reach have no light worked out and would stand there black
    const { x, y, z, h, r, eff } = this.trees, F = this.planes;
    for (let i = c.first, e = c.first + c.count + (all ? c.young : 0); i < e; i++) {
      const H = h[i], dx = x[i] - P.x, dy = y[i] + H * 0.5 - P.y, dz = z[i] - P.z, d2 = dx * dx + dy * dy + dz * dz, lim = eff[i] * K / T2; if (d2 > lim * lim) continue;
      const R = -(H * 0.55 + r[i] * 1.5), X = x[i], Y = y[i] + H * 0.5, Z = z[i]; if (F[0] * X + F[1] * Y + F[2] * Z + F[3] < R || F[4] * X + F[5] * Y + F[6] * Z + F[7] < R || F[8] * X + F[9] * Y + F[10] * Z + F[11] < R || F[12] * X + F[13] * Y + F[14] * Z + F[15] < R || F[16] * X + F[17] * Y + F[18] * Z + F[19] < R) continue;
      const k = this.nc; if (k === this.cand.length) return; this.cand[k] = i; this.candBin[k] = Math.min(255, Math.sqrt(d2) * 0.8); this.nc = k + 1;
    }
  }
  // Writes what the corners of a mesh need to know of their tree. The step is used while a > lo and b < hi (sizes on screen)
  put(a, n, i, pa, lo, pb, hi, P) {
    const t = this.trees, h = t.h[i], s = t.r[i] / this.uniforms.uBox.value[t.kind[i]].w, seed = t.seed[i] / 256, turn = seed * 43.9823, j = 0.86 + 0.28 * ((seed * 158.217) % 1), T = this.time || 0, x = t.x[i], z = t.z[i], o = n * 16, share = (e, px) => (e * (1 + WIDTH) - px) / (e * WIDTH);
    const lean = WIND * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(T * 0.35 + x * 0.021 + z * 0.017))) * h * 0.005 * (1 + 0.6 * Math.sin(T * (1.1 + 0.5 * seed) + seed * 40));
    // The feet of the trees around the camera stand on the ground that is drawn, which can differ from the survey under the tree by some decimetres on steep slopes
    const C = this.ctx.camera.position, d = Math.hypot(x - C.x, z - C.z); let y = t.y[i]; if (d < 80) { const g = this.ctx.tiles.heightAt(x, z) - y; if (Math.abs(g) < 5) y += g * Math.min((80 - d) / 40, 1); }
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = h; a[o + 4] = s * Math.cos(turn); a[o + 5] = s * Math.sin(turn); a[o + 6] = Math.sqrt(h / s); a[o + 7] = i;
    a[o + 8] = lo > 0 ? Math.min(Math.max(share(lo * j, pa) - 1, 0), 1) : 0; a[o + 9] = hi > 1e6 ? 1 : Math.min(Math.max(share(hi * j, pb), 0), 1); a[o + 10] = lean * 0.8; a[o + 11] = lean * 0.35;
    // A path below the crown: way from the foot to it, its height above the foot, how it climbs. Branches make way there (room.js)
    const w = d < 80 ? t.over.get(i) : undefined; if (w) { pathBelow(w, x, y, z, this.ground ||= (a, b) => this.ctx.tiles.heightAt(a, b), this.count = (this.count || 0) + 0.002); a[o + 12] = w.fx; a[o + 13] = w.fz; a[o + 14] = w.y; a[o + 15] = w.slope; } else a[o + 12] = a[o + 13] = 0;
    // A bush one walks into makes way before its leaves cover the whole picture
    if (P && h < 5 && P.y < t.y[i] + h + 1) { const w = t.r[i] + 0.9 - Math.hypot(x - P.x, z - P.z); if (w > 0) a[o + 8] = Math.max(a[o + 8], Math.min(w / 0.5, 1)); }
  }
  // Shares the near trees out to the steps of detail, nearest first: what stands in front hides the leaves behind it before they cost anything
  assign(P, K, q) {
    const { x, y, z, h, r, kind, eff } = this.trees, { cand, candBin, candAt, sorted, steps } = this, n = this.nc, st = q.step; candAt.fill(0); for (let i = 0; i < n; i++) candAt[candBin[i] + 1]++; for (let b = 1; b < 257; b++) candAt[b] += candAt[b - 1]; for (let i = 0; i < n; i++) sorted[candAt[candBin[i]]++] = cand[i];
    for (let a = 0; a < n; a++) { const i = sorted[a], H = h[i], dx = x[i] - P.x, dy = y[i] + H * 0.5 - P.y, dz = z[i] - P.z, o = kind[i] * 3, s0 = st[0] * EARLY[kind[i] >> 2],
      // how close the crown comes: a wide tree beside the camera needs twigs, however low it is
      ax = Math.max(Math.hypot(dx, dz) - r[i] * 0.9, 0), ay = Math.max(P.y - y[i] - H, y[i] - P.y, 0), near = K / (Math.sqrt(ax * ax + ay * ay) + 0.6), px = eff[i] * K / Math.sqrt(dx * dx + dy * dy + dz * dz), mid = Math.max(px, near / s0 * st[1] * 1.3);
    for (let k = 0; k < 3; k++) { const lo = k ? st[k] : s0, hi = k === 0 ? 1e9 : k === 1 ? s0 : st[1], pa = k === 0 ? near : k === 1 ? mid : px, pb = k === 1 ? near : mid; if (pa > lo * (1 - WIDTH) * 0.86 && pb < hi * (1 + WIDTH) * 1.14) { const m = steps[o + k]; if (m.n * 16 < m.ids.array.length) this.put(m.ids.array, m.n++, i, pa, lo, pb, hi, P); } } }
  }
  // Shadow of the trees into one square around the camera, seen from the sun: meshes in the two small squares, pictures in the large ones. info: {camera, index, radius}
  cast(info) {
    const { trees, shadow, uniforms: U } = this, C = trees.cells, F = info.camera, m = (this.sv ||= new THREE.Matrix4()).multiplyMatrices(F.projectionMatrix, F.matrixWorldInverse).elements, step = info.index < 2 && this.quality !== 'low' ? info.index : -1; let k = 0; U.uCasters.value = info.index === 3 ? 2 : 1;
    for (const s of this.steps) if (s?.casters) s.cn = 0;
    for (let i = 0; i < C.length; i++) { const c = C[i], x = (c.x0 + c.x1) / 2, y = (c.minY + c.maxY) / 2, z = (c.z0 + c.z1) / 2, hx = (c.x1 - c.x0) / 2 + c.rMax, hy = (c.maxY - c.minY) / 2 + 1; let out = false;
      for (let a = 0; a < 3 && !out; a++) out = Math.abs(m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a]) > 1 + Math.abs(m[a]) * hx + Math.abs(m[4 + a]) * hy + Math.abs(m[8 + a]) * hx; if (out) continue;
      if (step < 0) { shadow._multiDrawStarts[k] = c.first * 24; shadow._multiDrawCounts[k++] = c.count * 6; continue; }
      const { x: X, y: Y, z: Z, h: H, r: R, kind } = trees; for (let t = c.first, e = c.first + c.count + (step ? 0 : c.young); t < e; t++) {                                              // foot and top on the square, widened by the crown
        const u = m[0] * X[t] + m[4] * Y[t] + m[8] * Z[t] + m[12], v = m[1] * X[t] + m[5] * Y[t] + m[9] * Z[t] + m[13], du = m[4] * H[t], dv = m[5] * H[t], w = 1 + R[t] * 1.4 / info.radius; if (Math.max(u, u + du) < -w || Math.min(u, u + du) > w || Math.max(v, v + dv) < -w || Math.min(v, v + dv) > w) continue;
        const s = this.steps[kind[t] * 3 + step]; if (s.cn * 16 < s.castIds.array.length) this.put(s.castIds.array, s.cn++, t, 1, 0, 1, 1e9); } }
    shadow._multiDrawCount = k; shadow.visible = k > 0;
    for (const s of this.steps) if (s?.casters) { const on = s.step === step && s.cn > 0; for (const c of s.casters) { c.visible = on; c.geometry.instanceCount = s.cn; } if (on) { s.castRange.count = s.cn * 16; s.castIds.updateRanges.length = 0; s.castIds.updateRanges.push(s.castRange); s.castIds.needsUpdate = true; } }
  }
  // The pictures keep the size they were loaded with; what changes is where meshes, blended pictures and single pictures take over
  setQuality(q) { this.quality = q; this.young = YOUNG[q]; if (this.needles) this.needles.quality = q; if (this.floor) { this.floor.reach = REACH[q]; this.floor.last.x = 1e9; } for (const H of this.shrubs || []) H.setQuality(q); }
  dispose() { if (this.floor) { this.light?.shadowCasters?.delete(this.floor.casters); this.floor.dispose(); } for (const H of this.shrubs || []) { this.light?.shadowCasters?.delete(H.casters); H.dispose(); } this.light?.shadowCasters?.delete(this.casters); this.needles?.dispose(); this.pictures?.dispose(); this.trees?.dispose(); for (const t of [...this.litTargets || [], ...this.writers || []]) t.dispose(); this.lit?.geometry.dispose(); this.quads?.dispose(); for (const m of [this.mid, this.cut, this.far, this.shadow]) m?.material.dispose(); for (const s of this.steps || []) if (s) for (const m of s.parts) { m.geometry.dispose(); m.material.dispose(); } }
}
