// Turns the packed parts of a terrain node into data the GPU takes as it is: block-compressed colour and slopes with their
// mip levels, packed masks, heights. Runs in a worker (worker.js); on the main thread only where workers are not allowed.
// Compressing here costs about 60 ms per node once, and makes a node four times smaller in GPU memory and faster to sample.

import { astc } from '../gpu/phoneblocks.js';
const HN = 259;                                           // vertices per side: 257 and one more beyond each edge
const TO_LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const s = i / 255; TO_LIN[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }
const TO_SRGB = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) { const l = i / 4096; TO_SRGB[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); }

// ---- Heights: see docs/ARCHITECTURE.md, "Tiles" ----
// Whole numbers from 0; metres are (q + base) * step. Kept that way (16 bits, half the memory, nothing lost): every step is a power of two and no node spans more than 9000 of them
async function heights(p) {
  const raw = new Uint8Array(await new Response(new Blob([p.bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  const N = HN * HN, q = new Uint16Array(N);
  for (let j = 0, i = 0; j < HN; j++) for (let k = 0; k < HN; k++, i++) {
    const u = raw[i] | raw[N + i] << 8, d = u & 1 ? -(u + 1 >> 1) : u >> 1;
    q[i] = d + (k ? (j ? q[i - 1] + q[i - HN] - q[i - HN - 1] : q[i - 1]) : j ? q[i - HN] : 0);
  }
  return q;
}

// ---- Pictures ----
// p: {bytes, x, y, s}: the wanted square is the part (x, y, s) of the picture (0..1), because a missing part comes from an ancestor
async function pixels(p, size) {
  const bmp = await createImageBitmap(new Blob([p.bytes], { type: p.bytes[4] === 102 && p.bytes[5] === 116 ? 'image/avif' : 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const h = p.tall ? size * 2 : size, c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(size, h) : Object.assign(document.createElement('canvas'), { width: size, height: h });
  const g = c.getContext('2d', { willReadFrequently: true, alpha: false }); g.imageSmoothingQuality = 'high'; const s = p.s ?? 1;
  if (p.tall && bmp.width < size) for (const i of [0, 1]) g.drawImage(bmp, 0, i * bmp.width, bmp.width, bmp.width, 0, i * size, size, size);      // a smaller picture: its two halves must not mix along the seam
  else g.drawImage(bmp, (p.x || 0) * bmp.width, (p.y || 0) * bmp.height, s * bmp.width, s * bmp.height, 0, 0, size, h); bmp.close(); return g.getImageData(0, 0, size, h).data;
}

// ---- Mip levels ----
function halveColor(a, n) {                               // averages light, not sRGB numbers
  const m = n >> 1, o = new Uint8ClampedArray(m * m * 4);
  for (let j = 0, k = 0; j < m; j++) for (let i = 0, p = j * 2 * n * 4; i < m; i++, k += 4, p += 8) { const q = p + n * 4; for (let c = 0; c < 3; c++) o[k + c] = TO_SRGB[(TO_LIN[a[p + c]] + TO_LIN[a[p + 4 + c]] + TO_LIN[a[q + c]] + TO_LIN[a[q + 4 + c]]) * 1024 + 0.5 | 0]; o[k + 3] = 255; }
  return o;
}
function halve(a, n, ch) { const m = n >> 1, o = new Uint8Array(m * m * ch); for (let j = 0, k = 0; j < m; j++) for (let i = 0, p = j * 2 * n * ch; i < m; i++, p += ch * 2) for (let c = 0; c < ch; c++) o[k++] = a[p + c] + a[p + ch + c] + a[p + n * ch + c] + a[p + n * ch + ch + c] + 2 >> 2; return o; }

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

const levels = n => Math.log2(n) + 1 | 0;
const packed = n => { let s = 0; for (; ; n >>= 1) { const b = Math.max(1, n >> 2); s += b * b * 16; if (n === 1) return s; } };
// Mip chain, one after the other in one buffer, largest first
export function chainColor(px, n, compress) {
  if (compress) { const o = new ArrayBuffer(packed(n)), w = new Uint32Array(o); let at = 0; const pack = compress === 'astc' ? astc : bc7; for (; ; n >>= 1) { at = pack(px, n, w, at); if (n === 1) return o; px = halveColor(px, n); } }
  const L = levels(n), o = new Uint8Array((4 ** L - 1) / 3 * 4); let at = 0; for (; ; n >>= 1) { o.set(px, at); at += n * n * 4; if (n === 1) return o.buffer; px = halveColor(px, n); }
}
export function chainPair(px, n, compress) {
  if (compress) { const o = new Uint8Array(packed(n)); let at = 0; for (; ; n >>= 1) { at = bc5(px, n, o, at); if (n === 1) return o.buffer; px = halve(px, n, 2); } }
  const L = levels(n), o = new Uint8Array((4 ** L - 1) / 3 * 2); let at = 0; for (; ; n >>= 1) { o.set(px, at); at += n * n * 2; if (n === 1) return o.buffer; px = halve(px, n, 2); }
}
export function chainPlain(px, n) { const L = levels(n), o = new Uint8Array((4 ** L - 1) / 3 * 4); let at = 0; for (; ; n >>= 1) { o.set(px, at); at += n * n * 4; if (n === 1) return o.buffer; px = halve(px, n, 4); } }

// ---- Relief: the x and z of the ground normal at up to 1024x1024, from the finest heights inside the node ----
// Slopes are taken between vertices of the finest grid there is and interpolated between them, so nothing is faceted.
function slopes(h, cell, px, n, x0, y0, size) {           // heights h with `cell` steps of height between vertices fill the square (x0, y0, size) of the n x n picture
  const gx = new Float32Array(257 * 257), gz = new Float32Array(257 * 257), f = 0.5 / cell;
  for (let j = 0, k = 0; j < 257; j++) for (let i = 0, o = (j + 1) * HN + 1; i < 257; i++, k++, o++) { gx[k] = (h[o - 1] - h[o + 1]) * f; gz[k] = (h[o - HN] - h[o + HN]) * f; }
  const s = 256 / size;
  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) * s, j = Math.min(v | 0, 255), b = v - j; let o = ((y0 + y) * n + x0) * 2;
    for (let x = 0; x < size; x++, o += 2) {
      const u = (x + 0.5) * s, i = Math.min(u | 0, 255), a = u - i, k = j * 257 + i, A = (1 - a) * (1 - b), B = a * (1 - b), C = (1 - a) * b, D = a * b;
      const X = gx[k] * A + gx[k + 1] * B + gx[k + 257] * C + gx[k + 258] * D, Z = gz[k] * A + gz[k + 1] * B + gz[k + 257] * C + gz[k + 258] * D, l = 127.5 / Math.sqrt(1 + X * X + Z * Z);
      px[o] = X * l + 128; px[o + 1] = Z * l + 128;
    }
  }
}

// Two kinds of job. Shapes: {h}. Pictures: {h, kids: [{bytes, step, base, cell, x, y, s}], cell, c, m, n, a, relief, size, bc: {color: 'bc7' | 'astc' | false, pair: 'bc5' | false}}
export async function decodeNode(job) {
  if (job.kind === 'shape') {
    const h = await heights(job.h), { base, step } = job.h, box = new Float32Array(128);      // smallest and largest height of 8x8 squares of 32 cells, for culling
    for (let q = 0; q < 64; q++) { let lo = 1e9, hi = -1e9; const x = (q & 7) * 32 + 1, y = (q >> 3) * 32 + 1; for (let j = 0; j <= 32; j++) for (let i = 0, o = (y + j) * HN + x; i <= 32; i++, o++) { const v = h[o]; if (v < lo) lo = v; if (v > hi) hi = v; } box[q * 2] = (lo + base) * step; box[q * 2 + 1] = (hi + base) * step; }
    return { id: job.id, h, box };
  }
  const S = job.size, out = { id: job.id }, jobs = [];
  jobs.push(pixels(job.c, S).then(px => { out.c = chainColor(px, S, job.bc.color); }));
  jobs.push((async () => {
    const rel = new Uint8Array(S * S * 2);
    if (job.relief) { const p = await pixels({ ...job.relief, tall: true }, S); for (let i = 0, N = S * S; i < N; i++) { rel[i * 2] = p[i * 4]; rel[i * 2 + 1] = p[(N + i) * 4]; } }
    else if (job.kids.length) for (const k of job.kids) slopes(await heights(k), k.cell / k.step, rel, S, Math.round(k.x * S), Math.round(k.y * S), Math.round(k.s * S)); else slopes(await heights(job.h), job.cell / job.h.step, rel, S, 0, 0, S);
    out.r = chainPair(rel, S, job.bc.pair);
  })());
  jobs.push((async () => {
    const [m, n, a] = await Promise.all([pixels(job.m, 256), pixels(job.n, 256), job.a ? pixels(job.a, 256) : null]), A = new Uint8Array(256 * 256 * 4), B = new Uint8Array(256 * 256 * 4);
    for (let i = 0; i < A.length; i += 4) { A[i] = m[i]; A[i + 1] = m[i + 1]; A[i + 2] = Math.max(m[i + 2], n[i + 2] * 0.7); A[i + 3] = n[i]; B[i] = a ? a[i] : 128; B[i + 1] = a ? a[i + 1] : 128; B[i + 2] = a ? a[i + 2] : 128; B[i + 3] = n[i + 1]; }
    out.m = chainPlain(A, 256); out.w = chainPlain(B, 256);
  })());
  await Promise.all(jobs); return out;
}
export const transfer = o => o.h ? [o.h.buffer, o.box.buffer] : [o.c, o.r, o.m, o.w];
