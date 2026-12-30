// BC7 (mode 6) and BC5 encoders, copied from src/terrain/decode.js so that a change there cannot break the huts.
// ---- BC7, mode 6 only: one line through the colours of 4x4 pixels, 16 steps, 7+1 bits per channel. 8 bits per pixel. ----
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64], NEAREST = new Uint8Array(1025); for (let i = 0; i <= 1024; i++) { let b = 0; for (let k = 1; k < 16; k++) if (Math.abs(W4[k] * 16 - i) < Math.abs(W4[b] * 16 - i)) b = k; NEAREST[i] = b; }
const R = new Float32Array(16), G = new Float32Array(16), B = new Float32Array(16), IX = new Uint8Array(16);
export function bc7(px, n, out, at) {                     // px: RGBA; out: Uint32Array view; at: index of the first word
  const blocks = Math.max(1, n >> 2);
  for (let by = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++, at += 4) {
    let mr = 0, mg = 0, mb = 0;
    for (let y = 0, k = 0; y < 4; y++) { const row = Math.min(by * 4 + y, n - 1) * n; for (let x = 0; x < 4; x++, k++) { const p = (row + Math.min(bx * 4 + x, n - 1)) * 4; mr += R[k] = px[p]; mg += G[k] = px[p + 1]; mb += B[k] = px[p + 2]; } }
    mr /= 16; mg /= 16; mb /= 16; let rr = 0, gg = 0, bb = 0, rg = 0, rb = 0, gb = 0;
    for (let k = 0; k < 16; k++) { const r = R[k] - mr, g = G[k] - mg, b = B[k] - mb; rr += r * r; gg += g * g; bb += b * b; rg += r * g; rb += r * b; gb += g * b; }
    let ax = rr + rg + rb + 1e-3, ay = rg + gg + gb + 1e-3, az = rb + gb + bb + 1e-3;
    for (let t = 0; t < 3; t++) { const x = rr * ax + rg * ay + rb * az, y = rg * ax + gg * ay + gb * az, z = rb * ax + gb * ay + bb * az, l = 1 / (Math.sqrt(x * x + y * y + z * z) + 1e-6); ax = x * l; ay = y * l; az = z * l; }
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 16; k++) { const t = (R[k] - mr) * ax + (G[k] - mg) * ay + (B[k] - mb) * az; if (t < lo) lo = t; if (t > hi) hi = t; }
    const q = v => v <= 1 ? 0 : v >= 255 ? 127 : (v - 1) * 0.5 + 0.5 | 0;
    let r0 = q(mr + ax * lo), g0 = q(mg + ay * lo), b0 = q(mb + az * lo), r1 = q(mr + ax * hi), g1 = q(mg + ay * hi), b1 = q(mb + az * hi);
    const er = r0 * 2 + 1, eg = g0 * 2 + 1, eb = b0 * 2 + 1, dr = r1 * 2 + 1 - er, dg = g1 * 2 + 1 - eg, db = b1 * 2 + 1 - eb, dd = dr * dr + dg * dg + db * db, f = dd > 0 ? 1024 / dd : 0;
    for (let k = 0; k < 16; k++) { const t = ((R[k] - er) * dr + (G[k] - eg) * dg + (B[k] - eb) * db) * f; IX[k] = NEAREST[t <= 0 ? 0 : t >= 1024 ? 1024 : t | 0]; }
    if (IX[0] > 7) { let s = r0; r0 = r1; r1 = s; s = g0; g0 = g1; g1 = s; s = b0; b0 = b1; b1 = s; for (let k = 0; k < 16; k++) IX[k] = 15 - IX[k]; }      // the first index has only three bits
    out[at] = 0x40 | r0 << 7 | r1 << 14 | g0 << 21 | g1 << 28; out[at + 1] = g1 >> 4 | b0 << 3 | b1 << 10 | 127 << 17 | 127 << 24 | 1 << 31;
    out[at + 2] = 1 | IX[0] << 1 | IX[1] << 4 | IX[2] << 8 | IX[3] << 12 | IX[4] << 16 | IX[5] << 20 | IX[6] << 24 | IX[7] << 28; out[at + 3] = IX[8] | IX[9] << 4 | IX[10] << 8 | IX[11] << 12 | IX[12] << 16 | IX[13] << 20 | IX[14] << 24 | IX[15] << 28;
  }
  return at;
}
// ---- BC5: two channels, each with 8 steps between the smallest and the largest value of 4x4 pixels ----
function bc4(px, n, c, bx, by, out, at) {
  let lo = 255, hi = 0; for (let y = 0; y < 4; y++) { const row = Math.min(by + y, n - 1) * n; for (let x = 0; x < 4; x++) { const v = px[(row + Math.min(bx + x, n - 1)) * 2 + c]; if (v < lo) lo = v; if (v > hi) hi = v; } }
  let a = 0, b = 0; if (hi > lo) { const f = 7 / (hi - lo); for (let k = 0; k < 16; k++) { const v = px[(Math.min(by + (k >> 2), n - 1) * n + Math.min(bx + (k & 3), n - 1)) * 2 + c], t = (hi - v) * f + 0.5 | 0, i = t === 0 ? 0 : t === 7 ? 1 : t + 1; if (k < 8) a |= i << 3 * k; else b |= i << 3 * (k - 8); } }
  out[at] = hi; out[at + 1] = lo; out[at + 2] = a; out[at + 3] = a >> 8; out[at + 4] = a >> 16; out[at + 5] = b; out[at + 6] = b >> 8; out[at + 7] = b >> 16;
}
export function bc5(px, n, out, at) { const m = Math.max(n, 1); for (let y = 0; y < m; y += 4) for (let x = 0; x < m; x += 4, at += 16) { bc4(px, n, 0, x, y, out, at); bc4(px, n, 1, x, y, out, at + 8); } return at; }

