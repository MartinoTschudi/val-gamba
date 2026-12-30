// Twigs of spruce, larch and fir within a few metres of the camera, needle by needle. The cards of the finest mesh carry pictures of the same twigs (tools/species/needles.mjs uses the same seeds),
// so a twig that comes close keeps its shape and only stops being flat. The cards are cut away nearer than `from` (meshDepth in shaders.js); between `from` and `to` both are there.
import * as THREE from 'three';
import * as S from './shaders.js'; import { inWay } from './room.js';

const REACH = { high: 4.6, medium: 3, low: 0 }, SHELL = 0.6, ROOM = 260, MOST = 700, FLOATS = 24, WIDTH = 0.006;      // m: needles up to here; both up to here + SHELL; most twigs of a kind and step, most in all; unit of the breadths
// Up to this distance (m) this share of the needles and of the wood; fewer needles are drawn wider
const STEPS = [[1.1, 1, 1], [2.2, 0.35, 0.5], [99, 0.11, 0.2]];

const FULL = 12000;
export class Needles {
  async load(base) {
    const [j, b] = await Promise.all([fetch(base + 'needles.json').then(r => r.json()), fetch(base + 'needles.bin').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())]);
    this.info = j; this.bin = b; this.object = new THREE.Group(); this.object.matrixAutoUpdate = false; this.kinds = []; this.stats = { twigs: 0, needles: 0 }; return this;
  }
  // species: as in species.js, first three; uniforms: those of all trees
  build(species, uniforms, LIGHT, quality) {
    this.quality = quality; this.uniforms = uniforms; this.from = species.map(() => ({ value: 0 })); this.twigs = []; const sphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    const vertexShader = S.needleVertex(LIGHT), make = uTwig => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...uniforms, uTwig: { value: uTwig } }, vertexShader, fragmentShader: S.needleFragment, side: THREE.DoubleSide });
    species.slice(0, 3).forEach((s, i) => { if (species.indexOf(s) !== i || s.info.index !== i) return; for (const [cell, c] of Object.entries(s.info.cells)) { const t = this.info.twigs[s.info.id + ' ' + cell]; if (!t) continue;
      const g = this.#geometry(t), [W, H] = s.info.foliage.size, [x, y, w, h] = c.rect; const twig = { species: i, u0: x / W, u1: (x + w) / W, v0: y / H, v1: (y + h) / H, t, lists: [] };
      for (const [, some, stem] of STEPS) { const ids = new THREE.InstancedInterleavedBuffer(new Float32Array(ROOM * FLOATS), FLOATS).setUsage(THREE.DynamicDrawUsage), q = new THREE.InstancedBufferGeometry(); for (const a of ['aBase', 'aDir', 'aTone']) q.setAttribute(a, g.attributes[a]); for (let a = 0; a < 6; a++) q.setAttribute('i' + a, new THREE.InterleavedBufferAttribute(ids, 4, a * 4)); q.boundingSphere = sphere; q.instanceCount = 0; const n = Math.ceil(t.needles[1] * some), skip = t.wood[1] - Math.ceil(t.wood[1] * stem); q.setDrawRange(skip * 6, (t.wood[1] - skip) * 6 + n * 3);
        const m = new THREE.Mesh(q, make(new THREE.Vector4(t.ox, t.L, t.W, Math.min(3, 0.72 * (t.needles[0] / n) ** 0.7)))); m.name = `needles ${s.info.id} ${cell} ${some}`; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = -3.2; this.object.add(m); twig.lists.push({ m, ids, n: 0, needles: n, range: { start: 0, count: 0 } }); }
      this.twigs.push(twig); }
      s.variants.forEach((v, j) => { this.kinds[i * 4 + j] = this.#cards(v.lods[0].parts.find(p => !p.wood).geometry, this.twigs.filter(t => t.species === i)); }); });
    this.near = new Float32Array(FULL * 3); this.bins = new Uint16Array(64); this.bin = null; return this;
  }
  // Strokes: pieces of wood first (two triangles each), then needles (one each)
  #geometry(t) {
    const [no, nn] = t.needles, [wo, wn] = t.wood, n = wn * 6 + nn * 3, B = new Int16Array(n * 4), D = new Int8Array(n * 4), T = new Uint8Array(n * 4), N = new DataView(this.bin, no, nn * 12), W = new DataView(this.bin, wo, wn * 16); let v = 0; const put = (x, y, z, corner, dx, dy, dz, a, b, w) => { B.set([x, y, z, corner * 8000], v * 4); D.set([dx, dy, dz, 0], v * 4); T.set([a, b, w, 0], v * 4); v++; };
    const thin = [...Array(wn).keys()].sort((a, b) => W.getUint8(a * 16 + 12) - W.getUint8(b * 16 + 12)); for (const i of thin) { const o = i * 16, p = [0, 2, 4, 6, 8, 10].map(k => W.getInt16(o + k, true)), d = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], l = 127 / (Math.hypot(...d) || 1), q = d.map(x => Math.round(x * l)), r = k => Math.min(255, W.getUint8(o + 12 + k) * 0.05e-3 / WIDTH * 255); for (const [e, c] of [[0, 3], [0, 4], [1, 3], [1, 3], [0, 4], [1, 4]]) put(p[e * 3], p[e * 3 + 1], p[e * 3 + 2], c, ...q, 100, 128, r(e)); }
    for (let i = 0; i < nn; i++) { const o = i * 12, p = [0, 2, 4].map(k => N.getInt16(o + k, true)), d = [8, 9, 10].map(k => N.getInt8(o + k)); for (let c = 0; c < 3; c++) put(...p, c, ...d, N.getUint8(o + 6), N.getUint8(o + 7), 0.0007 / WIDTH * 255); }
    const g = new THREE.BufferGeometry(); g.setAttribute('aBase', new THREE.BufferAttribute(B, 4, true)); g.setAttribute('aDir', new THREE.BufferAttribute(D, 4, true)); g.setAttribute('aTone', new THREE.BufferAttribute(T, 4, true)); return g;
  }
  // The cards of a mesh in the space of the 1 m tree: 27 numbers each: cut end, tip, both edges seen from the middle line, sky side of the card, light at both ends, tone, swing, number, twig, size, middle
  #cards(g, twigs) {
    const p = g.attributes.position, uv = g.attributes.uv, c = g.attributes.color, ix = g.index, out = []; const P = i => [p.getX(i), p.getY(i), p.getZ(i)], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    for (let i = 0; i < ix.count;) { const A = ix.getX(i), C = ix.getX(i + 2), cols = C - A; if (cols !== 2 && cols !== 3) { i += 3; continue; } i += (cols - 1) * 6; const a = P(A), b = P(A + cols - 1), e = P(C), f = P(C + cols - 1), u = (uv.getX(A) + uv.getX(C)) / 2, v = (uv.getY(A) + uv.getY(A + cols - 1)) / 2, t = twigs.find(t => u > t.u0 && u < t.u1 && v > t.v0 && v < t.v1); if (!t) continue;
      const P0 = cols === 3 ? P(A + 1) : a.map((x, k) => (x + b[k]) / 2), P1 = cols === 3 ? P(C + 1) : e.map((x, k) => (x + f[k]) / 2), d = sub(P1, P0), s = sub(b, a), n = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]], l = Math.hypot(...n) || 1, k = Math.hypot(...d) / (t.t.L + t.t.ox), up = uv.getY(A + cols - 1) > uv.getY(A), Sa = sub(up ? b : a, P0), Sb = sub(up ? a : b, P0);
      out.push(...P0, ...P1, ...Sa, ...Sb, ...n.map(x => x / l), c.getX(A), c.getX(C), c.getY(A), c.getZ(C), c.getW(A), this.twigs.indexOf(t), k, ...P0.map((x, q) => (x + P1[q]) / 2)); }
    return new Float32Array(out);
  }
  // steps: the finest meshes of all kinds with their lists of trees; share: needles on the larches
  update(P, steps, shareOf, wind) {
    const R = REACH[this.quality], near = this.near, bins = this.bins; let n = 0; bins.fill(0); for (const t of this.twigs) for (const l of t.lists) l.n = 0;
    if (R) for (let kind = 0; kind < 12; kind++) { const cards = this.kinds[kind], s = steps[kind * 3]; if (!cards || !s?.n || shareOf(kind >> 2) < 0.5) continue; const a = s.ids.array, far = R + SHELL;
      for (let i = 0; i < s.n; i++) { const o = i * 16, h = a[o + 3], S = Math.hypot(a[o + 4], a[o + 5]), X = P.x - a[o], Y = P.y - a[o + 1], Z = P.z - a[o + 2]; if (a[o + 8] > 0 || Y < -far || Y > h + far || X * X + Z * Z > (far + S * 0.4) ** 2) continue;
        const lx = a[o + 10], lz = a[o + 11], c = a[o + 4], q = a[o + 5]; for (let k = 0; k < cards.length; k += 25) { const y = cards[k + 23], x0 = cards[k + 22], z0 = cards[k + 24], dy = y * h - Y; if (dy > far || dy < -far) continue; const dx = x0 * c - z0 * q + lx * y * y - X, dz = x0 * q + z0 * c + lz * y * y - Z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > far * far || n === FULL) continue; const d = Math.sqrt(d2); near[n * 3] = kind * 65536 + i; near[n * 3 + 1] = k; near[n * 3 + 2] = d; n++; bins[Math.min(63, d * 8 | 0)]++; } } }
    // As many as there is room for, the nearest ones; what is farther away stays a picture
    let to = 0, sum = 0; while (to < 63 && (sum += bins[to]) <= MOST) to++; to = Math.min(to / 8, R + SHELL); const from = Math.max(0, to - SHELL); this.from.forEach((f, i) => { f.value = i < 3 && shareOf(i) >= 0.5 ? from : 0; }); let shown = 0;
    for (let i = 0; i < n; i++) { const d = near[i * 3 + 2]; if (d > to) continue; const kind = near[i * 3] / 65536 | 0, row = near[i * 3] - kind * 65536, k = near[i * 3 + 1], cards = this.kinds[kind], a = steps[kind * 3].ids.array; if (cards[k + 19] > shareOf(kind >> 2) + 0.001) continue; const t = this.twigs[cards[k + 20]], l = t.lists[d < STEPS[0][0] ? 0 : d < STEPS[1][0] ? 1 : 2]; if (l.n === ROOM) continue; if (this.#put(l.ids.array, l.n * FLOATS, cards, k, a, row * 16, kind)) { l.n++; shown += l.needles; } }
    for (const t of this.twigs) for (const l of t.lists) { l.m.visible = l.n > 0; l.m.geometry.instanceCount = l.n; if (l.n) { l.range.count = l.n * FLOATS; l.ids.updateRanges.length = 0; l.ids.updateRanges.push(l.range); l.ids.needsUpdate = true; } } this.stats.twigs = n; this.stats.needles = shown; this.object.visible = shown > 0;
  }
  // One twig in the world, moved exactly as the vertex shader of the meshes moves its card
  #put(b, o, C, k, a, r, kind) {
    const h = a[r + 3], c = a[r + 4], s = a[r + 5], S = Math.hypot(c, s), tx = c / S, tz = s / S, f = this.uniforms.uForm.value[kind], lean = leanOf(tx, tz, f.z) * h, mx = C[k + 22], my = C[k + 23], mz = C[k + 24]; if (crownKeep(mx, my, mz, tx, tz, f) < 0.2 + 0.6 * fract(Math.floor(C[k + 17] * 255 + 0.5) * 0.3819660 + C[k + 19] * 0.51)) return false;
    const at = (q, e) => { const x = C[q], y = C[q + 1], z = C[q + 2], l = Math.hypot(x, z), g = Math.min(Math.max((l - 0.02) / 0.03, 0), 1), w = a[r + 6] + (1 - a[r + 6]) * g * g * (3 - 2 * g), u = x * w, v = z * w, H = Math.max(y, 0); b[e] = a[r] + u * c - v * s + a[r + 10] * H * H + tx * lean * H; b[e + 1] = a[r + 1] + y * h; b[e + 2] = a[r + 2] + u * s + v * c + a[r + 11] * H * H + tz * lean * H; };
    if (a[r + 12] !== 0 || a[r + 13] !== 0) { const l = Math.hypot(a[r + 12], a[r + 13]), nx = a[r + 12] / l, nz = a[r + 13] / l; at(k + 3, o); const X = b[o] - a[r], Z = b[o + 2] - a[r + 2]; if (inWay(Math.abs(X * nx + Z * nz - l), b[o + 1] - a[r + 1] - a[r + 14] - (Z * nx - X * nz) * a[r + 15])) return false; }          // cut back over the path
    at(k, o); b[o + 3] = a[r + 7]; at(k + 3, o + 4); b[o + 7] = (C[k + 15] + C[k + 16]) / 2; for (const [q, e] of [[k + 6, o + 8], [k + 9, o + 12]]) { b[e] = C[q] * c - C[q + 2] * s; b[e + 1] = C[q + 1] * h; b[e + 2] = C[q] * s + C[q + 2] * c; } b[o + 11] = C[k + 17]; b[o + 15] = C[k + 18];
    b[o + 16] = mx; b[o + 17] = my; b[o + 18] = mz; b[o + 19] = tx; const z = C[k + 21] * h; b[o + 20] = (C[k + 12] * tx - C[k + 14] * tz) * z; b[o + 21] = C[k + 13] * z; b[o + 22] = (C[k + 12] * tz + C[k + 14] * tx) * z; b[o + 23] = tz; return true;
  }
  dispose() { for (const t of this.twigs || []) for (const l of t.lists) { l.m.geometry.dispose(); l.m.material.dispose(); } }
}
// The same three functions as in WILD_GLSL (shaders.js)
const fract = x => x - Math.floor(x), step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, dice = (x, z, k) => fract((x * 37.7 + z * 91.3) * k + 0.31 * k);
export const leanOf = (x, z, wild) => { const f = dice(x, z, 0.71); return wild * (0.015 + 0.11 * f ** 4); };
function crownKeep(px, py, pz, dx, dz, f) {
  const l = Math.hypot(px, pz), t = Math.min(1.2, Math.max(0, (1 - py) / Math.max(1 - f.y, 0.1))), a = dice(dx, dz, 1), b = dice(dx, dz, 1.9), s = a * 6.2831853, u = b * 6.2831853, ex = px / Math.max(l, 1e-4), ez = pz / Math.max(l, 1e-4), ed = ex * dx + ez * dz;
  const reach = f.x * 1.35 * t ** 0.72 + 0.012, y = py * (0.85 + 0.4 * b), lump = Math.sin(y * 21 + s + 2.1 * ed) * 0.5 + Math.sin(y * 37 - u + 2.7 * (-ex * dz + ez * dx)) * 0.3 + Math.sin(y * 9 + u * 2 + 1.6 * ex) * 0.45, rough = f.z * (0.25 + 0.75 * dice(dx, dz, 2.7)), rim = 1.12 - rough * (0.42 + 0.42 * lump + 0.2 * ed); let keep = 1 - step(rim - 0.10, rim + 0.16, l / reach);
  keep *= 1 - rough * 0.95 * step(0.30, 0.95, Math.sin(y * 63 + 3 * s + 2.4 * ex) * Math.sin(y * 29 + 5 * u - 2 * ez) + 0.15 * lump) * step(0.04, 0.35, l / reach); const c = dice(dx, dz, 3.3); if (c < f.w) { const top = 0.72 + 0.22 * c / f.w; keep *= 1 - step(top - 0.05, top + 0.05, py + 0.10 * l / reach); } return keep;
}
