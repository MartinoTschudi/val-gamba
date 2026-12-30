// Rock of the loose stones on phones (blocks, stones in the turf, stones of the stream): one small picture, tools/cover/stone_small.py, instead of the scans of the ground, which phones do not load.
// It is laid on in the stone's own directions: broken plates and bands on the sides, across the layers of the gneiss, scars and lichen on the faces along which it split
import * as THREE from 'three'; import { bytes } from '../core/bytes.js';
const S = 512, SLOPE = 14 / 127 / (2 * 1500 / S) * 127.5, { min, max, imul } = Math;      // steps of height (14 mm = 127) between two neighbours, the picture is 1.5 m wide -> slope, 1 = 127.5
let once;
export const smallRock = assets => once ??= bytes(assets + 'cover/stone.webp').then(b => new Blob([b], { type: 'image/webp' })).then(unpack).catch(e => { console.warn('Stones stay plain: ' + e.message); return texture(new Uint8Array([128, 128, 123, 128, 128, 128, 123, 128]), 1); });
const texture = (data, size) => { const t = new THREE.DataArrayTexture(data, size, size, 2); Object.assign(t, { format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4, needsUpdate: true }); t.userData.once = true; return t; };
// Height, tone and lichen side by side -> slopes, tone, lichen. The finest grain is chance added here: it would be most of the download
async function unpack(blob) {
  const b = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = S * 3; c.height = S * 2; const g = c.getContext('2d', { willReadFrequently: true, alpha: false }); g.drawImage(b, 0, 0); b.close(); const D = g.getImageData(0, 0, S * 3, S * 2).data, O = new Uint8Array(S * S * 8); c.width = c.height = 0;
  for (let k = 0, o = 0, r = 7; k < 2; k++) for (let y = 0; y < S; y++) for (let x = 0, w = (k * S + y) * S * 3, up = (k * S + (y + S - 1) % S) * S * 3, down = (k * S + (y + 1) % S) * S * 3; x < S; x++, o += 4) {
    r = imul(r, 1664525) + 1013904223 | 0; const a = (r >>> 24) / 255 - .5, e = (r >>> 16 & 255) / 255 - .5; O[o] = 127.5 + (D[(w + (x + 1) % S) * 4] - D[(w + (x + S - 1) % S) * 4]) * SLOPE + a * 30; O[o + 1] = 127.5 + (D[(down + x) * 4] - D[(up + x) * 4]) * SLOPE + e * 30; O[o + 2] = max(min(D[(w + S + x) * 4] * (1 + a * .8), 255), 0); O[o + 3] = D[(w + S * 2 + x) * 4];
  }
  return texture(O, S);
}
// rock(place in the stone's own directions, its derivatives, how much each axis faces the pixel, 1 close by) -> tone (1 = mean), lichen (-1 black, 1 pale), and the same of large patches, -1..1; g: slope
export const ROCK = /* glsl */`uniform sampler2DArray uStone;
vec3 lay(vec3 q, int k) { return k == 0 ? vec3(q.zy, 0.0) : k == 1 ? vec3(q.xz, 1.0) : vec3(q.xy, 0.0); }
vec3 lean(vec2 s, int k) { s = s * 2.0 - 1.0; return k == 0 ? vec3(0, s.y, s.x) : k == 1 ? vec3(s.x, 0, s.y) : vec3(s.x, s.y, 0); }
vec4 rock(vec3 p, vec3 dx, vec3 dy, vec3 a, float close, out vec3 g) {
  int i = a.x > a.y ? a.x > a.z ? 0 : 2 : a.y > a.z ? 1 : 2, j = i == 0 ? a.y > a.z ? 1 : 2 : i == 1 ? a.x > a.z ? 0 : 2 : a.x > a.y ? 0 : 1; float part = 0.5 * smoothstep(0.55, 1.0, a[j] / max(a[i], 1e-6));      // the side that faces it most, and towards an edge the next one
  vec4 t = textureGrad(uStone, lay(p, i), lay(dx, i).xy, lay(dy, i).xy); g = lean(t.rg, i); if (part > 0.0) { vec4 q = textureGrad(uStone, lay(p, j), lay(dx, j).xy, lay(dy, j).xy); g = mix(g, lean(q.rg, j), part); t = mix(t, q, part); }
  t.b *= 2.08; if (close > 0.0) { vec4 q = textureGrad(uStone, lay(p, i) * vec3(4.7, 4.7, 1.0), lay(dx, i).xy * 4.7, lay(dy, i).xy * 4.7); t.b *= mix(1.0, q.b * 2.08, close); g += lean(q.rg, i) * 0.6 * close; }
  vec4 wide = texture(uStone, vec3(p.xz * 0.17 + p.y * vec2(0.13, 0.19) + 0.37, 1.0)); return vec4(t.b, t.a * 2.0 - 1.0, wide.b * 2.08 - 1.0, wide.a * 2.0 - 1.0);
}
`;
