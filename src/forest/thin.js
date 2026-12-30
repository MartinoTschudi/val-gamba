// Wood of the coarser steps from the finest mesh: the trunk and the largest branches.
import * as THREE from 'three';

// Connected pieces of a mesh: every twig card and every branch is one. Gives the piece of each vertex and the triangles of each piece
function pieces(ix, vertices) {
  const up = new Int32Array(vertices).fill(-1), root = a => { let r = a; while (up[r] >= 0) r = up[r]; while (up[a] >= 0) { const n = up[a]; up[a] = r; a = n; } return r; };
  for (let i = 0; i < ix.length; i += 3) for (let k = 1; k < 3; k++) { const a = root(ix[i]), b = root(ix[i + k]); if (a !== b) up[a] < up[b] ? (up[a] += up[b], up[b] = a) : (up[b] += up[a], up[a] = b); }
  const id = new Map(), of = new Int32Array(vertices); for (let v = 0; v < vertices; v++) { const r = root(v); let n = id.get(r); if (n === undefined) id.set(r, n = id.size); of[v] = n; }
  const count = new Uint32Array(id.size); for (let i = 0; i < ix.length; i += 3) count[of[ix[i]]]++; return { of, count, n: id.size };
}
function build(g, keep, of, move) {
  const { position: p, normal: n, uv, color: c } = g.attributes, ix = g.index, to = new Int32Array(p.count).fill(-1); let m = 0; for (let v = 0; v < p.count; v++) if (keep[of[v]]) to[v] = m++;
  const P = new Float32Array(m * 3), N = new Int8Array(m * 4), T = new Float32Array(m * 2), C = new Uint8Array(m * 4), I = []; for (let v = 0; v < p.count; v++) { const o = to[v]; if (o < 0) continue; P[o * 3] = p.getX(v); P[o * 3 + 1] = p.getY(v); P[o * 3 + 2] = p.getZ(v); if (move) move(of[v], P, o * 3); N[o * 4] = n.getX(v) * 127; N[o * 4 + 1] = n.getY(v) * 127; N[o * 4 + 2] = n.getZ(v) * 127; T[o * 2] = uv.getX(v); T[o * 2 + 1] = uv.getY(v); C[o * 4] = c.getX(v) * 255; C[o * 4 + 1] = c.getY(v) * 255; C[o * 4 + 2] = c.getZ(v) * 255; C[o * 4 + 3] = c.getW(v) * 255; }
  for (let i = 0; i < ix.count; i++) { const o = to[ix.getX(i)]; if (o >= 0) I.push(o); }
  const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); q.setAttribute('uv', new THREE.BufferAttribute(T, 2)); q.setAttribute('color', new THREE.BufferAttribute(C, 4, true)); q.setIndex(new THREE.BufferAttribute(m > 65535 ? new Uint32Array(I) : new Uint16Array(I), 1)); return q;
}
const indexOf = g => g.index.array instanceof Uint32Array || g.index.array instanceof Uint16Array ? g.index.array : Uint32Array.from({ length: g.index.count }, (_, i) => g.index.getX(i));

// Wood: trunk and the largest branches, up to `triangles`
export function thinWood(g, triangles) {
  const ix = indexOf(g); if (ix.length / 3 <= triangles * 1.2) return g; const p = g.attributes.position, { of, count, n } = pieces(ix, p.count), lo = new Float32Array(n * 3).fill(1e9), hi = new Float32Array(n * 3).fill(-1e9); for (let v = 0; v < p.count; v++) { const k = of[v] * 3, q = [p.getX(v), p.getY(v), p.getZ(v)]; for (let a = 0; a < 3; a++) { lo[k + a] = Math.min(lo[k + a], q[a]); hi[k + a] = Math.max(hi[k + a], q[a]); } }
  const size = k => Math.hypot(hi[k * 3] - lo[k * 3], hi[k * 3 + 1] - lo[k * 3 + 1], hi[k * 3 + 2] - lo[k * 3 + 2]), keep = new Uint8Array(n); let t = 0; for (const k of Array.from({ length: n }, (_, k) => k).sort((a, b) => size(b) - size(a))) { if (t + count[k] > triangles && t) break; keep[k] = 1; t += count[k]; } return build(g, keep, of);
}
// Leaves: an even choice of the twigs, each drawn larger, so that a crown at some distance keeps its leaves, its gaps and its amount of green with fewer triangles
export function thinLeaves(g, share, grow) {
  const ix = indexOf(g), p = g.attributes.position, { of, n } = pieces(ix, p.count), keep = new Uint8Array(n), c = new Float32Array(n * 3), m = new Float32Array(n); for (let v = 0; v < p.count; v++) { const k = of[v]; c[k * 3] += p.getX(v); c[k * 3 + 1] += p.getY(v); c[k * 3 + 2] += p.getZ(v); m[k]++; }
  for (let k = 0, at = 0.5; k < n; k++) { at += share; if (at >= 1) { at -= 1; keep[k] = 1; } } return build(g, keep, of, (k, P, o) => { for (let a = 0; a < 3; a++) { const q = c[k * 3 + a] / m[k]; P[o + a] = q + (P[o + a] - q) * grow; } });
}
// The same mesh in another size: low shrubs are delivered in units of their width, trees in units of their height
export function resize(g, k) { const p = g.attributes.position; return build(g, new Uint8Array(1).fill(1), new Int32Array(p.count), (_, P, o) => { P[o] *= k; P[o + 1] *= k; P[o + 2] *= k; }); }
