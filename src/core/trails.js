// The footpaths as lines (assets/places/trails.bin, made by tools/pipeline/trails_build.py): how far a point is from the nearest one, and what that one is like.
// Used by the worker of the ground cover (turf, herbs, stones, map of the ground) and by the forest (shrubs, young trees, branches, fallen wood). No three.js here: it runs in workers too.
const CELL = 8, W = 640, H = 768, X0 = -2560, Z0 = -3072, REACH = 3.2;            // m per cell of the search grid; cells of the core; a line is known to all cells within REACH of it
export const WORDS = 9;                                                          // per point: x, z, half width (m), trodden, seen, stony, wooded (0..1), steepness along it, flags
export const ROAD = 0, TRACK = 1, PATH = 2, TRACE = 3, MARKED = 4;

import { fetched } from './early.js'; const asked = {}; export const trailData = assets => asked[assets] ??= loadTrails(fetched(assets + 'places/trails.bin')).catch(e => { console.warn('The footpaths did not load', e); return null; });      // one request for all
async function loadTrails(r) {                                            // r: the answer of a request for trails.bin, or a promise of it
  const q = await r; if (!q?.ok) return null; const b = new Uint8Array(await q.arrayBuffer()); return b[0] === 0x1f ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b.buffer;
}
export class Trails {
  constructor(buffer) {
    const v = new DataView(buffer), n = this.count = v.getUint32(4, true), m = v.getUint32(8, true), P = this.p = new Float32Array(n * WORDS), M = this.marks = [];
    for (let i = 0, o = 12, k = 0; i < n; i++, o += 16, k += WORDS) { P[k] = v.getFloat32(o, true); P[k + 1] = v.getFloat32(o + 4, true); P[k + 2] = v.getUint8(o + 8) / 100; P[k + 3] = v.getUint8(o + 9) / 255; P[k + 4] = v.getUint8(o + 10) / 255; P[k + 8] = v.getUint8(o + 11); P[k + 5] = v.getUint8(o + 12) / 255; P[k + 6] = v.getUint8(o + 13) / 255; P[k + 7] = v.getUint8(o + 14) / 200; }
    for (let i = 0, o = 12 + n * 16; i < m; i++, o += 20) { const b = k => v.getUint8(o + 8 + k); M.push({ x: v.getFloat32(o, true), z: v.getFloat32(o + 4, true), l: b(0) / 100, w: b(1) / 100, h: b(2) / 100, turn: b(3) / 256 * Math.PI, c: [b(4), b(5), b(6)], face: b(7) / 128 * Math.PI, real: b(8) }); }
    // Where the survey ends a line and no other goes on, the path does not stop as if cut off: over the last 9 m it gets narrower and breaks up into patches (estimated)
    for (let i = 0; i < n; i++) { const a = i * WORDS, first = P[a + 8] & 32, last = i + 1 === n || P[a + WORDS + 8] & 32; if (!first && !last || (P[a + 8] & 7) < 2) continue; const d = first ? 1 : -1; let on = false; for (let j = 0, b = 0; j < n && !on; j++, b += WORDS) on = Math.abs(P[b] - P[a]) < 2 && Math.abs(P[b + 1] - P[a + 1]) < 2 && Math.abs(j - i) > 4; if (on) continue;
      for (let k = 0, j = i; k < 9 && j >= 0 && j < n; k++, j += d) { const b = j * WORDS, t = (k + .5) / 9; P[b + 3] *= .15 + .85 * t; P[b + 2] *= .55 + .45 * t; if (k && (d > 0 ? j + 1 === n || P[b + WORDS + 8] & 32 : P[b + 8] & 32)) break; } }
    // Which pieces (point i to i + 1) come near a cell: counted, then listed
    const at = this.at = new Uint32Array(W * H + 1), each = f => { for (let i = 0; i + 1 < n; i++) { const a = i * WORDS, b = a + WORDS; if (P[b + 8] & 32) continue; const r = REACH, x0 = Math.max(Math.floor((Math.min(P[a], P[b]) - r - X0) / CELL), 0), x1 = Math.min(Math.floor((Math.max(P[a], P[b]) + r - X0) / CELL), W - 1), z0 = Math.max(Math.floor((Math.min(P[a + 1], P[b + 1]) - r - Z0) / CELL), 0), z1 = Math.min(Math.floor((Math.max(P[a + 1], P[b + 1]) + r - Z0) / CELL), H - 1); for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) f(z * W + x, i); } };
    each(c => { at[c + 1]++; }); for (let c = 0; c < W * H; c++) at[c + 1] += at[c]; const list = this.list = new Uint32Array(at[W * H]), to = at.slice(); each((c, i) => { list[to[c]++] = i; });
    this.d = 1e9; this.u = 0; this.nx = this.nz = 0; this.half = this.on = this.seen = this.stony = this.wooded = this.steep = this.s = 0; this.flags = 0; this.i = 0;
  }
  cell(x, z) { const i = Math.floor((x - X0) / CELL), j = Math.floor((z - Z0) / CELL); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; }
  // Is there a path within REACH of a point of this box?
  any(x0, z0, x1, z1) { for (let z = z0; ; z = Math.min(z + CELL, z1)) { for (let x = x0; ; x = Math.min(x + CELL, x1)) { const c = this.cell(x, z); if (c >= 0 && this.at[c + 1] > this.at[c]) return true; if (x >= x1) break; } if (z >= z1) return false; } }
  // Nearest path within REACH: true, and then d: distance from its middle (m), u: the same with a sign (+ on the left of the way it runs), nx, nz: from the path to the point, half, on, seen, stony, wooded, steep, flags, s: place along it (m, continuous)
  near(x, z) {
    this.d = 1e9; const c = this.cell(x, z); if (c < 0) return false; const { at, list, p: P } = this, e = at[c + 1]; let best = REACH * REACH, k = -1, T = 0;
    for (let j = at[c]; j < e; j++) { const i = list[j], a = i * WORDS, ax = P[a], az = P[a + 1], ex = P[a + 9] - ax, ez = P[a + 10] - az, l = ex * ex + ez * ez, t = l > 0 ? Math.min(Math.max(((x - ax) * ex + (z - az) * ez) / l, 0), 1) : 0, dx = x - ax - ex * t, dz = z - az - ez * t, d = dx * dx + dz * dz; if (d < best) { best = d; k = i; T = t; } }
    if (k < 0) return false; const a = k * WORDS, b = a + WORDS, m = q => P[a + q] + (P[b + q] - P[a + q]) * T, ex = P[b] - P[a], ez = P[b + 1] - P[a + 1], l = Math.hypot(ex, ez) || 1, d = this.d = Math.sqrt(best), side = ((x - P[a]) * -ez + (z - P[a + 1]) * ex) / l; this.u = side < 0 ? -d : d;
    if (d > 0.02) { this.nx = (x - m(0)) / d; this.nz = (z - m(1)) / d; } else { this.nx = -ez / l; this.nz = ex / l; }
    this.tx = ex / l; this.tz = ez / l; this.half = m(2); this.on = m(3); this.seen = m(4); this.stony = m(5); this.wooded = m(6); this.steep = m(7); this.flags = P[a + 8]; this.s = k + T; this.i = k; return true;
  }
}
