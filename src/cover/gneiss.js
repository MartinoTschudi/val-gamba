// Blocks of gneiss for block fields: bodies cut out by planes, as the rock breaks along its bedding and its joints, some of them worn. And handfuls of small stones ('rubble'), which lie between
// them. Made at the start of the page from a fixed sequence of chances, no file. Unit size (-0.5 to 0.5 along x, y, z), three steps of detail: rough faces and chipped edges, blunt edges, bare faces. Phones, which draw their blocks
// smaller, get a step between the first two, and corners broken off: there the picture of the rock alone has to hide how plain the faces are.
import { hash, noise } from './grow.js';
const { sin, cos, PI, max, min, round, atan2, sqrt } = Math, len = a => sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Corners and faces (loops of corners, seen from outside against the clock) of what lies behind all planes [normal, distance]
function body(planes) {
  const V = [], at = p => { for (let i = 0; i < V.length; i++) if (len(sub(V[i], p)) < .045) return i; V.push(p); return V.length - 1; }, faces = [];
  for (const [n, d] of planes) {
    const u = unit(cross(n, Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), v = cross(n, u); let P = [[-3, -3], [3, -3], [3, 3], [-3, 3]].map(([a, b]) => [0, 1, 2].map(k => n[k] * d + u[k] * a + v[k] * b));
    for (const [m, e] of planes) { if (m === n) continue; const Q = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], x = dot(a, m) - e, y = dot(b, m) - e; if (x <= 0) Q.push(a); if (x * y < 0) Q.push(mix3(a, b, x / (x - y))); } P = Q; if (P.length < 3) break; }
    if (P.length < 3) continue; const l = P.map(at).filter((c, i, L) => c !== L[(i + L.length - 1) % L.length]); if (l.length > 2 && new Set(l).size === l.length) faces.push(l);
  }
  return { V, faces };
}
// The planes of one block: bed above and below, joints, and corners that have broken off. Few joints at right angles, or a field of blocks looks like a pavement
// KINDS: joints, how unevenly they stand (rad), tilt of the bed above, corners broken off, width of the blunt edges, share of round. grow.js chooses by these numbers (SHAPES there)
const KINDS = [[6, .5, .06, 1, .026], [5, .7, .10, 2, .022], [7, .5, .10, 1, .034], [4, .62, .20, 3, .022], [5, .6, .16, 4, .028], [4, .9, .26, 3, .024], [3, .7, .48, 3, .022], [4, .8, .58, 2, .026], [5, .7, .24, 6, .070], [4, .7, .30, 7, .078], [0, 0, 0, 15, .085], [0, 0, 0, 19, .10]];
function planes(seed, [joints, uneven, tilt, cuts]) {
  const h = k => hash(seed, k, 201), out = [], put = (yaw, up, d) => out.push([[cos(yaw) * cos(up), sin(up), sin(yaw) * cos(up)], d]); if (!joints) { for (let q = 0; q < cuts; q++) { const y = 1 - 2 * (q + .5) / cuts; put(q * 2.39996 + (h(q) - .5) * .7, Math.asin(max(min(y + (h(q + 30) - .5) * .16, .98), -.98)), .40 + .11 * h(q + 60)); } return out; }
  put(h(2) * 6.28, PI / 2 - tilt * (.4 + .6 * h(3)), .5); put(h(4) * 6.28, -PI / 2 + .05 + .22 * h(5), .5); for (let q = 0; q < joints; q++) put(q * 2 * PI / joints + (h(10 + q) - .5) * uneven * 4 / joints, (h(20 + q) - .5) * .60, .38 + .16 * h(30 + q));
  for (let q = 0; q < cuts; q++) put(h(40 + q) * 6.28, (h(50 + q) - .35) * 1.5, .43 + .15 * h(60 + q)); return out;
}
// Blunt edges: every face drawn in by e, a strip along each edge, a small face at each corner. The normals turn over the strip
function blunt({ V, faces }, e) {
  const P = [], N = [], I = [], own = faces.map(() => new Map()), rim = new Map(), tri = (a, b, c) => { const n = cross(sub(P[b], P[a]), sub(P[c], P[a])), m = [0, 1, 2].map(k => N[a][k] + N[b][k] + N[c][k]); if (len(n) < 1e-7) return; dot(n, m) < 0 ? I.push(a, c, b) : I.push(a, b, c); };
  faces.forEach((l, f) => { const k = l.length, n = normal(V, l), c = [0, 1, 2].map(q => l.reduce((s, i) => s + V[i][q], 0) / k); const first = P.length; l.forEach((i, j) => { const a = V[l[(j + k - 1) % k]], b = V[l[(j + 1) % k]], p = V[i], s = unit(sub(a, p)), t = unit(sub(b, p)), w = max(len(cross(s, t)), .35), r = min(e / w, .4 * min(len(sub(a, p)), len(sub(b, p)))); own[f].set(i, P.length); P.push(p.map((v, q) => v + (s[q] + t[q]) * r)); N.push(n); const key = i < l[(j + 1) % k] ? i + '/' + l[(j + 1) % k] : l[(j + 1) % k] + '/' + i; if (!rim.has(key)) rim.set(key, []); rim.get(key).push(f); }); for (let j = 1; j + 1 < k; j++) tri(first, first + j, first + j + 1); });
  for (const [key, F] of rim) { if (F.length !== 2) continue; const [a, b] = key.split('/').map(Number), [f, g] = F, A = own[f].get(a), B = own[f].get(b), C = own[g].get(a), D = own[g].get(b); tri(A, B, D); tri(A, D, C); }
  V.forEach((p, i) => { const L = own.map(m => m.get(i)).filter(v => v !== undefined); if (L.length < 3) return; const n = unit(L.reduce((s, v) => [0, 1, 2].map(k => s[k] + N[v][k]), [0, 0, 0])), u = unit(cross(n, Math.abs(n[1]) < .9 ? [0, 1, 0] : [1, 0, 0])), v = cross(n, u), c = [0, 1, 2].map(k => L.reduce((s, q) => s + P[q][k], 0) / L.length); L.sort((x, y) => atan2(dot(sub(P[x], c), v), dot(sub(P[x], c), u)) - atan2(dot(sub(P[y], c), v), dot(sub(P[y], c), u))); for (let j = 1; j + 1 < L.length; j++) tri(L[0], L[j], L[j + 1]); });
  return { P, N, I };
}
const normal = (V, l) => { const n = [0, 0, 0]; for (let i = 0; i < l.length; i++) { const a = V[l[i]], b = V[l[(i + 1) % l.length]]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); } return unit(n); };
// soft: worn stones have no edges, there the light runs over from face to face
function bare({ V, faces }, soft = 0) { const P = [], N = [], I = []; for (const l of faces) { const n = normal(V, l), o = P.length; for (const i of l) { P.push(V[i]); N.push(soft ? unit(mix3(n, unit(V[i]), soft)) : n); } for (let j = 1; j + 1 < l.length; j++) I.push(o, o + j, o + j + 1); } return { P, N, I }; }
// Four triangles out of one, and the new points moved out of the plane: hollows in the faces, chips along the edges
// E: 1 on an edge, 0 on a face (plants.js: a broken edge is paler). chips: how deep the edges are broken
function rough({ P, N, I }, seed, times, chips = 0) {
  const E = P.map(() => 0);
  for (let r = 0; r < times; r++) { const mid = new Map(), J = [], half = (a, b) => { const k = a < b ? a * 65536 + b : b * 65536 + a; let i = mid.get(k); if (i === undefined) { mid.set(k, i = P.length); P.push(mix3(P[a], P[b], .5)); E.push(!(chips && r) && dot(N[a], N[b]) < .93 ? 1 : (E[a] + E[b]) / 2); N.push(unit(mix3(N[a], N[b], .5))); } return i; }; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [I[i], I[i + 1], I[i + 2]], x = half(a, b), y = half(b, c), z = half(c, a); J.push(a, x, z, x, b, y, z, y, c, x, y, z); } I = J; }
  const n3 = (p, s, k) => noise(p[0] * s + p[1] * 1.7 * s + 9, p[2] * s - p[1] * 1.3 * s + 5, seed + k); P = P.map((p, i) => { const d = (n3(p, 5, 1) - .5) * .040 + (n3(p, 13, 2) - .5) * .022 - chips * E[i] * max(n3(p, 6, 3) - .35, 0); return p.map((v, k) => v + N[i][k] * d); });
  const M = P.map(() => [0, 0, 0]); for (let i = 0; i < I.length; i += 3) { const n = cross(sub(P[I[i + 1]], P[I[i]]), sub(P[I[i + 2]], P[I[i]])); for (let q = 0; q < 3; q++) for (let k = 0; k < 3; k++) M[I[i + q]][k] += n[k]; } return { P, N: M.map((m, i) => unit(mix3(N[i], unit(m), chips ? .75 - .5 * E[i] : .75))), I, E };
}
// The last bytes: tone (128 = as it is) and warmth of a stone among others, 255 = small stones (plants.js)
function packed({ P, N, I, E, T }) {
  const n = P.length, p = new Int16Array(n * 4), q = new Int8Array(n * 4), a = new Uint8Array(n * 4); for (let i = 0; i < n; i++) { a[i * 4] = E ? E[i] * 255 : 0; a[i * 4 + 1] = T ? min(T[i][0] * 128, 255) : 128; a[i * 4 + 2] = T ? T[i][1] * 255 : 0; a[i * 4 + 3] = T ? 255 : 0; for (let k = 0; k < 3; k++) { p[i * 4 + k] = round(max(min(P[i][k], .62), -.62) * .5 * 32767); q[i * 4 + k] = round(N[i][k] * 127); } } return [p, q, new Uint16Array(n * 2), a, new Uint8Array(n * 4), new Uint16Array(I)];
}
const fit = b => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of b.V) for (let k = 0; k < 3; k++) { lo[k] = min(lo[k], p[k]); hi[k] = max(hi[k], p[k]); } b.V = b.V.map(p => p.map((v, k) => (v - (lo[k] + hi[k]) / 2) / (hi[k] - lo[k]))); return b; };
// Eight small stones in a square of 1 x 1, standing on its floor: place, length, turn and tint fixed by chance. `make` gives the shape of one of them
const HANDFUL = 3, IN = 8;
function handful(shape, bodies, make, count = IN) {
  const out = { P: [], N: [], I: [], T: [] }, h = (q, k) => hash(shape * 50 + q, k, 401), put = []; for (let q = 0, tries = 0; q < IN && tries < 200; tries++) { const l = q < 2 ? .30 + .14 * h(q, 1) : .13 + .15 * h(q, 1), x = (h(q + tries, 2) - .5) * (1 - l), z = (h(q + tries, 3) - .5) * (1 - l); if (put.some(p => Math.hypot(p.x - x, p.z - z) < (p.l + l) * .40)) continue; put.push({ x, z, l }); q++; }
  put.slice(0, count).forEach(({ x, z, l }, q) => {
    const m = make(bodies[h(q, 4) * bodies.length | 0], q), t = h(q, 5) * 2 * PI, c = cos(t), s = sin(t), w = l * (.6 + .35 * h(q, 6)), y = min(l * (.9 + 1.3 * h(q, 7)), 1), a = (h(q, 8) - .5) * .5, o = out.P.length, tone = .62 + .62 * h(q, 9), warm = h(q, 10) < .3 ? .5 + .5 * h(q, 11) : .22 * h(q, 11);      // y: the height is counted in thirds of the width, see grow.js
    m.P.forEach((p, i) => { const u = p[0] * l, v = p[2] * w, n = m.N[i], a1 = n[0] / l, b1 = n[2] / w; out.P.push([x + u * c - v * s, -.5 + (p[1] + .5) * y + u * a * 3, z + u * s + v * c]); out.N.push(unit([a1 * c - b1 * s, n[1] * 3 / y, a1 * s + b1 * c])); out.T.push([tone, warm]); }); for (const i of m.I) out.I.push(i + o);
  });
  return out;
}
// Lets the page draw between two pieces of work, at most every 5 ms: plants and stones are made after the opening, on a phone in one go of 120 ms
let last = 0; export const breath = () => performance.now() - last < 5 ? null : new Promise(done => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); last = performance.now(); done(); }; c.port2.postMessage(0); });
export async function gneissBlocks(small) {
  const all = [], out = [], own = async steps => { const o = []; for (const f of steps) { await breath(); o.push(packed(f())); } return o; };
  for (const [shape, k] of KINDS.entries()) { await breath(); all.push({ b: fit(body(planes(shape * 7 + 3, k))), e: k[4] * (small ? 1.3 : 1), soft: k[4] > .05 ? .6 : 0 }); }
  for (const [shape, { b, e, soft }] of all.entries()) { const fine = () => rough(blunt(b, e), shape * 31, soft ? 1 : 2, small ? .014 : undefined), plain = [() => blunt(b, e), () => bare(b, soft)]; out.push({ name: 'gneiss', shape, height: .5, radius: .5, steps: [], own: await own(small ? [fine, () => rough(blunt(b, e), shape * 31, 1, .014), ...plain] : [fine, ...plain]) }); }
  const few = all.filter(a => a.b.faces.length < 11), near = ({ b, e }) => blunt(b, e * 1.4), far = ({ b, soft }) => bare(b, soft);
  for (let shape = 0; shape < HANDFUL; shape++) out.push({ name: 'rubble', shape, height: .3, radius: .5, steps: [], own: await own([() => handful(shape, few, near), () => handful(shape, few, far), ...(small ? [6, 4] : [4]).map(n => () => handful(shape, few, far, n))]) });
  return out;
}
