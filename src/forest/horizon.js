// How much each tree is shaded by its neighbours: the elevation angle of the neighbours' tops in 8 directions, seen from the
// lower and from the upper part of the crown, and the share of sky left open at both heights. Computed once per tree list.
// In: x, y, z (m, foot), h (m), r (crown radius, m), base (share), conifer (0/1). Out: Uint32Array, 4 words per tree:
//   word k: directions 2k and 2k+1 (7 bits lower, 7 bits upper each, -30..90 degrees), and in the top 4 bits a nibble of the open sky:
//   words 0,1 lower part, words 2,3 upper part. from, to: only these trees (several workers share the work); the result then starts at `from`.
export const REACH = 48;                                      // m; a 30 m tree at that distance still hides 30 degrees. Low bushes look less far
const SUB = 24, BIN = 12;
export function horizons({ n, x, y, z, h, r, base, conifer, from = 0, to = n }) {
  const out = new Uint32Array((to - from) * 4); if (!n) return out;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (let i = 0; i < n; i++) { x0 = Math.min(x0, x[i]); z0 = Math.min(z0, z[i]); x1 = Math.max(x1, x[i]); z1 = Math.max(z1, z[i]); }
  const W = Math.floor((x1 - x0) / BIN) + 1, H = Math.floor((z1 - z0) / BIN) + 1, start = new Uint32Array(W * H + 1), list = new Uint32Array(n), at = i => Math.floor((z[i] - z0) / BIN) * W + Math.floor((x[i] - x0) / BIN);
  for (let i = 0; i < n; i++) start[at(i) + 1]++; for (let i = 0; i < W * H; i++) start[i + 1] += start[i]; const fill = start.slice(); for (let i = 0; i < n; i++) list[fill[at(i)]++] = i;
  const top = new Float32Array(W * H).fill(-1e9); for (let i = 0; i < n; i++) top[at(i)] = Math.max(top[at(i)], y[i] + h[i]);
  const lo = new Float32Array(SUB), hi = new Float32Array(SUB), step = Math.PI * 2 / SUB, enc = t => Math.max(0, Math.min(127, Math.round((Math.atan(t) * 57.29578 + 30) / 120 * 127)));
  for (let i = from; i < to; i++) {
    const xi = x[i], zi = z[i], yl = y[i] + h[i] * (0.12 + 0.6 * base[i]), yh = y[i] + h[i] * 0.92, reach = h[i] < 2 ? 18 : h[i] < 6 ? 30 : REACH, R = Math.ceil(reach / BIN), bx = Math.floor((xi - x0) / BIN), bz = Math.floor((zi - z0) / BIN); lo.fill(-0.57); hi.fill(-0.57);
    for (let b = Math.max(0, bz - R); b <= Math.min(H - 1, bz + R); b++) for (let a = Math.max(0, bx - R); a <= Math.min(W - 1, bx + R); a++) {
      const c = b * W + a, far = Math.hypot(Math.max(Math.abs(a - bx) - 1, 0), Math.max(Math.abs(b - bz) - 1, 0)) * BIN; if (top[c] - yl < far * 0.12) continue;      // too low to matter
      for (let k = start[c]; k < start[c + 1]; k++) {
        const j = list[k], up = y[j] + h[j] - yl; if (j === i || up < 0) continue; const dx = x[j] - xi, dz = z[j] - zi, d = Math.sqrt(dx * dx + dz * dz); if (d > reach || d < 0.05 || up < d * 0.12) continue;          // lower than 7 degrees
        const rj = r[j], s = Math.min(rj / d, 0.98), w = Math.asin(s) / step, m = Math.atan2(dz, dx) / step, q = Math.max(d - 0.35 * rj, 0.45 * (rj + r[i])), Y = y[j] + h[j], drop = h[j] * (1 - base[j]) * (conifer[j] ? 0.85 : 0.45);
        for (let u = Math.ceil(m - w); u <= m + w; u++) { const e = Math.abs(u - m) / w, t = Y - drop * (conifer[j] ? e : e * e), p = ((u % SUB) + SUB) % SUB, l = (t - yl) / q, g = (t - yh) / q; if (l > lo[p]) lo[p] = l; if (g > hi[p]) hi[p] = g; }
      }
    }
    let al = 0, ah = 0; for (let u = 0; u < SUB; u++) { const l = Math.max(lo[u], 0), g = Math.max(hi[u], 0); al += 1 / (1 + l * l); ah += 1 / (1 + g * g); }     // cos^2 of the horizon = open share of a cosine-weighted sky
    al = Math.round(al / SUB * 255); ah = Math.round(ah / SUB * 255);
    for (let k = 0; k < 4; k++) { let w = 0; for (let e = 0; e < 2; e++) { const c = (2 * k + e) * 3, p = (c + SUB - 1) % SUB, q = c + 1; w |= (enc((lo[p] + lo[c] + lo[q]) / 3) | enc((hi[p] + hi[c] + hi[q]) / 3) << 7) << (14 * e); }
      out[(i - from) * 4 + k] = (w | ([al & 15, al >> 4, ah & 15, ah >> 4][k] << 28)) >>> 0; }
  }
  return out;
}
