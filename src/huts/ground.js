// The ground at the huts, for whoever draws it: where to leave it out, where it is higher, lower or of another colour than the survey says, how much sky the hut takes from it.
// One small array texture (one sampler): two layers per hut over a square of 2 x HALF metres around it (or around the middle of its own ground).
//   even layer: height above the anchor (m), weight of height and colour, distance to the nearest cut-out edge (m, negative inside), share of the sky the hut leaves free
//   odd layer:  colour (linear reflectance), - ; only where a <id>_ground.json exists
// Use: const g = huts.ground; material.uniforms: { ...g.uniforms }, GROUND_GLSL in the shaders, g.height(x, z, y) on the CPU. g.install(material) does it for src/terrain/material.js as it is today.
import * as THREE from 'three';
export const HALF = 28, SIDE = 448, HUTS = 3;                 // 0.125 m per texel

export const GROUND_GLSL = /* glsl */`
#ifndef HUT_GROUND
#define HUT_GROUND
uniform highp sampler2DArray uHutGround; uniform vec4 uHutAt[${HUTS}];      // centre x, z; height of the anchor; 1 = present, 2 = cut out where the hut stands
int hutHere(vec2 p, out vec3 at) { at = vec3(0); for (int i = 0; i < ${HUTS}; i++) { vec2 d = p - uHutAt[i].xy; if (uHutAt[i].w > 0.5 && max(abs(d.x), abs(d.y)) < ${(HALF - 0.2).toFixed(1)}) { at = vec3(d / ${(HALF * 2).toFixed(1)} + 0.5, float(i * 2)); return i; } } return -1; }
// Height of the ground (vertex shader): the survey's y, changed where the hut brings its own ground
float hutHeight(vec2 p, float y) { vec3 at; int i = hutHere(p, at); if (i < 0) return y; vec4 q = textureLod(uHutGround, at, 0.0); return mix(y, uHutAt[i].z + q.r, q.g); }
// The same for a mesh with gap metres between its vertices. The straight edges of a coarse one would stand above a steep cut beside the hut and hide its front, for as long
// as the finest ground is on its way: there each vertex takes the lowest ground of its surroundings. The finest mesh (gap 1 m) is not changed
float hutHeight(vec2 p, float y, float gap) {
  vec3 at; int i = hutHere(p, at); if (i < 0) return y; vec4 q = textureLod(uHutGround, at, 0.0); float r = (gap - 1.0) * 0.8, own = mix(y, uHutAt[i].z + q.r, q.g);
  if (uHutAt[i].w < 1.5) own = mix(own, min(own, uHutAt[i].z - 0.3), smoothstep(0.1, 0.7, -q.b));      // no hole yet, because the full model is still loading: no heap of earth in the porch of the simple one either
  if (r <= 0.0) return own; float near = 1.0 - smoothstep(9.0, 16.0, q.b); if (near <= 0.0) return own;
  float low = own; for (int k = 0; k < 48; k++) { int c = k < 24 ? k : k + 1; vec4 s = textureLod(uHutGround, at + vec3(vec2(float(c % 7) - 3.0, float(c / 7) - 3.0) * r / ${(3 * 2 * HALF).toFixed(1)}, 0.0), 0.0); if (s.g > 0.5) low = min(low, uHutAt[i].z + s.r); }
  return mix(own, low, near); }
// Everything a fragment needs. Returns false where no ground may be drawn. sky: multiply the sky visibility with it. n: normal, turned where the height was changed
bool hutGround(vec2 p, inout vec3 colour, inout vec3 n, out float sky, out float own) {
  vec3 at; sky = 1.0; own = 0.0; int i = hutHere(p, at); if (i < 0) return true; vec4 q = textureLod(uHutGround, at, 0.0); if (q.b < 0.0 && uHutAt[i].w > 1.5) return false; sky = q.a; own = q.g; if (own <= 0.0) return true;
  float e = ${(1 / SIDE).toFixed(6)}, m = ${(4 * HALF / SIDE).toFixed(4)}; vec2 g = vec2(textureLod(uHutGround, at + vec3(e, 0, 0), 0.0).r - textureLod(uHutGround, at - vec3(e, 0, 0), 0.0).r, textureLod(uHutGround, at + vec3(0, e, 0), 0.0).r - textureLod(uHutGround, at - vec3(0, e, 0), 0.0).r) / m;
  n = normalize(mix(n, normalize(vec3(-g.x, 1.0, -g.y)), own)); colour = mix(colour, textureLod(uHutGround, at + vec3(0, 0, 1), 0.0).rgb, own); return true; }
#endif
`;
const LIN = i => { const s = i / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };

export class HutGround {
  constructor(renderer) { this.data = new Uint16Array(SIDE * SIDE * 4 * HUTS * 2); this.y = []; const t = this.texture = new THREE.DataArrayTexture(this.data, SIDE, SIDE, HUTS * 2); Object.assign(t, { format: THREE.RGBAFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, colorSpace: THREE.NoColorSpace }); this.uniforms = { uHutGround: { value: t }, uHutAt: { value: Array.from({ length: HUTS }, () => new THREE.Vector4()) } }; }
  // hut: {at, cutouts (world), tops, box}; own: <id>_ground.json or null
  async add(i, hut, base, own) {
    const F = THREE.DataUtils.toHalfFloat, n = SIDE, ox = own ? own.x0 + own.size / 2 : 0, oz = own ? own.z0 + own.size / 2 : 0, s = 2 * HALF / n, a = i * 2 * n * n * 4, b = a + n * n * 4, D = this.data, Y = new Float32Array(n * n), W = new Float32Array(n * n), cuts = hut.cutouts.map(c => c.map(([x, z]) => [x - hut.at.x, z - hut.at.z]));
    if (own) try { const [h, c] = await Promise.all([read16(base + own.height), readColour(base + own.colour)]); for (let k = 0, j = 0; j < n; j++) for (let q = 0; q < n; q++, k++) { const u = ((q + 0.5) * s - HALF + ox - own.x0) / own.size, v = ((j + 0.5) * s - HALF + oz - own.z0) / own.size; if (u < 0 || v < 0 || u > 1 || v > 1) continue; W[k] = c.at(u, v, 3) / 255; Y[k] = own.h0 + (own.h1 - own.h0) * h.at(u, v); for (let e = 0; e < 3; e++) D[b + k * 4 + e] = F(LIN(c.at(u, v, e))); } } catch (e) { console.warn('huts: own ground missing', e.message); W.fill(0); }
    const T = hut.tops, walls = (hut.plan?.walls || []).filter(w => w.y0 < 0.8 && w.y1 > 1.3), near = T ? [T.x0 - 6, T.z0 - 6, T.x0 + T.w * T.s + 6, T.z0 + T.h * T.s + 6] : [0, 0, 0, 0];
    for (let k = 0, j = 0; j < n; j++) for (let q = 0; q < n; q++, k++) {
      const x = (q + 0.5) * s - HALF + ox, z = (j + 0.5) * s - HALF + oz; let d = 99; for (const c of cuts) d = Math.min(d, distance(c, x, z)); D[a + k * 4] = F(Y[k]); D[a + k * 4 + 1] = F(W[k]); D[a + k * 4 + 2] = F(d);
      let sky = 1; if (T && x > near[0] && z > near[1] && x < near[2] && z < near[3]) {      // 12 directions: how far down the hut hides the sky; below a roof: how much shows between eaves and ground
        const y0 = W[k] > 0.5 ? Y[k] : 0, top = (X, Z) => { const u = Math.floor((X - T.x0) / T.s), v = Math.floor((Z - T.z0) / T.s); return u < 0 || v < 0 || u >= T.w || v >= T.h ? -1e9 : T.y[v * T.w + u]; }, under = top(x, z) > y0 + 1; let sum = 0;
        for (let g = 0; g < 12; g++) { const cx = Math.cos(g * 0.5236 + 0.2), cz = Math.sin(g * 0.5236 + 0.2);
          if (under) { let r = 0.2, y = top(x, z), t; while (r < 9 && (t = top(x + cx * r, z + cz * r)) > y0 + 1) { y = t; r += 0.25; } const H = Math.max(y - y0 - 0.2, 0); if (!walls.some(w => crosses(x, z, x + cx * r, z + cz * r, w.a, w.b))) sum += H * H / (H * H + r * r); }
          else { let hi = 0; for (let r = 0.25; r < 9; r *= 1.35) { const y = top(x + cx * r, z + cz * r); if (y > -1e8) hi = Math.max(hi, (y - y0) / r); } sum += 1 / (1 + hi * hi); } }
        sky = 0.28 + 0.72 * sum / 12; }                                    // walls and ground around give back about a quarter of the light
      D[a + k * 4 + 3] = F(sky);
    }
    this.y[i] = { x: hut.at.x + ox, y: hut.at.y, z: hut.at.z + oz, Y, W, C: own && b, any: !!own }; this.uniforms.uHutAt.value[i].set(hut.at.x + ox, hut.at.z + oz, hut.at.y, 1); this.texture.needsUpdate = true;
  }
  // The hole for the hut: open only while the full model stands in it on fine ground; the far one has no foundations
  open(i, on) { const v = this.uniforms.uHutAt.value[i]; if (v.w > 0 && (v.w > 1.5) !== on) { v.w = on ? 2 : 1; return true; } return false; }
  // The same change of height for feet and camera
  height(x, z, y) { for (const h of this.y) { if (!h?.any) continue; const u = (x - h.x + HALF) / (2 * HALF) * SIDE - 0.5, v = (z - h.z + HALF) / (2 * HALF) * SIDE - 0.5; if (u < 0 || v < 0 || u >= SIDE - 1 || v >= SIDE - 1) continue; const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * SIDE + i, L = A => (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + SIDE] * (1 - a) + A[k + SIDE + 1] * a) * b, w = L(h.W); return w > 0 ? y + (h.y + L(h.Y) - y) * w : y; } return y; }
  // Whoever asks the tiles for heights or colours (plants, feet) gets the new ground too
  serve(tiles) {
    if (tiles.hutGround) return; tiles.hutGround = this; const part = tiles.part.bind(tiles), done = new WeakSet();
    tiles.part = async (n, p, priority) => { const r = await part(n, p, priority); if (!r || (p !== 'h' && p !== 'c' && p !== 'm') || !this.y.some(h => h?.any && h.x + HALF > n.x && h.x - HALF < n.x + n.size && h.z + HALF > n.z && h.z - HALF < n.z + n.size)) return r;
      if (p === 'h') { if (!done.has(r)) { done.add(r); const s = n.size / 256; for (let j = 0, k = 0; j < 259; j++) for (let i = 0; i < 259; i++, k++) r[k] = this.height(n.x + (i - 1) * s, n.z + (j - 1) * s, r[k]); } return r; }
      const c = new OffscreenCanvas(r.width, r.height), g = c.getContext('2d', SLOW); g.globalCompositeOperation = 'copy'; g.drawImage(r, 0, 0); g.globalCompositeOperation = p === 'm' ? 'source-atop' : 'source-over'; for (const h of this.y) if (h?.any) { const k = r.width / n.size; g.drawImage(p === 'm' ? this.masks(h) : this.picture(h), (h.x - HALF - n.x) * k, (h.z - HALF - n.z) * k, 2 * HALF * k, 2 * HALF * k); } r.close?.(); return createImageBitmap(c, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); };
  }
  picture(h) { if (h.pic) return h.pic; const c = h.pic = new OffscreenCanvas(SIDE, SIDE), g = c.getContext('2d', SLOW), I = g.createImageData(SIDE, SIDE), f = THREE.DataUtils.fromHalfFloat; for (let k = 0; k < SIDE * SIDE; k++) { for (let e = 0; e < 3; e++) { const v = f(this.data[h.C + k * 4 + e]); I.data[k * 4 + e] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) + 0.5; } I.data[k * 4 + 3] = h.W[k] * 255 + 0.5; } g.putImageData(I, 0, 0); return c; }
  // What grows and lies there (rock, scree, wood): grey ground is gravel, brown ground is bare, the rest is turf. Otherwise grass would shade the gravel of a terrace
  masks(h) { if (h.mask) return h.mask; const c = h.mask = new OffscreenCanvas(SIDE, SIDE), g = c.getContext('2d', SLOW), I = g.createImageData(SIDE, SIDE), f = THREE.DataUtils.fromHalfFloat; for (let k = 0; k < SIDE * SIDE; k++) { const o = h.C + k * 4, a = f(this.data[o]), b = f(this.data[o + 1]), d = f(this.data[o + 2]), grey = (d / (a + b + d + 1e-4) - 0.22) / 0.06, soil = (a / (b + 1e-4) - 0.92) / 0.16, t = Math.min(Math.max(grey, soil, 0), 1); I.data[k * 4 + 1] = 255 * t; I.data[k * 4 + 3] = h.W[k] * 255; } g.putImageData(I, 0, 0); return c; }
  // Puts all of this into the terrain's material (as written on 23 Dec 2026). False if its text no longer has the four places
  install(material) {
    if (material.fragmentShader.includes('hutGround')) return true; const v = material.vertexShader, f = material.fragmentShader, A = 'vRel = curve(vWorld)', B = 'void main() {\n  // ---- What the survey knows', C = '\n  // ---- What the ground is made of', D = 'skyVis *= ao * (1.0 - canopyShade(vWorld));'; if (!v.includes(A) || !f.includes(B) || !f.includes(C) || !f.includes(D)) return false;
    const H = 'vWorld.y = hutHeight(vWorld.xz, vWorld.y, iPlace.z * 2.0 * (1.0 + fold(q))); ';
    material.vertexShader = v.replace('void main() {', GROUND_GLSL + 'void main() {').replace(A, H + A); material.fragmentShader = f.replace(B, GROUND_GLSL + B).replace(C, '\n  float hutSky, hutOwn; if (!hutGround(vWorld.xz, c, N, hutSky, hutOwn)) discard; m.rgb *= 1.0 - hutOwn; m.g += 0.6 * hutOwn; wet = mix(wet, vec4(vec3(0.502), 0.0), hutOwn);' + C).replace(D, D + ' skyVis *= hutSky;'); Object.assign(material.uniforms, this.uniforms);
    const s = material.userData.shadow; if (s) { const p = 'gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);'; if (s.vertexShader.includes(p)) { s.vertexShader = s.vertexShader.replace('void main() {', GROUND_GLSL + 'out vec2 vHut; void main() {').replace(p, H + 'vHut = vWorld.xz; ' + p); s.fragmentShader = 'precision highp sampler2DArray;\n' + GROUND_GLSL + 'in vec2 vHut; out vec4 o; void main() { vec3 at; int i = hutHere(vHut, at); if (i >= 0 && uHutAt[i].w > 1.5 && textureLod(uHutGround, at, 0.0).b < 0.0) discard; o = vec4(1.0); }'; Object.assign(s.uniforms, this.uniforms); s.needsUpdate = true; } } material.needsUpdate = true; return true;
  }
  dispose() { this.texture.dispose(); }
}
const SLOW = { willReadFrequently: true };      // kept in main memory: read back from the graphics chip, each of these small pictures held the page up for 6 to 80 ms
const side = (a, b, x, z) => (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]);
const crosses = (x, z, X, Z, a, b) => side(a, b, x, z) * side(a, b, X, Z) < 0 && side([x, z], [X, Z], ...a) * side([x, z], [X, Z], ...b) < 0;
function distance(c, x, z) { let d = 1e9, inside = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) { const a = c[j], b = c[i], ux = b[0] - a[0], uz = b[1] - a[1], t = Math.min(Math.max(((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz || 1), 0), 1); d = Math.min(d, Math.hypot(x - a[0] - ux * t, z - a[1] - uz * t)); if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside; } return inside ? -d : d; }
async function readColour(url) { const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, b.width, b.height).data, w = b.width, h = b.height; b.close(); return { at: bilinear(d, w, h, 4) }; }
const bilinear = (d, w, h, ch) => (u, v, c = 0) => { const x = Math.min(Math.max(u * w - 0.5, 0), w - 1.001), y = Math.min(Math.max(v * h - 0.5, 0), h - 1.001), i = x | 0, j = y | 0, a = x - i, b = y - j, k = (j * w + i) * ch + c, r = w > 1 ? ch : 0, s = h > 1 ? w * ch : 0; return (d[k] * (1 - a) + d[k + r] * a) * (1 - b) + (d[k + s] * (1 - a) + d[k + s + r] * a) * b; };
// A 16 bit grey PNG by hand, because canvases have only 8 bits
async function read16(url) {
  const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status); const b = new Uint8Array(await r.arrayBuffer()), V = new DataView(b.buffer); let at = 8, w, h, bits, type; const parts = [];
  while (at < b.length) { const n = V.getUint32(at), t = String.fromCharCode(...b.subarray(at + 4, at + 8)); if (t === 'IHDR') { w = V.getUint32(at + 8); h = V.getUint32(at + 12); bits = b[at + 16]; type = b[at + 17]; } if (t === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + n)); at += 12 + n; } if (bits !== 16 || type !== 0) throw new Error('not a 16 bit grey PNG');
  const d = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), row = w * 2, out = new Float32Array(w * h), cur = new Uint8Array(row), up = new Uint8Array(row);
  for (let y = 0; y < h; y++) { const o = y * (row + 1), f = d[o]; for (let x = 0; x < row; x++) { const a = x > 1 ? cur[x - 2] : 0, u = up[x], c = x > 1 ? up[x - 2] : 0; let p = 0; if (f === 1) p = a; else if (f === 2) p = u; else if (f === 3) p = a + u >> 1; else if (f === 4) { const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; } cur[x] = d[o + 1 + x] + p; } for (let x = 0; x < w; x++) out[y * w + x] = (cur[x * 2] << 8 | cur[x * 2 + 1]) / 65535; up.set(cur); }
  return { at: bilinear(out, w, h, 1) };
}
