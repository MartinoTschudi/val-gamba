// Shrubs: alpenrose, dwarf juniper, bilberry, green alder. Everything is grown here from a few numbers when the model starts, in metres, leaf by leaf.
// A clump is a surface (an uneven cushion with a ragged outline) and shoots that stand on it. The same surface gives all steps of detail:
//   0 every leaf · 1 fewer, larger leaves · 2 and on: cards with pictures of leafy twigs, cut out along the leaves, over a dim core
import * as THREE from 'three';

const { sin, cos, sqrt, abs, max, min, PI, hypot, pow, exp, atan2, floor } = Math, GOLD = PI * (3 - sqrt(5)), clamp = (v, a = 0, b = 1) => min(b, max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const random = seed => { let a = Math.imul(seed, 0x9e3779b1) >>> 0; const r = () => { a = a + 0x6D2B79F5 >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; r.in = (a, b) => a + (b - a) * r(); r.gauss = s => s * sqrt(-2 * Math.log(r() + 1e-9)) * cos(2 * PI * r()); return r; };
const norm = v => { const l = hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

// mean: colour of the leaves (mean() below), for phones; tools/species/shrub-means.mjs works it out again.
// kind of a part, in the shader: 0 wood, 1 evergreen leaf, 2 leaf that turns and falls, 3 flower, 4 card with a picture of leafy twigs deep inside, 5 the same (or the dim core), but gone when the leaves have fallen, 6 card on the surface
export const HEATH = [
  { type: 0, r: 0.72, h: 0.50, seed: 5, mean: [0.0644, 0.0877, 0.0225] }, { type: 0, r: 0.95, h: 0.66, seed: 11, mean: [0.0638, 0.0881, 0.0224] }, { type: 0, r: 1.25, h: 0.74, seed: 23, mean: [0.0639, 0.0879, 0.0223] },          // type 0 alpenrose, 1 dwarf juniper, 2 bilberry, 3 green alder
  { type: 1, r: 0.72, h: 0.30, seed: 31, mean: [0.0552, 0.0860, 0.0531] }, { type: 1, r: 1.10, h: 0.42, seed: 47, mean: [0.0557, 0.0868, 0.0539] },
  { type: 2, r: 0.70, h: 0.22, seed: 53, mean: [0.0689, 0.1261, 0.0277] }, { type: 2, r: 1.05, h: 0.27, seed: 61, mean: [0.0693, 0.1268, 0.0278] }];
export const ALDER = [{ type: 3, r: 1.20, h: 1.75, seed: 71, mean: [0.0632, 0.1102, 0.0273] }, { type: 3, r: 1.65, h: 2.35, seed: 83, mean: [0.0633, 0.1104, 0.0273] }, { type: 3, r: 2.05, h: 2.80, seed: 97, mean: [0.0635, 0.1106, 0.0274] }, { type: 3, r: 2.10, h: 2.05, seed: 101, mean: [0.0634, 0.1107, 0.0274] }];
const GAP = [[0.057, 0.078], [0.050, 0.074], [0.039, 0.060], [0.140, 0.215]];          // m between shoots at steps 0 and 1

// ---- The cushion ----
function cushion({ r: R, h: H, seed, type }) {
  const g = random(seed), tall = type === 3, grain = tall ? 2.3 : 1, w = [2, 3, 5, 8].map((k, i) => [k, g() * 6.283, (tall ? [0.15, 0.13, 0.10, 0.07] : [0.19, 0.17, 0.13, 0.10])[i] * g.in(0.7, 1.3)]), lobes = Array.from({ length: Math.round(tall ? 9 + 3 * R * R : 8 + 12 * R * R) }, () => { const a = g() * 6.283, q = sqrt(g()) * 0.92 * R; return [cos(a) * q, sin(a) * q, g.in(0.09, 0.21) * grain, tall ? g.in(-0.30, 0.46) : g.in(-0.36, 0.55)]; });
  const rim = a => { let q = 0.92; for (const [k, p, s] of w) q += s * sin(k * a + p); return q * R; }, edge = type === 0 ? 2.1 : tall ? 2.6 : 1.9, steep = type === 0 ? 0.62 : tall ? 0.55 : 0.85;
  const exact = (x, z) => { const q = hypot(x, z) / rim(atan2(z, x)); if (q >= 1) return 0; let b = 0.62; for (const [u, v, s, k] of lobes) b += k * exp(-((x - u) ** 2 + (z - v) ** 2) / (2 * s * s)); return H * pow(1 - pow(q, edge), steep) * clamp(b, tall ? 0.28 : 0.20, tall ? 1.10 : 1.30); };
  const M = 128, D = 2.6 * R, table = new Float32Array(M * M); for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) table[j * M + i] = exact((i / (M - 1) - 0.5) * D, (j / (M - 1) - 0.5) * D);
  const height = (x, z) => { const u = clamp(x / D + 0.5) * (M - 1), v = clamp(z / D + 0.5) * (M - 1), i = min(floor(u), M - 2), j = min(floor(v), M - 2), a = u - i, b = v - j, o = j * M + i; return (table[o] * (1 - a) + table[o + 1] * a) * (1 - b) + (table[o + M] * (1 - a) + table[o + M + 1] * a) * b; };
  const normal = (x, z) => { const e = 0.03 * R, a = height(x + e, z) - height(x - e, z), b = height(x, z + e) - height(x, z - e); return norm([-a / (2 * e), 1, -b / (2 * e)].map(v => clamp(v, -2.5, 2.5))); };
  // Free sky at a point of the surface: hollows between the lobes are dim
  const free = (x, z) => { const y = height(x, z); let a = 0; for (let i = 0; i < 8; i++) { const c = cos(i * 0.785), d = sin(i * 0.785); a += max(height(x + c * 0.13 * grain, z + d * 0.13 * grain) - y, 0) / (0.13 * grain) + max(height(x + c * 0.27 * grain, z + d * 0.27 * grain) - y, 0) / (0.27 * grain); } return clamp(1.04 - 1.15 * a / 16 * 1.7, 0.22, 1); };
  return { R, H, rim, height, normal, free, grain, lean: tall ? 0.30 : 0, type, seed };
}
// Place on the picture of a clump, seen from a point below it: the steep sides get room too. -1..1
const DEEP = 0.40; export const onPicture = (x, y, z, R) => { const a = x / R, b = max(y, -0.2 * R) / R + DEEP, c = z / R, l = hypot(a, b, c), k = 1.18 / (l + b); return [a * k, c * k]; };

// ---- Triangles ----
class Mesh {
  constructor(s) { this.s = s; this.uv = []; this.p = []; this.n = []; this.c = []; this.k = []; this.l = []; this.i = []; this.count = 0; }
  // open: free sky at this point 0..1; flex: how far the wind moves it; chance: per leaf
  // along, across: place on the blade of a large leaf, 0..1, for its outline and veins (across 0.5 is the midrib)
  v(p, n, c, open, kind, chance, flex, along = 0, across = 0) { this.p.push(p[0] + this.s.lean * max(p[1], 0), p[1], p[2], flex); this.n.push(n[0], n[1], n[2], open); this.c.push(c[0], c[1], c[2], chance); this.k.push(kind); this.l.push(along, across); this.uv.push(onPicture(p[0], p[1], p[2], this.s.R)); return this.count++; }
  t(...i) { this.i.push(...i); }
  geometry(extra) {
    const g = new THREE.BufferGeometry(), N = this.count, P = new Float32Array(this.p), n = new Int8Array(N * 4), c = new Uint8Array(N * 4), k = new Uint8Array(N * 4), q = new Float32Array(N * 2); for (let i = 0; i < N * 4; i++) { n[i] = clamp(this.n[i], -1, 1) * 127; c[i] = i % 4 < 3 ? sqrt(clamp(this.c[i])) * 255 : this.c[i] * 255; } for (let i = 0; i < N; i++) { k[i * 4] = this.k[i]; k[i * 4 + 1] = Math.round(this.l[i * 2] * 254); k[i * 4 + 2] = Math.round(this.l[i * 2 + 1] * 254); const [u, v] = extra?.[i] ?? this.uv[i]; q[i * 2] = u; q[i * 2 + 1] = v; }
    g.setAttribute('aP', new THREE.BufferAttribute(P, 4)); g.setAttribute('aN', new THREE.BufferAttribute(n, 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(c, 4, true)); g.setAttribute('aK', new THREE.BufferAttribute(k, 4)); g.setAttribute('aU', new THREE.BufferAttribute(q, 2)); g.setIndex(N > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1)); return g;
  }
}
// One leaf from p along d, its upper side towards u. fine: folded along the midrib (4 triangles), else a rhombus
function leaf(m, p, d, u, len, wid, col, open, kind, chance, flex, fine, arch = 0.3, dark = 0.72) {
  const s = norm(cross(d, u)), n = cross(s, d), mid = add(add(p, d, len * 0.48), n, -wid * 0.10), tip = add(add(p, d, len * (1 - arch * 0.10)), n, -len * arch), w = wid / 2, l = add(add(add(p, d, len * 0.45), s, -w), n, wid * 0.10), r = add(add(add(p, d, len * 0.45), s, w), n, wid * 0.10), a = col.map(v => v * dark), nl = norm(add(n, s, 0.35)), nr = norm(add(n, s, -0.35)), nt = norm(add(n, d, 0.4));
  const B = m.v(p, n, a, open * 0.55, kind, chance, flex), L = m.v(l, nl, col, open * 0.92, kind, chance, flex), R = m.v(r, nr, col, open * 0.92, kind, chance, flex), T = m.v(tip, nt, col.map(v => v * 1.12), open, kind, chance, flex); if (!fine) { m.t(B, R, T, B, T, L); return; }
  const M = m.v(mid, n, col.map(v => v * 1.22), open * 0.95, kind, chance, flex); m.t(B, R, M, B, M, L, M, R, T, M, T, L);
}
// A leaf of the finest step: oval, folded along the midrib, its rim rolled down (8 triangles)
function oval(m, p, d, u, len, wid, col, open, kind, chance, flex, arch = 0.3) {
  const s = norm(cross(d, u)), n = cross(s, d), at = (t, side, down) => add(add(add(p, d, len * t * (1 - arch * 0.10 * t)), s, side * wid / 2), n, -len * arch * t * t - down * wid), nl = norm(add(n, s, 0.42)), nr = norm(add(n, s, -0.42)), tip = norm(add(n, d, 0.45)), rim = col.map(v => v * 0.92), rib = col.map(v => v * 1.35), V = (q, k, c, o) => m.v(q, k, c, open * o, kind, chance, flex);
  const B = V(p, n, col.map(v => v * 0.7), 0.5), L1 = V(at(0.34, -0.92, 0.02), nl, rim, 0.85), R1 = V(at(0.34, 0.92, 0.02), nr, rim, 0.85), M1 = V(at(0.32, 0, 0.10), n, rib, 0.85), L2 = V(at(0.74, -0.80, 0.03), nl, rim, 0.97), R2 = V(at(0.74, 0.80, 0.03), nr, rim, 0.97), M2 = V(at(0.72, 0, 0.09), n, rib, 0.97), T = V(at(1, 0, 0.02), tip, col, 1); m.t(B, R1, M1, B, M1, L1, M1, R1, R2, M1, R2, M2, M1, M2, L2, M1, L2, L1, M2, R2, T, M2, T, L2);
}
// A broad leaf of the finest step: a slightly arched and folded strip (12 triangles). Its outline with teeth and its veins are drawn by the shader (blade() in shrubs.js), which cuts away what lies outside
const ROWS = [[0, 0.60], [0.33, 1.03], [0.72, 0.92], [1, 0.34]];
function blade(m, p, d, u, len, wid, col, open, kind, chance, flex, arch) {
  const s = norm(cross(d, u)), n = cross(s, d), old = []; ROWS.forEach(([t, w], i) => { const c = add(add(p, d, len * t * (1 - arch * 0.12 * t)), n, -len * arch * t * t), a = norm(add(n, d, arch * 1.6 * t)), row = [-1, 0, 1].map(k => m.v(add(add(c, s, k * w * wid / 2), n, abs(k) * wid * (0.12 - 0.10 * t * t)), norm(add(a, s, -k * 0.42)), col, open * mix(0.75, 1, t), kind, chance, flex, t, 0.5 + 0.5 * k * w / 1.05)); if (i) for (let k = 0; k < 2; k++) m.t(old[k], old[k + 1], row[k + 1], old[k], row[k + 1], row[k]); old.splice(0, 3, ...row); });
}
// The cheapest broad leaf: two triangles, everything else is up to blade() in the shader
function flat(m, p, d, u, len, wid, col, open, kind, chance, flex, arch = 0.1) {
  const s = norm(cross(d, u)), n = cross(s, d), w = wid * 0.52, tip = add(add(p, d, len), n, -len * arch), dim = col.map(v => v * 0.85); const A = m.v(add(p, s, -w), norm(add(n, s, 0.30)), dim, open * 0.7, kind, chance, flex, 0, 0), B = m.v(add(p, s, w), norm(add(n, s, -0.30)), dim, open * 0.7, kind, chance, flex, 0, 1), C = m.v(add(tip, s, w), norm(add(add(n, s, -0.30), d, 0.25)), col, open, kind, chance, flex, 1, 1), D = m.v(add(tip, s, -w), norm(add(add(n, s, 0.30), d, 0.25)), col, open, kind, chance, flex, 1, 0); m.t(A, B, C, A, C, D);
}
// Even but random places on the cushion, measured along its surface, so that steep sides get their share
function places(s, gap, seed) {
  const r = random(seed), out = [], cell = gap * 1.25, W = Math.ceil(s.R * 2.9 / cell), first = new Int32Array(W * W).fill(-1), next = [], at = v => clamp(floor((v + s.R * 1.45) / cell), 0, W - 1); let miss = 0; while (miss < 500) {
    const a = r() * 6.283, steep = r() < 0.45, q = (steep ? r.in(0.80, 1) : sqrt(r())) * s.rim(a), x = cos(a) * q, z = sin(a) * q, y = s.height(x, z), g = gap * (0.75 + 0.5 * r()), i = at(x), j = at(z); let ok = true; for (let b = max(j - 1, 0); ok && b <= min(j + 1, W - 1); b++) for (let c = max(i - 1, 0); ok && c <= min(i + 1, W - 1); c++) for (let o = first[b * W + c]; o >= 0; o = next[o]) { const p = out[o]; if ((p[0] - x) ** 2 + (p[1] - z) ** 2 + (p[2] - y) ** 2 < g * g) { ok = false; break; } }
    if (!ok) { miss++; continue; } miss = 0; next.push(first[j * W + i]); first[j * W + i] = out.length; out.push([x, z, y]); } return out;
}
// The cushion as rings of triangles. scale: share of its height; foot: how far the last ring reaches into the ground
function rings(m, s, n, sectors, scale, col, open, kind, foot = 0.12, dim = 0.35, narrow = 1) {
  const P = [], ring = [], top = m.v([0, s.height(0, 0) * scale, 0], s.normal(0, 0), col, open, kind, 0.5, 0), r = random(s.seed + 77);
  n.forEach((q, k) => { ring[k] = []; for (let j = 0; j < sectors; j++) { const a = (j + (k & 1) * 0.5 + (k < n.length - 1 ? r.in(-0.16, 0.16) : 0)) / sectors * 6.2831853, R = s.rim(a) * q, x = cos(a) * R, z = sin(a) * R, last = k === n.length - 1, y = last ? -foot : s.height(x, z) * scale; ring[k].push(m.v([x * narrow, y, z * narrow], last ? norm([cos(a), 0.55, sin(a)]) : s.normal(x, z), col.map(v => v * (last ? 0.8 : 1)), last ? open * dim : open * mix(1, dim, q ** 4) * mix(1, s.free(x, z), dim < 0.5 ? 1 : 0.8), kind, 0.5, 0)); } });
  for (let j = 0; j < sectors; j++) { const e = (j + 1) % sectors; m.t(top, ring[0][e], ring[0][j]); for (let k = 0; k + 1 < n.length; k++) { const a = ring[k][j], b = ring[k][e], o = k & 1; if (o) { const c = ring[k + 1][e], d = ring[k + 1][j]; m.t(a, c, d, a, b, c); } else { const c = ring[k + 1][j], d = ring[k + 1][e]; const p = ring[k + 1][(j + sectors - 1) % sectors]; m.t(a, b, c, a, c, p); } } }
  return P;
}
const spin = (d, i) => { const s = norm(cross(d, abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])), u = cross(s, d), a = i * GOLD; return [0, 1, 2].map(k => s[k] * cos(a) + u[k] * sin(a)); };

// ---- Shoots ----
const SHOOT = [
  // Alpenrose: a whorl of leathery leaves at the tip, rust brown below, older leaves under it
  (m, p, d, r, L, open, flex, big) => { const fine = L === 0, n = fine ? 9 : 6, tone = r.in(0.72, 1.28), warm = r(), old = r() < 0.025; for (let i = 0; i < n; i++) { const t = i / (n - 1), k = spin(d, i + r() * 0.4), up = mix(0.30, 1.30, t) + r.gauss(0.10), e = norm(add(d.map(v => v * cos(up)), k, sin(up))), c = old ? [0.095, 0.070, 0.030] : [mix(0.078, 0.032, t) * (0.9 + 0.35 * warm), mix(0.112, 0.054, t), mix(0.026, 0.017, t)].map(v => v * tone), q = add(p, d, -0.024 * t * (big > 1.3 ? 1.5 : 1)), u = norm(add(d, k, -0.3)), len = r.in(0.030, 0.044) * big * mix(0.85, 1.1, t), wid = r.in(0.0110, 0.0145) * big, o = open * mix(1, 0.72, t), f = r(); fine ? oval(m, q, e, u, len, wid, c, o, 1, f, flex, r.in(0.10, 0.40)) : leaf(m, q, e, u, len, wid * 1.15, c, o, 1, f, flex, false, r.in(0.12, 0.42)); } },
  // Dwarf juniper: a pointed shoot set with stiff needles, blue-green with a pale band
  (m, p, d, r, L, open, flex, big) => { const fine = L === 0, len = r.in(0.075, 0.125) * (fine ? 1 : 1.15), o = add(p, d, -len * 0.55), blue = r(), tone = r.in(0.75, 1.25); const c = [mix(0.050, 0.062, blue) * tone, mix(0.082, 0.092, blue) * tone, mix(0.036, 0.062, blue) * tone];
    if (fine) { const W = 13; for (let i = 0; i < W * 3; i++) { const t = i / (W * 3 - 1), k = spin(d, i + r() * 0.3), e = norm(add(d.map(v => v * mix(0.55, 1.0, t)), k, 0.85)), q = add(o, d, len * t), l = r.in(0.015, 0.022) * mix(1, 0.75, t), s = norm(cross(e, k)), w = 0.0027, n = norm(add(k, d, 0.3)), pale = r() < 0.3 ? 1.9 : 1, a = c.map((v, j) => v * pale * (j === 2 ? 1.1 : 1)), f = r(), A = m.v(add(q, s, -w), n, a.map(v => v * 0.6), open * mix(0.45, 0.85, t), 1, f, flex), B = m.v(add(q, s, w), n, a.map(v => v * 0.6), open * mix(0.45, 0.85, t), 1, f, flex), C = m.v(add(q, e, l), norm(add(k, d, 0.8)), a, open * mix(0.8, 1, t), 1, f, flex); m.t(A, B, C); } }
    else for (let i = 0; i < 7; i++) { const k = spin(d, i + r()), e = norm(add(d, k, mix(0.85, 0.25, i / 6))); leaf(m, add(o, d, len * 0.10 * i), e, norm(add(k, d, 0.2)), 0.062, 0.018, c.map(v => v * r.in(0.8, 1.5)), open * mix(0.6, 1, i / 6), 1, r(), flex, false, 0.05); } },
  // Bilberry: thin green stems, small oval leaves in two rows
  (m, p, d, r, L, open, flex, big) => { const fine = L === 0, n = fine ? 8 : 5, len = r.in(0.06, 0.10), tone = r.in(0.75, 1.25), c = [0.074, 0.135, 0.030].map(v => v * tone), lean = norm(add(d, [r.gauss(0.35), 0, r.gauss(0.35)])), s = spin(lean, r() * 9), o = add(p, lean, -len * 0.8); for (let i = 0; i < n; i++) { const t = i / (n - 1), side = i & 1 ? 1 : -1, e = norm(add(add(s.map(v => v * side), lean, 0.55), [0, 0.15, 0])), q = add(o, lean, len * t); flat(m, q, e, norm(add([r.gauss(0.2), 1, r.gauss(0.2)], lean, 0.3)), r.in(0.018, 0.027) * (fine ? 1.05 : 1.7), r.in(0.012, 0.016) * (fine ? 1.05 : 1.7), c.map(v => v * mix(0.75, 1.15, t) * r.in(0.88, 1.12)), open * mix(0.55, 1, t), 2, r(), flex, r.in(0, 0.2)); }
    if (fine) { const w = 0.0014, a = m.v(add(o, s, -w), s, [0.06, 0.07, 0.02], open * 0.4, 0, 0, flex), b = m.v(add(o, s, w), s, [0.06, 0.07, 0.02], open * 0.4, 0, 0, flex), t = m.v(add(o, lean, len), s, [0.08, 0.12, 0.03], open, 0, 0, flex); m.t(a, b, t); } },
  // Green alder: a long shoot with broad leaves on alternate sides, their upper sides to the light
  (m, p, d, r, L, open, flex, big) => { const fine = L === 0, n = fine ? 7 + (r() * 3 | 0) : 5, len = r.in(0.18, 0.38), tone = r.in(0.72, 1.30), warm = r(), s = spin(d, r() * 9), o = add(p, d, -len * 0.55), bow = r.gauss(0.10) * len, sag = r.in(-0.02, 0.10) * len, on = t => { const q = add(add(o, d, len * t), s, bow * 4 * t * (1 - t)); q[1] -= sag * t * t; return q; };
    for (let i = 0; i < n; i++) { const t = (i + 0.4 + r.in(-0.2, 0.2)) / n, side = i & 1 ? 1 : -1, e = norm(add(add(s.map(v => v * side), d, mix(0.35, 1.1, t)), [r.gauss(0.12), r.in(-0.45, 0.25), r.gauss(0.12)])), u = norm(add([r.gauss(0.32), 1, r.gauss(0.32)], d, 0.35)), q = add(on(t), e, fine ? 0.010 : 0), l = r.in(0.045, 0.082) * mix(1.1, 0.62, t * t * t) * (fine ? 1.08 : big), c = [mix(0.050, 0.070, warm), mix(0.096, 0.112, warm), 0.026].map(v => v * tone * mix(0.85, 1.25, t)); if (fine) { blade(m, q, e, u, l, l * r.in(0.68, 0.82), c, open * mix(0.6, 1, t), 2, r(), flex, r.in(-0.10, 0.42)); if (i & 1 || L === 0) ribbon(m, on(t), add(q, e, 0.004), 0.0010, 0.0008, open * 0.7, flex); } else flat(m, q, e, u, l, l * 0.80, c, open * mix(0.65, 1, t), 2, r(), flex, r.in(0, 0.2)); }
    if (fine) for (let i = 0; i < 3; i++) ribbon(m, on(i / 3), on((i + 1) / 3), mix(0.0028, 0.0014, i / 3), mix(0.0028, 0.0014, (i + 1) / 3), open * 0.7, flex); else ribbon(m, o, on(1), 0.0030, 0.0016, open * 0.7, flex); }];
// A thin twig of two crossed triangles' worth: one ribbon that tapers
const WOOD = [0.092, 0.082, 0.070];
function ribbon(m, a, b, w0, w1, open, flex) { const d = norm(add(b, a, -1)), s = spin(d, 1 + (a[0] * 37 + a[2] * 53)), n = cross(s, d), A = m.v(add(a, s, -w0), norm(add(n, s, -0.6)), WOOD, open * 0.7, 0, 0, flex * 0.6), B = m.v(add(a, s, w0), norm(add(n, s, 0.6)), WOOD, open * 0.7, 0, 0, flex * 0.6), C = m.v(add(b, s, w1), norm(add(n, s, 0.6)), WOOD, open, 0, 0, flex), D = m.v(add(b, s, -w1), norm(add(n, s, -0.6)), WOOD, open, 0, 0, flex); m.t(A, B, C, A, C, D); }
// A twig that leaves a stem sideways and bends up to its shoot: a tapering band of several pieces, lit as if it were round
function twig(m, a, b, w0, w1, open, flex, parts, r) {
  const v = add(b, a, -1), len = hypot(v[0], v[1], v[2]), c = [a[0] + v[0] * 0.62 + r.gauss(0.06) * len, a[1] + v[1] * 0.38 + r.gauss(0.05) * len, a[2] + v[2] * 0.62 + r.gauss(0.06) * len], s = spin(norm(v), r() * 9); let old = null; for (let i = 0; i <= parts; i++) {
    const t = i / parts, q = [0, 1, 2].map(k => a[k] * (1 - t) ** 2 + 2 * c[k] * t * (1 - t) + b[k] * t * t), d = norm([0, 1, 2].map(k => (c[k] - a[k]) * (1 - t) + (b[k] - c[k]) * t)), u = norm(add(s, d, -(s[0] * d[0] + s[1] * d[1] + s[2] * d[2]))), n = cross(u, d), w = mix(w0, w1, sqrt(t)), tone = r.in(0.75, 1.15), o = open * mix(0.6, 1, t), C = WOOD.map(e => e * tone), L = m.v(add(q, u, -w), norm(add(n, u, -0.9)), C, o, 0, 0, flex * mix(0.5, 1, t)), R = m.v(add(q, u, w), norm(add(n, u, 0.9)), C, o, 0, 0, flex * mix(0.5, 1, t)); if (old) m.t(old[0], old[1], R, old[0], R, L); old = [L, R]; }
}
// The place at t on a stem: a bent line that winds a little. S: its three points, then phases and width of the winding
const onStem = (S, t) => { const k = 4 * t * (1 - t) * (S[4] || 0); return [0, 1, 2].map(i => S[0][i] * (1 - t) ** 2 + 2 * S[1][i] * t * (1 - t) + S[2][i] * t * t + (i === 1 || !k ? 0 : k * (sin(t * 9 + S[3][i]) + 0.45 * sin(t * 23 + S[3][i] * 2.7)))); };
// A stem along such a line, sides: corners of its cross section. The place along it goes to the shader for the bark
function stem(m, S, r0, r1, sides, parts, tone) { let old = null; for (let i = 0; i <= parts; i++) { const t = i / parts, q = onStem(S, t), d = norm(add(onStem(S, t + 0.02), onStem(S, t - 0.02), -1)), R = mix(r0, r1, t ** 0.8) * (1 + 0.5 * exp(-t * 14)), ring = [], u = norm(cross(d, [0.2, 0.1, 1])), v = cross(d, u); for (let j = 0; j < sides; j++) { const a = j / sides * 6.2831853, g = [0, 1, 2].map(k => u[k] * cos(a) + v[k] * sin(a)); ring.push(m.v(add(q, g, R * (1 + 0.10 * sin(a * 2 + t * 5))), g, WOOD.map(v => v * tone), mix(0.35, 0.7, t), 0, 0, 0.1 + 0.5 * t, 0.02 + 0.97 * t)); } if (old) for (let j = 0; j < sides; j++) { const k = (j + 1) % sides; m.t(old[j], old[k], ring[k], old[j], ring[k], ring[j]); } old = ring; } }
// Umbel of pink bells on an alpenrose shoot. whole: an umbel opens and fades as one; bell by bell it left red dots
function umbel(m, p, d, r, L, open, flex) {
  const n = L === 0 ? 9 : 4, big = L === 0 ? 1 : 1.75, whole = r(); for (let i = 0; i < n; i++) { const k = spin(d, i), up = sqrt((i + 0.4) / n) * 1.35, e = norm(add(d.map(v => v * cos(up)), k, sin(up))), q = add(add(p, d, 0.014), e, 0.012), len = r.in(0.013, 0.017) * big, wide = 0.0080 * big, tone = r.in(0.75, 1.25), f = whole * 0.9 + r() * 0.1, c = [0.46 * tone, 0.110 * tone, 0.205 * tone], S = L === 0 ? 5 : 3, R = [], A = m.v(q, e, c.map(v => v * 0.6), open * 0.6, 3, f, flex);
    if (L === 0) { const C = [], x = m.v(add(q, e, len * 0.35), e, c.map(v => v * 0.35), open * 0.35, 3, f, flex); for (let j = 0; j < S; j++) { const g = spin(e, j / S * 6.283 / GOLD), h = spin(e, (j + 0.5) / S * 6.283 / GOLD); C.push(m.v(add(add(q, e, len * 0.62), g, wide * 0.62), norm(add(g, e, 0.1)), c, open * 0.85, 3, f, flex)); R.push(m.v(add(add(q, e, len * 0.95), h, wide * 1.15), norm(add(e, h, 0.6)), c.map(v => v * 1.15), open, 3, f, flex)); } for (let j = 0; j < S; j++) { const o = (j + 1) % S; m.t(A, C[j], C[o], C[j], R[j], C[o], x, C[j], R[j], x, R[j], C[o]); } }
    else { for (let j = 0; j < S; j++) { const g = spin(e, j / S * 6.283 / GOLD); R.push(m.v(add(add(q, e, len), g, wide), norm(add(g, e, 0.5)), c, open, 3, f, flex)); } for (let j = 0; j < S; j++) m.t(A, R[j], R[(j + 1) % S]); } }
}

// A clump at steps 0 or 1. The flowers come last, so that they can be left out of the draw
function grown(s, L) {
  const m = new Mesh(s), r = random(s.seed * 7 + L), gap = GAP[s.type][L], at = places(s, gap, s.seed * 3 + L), later = []; const alder = s.type === 3; const uv = []; cards(m, s, uv, alder ? { gap: 0.36, scale: 0.76, kind: 5, seed: s.seed + 21 } : { gap: 0.20, scale: [0.70, 0.62, 0.66][s.type], kind: 4, seed: s.seed + 21 });
  for (const [x, z] of places(s, gap * (L ? 1.25 : 1.15), s.seed * 3 + 50 + L)) { const y = s.height(x, z), n = s.normal(x, z), d = norm([n[0] * 0.8 + r.gauss(0.35), 0.7, n[2] * 0.8 + r.gauss(0.35)]); SHOOT[s.type](m, [x, max(y - r.in(0.035, 0.09) * s.grain, 0.02), z], d, r, s.type % 3 ? L : 1, 0.5 * s.free(x, z), 0.3, L ? 1.6 : 1.35); }          // older leaves below the shoots
  const stems = [], from = p => { let q = stems[0], l = 1e9; for (const S of stems) { const T = S[2], e = hypot(T[0] - p[0], (T[1] - p[1]) * 0.5, T[2] - p[2]); if (e < l) { l = e; q = S; } } const t = clamp(1 - l * 0.55 - r.in(0.05, 0.25), 0.25, 0.92); return onStem(q, t); };          // a twig leaves the nearest stem some way below its top
  if (alder) { const tops = places(s, 0.42 * s.R, s.seed + 5).filter(([x, z]) => hypot(x, z) < 0.86 * s.R); for (const [x, z, y] of tops) { const a = [r.in(-0.60, 0.30) * s.R, -0.15, z * 0.45 + r.gauss(0.16)], b = [a[0] * 0.5 + x * 0.35 + 0.1 * s.R, y * 0.30, z * 0.6]; const S = [a, b, [x, y * 0.93, z], [r() * 6.28, 0, r() * 6.28], r.in(0.015, 0.045)]; stems.push(S); stem(m, S, r.in(0.018, 0.034), 0.006, L ? 4 : 8, L ? 5 : 16, r.in(0.8, 1.25)); } }
  for (const [x, z] of at) {
    const y = s.height(x, z), n = s.normal(x, z), q = hypot(x, z) / s.rim(atan2(z, x)), layer = r(), sink = (layer < 0.30 ? r.in(0.03, 0.09) : layer > 0.8 ? r.in(-0.075, -0.02) : r.in(-0.03, 0.03)) * (alder ? 2.8 : 1), a = atan2(z, x), out = s.type === 1 ? 0.75 : 0.18 + 0.5 * q ** 3, d = norm([n[0] * 0.6 + cos(a) * out + r.gauss(0.22), (s.type === 1 ? 0.42 : 0.72) + n[1] * 0.3, n[2] * 0.6 + sin(a) * out + r.gauss(0.22)]);
    const p = [x, max(y - sink, 0.02) + (s.type === 1 ? r.in(-0.02, 0.05) : 0), z], hollow = s.free(x, z), open = clamp((layer < 0.30 ? 0.55 : 1) * hollow * mix(1, 0.72, q ** 4)); SHOOT[s.type](m, p, d, r, L, open, clamp(y / s.H) * 0.6 + 0.2, L ? 1.6 : 1.08); if (alder) twig(m, from(p), p, 0.0052, 0.0022, open * 0.6, 0.4, L ? 2 : 5, r); if (s.type === 0 && layer > 0.5 && r() < 0.36) later.push([p, d, open]);
  }
  // Loose shoots reach out over the rim into the grass
  for (let i = 0, n = alder ? 0 : Math.round(s.R * (L ? 12 : 26)); i < n; i++) { const a = r() * 6.283, R = s.rim(a) * r.in(0.94, 1.08), d = norm([cos(a) * 0.9, r.in(0.35, 1.1), sin(a) * 0.9]); SHOOT[s.type](m, [cos(a) * R, r.in(0.03, 0.13), sin(a) * R], d, r, L, 0.62, 0.4, L ? 1.45 : 1.08); }
  const plain = m.i.length; for (const [p, d, open] of later) umbel(m, p, d, r, L, open, 0.6); const g = m.geometry(uv); g.userData = { plain, all: m.i.length }; return g;
}
// ---- From further away: cards with pictures of leafy twigs over a dim core ----
const HALF = [0.17, 0.17, 0.15, 0.36], FIELD = [[0, 3], [1], [2], [0, 1, 2, 3]];          // by type: m, half the width of such a picture; the fields of the atlas it may use
// Twigs that spread from the middle of a disc, their leaves facing up (y): seen from above they fill the picture. The flowers come last
function spray(type, seed) {
  const half = HALF[type], s = { R: half, lean: 0, type }, m = new Mesh(s), r = random(seed), uv = [], later = [], n = type === 3 ? 21 : Math.round((half / GAP[type][0]) ** 2 * [3.3, 6.5, 3.6][type]); for (let i = 0; i < n; i++) {
    const a = i * GOLD + r.gauss(0.2), e = sqrt((i + 0.5) / n), q = e * 0.88 * half; if (type < 3) { const out = 0.15 + 0.85 * e * e, p = [cos(a) * q, r.in(-0.02, 0.02), sin(a) * q], d = norm([cos(a) * out + r.gauss(0.25), 0.8, sin(a) * out + r.gauss(0.25)]); if (type === 1 && i % 2) SHOOT[1](m, add(p, d, -0.02), d, r, 1, 0.7, 0, 1); SHOOT[type](m, p, d, r, 0, 1, 0, 1.08); if (type === 0 && r() < 0.30) later.push([p, d]); continue; }
    const p = [cos(a) * q, r.in(-0.07, 0.07), sin(a) * q], d = norm([cos(a + r.gauss(0.5)), r.in(0.0, 0.5), sin(a + r.gauss(0.5))]); SHOOT[3](m, p, d, r, 0, 1, 0, 1); ribbon(m, [r.gauss(0.03), -0.10, r.gauss(0.03)], add(p, d, -0.12), 0.0045, 0.0028, 0.8, 0); if (i % 5 === 0) stem(m, [[-cos(a) * 0.1, -0.12, -sin(a) * 0.1], [0, -0.10, 0], add(p, d, -0.05)], 0.010, 0.005, 5, 4, 1); }
  const plain = m.i.length; for (const [p, d] of later) umbel(m, p, d, r, 0, 1, 0); for (let i = 0; i < m.count; i++) uv[i] = [m.p[i * 4] / half, m.p[i * 4 + 2] / half]; const g = m.geometry(uv); g.userData = { plain, all: m.i.length }; return { geometry: g, type, half };
}
// What the four fields of the atlas show
export const pictures = list => (list[0].type === 3 ? [3, 3, 3, 3] : [0, 1, 2, 0]).map((type, k) => spray(type, 371 + 97 * k));
// Place in the atlas (4 x 2 fields; the second row shows the same with flowers, or for alder without leaves), -1..1
const field = (k, u, v) => [((k + 0.5) / 4 + u * 0.115) * 2 - 1, (0.25 + v * 0.23) * 2 - 1];
// Cards on the surface of a plant, bent a little, at all angles. gap: m between them; size: of a card against its picture; scale: share of the size of the plant
function cards(m, s, uv, { gap, size = 1, scale, kind, seed }) {
  const r = random(seed), half = HALF[s.type] * size, of = FIELD[s.type]; for (const [X, Z] of places(s, gap, seed)) {
    const x = X * mix(1, scale, 0.8), z = Z * mix(1, scale, 0.8), y = s.height(X, Z) * scale + r.in(-0.10, 0.14) * half * 2, n = s.normal(X, Z), up = norm([n[0] + r.gauss(0.30), n[1] + 0.25, n[2] + r.gauss(0.30)]), a = r() * 6.283, e = norm(cross(up, [cos(a), 0.01, sin(a)])), f = cross(up, e), h = half * r.in(0.85, 1.15), k = of[floor(r() * of.length)], flip = r() < 0.5 ? -1 : 1, tone = 0.7 * r.in(0.80, 1.24), chance = r(), high = clamp(y / s.H), o = m.count, open = s.free(X, Z) * mix(0.62, 1, high);
    uv[o] = field(k, 0, 0); m.v([x, max(y, 0.14 * half), z], up, [tone, tone, tone], open, kind, chance, 0.3); for (let j = 0; j < 4; j++) { const u = j === 0 || j === 3 ? -1 : 1, v = j < 2 ? -1 : 1, w = add(e.map(q => q * u), f, v); uv[m.count] = field(k, u * flip, v); m.v(add(add([x, y, z], w, h), up, -0.26 * h), norm(add(up, w, 0.38)), [tone, tone, tone], open * 0.92, kind, chance, 0.35); } for (let j = 0; j < 4; j++) m.t(o, o + 1 + (j + 1) % 4, o + 1 + j);
  }
}
function leafy(s, L) {
  const m = new Mesh(s), uv = [], alder = s.type === 3; rings(m, s, [[0.30, 0.58, 0.82, 1.0], [0.42, 0.80, 1.0], [0.52, 0.88, 1.0], [0.62, 1.0]][L - 2], [12, 9, 6, 6][L - 2], [0.80, 0.90, 1.12, 1.12][L - 2], [1, 1, 1], 1, L > 3 || !alder ? 1 : 5, alder ? 0.45 : 0.20, 0.7, [0.86, 0.94, 1.10, 1.10][L - 2]);          // step 4 has no cards on it and is as much larger; 5 is the same with one ring less, for the bands beyond 1 km and for its shadow
  for (let i = 0; i < m.count; i++) { const [u, v] = m.uv[i], k = FIELD[s.type][s.seed % FIELD[s.type].length], j = i - 1, n = L < 3 ? 12 : 9, o = (j % n + (j / n & 1) * 2) % 3; uv[i] = L < 4 ? alder && i ? field(k, (o - 1) * 0.74, o === 1 ? 0.74 : -0.70) : alder ? field(k, 0, 0) : field(k, u * 0.45, v * 0.45) : i ? field(k, j % 2 ? 0.74 : -0.74, (j / 6 | 0) % 2 ? 0.74 : -0.74) : field(k, 0, 0.4);          // alder: every triangle one part of the picture, its corners always the same three points; stretched over the whole bush its gaps became black holes and single leaves half a metre long. Step 4: once across per triangle, to and fro
    m.c[i * 4] = alder ? [0.36, 0.48, 0.66, 0.66][L - 2] : 0.58; }
  if (L < 4) cards(m, s, uv, alder ? L === 2 ? { gap: 0.33, scale: 1, kind: 6, seed: s.seed + 9 } : { gap: 0.72, size: 2, scale: 1, kind: 6, seed: s.seed + 9 } : { gap: 0.165, scale: 1, kind: 6, seed: s.seed + 9 }); const g = m.geometry(uv); g.userData = { plain: m.i.length, all: m.i.length }; return g;
}
// Mean colour of the leaves that the sky sees, linear: the colour of a clump in the aerial picture replaces it
function mean(g) { const c = g.attributes.aC, n = g.attributes.aN, k = g.attributes.aK, s = [0, 0, 0]; let w = 0; for (let i = 0; i < c.count; i++) { if (k.getX(i) !== 1 && k.getX(i) !== 2) continue; const o = max(n.getW(i), 0) ** 2; w += o; s[0] += o * c.getX(i) ** 2; s[1] += o * c.getY(i) ** 2; s[2] += o * c.getZ(i) ** 2; } return s.map(v => v / w); }
// A shape of a list with its steps of detail. few: without the finest one, which phones never show (`to` in shrubs.js begins with 0): 58 MB
export function grow(c, few) { const s = cushion(c), one = few && grown(s, 1), steps = [one || grown(s, 0), one || grown(s, 1), ...(c.type === 3 ? [2, 3, 4, 5] : [2]).map(L => leafy(s, L))]; return { ...c, steps, mean: few ? c.mean : mean(steps[0]) }; }
