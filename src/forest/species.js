// What a species looks like: its meshes at three detail steps, and a few numbers for the light inside its crown.
import * as THREE from 'three';
import { thinWood, thinLeaves, resize } from './thin.js';
import { SpeciesSet } from '../../assets/forest/species/species.js';

// cone: 1 = the crown is a cone, 0 = an ellipsoid; ext: how fast light fades inside the crown (1/m); twigs: linear albedo of the bare crown in winter; kind: 1 larch, 2 broadleaf; through: light through needles or leaves; moss: how much of it grows on the foot; wild: how ragged the crowns are and how far trees lean; dead: share of trees with a dead top; disc: radius that stands for the crown as a share of its longest branch, for crowns so loose that their twigs do not cover it
export const LOOK = [
  { id: 'spruce', cone: 1, ext: 0.75, kind: 0, through: 0.22, wild: 0.55, dead: 0.03 },
  { id: 'larch', cone: 0.85, ext: 0.38, twigs: [0.172, 0.146, 0.116], kind: 1, through: 0.50, moss: 0.7, wild: 0.95, dead: 0.08, disc: 0.72 },
  { id: 'fir', cone: 0.75, ext: 0.85, kind: 0, through: 0.20, wild: 0.45, dead: 0.04 },
  { id: 'broadleaf', cone: 0, ext: 0.34, twigs: [0.190, 0.155, 0.135], kind: 2, through: 1.0, moss: 0.8, wild: 0.30, dead: 0 },
  { id: 'alder', cone: 0, ext: 0.80, twigs: [0.150, 0.140, 0.120], kind: 2, through: 0.9 },
  { id: 'shrub', cone: 0, ext: 1.60, twigs: [0.110, 0.090, 0.075], kind: 0, through: 1.0 },
  { id: 'snag', cone: 1, ext: 0.10, twigs: [0.260, 0.240, 0.215], kind: 0, through: 0, moss: 0.4 }];

// The delivered species, in the order of trees.bin. fallback(i) stands in for what does not exist yet.
export async function loadSpecies(renderer, base, half, fallback) {
  const set = await new SpeciesSet(base, renderer).load(), out = [];
  await Promise.all(LOOK.map(async (_, i) => {
    if (i === 4 || i === 5) { out[i] = null; return; }                                    // green alder and dwarf shrubs are drawn by shrubs.js; no tree uses these two, so they are not loaded
    const s = set.info.species.find(s => s.index === i); if (!s) { out[i] = fallback?.(i) || null; return; }
    const [map, nor] = await Promise.all([set.texture(s.foliage.map, 'color', false, half), set.texture(s.foliage.normal, 'data', false, half)]);
    out[i] = { info: s, name: s.name, shift: s.foliage.winterShift, variants: await Promise.all(s.variants.slice(0, 4).map(async v => {
      const b = v.bark || s.bark, [bark, barkN, fine, rough, coarse] = await Promise.all([set.texture(b.map, 'color', true, half), set.texture(b.normal, 'data', true, half), set.mesh(v, 'L0'), set.mesh(v, 'L1'), set.mesh(v, 'L2')]);
      const k = v.unit / v.height; if (Math.abs(k - 1) > 0.01) for (const m of [fine, rough, coarse]) if (!m.resized) { m.resized = true; for (const p of ['wood', 'foliage']) if (m[p]) m[p] = resize(m[p], k); }
      const step = (wood, foliage) => ({ parts: [wood && { geometry: wood, map: bark, normal: barkN, wood: true, gain: 0 }, foliage && { geometry: foliage, map, normal: nor, wood: false, gain: s.foliage.mipGain ?? 1.25 }].filter(Boolean) });
      return measure({ lods: [step(fine.wood, fine.foliage), step(i === 6 ? rough.wood : fine.wood && thinWood(fine.wood, 1000), i === 3 ? thinLeaves(fine.foliage, 0.45, 1.42) : rough.foliage), step(i === 3 ? thinWood(fine.wood, 420) : rough.wood || fine.wood && thinWood(fine.wood, 250), i === 3 ? thinLeaves(fine.foliage, 0.16, 2.2) : coarse.foliage)], height: v.height, radius: v.crownRadius, base: v.crownBase, unit: v.unit, disc: LOOK[i].disc ? LOOK[i].disc * v.radius / v.unit : 0 }); })) }; }));
  const any = out.findIndex(Boolean); return out.map((s, i) => s || out[[0, 0, 0, 4, 3, 4, 1][i]] || out[any]);                            // a missing species borrows the closest one
}

const lin = q => { q /= 255; return q <= 0.04045 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4; };
function meanOf(part) {                                                                                                  // brightness and warmth of what the triangles show of their texture
  const { geometry: g, map, wood } = part, uv = g.attributes.uv, ix = g.index, c = document.createElement('canvas'), n = c.width = c.height = 256, x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(map.image, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, s = [0, 0, 0]; let w = 0;
  const tri = ix.count / 3, step = Math.max(1, Math.floor(tri / 8000)), fr = v => v - Math.floor(v); for (let t = 0; t < tri; t += step) { const a = ix.getX(t * 3), b = ix.getX(t * 3 + 1), e = ix.getX(t * 3 + 2); for (const [f, h] of [[.33, .33], [.6, .2], [.2, .6], [.2, .2], [.1, .45], [.45, .1]]) { const u = uv.getX(a) + (uv.getX(b) - uv.getX(a)) * f + (uv.getX(e) - uv.getX(a)) * h, v = uv.getY(a) + (uv.getY(b) - uv.getY(a)) * f + (uv.getY(e) - uv.getY(a)) * h, X = Math.min(n - 1, fr(u) * n | 0), Y = Math.min(n - 1, fr(v) * n | 0), o = ((map.flipY ? n - 1 - Y : Y) * n + X) * 4; if (!wood && d[o + 3] < 128) continue; for (let q = 0; q < 3; q++) s[q] += lin(d[o + q]); w++; } }
  return s.map(q => q / Math.max(w, 1));
}
// Radius that stands for the crown seen from above. The radius in trees.bin is that of a disc as large as the crown's area from above, so what counts here is the area that the twigs really cover.
// Points on the twigs are thrown onto a grid; FULL: share of its outline that a crown covers when it is measured with laser points half a metre apart
const FULL = 0.9;
function crownRadius(part) {
  const { geometry: g, map } = part, p = g.attributes.position, uv = g.attributes.uv, ix = g.index, n = 512, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(map.image, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data, N = 128, grid = new Uint8Array(N * N), tri = ix.count / 3, at = new Float64Array(tri), frac = v => v - Math.floor(v); let R = 0, sum = 0, s = 1;
  const rnd = () => (s = Math.imul(s, 1664525) + 1013904223 | 0, (s >>> 0) / 4294967296); for (let i = 0; i < p.count; i++) R = Math.max(R, Math.hypot(p.getX(i), p.getZ(i)));
  for (let t = 0; t < tri; t++) { const a = ix.getX(t * 3), b = ix.getX(t * 3 + 1), e = ix.getX(t * 3 + 2); sum += Math.abs((p.getX(b) - p.getX(a)) * (p.getZ(e) - p.getZ(a)) - (p.getZ(b) - p.getZ(a)) * (p.getX(e) - p.getX(a))); at[t] = sum; }
  for (let t = 0, q = 0, m = 160000; q < m; q++) { const w = (q + rnd()) / m * sum; while (t < tri - 1 && at[t] < w) t++; const a = ix.getX(t * 3), b = ix.getX(t * 3 + 1), e = ix.getX(t * 3 + 2); let f = rnd(), h = rnd(); if (f + h > 1) { f = 1 - f; h = 1 - h; } const mix = (A, k) => A[k](a) + (A[k](b) - A[k](a)) * f + (A[k](e) - A[k](a)) * h, v = frac(mix(uv, 'getY')), Y = Math.min(n - 1, (map.flipY ? 1 - v : v) * n | 0), X = Math.min(n - 1, frac(mix(uv, 'getX')) * n | 0); if (d[(Y * n + X) * 4 + 3] < 107) continue; grid[Math.min(N - 1, (mix(p, 'getZ') / R + 1) / 2 * N | 0) * N + Math.min(N - 1, (mix(p, 'getX') / R + 1) / 2 * N | 0)] = 1; }
  let k = 0; for (const v of grid) k += v; return Math.sqrt(k / (N * N) * 4 * R * R / Math.PI / FULL);
}
// Box of the 1 m tree, how much its outline narrows seen from each elevation, and the mean colour of its textures, which the tree's own colour from the data replaces
export function measure(v) {
  const P = v.lods[0].parts, lum = c => Math.max(c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1, 0.004); const leaf = P.find(p => !p.wood); let r = 0, lo = 0, hi = 1; const pts = []; 
  for (const { geometry: g } of P) { const p = g.attributes.position; for (let i = 0; i < p.count; i += 2) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); r = Math.max(r, Math.hypot(x, z)); lo = Math.min(lo, y); hi = Math.max(hi, y); pts.push(x, y - 0.5, z); } }
  v.box = new THREE.Vector4(r * 1.02, Math.max(hi - 0.5, 0.5 - lo) * 1.02, Math.hypot(r, 0.5) * 1.02, leaf ? v.disc || crownRadius(leaf) : v.radius / v.height); v.points = pts;
  const f = P.find(p => !p.wood), w = P.find(p => p.wood), lf = f ? meanOf(f) : [.05, .05, .05], wd = w ? meanOf(w) : lf; v.bark = w ? wd : [0.13, 0.11, 0.09]; v.mean = new THREE.Vector4(lum(lf), (lf[0] - lf[2]) / Math.max(lf[0] + lf[1] + lf[2], 1e-4), lum(wd), 0); return v;
}
// Taper of the outline: 0 = a full box, k > 0: narrower by k at the top, k < 0: at the bottom
export function taper(v, el) {
  const { x: r, y: h } = v.box, P = v.points, ce = Math.cos(el), se = Math.sin(el), H = h * ce + r * Math.abs(se); let top = 1, bottom = 1;
  for (let a = 0; a < 16; a++) { const c = Math.cos(a * Math.PI / 8), s = Math.sin(a * Math.PI / 8); for (let i = 0; i < P.length; i += 3) { const x = Math.abs(P[i] * s - P[i + 2] * c) / r, y = (P[i + 1] * ce - (P[i] * c + P[i + 2] * s) * se) / H, room = 2 * (1 - x); if (top > 0) top = Math.min(top, room / Math.max(1 + y, 1e-3)); if (bottom > 0) bottom = Math.min(bottom, room / Math.max(1 - y, 1e-3)); } }
  return top > bottom ? Math.max(0, top - 0.02) * 0.98 : -Math.max(0, bottom - 0.02) * 0.98;
}
