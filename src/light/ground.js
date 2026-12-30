// Loads the baked height and cover maps (tools/pipeline/light_maps.py) into two textures.
import * as THREE from 'three';
import { FULL, RINGS } from './maps.js';

async function inflate(bytes) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
// One block of rows into the big array; undoes predictor, zigzag and the split into bytes as in the terrain tiles
function unpack(raw, w, h, base, step, out, at, stride) {
  const n = w * h, q = new Int32Array(n);
  for (let j = 0, i = 0; j < h; j++) for (let x = 0, o = at + j * stride; x < w; x++, i++, o++) { const u = raw[i] | raw[n + i] << 8, d = u & 1 ? -(u + 1 >> 1) : u >> 1; q[i] = d + (x && j ? q[i - 1] + q[i - w] - q[i - w - 1] : x ? q[i - 1] : j ? q[i - w] : 0); out[o] = (q[i] + base) * step; }
}
const get = async (url, how) => { try { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); return await r[how](); } catch (e) { throw new Error('A light map did not load: ' + url + ' (' + e.message + ')'); } };

export class Ground {
  constructor(renderer, div) { this.renderer = renderer; this.div = div; this.w = FULL[0] / div; this.h = FULL[1] / div; this.smooth = !!renderer.getContext().getExtension('OES_texture_float_linear'); }
  async load(base, progress = () => {}) {
    const { div, w, h } = this, meta = (await get(base + 'height.json', 'json')).files[div], [bin, cover, far] = await Promise.all([get(`${base}height${div}.bin`, 'arrayBuffer'), get(`${base}cover${div}.webp`, 'blob'), get(`${base}snowfar1.webp`, 'blob').catch(() => null)]);      // without the snow map of the ring only its detail is missing
    const data = new Float32Array(w * h * 2), bitmap = await createImageBitmap(cover, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); let done = 0; const total = Object.values(meta).reduce((s, m) => s + m.parts.length, 0);
    for (const [name, m] of Object.entries(meta)) {
      const ring = RINGS.find(r => r.name === name), at = ring ? w * h + ring.at[1] / div * w + ring.at[0] / div : 0; let y = 0;
      for (const [offset, length, first, rows] of m.parts) { unpack(await inflate(new Uint8Array(bin, offset, length)), m.w, rows, first, m.step, data, at + y * w, w); y += rows; progress(++done / total); }
    }
    if (far) this.#snow(await createImageBitmap(far, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), data.subarray(w * h));
    const t = this.height = new THREE.DataArrayTexture(data, w, h, 2), filter = this.smooth ? THREE.LinearFilter : THREE.NearestFilter; Object.assign(t, { format: THREE.RedFormat, type: THREE.FloatType, minFilter: filter, magFilter: filter, generateMipmaps: false, colorSpace: THREE.NoColorSpace, needsUpdate: true });
    const c = this.cover = new THREE.Texture(bitmap); Object.assign(c, { flipY: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace, premultiplyAlpha: false, needsUpdate: true });
    this.renderer.initTexture(t); this.renderer.initTexture(c); t.image.data = null;            // the graphics chip has them now
  }
  // The snow map of the first ring (16 m, metres by which the snow line lies lower) uses the free strip beside the rings: western half above, eastern half below, 512 columns each
  #snow(bitmap, rings) {
    const N = 1024, c = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }), q = this.div; c.drawImage(bitmap, 0, 0); bitmap.close(); const a = c.getImageData(0, 0, N, N).data, x0 = 2048 / q, n = 512 / q;
    for (let half = 0; half < 2; half++) for (let j = 0; j < N / q; j++) for (let i = 0; i < n; i++) { let s = 0; for (let y = 0; y < q; y++) for (let x = 0; x < q; x++) s += a[((j * q + y) * N + half * 512 + i * q + x) * 4]; rings[(half * N / q + j) * this.w + x0 + i] = (s / (q * q) - 128) * 5; }
  }
  dispose() { this.height?.dispose(); this.cover?.dispose(); }
}
