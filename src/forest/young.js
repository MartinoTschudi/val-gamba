// Undergrowth that no survey shows: laser and aerial pictures see the crowns, not what grows below them. The young trees here are INVENTED, typical for such a forest; every measured tree stays where it is.
// Each stands between two measured trees, three to eight metres apart. The height of its foot comes from young.bin, made by tools/pipeline/forest_feet.py from the ground that is drawn; 0 there = no tree, because a path, water, a house or a hut is too close.
// Without that file, or when it belongs to another list of trees, the foot lies on the line between the two. They follow behind the measured trees of their cell and are drawn near the camera only.
const REC = 16, SHARE = 0.36;
// share of spruce, larch, fir, broadleaf among the young, by the species of the old tree beside them
const MIX = [[0.72, 0.02, 0.18, 0.08], [0.46, 0.32, 0.06, 0.16], [0.40, 0.00, 0.50, 0.10], [0.30, 0.04, 0.14, 0.52]];

// Tells whether young.bin belongs to this list of trees
export const markOf = u8 => { let s = u8.length; for (let i = 0; i < u8.length; i += 7) s = s * 31 + u8[i] >>> 0; return s; };
const feetFor = (file, u8) => { if (!file || file.byteLength < 8) return null; const h = new Uint32Array(file, 0, 2); return h[0] === markOf(u8) && file.byteLength === 8 + h[1] * 2 ? new Uint16Array(file, 8) : null; };

export function withYoung(u8, cells, S, file) {
  const feet = feetFor(file, u8); let made = 0;
  const u16 = new Uint16Array(u8.buffer), n = u8.length / REC, extra = [], at = []; let s = 7; const r = () => (s = Math.imul(s, 1664525) + 1013904223 | 0, (s >>> 0) / 4294967296);
  const sum = Array.from({ length: 4 }, () => [0, 0, 0, 0]); for (let i = 0; i < n; i += 5) { const b = i * REC, q = sum[u8[b + 9]]; if (q && u8[b + 6] > 45) { for (let k = 0; k < 3; k++) q[k] += u8[b + 10 + k]; q[3]++; } }
  cells.forEach((c, ci) => { at[ci] = extra.length / REC; const X = [], Z = [], id = []; for (let i = c.first; i < c.first + c.count; i++) if (u8[i * REC + 6] > 35 && u8[i * REC + 9] < 4) { X.push(u16[i * 8] / 65535 * S); Z.push(u16[i * 8 + 1] / 65535 * S); id.push(i); }
    for (let a = 0; a < id.length; a++) { if (r() > SHARE || u8[id[a] * REC + 6] < 45) continue; let b = -1, m = 64; for (let k = 0; k < id.length; k++) { const d = (X[k] - X[a]) ** 2 + (Z[k] - Z[a]) ** 2; if (d > 9 && d < m) { m = d; b = k; } } if (b < 0) continue;
      const t = 0.35 + 0.3 * r(), side = (r() - 0.5) * 0.4, x = X[a] + (X[b] - X[a]) * t - (Z[b] - Z[a]) * side, z = Z[a] + (Z[b] - Z[a]) * t + (X[b] - X[a]) * side; if (x < 0 || z < 0 || x > S || z > S) continue;
      const A = id[a], B = id[b], mix = MIX[u8[A * REC + 9]]; let sp = 0, q = r(); while (sp < 3 && (q -= mix[sp]) > 0) sp++;
      const y = u16[A * 8 + 2] * (1 - t) + u16[B * 8 + 2] * t, h = 0.6 + 3.6 * r() ** 1.7, w = h * (sp === 3 ? 0.30 + 0.14 * r() : 0.20 + 0.12 * r()), c4 = sum[sp], l = (0.80 + 0.35 * r()) / Math.max(c4[3], 1), p = Math.round(x / S * 65535), o = Math.round(z / S * 65535), v = feet ? feet[made] : Math.round(y), look = r() * 256; made++; if (feet && !v) continue;      // every tree draws the same random numbers, planted or not: young.bin counts on it
      extra.push(p & 255, p >> 8, o & 255, o >> 8, v & 255, v >> 8, Math.round(h * 5), Math.max(4, Math.round(w * 20)), sp === 3 ? 25 : 8, sp, Math.min(255, c4[0] * l), Math.min(255, c4[1] * l), Math.min(255, c4[2] * l), look, 0, 0); } });
  at.push(extra.length / REC); const out = new Uint8Array(u8.length + extra.length), young = new Uint8Array(extra); let o = 0;
  const list = cells.map((c, i) => { const first = o, k = at[i + 1] - at[i]; out.set(u8.subarray(c.first * REC, (c.first + c.count) * REC), o * REC); o += c.count; out.set(young.subarray(at[i] * REC, at[i + 1] * REC), o * REC); o += k; return { ...c, first, young: k }; });
  return { u8: out.subarray(0, o * REC), cells: list, made };
}
