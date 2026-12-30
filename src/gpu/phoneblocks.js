// Compressed textures for the graphics chips of phones, which mostly do not know BC7 and BC5 (terrain/decode.js). Same size: 16 bytes for 4x4 pixels.
//   astc: colour, one line through the colours of 4x4 pixels, 8 steps, 8 bits per channel
// Pairs (slopes, bumps) stay as they are there: the format for them, RG11 EAC, comes out wrong in Safari as soon as a picture has levels or is sent in strips (iOS 27 simulator, December 2026)
// The sRGB kind of the format is out too: that Safari writes every smaller level into the largest one. So colours go in as plain numbers, and the shaders turn them into light: `defines: {...PLAIN}`, inked()
export const PLAIN = {};
export const INKED_GLSL = /* glsl */`
#ifdef PLAIN
vec4 inked(vec4 c) { return vec4(mix(c.rgb / 12.92, pow((c.rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c.rgb)), c.a); }
#else
#define inked(c) (c)
#endif
`;
const ASTC = 0x93B0;                                       // COMPRESSED_RGBA_ASTC_4x4
// Which formats this chip takes: {colour: 'bc7' | 'astc' | false, pair: 'bc5' | false, f: {colour, plain, pair}}
export function formatsOf(gl) {
  const c = gl.getExtension('EXT_texture_compression_bptc'), p = gl.getExtension('EXT_texture_compression_rgtc'), a = !c && gl.getExtension('WEBGL_compressed_texture_astc'); if (a) PLAIN.PLAIN = 1;
  return { colour: c ? 'bc7' : a ? 'astc' : false, pair: p ? 'bc5' : false, f: { colour: c ? c.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT : a ? ASTC : 0, plain: c ? c.COMPRESSED_RGBA_BPTC_UNORM_EXT : a ? ASTC : 0, pair: p ? p.COMPRESSED_RED_GREEN_RGTC2_EXT : 0 } };
}

const W3 = [0, 9, 18, 27, 37, 46, 55, 64], NEAR = new Uint8Array(1025); for (let i = 0; i <= 1024; i++) { let b = 0; for (let k = 1; k < 8; k++) if (Math.abs(W3[k] * 16 - i) < Math.abs(W3[b] * 16 - i)) b = k; NEAR[i] = b; }
const FLIP = [0, 4, 2, 6, 1, 5, 3, 7];                     // three bits read backwards: the weights fill the block from its end
const R = new Float32Array(16), G = new Float32Array(16), B = new Float32Array(16), IX = new Uint8Array(16);
export function astc(px, n, out, at) {                     // px: RGBA; out: Uint32Array; at: index of the first word
  const blocks = Math.max(1, n >> 2), q = v => v <= 0 ? 0 : v >= 255 ? 255 : v + 0.5 | 0;
  for (let by = 0; by < blocks; by++) for (let bx = 0; bx < blocks; bx++, at += 4) {
    let mr = 0, mg = 0, mb = 0;
    for (let y = 0, k = 0; y < 4; y++) { const row = Math.min(by * 4 + y, n - 1) * n; for (let x = 0; x < 4; x++, k++) { const p = (row + Math.min(bx * 4 + x, n - 1)) * 4; mr += R[k] = px[p]; mg += G[k] = px[p + 1]; mb += B[k] = px[p + 2]; } }
    mr /= 16; mg /= 16; mb /= 16; let rr = 0, gg = 0, bb = 0, rg = 0, rb = 0, gb = 0;
    for (let k = 0; k < 16; k++) { const r = R[k] - mr, g = G[k] - mg, b = B[k] - mb; rr += r * r; gg += g * g; bb += b * b; rg += r * g; rb += r * b; gb += g * b; }
    let ax = rr + rg + rb + 1e-3, ay = rg + gg + gb + 1e-3, az = rb + gb + bb + 1e-3;
    for (let t = 0; t < 3; t++) { const x = rr * ax + rg * ay + rb * az, y = rg * ax + gg * ay + gb * az, z = rb * ax + gb * ay + bb * az, l = 1 / (Math.sqrt(x * x + y * y + z * z) + 1e-6); ax = x * l; ay = y * l; az = z * l; }
    let lo = 1e9, hi = -1e9; for (let k = 0; k < 16; k++) { const t = (R[k] - mr) * ax + (G[k] - mg) * ay + (B[k] - mb) * az; if (t < lo) lo = t; if (t > hi) hi = t; }
    let r0 = q(mr + ax * lo), g0 = q(mg + ay * lo), b0 = q(mb + az * lo), r1 = q(mr + ax * hi), g1 = q(mg + ay * hi), b1 = q(mb + az * hi);
    if (r1 + g1 + b1 < r0 + g0 + b0) { let s = r0; r0 = r1; r1 = s; s = g0; g0 = g1; g1 = s; s = b0; b0 = b1; b1 = s; }      // the darker end comes first, or the decoder takes it for another way of writing colours
    const dr = r1 - r0, dg = g1 - g0, db = b1 - b0, dd = dr * dr + dg * dg + db * db, f = dd > 0 ? 1024 / dd : 0;
    for (let k = 0; k < 16; k++) { const t = ((R[k] - r0) * dr + (G[k] - g0) * dg + (B[k] - b0) * db) * f; IX[k] = FLIP[NEAR[t <= 0 ? 0 : t >= 1024 ? 1024 : t | 0]]; }
    out[at] = 0x53 | 8 << 13 | r0 << 17 | r1 << 25; out[at + 1] = r1 >> 7 | g0 << 1 | g1 << 9 | b0 << 17 | b1 << 25;
    out[at + 3] = IX[0] << 29 | IX[1] << 26 | IX[2] << 23 | IX[3] << 20 | IX[4] << 17 | IX[5] << 14 | IX[6] << 11 | IX[7] << 8 | IX[8] << 5 | IX[9] << 2 | IX[10] >> 1;
    out[at + 2] = b1 >> 7 | (IX[10] & 1) << 31 | IX[11] << 28 | IX[12] << 25 | IX[13] << 22 | IX[14] << 19 | IX[15] << 16;
  }
  return at;
}
