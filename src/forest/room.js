// Makes room for the footpaths (core/trails.js): nothing stands on the tread, and no branch hangs into a walker's way. The survey sees crowns from above, not the way that is kept free below them.
// Measured trunks move only where they stand on the tread itself, by 1 m at most. Bushes measured beside the line are moved up to 1 m aside and then trimmed. Young trees are invented anyway: they go as far as they must.
const step = (a, b, v) => { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

// all: list of trees as young.js leaves it {u8, cells}, S: metres per cell, half: half the side of the world. Changes places and sizes in the records; gives, for every tall tree whose crown reaches over a path, the foot of the perpendicular on it
export function roomForPaths(all, S, half, T) {
  const over = new Map(); if (!T) return over; const u8 = all.u8, u16 = new Uint16Array(u8.buffer, 0, u8.length >> 1), count = { moved: 0, measured: 0, trimmed: 0, over: 0 };
  for (const c of all.cells) { const X0 = c.ix * S - half, Z0 = c.iz * S - half; if (!T.any(X0, Z0, X0 + S, Z0 + S)) continue;
    for (let i = c.first, m = c.first + c.count, e = m + c.young; i < e; i++) {
      const o = i * 8, b = i * 16, x = X0 + u16[o] / 65535 * S, z = Z0 + u16[o + 1] / 65535 * S; if (!T.near(x, z) || (T.flags & 7) === 0 && T.d > T.half + 1.5) continue;
      const h = u8[b + 6] * .2, r = Math.max(u8[b + 7] * .05, .2), sp = u8[b + 9], tall = h >= 5 && sp !== 4 && sp !== 5, trunk = .05 + .012 * h, need = T.half + (tall ? trunk + .12 : .15 + .75 * r); let d = T.d;
      if (d < need) {
        const go = Math.min(need - d, i < m ? 1 : 3), nx = T.nx, nz = T.nz; d += go; count.moved++; if (i < m) count.measured++; u16[o] = Math.min(Math.max((x + nx * go - X0) / S * 65535, 0), 65535); u16[o + 1] = Math.min(Math.max((z + nz * go - Z0) / S * 65535, 0), 65535);
        if (!tall && d < need - .02) { const q = Math.max((d - T.half - .15) / .75, .15); u8[b + 7] = Math.max(Math.round(q * 20), 3); u8[b + 6] = Math.max(Math.round(Math.min(h, q * 7) * 5), 1); count.trimmed++; }
      }
      if (tall && T.d < r * 1.25 + T.half + 1 && (T.flags & 7) > 0) { count.over++; over.set(i, { fx: -T.nx * d, fz: -T.nz * d, y: 0, slope: 0, due: 0 }); }
    } }
  over.count = count; return over;
}
// Where that path lies below the tree now (heights of the drawn ground change with its detail). G: height of the ground at x, z; x, y, z: foot of the tree
export function pathBelow(w, x, y, z, G, now) {
  if (now < w.due) return w; w.due = now + 50 + (Math.abs(x * 7) | 0) % 30; const l = Math.hypot(w.fx, w.fz) || 1, tx = -w.fz / l * 1.5, tz = w.fx / l * 1.5, X = x + w.fx, Z = z + w.fz, a = G(X, Z), b = G(X + tx, Z + tz), c = G(X - tx, Z - tz); if (a === a) w.y = a - y; if (b === b && c === c) w.slope = Math.min(Math.max((b - c) / 3, -1), 1); return w;
}
// The free space over a path is an arch: a good 2.1 m high in the middle, down to the ground 1 m to either side. Same rule in GLSL for the twigs and branches of the meshes; q: chance of the twig, so that the edge is ragged
export const inWay = (across, up, q = .5) => { const s = across / (.85 + .35 * q); return s < 1 && up < (2.1 + .45 * q) * Math.sqrt(1 - s * s); };
export const WAY_GLSL = /* glsl */`
bool inWay(vec2 w, float q) { float s = w.x / (0.85 + 0.35 * q); return s < 1.0 && w.y < (2.1 + 0.45 * q) * sqrt(1.0 - s * s); }
`;
// Shrubs of heath and alder: tells how far one has to go (into out: dx, dz) and what share of its size is left. unit > 1: green alder, whose branches bend over
const out = { dx: 0, dz: 0, size: 1 };
export function bushAside(T, x, z, r, alder) {
  const mark = T.marks.length && T.any(x - 1, z - 1, x + 1, z + 1) && T.marks.find(m => Math.abs(m.x - x) < r + .5 && Math.abs(m.z - z) < r + .5);      // a painted stone is kept free
  if (mark) { const u = x - mark.x, v = z - mark.z, l = Math.hypot(u, v) || 1, need = .5 + .9 * r; if (l < need) { const go = Math.min(need - l, alder ? 1.1 : .5); T.near(x + u / l * go, z + v / l * go); out.dx = u / l * go; out.dz = v / l * go; out.size = T.d < T.half + .9 * r ? 0 : Math.max((l + go - .5) / (.9 * r), 0); return out; } }
  if (!T.near(x, z)) return null; const free = T.half + (alder ? .45 : .12) + (alder ? .95 : .85) * r, d = T.d; if (d >= free) return null; const most = alder ? 1.25 : .5, go = Math.min(free - d, most), left = d + go - T.half - (alder ? .45 : .12);
  out.dx = T.nx * go; out.dz = T.nz * go; out.size = d + go >= free - .01 ? 1 : Math.max(left / ((alder ? .95 : .85) * r), 0); return out;
}
