// Plain boxes with a roof, from the measurements in docs/HUTS.md and the laser points: shown until a hut's own files exist, and if they fail to load.
// w: along the ridge, d: across, turn: degrees counter-clockwise seen from above, eave and ridge above the anchor, off: ridge away from the middle
const SHAPES = {
  setag: { c: [0, 0], w: 6.6, d: 8.0, turn: 7, eave: [2.3, 2.1], ridge: 3.6, off: -1.2, wall: [0.30, 0.28, 0.25], roof: [0.045, 0.05, 0.06], metal: 1 },
  dent: { c: [0, 0], w: 6.4, d: 9.8, turn: 8, eave: [2.5, 2.4], ridge: 4.3, off: 0, wall: [0.42, 0.40, 0.36], roof: [0.17, 0.06, 0.045], metal: 0 },
  setaggie: { c: [0, 0], w: 7.3, d: 5.2, turn: -25, eave: [2.2, 2.2], ridge: 3.7, off: 0, wall: [0.25, 0.24, 0.22], roof: [0.30, 0.30, 0.29], metal: 0 },
};
export function standin(id) {
  const s = SHAPES[id] || SHAPES.setaggie, a = s.turn * Math.PI / 180, c = Math.cos(a), k = Math.sin(a), W = s.w / 2, D = s.d / 2, P = [], N = [], I = [[], []], B = []; const at = (u, y, v) => [s.c[0] + u * c + v * k, y, s.c[1] - u * k + v * c];
  const face = (m, q) => { const e = (i, j) => [q[j][0] - q[i][0], q[j][1] - q[i][1], q[j][2] - q[i][2]], x = e(0, 1), y = e(0, 2), n = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], l = Math.hypot(...n), o = P.length / 3; for (const p of q) { P.push(...p); N.push(...n.map(v => v / l * 32767), 0); B.push(Math.sqrt(Math.max(0.5 + 0.5 * n[1] / l, 0.05)) * 65535, 65535, 65535, 0); } for (let i = 2; i < q.length; i++) I[m].push(o, o + i - 1, o + i); };
  const r = s.off, g = -0.8, o = 0.35, t = 0.12; const y = v => v < r ? s.eave[0] + (s.ridge - s.eave[0]) * (v + D) / (r + D) : s.eave[1] + (s.ridge - s.eave[1]) * (D - v) / (D - r);
  face(0, [at(-W, g, D), at(W, g, D), at(W, s.eave[1], D), at(-W, s.eave[1], D)]); face(0, [at(W, g, -D), at(-W, g, -D), at(-W, s.eave[0], -D), at(W, s.eave[0], -D)]);
  face(0, [at(W, g, D), at(W, g, -D), at(W, s.eave[0], -D), at(W, s.ridge, r), at(W, s.eave[1], D)]); face(0, [at(-W, g, -D), at(-W, g, D), at(-W, s.eave[1], D), at(-W, s.ridge, r), at(-W, s.eave[0], -D)]);
  for (const h of [t, 0.01]) { const f = h === t; const A = [at(-W - o, y(D) + h - 0.1, D + o), at(W + o, y(D) + h - 0.1, D + o), at(W + o, s.ridge + h, r), at(-W - o, s.ridge + h, r)], Z = [at(W + o, y(-D) + h - 0.1, -D - o), at(-W - o, y(-D) + h - 0.1, -D - o), at(-W - o, s.ridge + h, r), at(W + o, s.ridge + h, r)]; face(1, f ? A : A.reverse()); face(1, f ? Z : Z.reverse()); }
  const p = new Float32Array(P), n = P.length / 3, box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { box[j] = Math.min(box[j], p[i * 3 + j]); box[j + 3] = Math.max(box[j + 3], p[i * 3 + j]); }
  const part = m => ({ node: -1, material: m, position: p, normal: new Int16Array(N), uv: new Float32Array(n * 2), bake: new Uint16Array(B), index: new Uint16Array(I[m]), box, baked: false }), mat = (name, base, metal, rough) => ({ name, base: [...base, 1], metal, rough, mask: 0, blend: false, double: false, bump: 1, dark: 0, maps: { base: null, normal: null, orm: null, ao: null }, extras: null });
  return { parts: [part(0), part(1)], nodes: [], materials: [mat('stone', s.wall, 0, 0.95), mat('roof', s.roof, s.metal, s.metal ? 0.38 : 0.8)], images: [], empties: [], tris: (I[0].length + I[1].length) / 3, box, standin: true };
}
