// GPU memory of the terrain: texture arrays in which a node owns one layer. Heights are small and kept for every node of the tree,
// pictures (colour, relief, masks) are large and kept only for what is or was just seen. Allocated once, filled in small steps.
import * as THREE from 'three'; import { formatsOf } from '../gpu/phoneblocks.js';

export const STEPS = 12;
const chainBytes = (n, bytesPerPixel) => { let s = 0; for (; n >= 1; n >>= 1) s += n * n * bytesPerPixel; return s; };

export class Pool {
  // size: pixels per side of colour and relief (1024 or 512); layers: how many pictures fit; shapes: how many height fields
  constructor(renderer, size, layers, shapes) {
    const gl = this.gl = renderer.getContext(); this.renderer = renderer; this.size = size;
    const pack = formatsOf(gl); this.bc = { color: pack.colour, pair: pack.pair };
    const per = (pack.colour ? 1 : 4) * size * size * 1.334 + (pack.pair ? 1 : 2) * size * size * 1.334 + 2 * 256 * 256 * 4 * 1.334; this.bytesPerLayer = per;
    this.layers = layers = Math.min(layers, gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)); this.bytes = per * layers + 259 * 259 * 2 * shapes;
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic'), full = Math.log2(size) + 1;
    const make = (format, w, levels, linear, af, layers) => {
      const t = gl.createTexture(), T = gl.TEXTURE_2D_ARRAY; renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(T, t); gl.texStorage3D(T, levels, format, w, w, layers);
      gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST);
      if (aniso && af > 1) gl.texParameterf(T, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(af, renderer.capabilities.getMaxAnisotropy())); return t;
    };
    this.color = make(pack.f.colour || gl.SRGB8_ALPHA8, size, full, true, 8, layers); this.relief = make(pack.f.pair || gl.RG8, size, full, true, 4, layers);
    this.masks = make(gl.RGBA8, 256, 9, true, 2, layers); this.wet = make(gl.RGBA8, 256, 9, true, 1, layers); this.heights = make(gl.R16UI, 259, 1, false, 1, shapes); renderer.state.unbindTexture();
    const ext = t => { const e = new THREE.ExternalTexture(t); e.isDataArrayTexture = true; e.needsUpdate = false; return e; };
    this.textures = { color: ext(this.color), relief: ext(this.relief), masks: ext(this.masks), wet: ext(this.wet), heights: ext(this.heights) };
    this.free = Array.from({ length: layers }, (_, i) => layers - 1 - i); this.freeShapes = Array.from({ length: shapes }, (_, i) => shapes - 1 - i); this.formats = { color: pack.f.colour, relief: pack.f.pair };
  }
  // One of the STEPS of an upload; about 0.35 MB at most (compressed), so that a frame can take as many as its budget allows: a large piece may block the page for 10 to 18 ms. Returns the bytes sent.
  upload(layer, step, d) {
    const { gl, renderer, size } = this, T = gl.TEXTURE_2D_ARRAY, st = renderer.state; st.activeTexture(gl.TEXTURE0);
    st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 1); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); st.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0);
    // part 0 to 3: a quarter of the largest level each, 4: all smaller levels, undefined: everything
    const chain = (tex, buf, n, format, plain, ch, part) => { st.bindTexture(T, tex); let at = 0, sent = 0; if (part < 4) { const h = n >> 2, b = format ? (n >> 2) * (h >> 2) * 16 : n * h * ch, d = new Uint8Array(buf, part * b, b); if (format) gl.compressedTexSubImage3D(T, 0, 0, part * h, layer, n, h, 1, format, d); else gl.texSubImage3D(T, 0, 0, part * h, layer, n, h, 1, plain, gl.UNSIGNED_BYTE, d); return b; }
      if (part === 4) { at = format ? (n >> 2) ** 2 * 16 : n * n * ch; } for (let l = part === 4 ? 1 : 0, m = n >> l; m >= 1; m >>= 1, l++) { if (format) { const b = Math.max(1, m >> 2) ** 2 * 16; gl.compressedTexSubImage3D(T, l, 0, 0, layer, m, m, 1, format, new Uint8Array(buf, at, b)); at += b; sent += b; } else { const b = m * m * ch; gl.texSubImage3D(T, l, 0, 0, layer, m, m, 1, plain, gl.UNSIGNED_BYTE, new Uint8Array(buf, at, b)); at += b; sent += b; } } return sent; };
    if (step < 5) return chain(this.color, d.c, size, this.formats.color, gl.RGBA, 4, step);
    if (step < 10) return chain(this.relief, d.r, size, this.formats.relief, gl.RG, 2, step - 5);
    return step === 10 ? chain(this.masks, d.m, 256, 0, gl.RGBA, 4) : chain(this.wet, d.w, 256, 0, gl.RGBA, 4);
  }
  uploadShape(layer, h) { const { gl } = this, T = gl.TEXTURE_2D_ARRAY, st = this.renderer.state; st.activeTexture(gl.TEXTURE0); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 2); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); st.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0); st.bindTexture(T, this.heights); gl.texSubImage3D(T, 0, 0, 0, layer, 259, 259, 1, gl.RED_INTEGER, gl.UNSIGNED_SHORT, h); return h.byteLength; }
  dispose() { for (const t of [this.color, this.relief, this.masks, this.wet, this.heights]) this.gl.deleteTexture(t); }
}
