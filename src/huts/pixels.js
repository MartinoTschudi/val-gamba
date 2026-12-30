// Pictures of the huts for the GPU: block-compressed with their mip levels, made in the worker. BC7 and BC5 encoders are those of src/terrain/decode.js.
//   colour: sRGB, averaged as light. bump: x and y of the normal (BC5). orm: occlusion, roughness, metal; roughness grows in the smaller levels where bumps get lost,
//   so that far stones and boards do not glitter.
import { bc7, bc5 } from './blocks.js'; import { astc } from '../gpu/phoneblocks.js';
const LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const s = i / 255; LIN[i] = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }
const SRGB = new Uint8Array(4097); for (let i = 0; i <= 4096; i++) { const l = i / 4096; SRGB[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); }

export async function pixels(image, size) {
  const bmp = await createImageBitmap(new Blob([image.bytes], { type: image.type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(size ? { resizeWidth: size, resizeHeight: size, resizeQuality: 'medium' } : {}) });
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); const n = bmp.width; bmp.close(); return { n, px: g.getImageData(0, 0, n, n).data };
}
function halveColour(a, n) {
  const m = n >> 1, o = new Uint8ClampedArray(m * m * 4);
  for (let j = 0, k = 0; j < m; j++) for (let i = 0, p = j * 2 * n * 4; i < m; i++, k += 4, p += 8) { const q = p + n * 4; for (let c = 0; c < 3; c++) o[k + c] = SRGB[(LIN[a[p + c]] + LIN[a[p + 4 + c]] + LIN[a[q + c]] + LIN[a[q + 4 + c]]) * 1024 + 0.5 | 0]; o[k + 3] = a[p + 3] + a[p + 7] + a[q + 3] + a[q + 7] + 2 >> 2; }
  return o;
}
// Halves a normal map and hands the lost bumpiness to the roughness: spread (variance of the slope) per pixel, 0..1 stored as 8 bit square root
function halveBump(a, spread, n) {
  const m = n >> 1, o = new Uint8Array(m * m * 2), s = new Float32Array(m * m), at = (p) => { const x = a[p] / 127.5 - 1, y = a[p + 1] / 127.5 - 1; return [x, y, Math.sqrt(Math.max(1 - x * x - y * y, 0))]; };
  for (let j = 0, k = 0; j < m; j++) for (let i = 0, p = j * 2 * n; i < m; i++, k++, p += 2) {
    let x = 0, y = 0, z = 0, v = 0; for (const q of [p, p + 1, p + n, p + n + 1]) { const u = a[q * 2] / 127.5 - 1, w = a[q * 2 + 1] / 127.5 - 1; x += u; y += w; z += Math.sqrt(Math.max(1 - u * u - w * w, 0)); if (spread) v += spread[q]; }
    const l = Math.sqrt(x * x + y * y + z * z) || 1, r = Math.min(l / 4, 1); s[k] = v / 4 + (1 - r) / Math.max(r, 0.2); o[k * 2] = (x / l + 1) * 127.5 + 0.5; o[k * 2 + 1] = (y / l + 1) * 127.5 + 0.5;
  }
  return { px: o, spread: s };
}
const halve = (a, n, ch) => { const m = n >> 1, o = new Uint8Array(m * m * ch); for (let j = 0, k = 0; j < m; j++) for (let i = 0, p = j * 2 * n * ch; i < m; i++, p += ch * 2) for (let c = 0; c < ch; c++) o[k++] = a[p + c] + a[p + ch + c] + a[p + n * ch + c] + a[p + n * ch + ch + c] + 2 >> 2; return o; };
const blocks = n => { const b = Math.max(1, n >> 2); return b * b * 16; };
function level(px, n, kind, bc) {                            // one mip level as the GPU wants it
  if (kind === 'bump') { if (!bc.pair) return px.buffer.byteLength === px.byteLength ? px.buffer : px.slice().buffer; const o = new Uint8Array(blocks(n)); bc5(px, n, o, 0); return o.buffer; }
  if (!bc.colour || kind === 'cut') return px.slice().buffer; const o = new ArrayBuffer(blocks(n)); (bc.colour === 'astc' ? astc : bc7)(px, n, new Uint32Array(o), 0); return o;
}
// job: { colour?, bump?, orm?, ao? images, size: largest level wanted, from, to: sizes of the levels to make (from the largest), cut: alpha matters, bc: {colour, pair} }
// Returns { colour: {n: buffer}, bump: .., orm: .. } per level size
export async function makeMaps(job) {
  const out = {}, bc = job.bc, S = job.top, wanted = n => n <= job.from && n >= job.to, get = i => i ? pixels(i, S) : null, [c, b, o, a] = await Promise.all([get(job.colour), get(job.bump), get(job.orm), get(job.ao)]);
  if (c) { let { px, n } = c; out.colour = {}; for (; ; n >>= 1) { if (wanted(n)) out.colour[n] = level(px, n, job.cut ? 'cut' : 'colour', bc); if (n <= job.to || n === 1) break; px = halveColour(px, n); } }
  let spreads = null;
  if (b) { let n = b.n, px = new Uint8Array(n * n * 2), spread = null; for (let i = 0; i < n * n; i++) { px[i * 2] = b.px[i * 4]; px[i * 2 + 1] = b.px[i * 4 + 1]; } spreads = {}; out.bump = {}; for (; ; n >>= 1) { spreads[n] = spread; if (wanted(n)) out.bump[n] = level(px, n, 'bump', bc); if (n <= job.to || n === 1) break; ({ px, spread } = halveBump(px, spread, n)); } }
  if (o || a || b) {
    // Roughness is stored with its factor applied; without a picture the plain factor still takes up the lost bumps
    let n = (o || a || b).n, px = new Uint8Array(n * n * 4).fill(255); if (o) for (let i = 0; i < n * n; i++) { px[i * 4] = job.sameAo ? o.px[i * 4] : 255; px[i * 4 + 1] = o.px[i * 4 + 1]; px[i * 4 + 2] = o.px[i * 4 + 2]; } if (a && !job.sameAo && a.n === n) for (let i = 0; i < n * n; i++) px[i * 4] = a.px[i * 4];
    out.orm = {}; const f = job.rough ?? 1;
    for (; ; n >>= 1) { if (wanted(n)) { const s = spreads?.[n]; let q = px; if (s) { q = px.slice(); for (let i = 0; i < n * n; i++) { const r = q[i * 4 + 1] / 255 * f, al = r * r; q[i * 4 + 1] = Math.sqrt(Math.sqrt(Math.min(al * al + 1.4 * s[i], 1))) * 255; } } else if (f !== 1) { q = px.slice(); for (let i = 0; i < n * n; i++) q[i * 4 + 1] = q[i * 4 + 1] * f; } out.orm[n] = level(q, n, 'orm', bc); } if (n <= job.to || n === 1) break; px = halve(px, n, 4); }
  }
  return out;
}
export const buffersIn = o => Object.values(o).flatMap(l => Object.values(l));
