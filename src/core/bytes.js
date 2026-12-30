// Loads a binary file. tools/publish.mjs and tools/online.py pack files that shrink well: four letters, 'VGZ1' or 'VGZ2', then raw deflate. Everything else comes through unchanged. Works in workers too.
import './lasting.js';
const inflate = b => new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
export async function unpack(b) {
  const h = new Uint8Array(b, 0, Math.min(4, b.byteLength)); if (h[0] !== 86 || h[1] !== 71 || h[2] !== 90 || h[3] !== 49 && h[3] !== 50) return b; const r = await inflate(new Uint8Array(b, 4)); if (h[3] === 49) return r;
  // VGZ2 is a file taken apart into columns, see tools/online/pack.py: [at, count, stride, width, step]; step 0 holds values, step k zigzag differences to the value k places before
  const raw = new Uint8Array(r), size = new DataView(r).getUint32(0, true), { n, s } = JSON.parse(new TextDecoder().decode(new Uint8Array(r, 4, size))), out = new Uint8Array(n); let o = 4 + size, t0 = performance.now();
  for (const [at, count, stride, width, step] of s) {
    if (width === 1 && stride === 1 && !step) { out.set(raw.subarray(o, o + count), at); o += count; continue; }
    const v = new Uint32Array(count); for (let p = 0; p < width; p++) for (let i = 0, k = p * 8; i < count; i++) v[i] |= raw[o++] << k;
    if (step) for (let i = 0; i < count; i++) v[i] = (v[i] >>> 1 ^ -(v[i] & 1)) + (i < step ? 0 : v[i - step]);
    for (let p = 0; p < width; p++) for (let i = 0, q = at + p, k = p * 8; i < count; i++, q += stride) out[q] = v[i] >>> k;
    if (performance.now() - t0 > 8 && typeof document === 'object') { await new Promise(r => setTimeout(r, 0)); t0 = performance.now(); }      // no long pause while somebody flies
  }
  return out.buffer;
}
export async function bytes(url) { const r = await fetch(url); if (!r.ok) throw new Error(url.split('/').pop() + ' did not load (' + r.status + ')'); return unpack(await r.arrayBuffer()); }
