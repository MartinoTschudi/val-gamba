// The blocks and stones in and beside the stream. Place, size, direction and colour of most of them come from the aerial picture of August 2022
// (tools/pipeline/water_stones.py); the ground cover leaves the stream bed to this file. Eight shapes of gneiss (tools/pipeline/water_extra.py), from the broken slab to the worn boulder.
// The picture shows nothing below about half a metre, and where small stones lie close it sees one large one. ESTIMATED therefore: the shape, the tint of each stone, how much smaller
// than its spot it is, and all small stones between the large ones (KIDS of them around each, made when the camera comes near).
import * as THREE from 'three'; import { ROCK } from '../cover/rock.js'; import { FINER } from '../core/small.js';
// REACH: how far a stone of 1 m half length is drawn; NEAR: half length / distance above which the finest and the middle shape are used (520, 84 and 24 triangles)
const REACH = { high: 170, medium: 110, low: 60 }, NEAR = { high: [0.05, 0.012], medium: [0.075, 0.018], low: [0.09, 0.024] }, KIDS = { high: 9, medium: 7, low: 3 }, FAR = { high: 300, medium: 220, low: 110 }, SIZE = 28;      // FAR: the same for small stones, per metre of half length
if (FINER) for (const t of [REACH, NEAR, KIDS, FAR]) t.low = t.medium;
const STEPS = 3, COLS = 2, ROWS = 4, WET = [.12, .22, .32, .42, .60, .75, .89, 1], DRY = [.18, .34, .50, .65, .78, .87, .94, 1];      // chances of the eight shapes, added up, in the water and beside it
// The two files with the places of the stones, read once: the ground cover needs them as well, to put no second block where one lies
let read; export const records = get => read ??= Promise.all([get('extra.json').then(r => r.json()), get('stones.bin').then(r => r.arrayBuffer())]).catch(e => { read = null; throw e; });
export function outlines([info, bin]) { const D = new DataView(bin), out = []; for (const c of info.stones.chunks) for (let i = c.at; i < c.at + c.n; i++) { const o = i * 20, r = (D.getUint8(o + 8) + D.getUint8(o + 9)) / 200; if (r > .3) out.push(c.x + D.getUint16(o, true) / 65535 * 128, c.z + D.getUint16(o + 4, true) / 65535 * 128, r); } return new Float32Array(out); }      // x, z, mean half width of those that are not small
const { cos, sin, min, max, imul, PI } = Math, FLAT = 128, chance = s => { let q = imul(s + 1, 0x9e3779b1) | 0; return () => { q = imul(q ^ q >>> 15, 0x85ebca6b) + 0x6d2b79f5 | 0; return ((q ^ q >>> 13) >>> 0) / 4294967296; }; };
// Tints of single stones, beside the colour the picture has there: share, red, green, blue, darkest, lightest
const TINTS = [[.46, .98, .985, 1.07, .50, .98], [.66, 1.05, .99, .96, .55, 1], [.79, 1.11, .99, .84, .50, .88], [.90, 1.11, .97, .92, .50, .88], [1, 1.03, .99, .98, 1.08, 1.36]];
function tint(c, R, own = 1) { const u = R(), t = TINTS.find(t => u < t[0]), k = t[4] + (t[5] - t[4]) * R(); let o = 0; for (let i = 0; i < 3; i++) o |= min(255, (c >>> 8 * i & 255) * (t[i + 1] ** own * k) ** (1 / 2.2)) << 8 * i; return o; }      // own: a large block shows more of the colour the picture has there
const reach = (s, R, F) => min(R * (.45 + .55 * min(s, 1)), s < .2 ? s * F : 1e9);

const PLACE = /* glsl */`
in vec4 iPos; in vec4 iSize; in vec4 iLook; in vec4 iWater;
uniform vec2 uReach;      // m for a stone of 1 m half length, and per metre for the small ones
mat3 lie(float s, bool flatly) {                     // the block on one of its sides, turned about the vertical: a new shape every time. A slab lies on one of its two faces
  float a = fract(s * 7.13) * 6.2831853, b = floor(fract(s * 3.71) * 6.0) * (flatly ? 3.1415927 : 1.5707963) + 0.2 * (fract(s * 5.3) - 0.5), c = cos(a), d = sin(a), e = cos(b), f = sin(b); mat3 y = mat3(c, 0, -d, 0, 1, 0, d, 0, c);
  mat3 x = fract(s * 11.9) < 0.5 ? mat3(1, 0, 0, 0, e, f, 0, -f, e) : mat3(e, f, 0, -f, e, 0, 0, 0, 1); return x * y;
}
mat3 gBlock;                                         // turns the block's own directions into the world, without its stretching
vec3 stone(out vec3 own, out mat3 turn) {                             // turn: takes the normals of the block's own picture into the world
  float seed = iPos.w, t = iSize.w * 3.14159265, c = cos(t), s = sin(t); mat3 L = lie(seed, iLook.w > 0.4); own = L * position; vec3 r = iSize.xzy * 2.55;
  vec3 at = iPos.xyz; float far = distance(at, uEye), ends = min(uReach.x * (0.45 + 0.55 * min(r.x, 1.0)), r.x < 0.2 ? r.x * uReach.y : 1e6), k = clamp((ends - far) / min(12.0, ends * 0.3), 0.0, 1.0);
  vec3 q = own * r; own *= r; q.y = q.y * 0.75 + r.y * 0.25;                               // half of the block stands in the ground
  // none lies quite level, small ones least of all: tops in one plane look like a pavement
  float w = fract(seed * 17.3) * 6.2831853, g = (0.06 + 0.12 * fract(seed * 23.9)) * (1.0 + 2.2 * smoothstep(0.35, 0.08, r.x)); vec2 h = vec2(cos(w), sin(w)); float cg = cos(g), sg = sin(g); vec3 ax = vec3(h.y, 0.0, -h.x);
  mat3 lean = mat3(cg + ax.x * ax.x * (1.0 - cg), ax.z * sg, ax.x * ax.z * (1.0 - cg), -ax.z * sg, cg, ax.x * sg, ax.x * ax.z * (1.0 - cg), -ax.x * sg, cg + ax.z * ax.z * (1.0 - cg)), Y = lean * mat3(c, 0, s, 0, 1, 0, -s, 0, c);
  q = Y * q; q.y -= sg * min(r.x, r.z) * 0.35; turn = Y * mat3(1.0 / r.x, 0, 0, 0, 1.0 / (r.y * 0.75), 0, 0, 0, 1.0 / r.z) * L; gBlock = Y * L; own = own * L; return at + q * k;
}`;
const VERT = frame => frame + '#define uEye uCamera\n' + PLACE + /* glsl */`
uniform float uLevel; uniform vec3 uShape; flat out mat3 vT, vB; out vec3 vW, vD, vO; out vec4 vC; out vec2 vL; flat out float vTop;
void main() { vec3 o; mat3 t; vec3 w = stone(o, t); vW = w; vT = t; vB = gBlock; vD = position * uShape; vO = o + iPos.w * 7.0; vTop = iSize.z * 2.55; vC = iLook; float base = iPos.y, l = uLevel < 1.0 ? mix(iWater.x, iWater.y, uLevel) : mix(iWater.y, iWater.z, uLevel - 1.0); vL = vec2(l > 0.004 ? w.y - base - l * 2.55 : 9.0, (w.y - base) / max(iSize.z * 2.55, 0.05)); gl_Position = projectionMatrix * viewMatrix * vec4(curve(w), 1.0); }`;
const FRAG = (LIGHT, small) => LIGHT + (small ? 'precision highp sampler2DArray;\n' + ROCK : '') + /* glsl */`
uniform sampler2D uGneiss, uRipple, uBlocks; uniform float uTime, uPixel; uniform vec2 uWhich; flat in mat3 vT, vB; in vec3 vW, vD, vO; in vec4 vC; in vec2 vL; flat in float vTop; out vec4 outColor;
void main() {
  vec3 d = vD / (abs(vD.x) + abs(vD.y) + abs(vD.z)); vec2 o = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  vec2 uv = o * 0.5 + 0.5, wide = fwidth(vD.xz) + fwidth(vD.yy); float lod = clamp(log2(max(max(wide.x, wide.y) * 225.0, 1.0)), 0.0, 5.0), pad = exp2(lod) / 384.0; uv = (clamp(uv, pad, 1.0 - pad) + uWhich) / vec2(${COLS}.0, ${ROWS}.0);
  vec4 m = textureLod(uBlocks, uv, lod); vec3 n = normalize(vT * (m.xyz * 2.0 - 1.0)), a = abs(n * vB); a = pow(a, vec3(4.0)); a /= a.x + a.y + a.z; vec3 p = vO / 0.62; float dist = distance(vW, uCamera);
${small ? `  // Phones: grain, bands and scars from the small picture of the loose stones, which also bends the light, instead of seven looks into two others
  vec3 du = dFdx(vO), dv = dFdy(vO), g; vec4 t = rock(vO * 0.85, du * 0.85, dv * 0.85, abs(normalize(cross(du, dv))), 1.0 - smoothstep(2.0, 7.0, dist), g); vec3 l = n * vB; n = normalize(vB * (l - (g - l * dot(g, l)))); float cave = m.a, n1 = clamp(0.5 + 1.8 * t.z, 0.0, 1.0), n2 = clamp(0.5 + 1.1 * t.w, 0.0, 1.0);
  vec3 c = pow(vC.rgb, vec3(2.2)) * mix(0.94, t.x * 0.94, 0.85) * mix(0.36, 1.16, smoothstep(0.12, 0.60, cave)) * mix(0.70, 1.20, n1); c = mix(c, c * vec3(1.08, 0.99, 0.84), smoothstep(0.62, 0.85, n1) * 0.35);
  float crust = smoothstep(0.25, 0.8, n.y) * smoothstep(0.35, 0.9, vL.x); c = mix(c, vec3(0.20, 0.205, 0.17), max(t.y, 0.0) * crust * 0.6); c = mix(c, vec3(0.060, 0.058, 0.050), max(-t.y, 0.0) * crust * 0.7); c *= mix(0.40, 1.0, smoothstep(0.0, 0.42, vL.y + (n2 - 0.5) * 0.35));      // lichen on top where floods do not reach, dirt at the foot
` : `  vec3 x = texture(uGneiss, p.zy).rgb, y = mix(texture(uGneiss, vec2(p.x * 1.6, p.z * 0.5) + 0.3).rgb, texture(uGneiss, vec2(p.z * 1.6, p.x * 0.5)).rgb, 0.5), z = texture(uGneiss, p.xy + 0.5).rgb,          // gneiss: bands on the sides, along the steps where it splits; a face along the layers shows only patches of grain and mica
    g = x * a.x + y * a.y + z * a.z; float cave = m.a;
  // Close by a second, finer grain on the side that faces most: feldspar and quartz of a few millimetres
  float fineK = 1.0 - smoothstep(5.0, 16.0, dist); vec3 dpx = dFdx(p), dpy = dFdy(p); vec3 grain = vec3(0.5); if (fineK > 0.0) { grain = a.y > max(a.x, a.z) ? textureGrad(uGneiss, p.xz * 4.7, dpx.xz * 4.7, dpy.xz * 4.7).rgb : a.x > a.z ? textureGrad(uGneiss, p.zy * 4.7, dpx.zy * 4.7, dpy.zy * 4.7).rgb : textureGrad(uGneiss, p.xy * 4.7, dpx.xy * 4.7, dpy.xy * 4.7).rgb; }
  float n1 = texture(uRipple, vO.xz * 0.31 + vO.y * 0.23).z, n2 = texture(uRipple, vO.zy * 1.13 + 0.4 + vO.x * 0.31).z;
  vec3 c = pow(vC.rgb, vec3(2.2)) * mix(0.36, 1.66, g.r) * mix(0.36, 1.16, smoothstep(0.12, 0.60, cave)) * mix(0.66, 1.26, n1); c = mix(c, c * vec3(1.22, 1.0, 0.74), smoothstep(0.56, 0.74, n2) * 0.45);                                   // grain, hollows, large stains
  c *= mix(1.0, 0.45 + 1.10 * grain.r, fineK * 0.85);
  float lichen = smoothstep(0.60, 0.70, n2 * 0.7 + n1 * 0.35) * smoothstep(0.25, 0.8, n.y) * smoothstep(0.35, 0.9, vL.x); c = mix(c, vec3(0.115, 0.120, 0.095) * mix(0.8, 1.3, g.r), lichen * 0.55); c *= mix(0.40, 1.0, smoothstep(0.0, 0.42, vL.y + (n2 - 0.5) * 0.35));      // dark lichen on top where floods do not reach, dirt at the foot
`}  c *= mix(vec3(1.0), vec3(0.86, 0.88, 0.80), smoothstep(0.35, 0.0, vL.y) * 0.7);
  float edge = vL.x + (texture(uRipple, vW.xz * 0.9 + vW.y).z - 0.5) * 0.07, damp = 1.0 - smoothstep(0.05, 0.10 + 0.22 * n1, edge), wet = max(1.0 - smoothstep(0.015, 0.075, edge), 0.55 * damp), low = 1.0 - smoothstep(-0.10, 0.0, vL.x); c *= mix(1.0, 0.42, wet); c = mix(c, c * vec3(0.76, 0.92, 0.74), low * 0.4);
  float open = mix(0.20, 1.0, smoothstep(-0.02, 0.70, vL.y)) * mix(0.55, 1.0, smoothstep(0.1, 0.55, cave)); float shut = 0.6; vec3 up = vec3(0.0, 1.0, 0.0);
  if (uSeason.x >= 0.0) {                                   // snow lies on the broad shape of the block, not on its grain
    vec3 nb = normalize(vT * (textureLod(uBlocks, uv, 5.0).xyz * 2.0 - 1.0)); float sd, sg, sc = snow(vW, nb, open, sd), sf = snow(vW, up, 0.8, sg), high = vL.y * vTop, tall = vTop / max(sg, 0.02);
    float buried = sf * smoothstep(1.0, 0.65, (high + (n1 - 0.5) * 0.15) / max(sg, 0.02)) * (1.0 - smoothstep(0.35, 0.05, nb.y + (n2 - 0.5) * 0.3) * smoothstep(0.9, 1.5, tall)); sc = max(sc * (1.0 - wet), buried);      // the ground is not raised by the snow, so what lies in it takes the look of the snow around it; steep sides of tall blocks stay bare
    vec3 soft = normalize(mix(up, nb, smoothstep(0.5, 1.6, tall) * smoothstep(0.0, 0.9, vL.y) * 0.75)); n = normalize(mix(n, soft, sc)); open = mix(open, 0.95, sc); shut = mix(0.6, 1.0, sc); c = mix(c, vec3(0.83, 0.855, 0.88), sc); wet *= 1.0 - sc; }
  vec3 v = normalize(uCamera - vW); float sunV = sunVisible(vW, n, 0.0); vec3 lit = shade(c, vW, n, v, mix(0.85, 0.32, wet), open * (1.0 - shut * canopyShade(vW)), sunV);
  float far = distance(vW, uCamera); outColor = vec4(far < 25.0 ? lit : mix(lit, air(lit, vW), smoothstep(25.0, 50.0, far)), 1.0);          // the first metres of air cannot be seen
}`;

export class Stones {
  constructor(water) { this.water = water; this.object = new THREE.Group(); this.object.matrixAutoUpdate = false; this.last = new THREE.Vector3(1e9, 0, 0); this.lists = []; this.count = 0; this.again = Infinity; }
  make(info, bin, light, gneiss, blocks) {
    const { ctx, uniforms: U } = this.water, small = this.water.quality === 'low', L = light.LIGHT_GLSL, frame = L.split('#ifndef LIGHT_GLSL')[0], u = this.uniforms = { ...ctx.light.uniforms, [small ? 'uStone' : 'uGneiss']: { value: gneiss }, uBlocks: { value: blocks }, uRipple: U.uRipple, uTime: U.uTime, uLevel: U.uLevel, uPixel: U.uPixel, uReach: { value: new THREE.Vector2(REACH[this.water.quality] ?? 170, 0) } };
    // The records of the file hold places inside a chunk of 128 m; here they become 28 bytes: x, y, z, seed as floats, then size, look and water levels as they are. The fourth byte of the look: lies flat (FLAT)
    this.small = small; this.frag = FRAG(L, false); const n = this.n = info.stones.count, inp = new DataView(bin), all = this.all = new Uint32Array(n * SIZE / 4), F = this.floats = new Float32Array(all.buffer), src = new Uint32Array(bin), W = SIZE / 4; this.long = new Float32Array(n); this.kind = new Uint8Array(n);
    for (const c of info.stones.chunks) for (let i = c.at; i < c.at + c.n; i++) { const o = i * 20, w = i * W; F[w] = c.x + inp.getUint16(o, true) / 65535 * 128; F[w + 1] = c.y0 + inp.getUint16(o + 2, true) * 0.005; F[w + 2] = c.z + inp.getUint16(o + 4, true) / 65535 * 128; F[w + 3] = inp.getUint16(o + 6, true) / 65535; for (let k = 0; k < 3; k++) all[w + 4 + k] = src[i * 5 + 2 + k];
      const R = chance(i), a = inp.getUint8(o + 8), wet = (all[w + 6] & 0xffffff) !== 0, k = a < 60 ? (wet ? .72 : .52) + .34 * R() : 1; this.shape(all, w, i, a * k, inp.getUint8(o + 9) * k * (.9 + .2 * R()), inp.getUint8(o + 10) * k, wet, R, this.kind); this.long[i] = max(all[w + 4] & 255, all[w + 4] >>> 8 & 255) / 100; all[w + 5] = all[w + 5] & 0xff000000 | tint(all[w + 5], R, a > 60 ? .6 : 1); }
    this.chunks = info.stones.chunks.map(c => ({ at: c.at, n: c.n, kids: null, box: new THREE.Box3(new THREE.Vector3(c.x - 2, c.y0, c.z - 2), new THREE.Vector3(c.x + 130, c.y1, c.z + 130)) }));
    this.sunk = new Uint8Array(n); this.eye = { value: new THREE.Vector3() };
    for (let k = 0; k < info.shapes.length; k++) {                         // eight shapes, each in three steps
      const b = info.shapes[k], q = k / STEPS | 0, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.v), 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(b.i), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); g.instanceCount = 0;
      const m = new THREE.Mesh(g, k % STEPS ? this.object.children[k - 1].material : new THREE.ShaderMaterial({ name: 'stream stones', glslVersion: THREE.GLSL3, uniforms: { ...u, uWhich: { value: new THREE.Vector2(q % COLS, q / COLS | 0) }, uShape: { value: new THREE.Vector3(...b.k) } }, vertexShader: VERT(frame), fragmentShader: FRAG(L, small) }));
      this.dark ??= new THREE.ShaderMaterial({ name: 'stream stones shadow', glslVersion: THREE.GLSL3, uniforms: { uReach: u.uReach, uEye: this.eye }, vertexShader: 'uniform vec3 uEye;\n' + PLACE + 'void main() { vec3 o; mat3 t; gl_Position = projectionMatrix * viewMatrix * vec4(stone(o, t), 1.0); }', fragmentShader: 'out vec4 o; void main() { o = vec4(1.0); }', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
      m.matrixAutoUpdate = false; m.frustumCulled = false; m.visible = false; m.renderOrder = -5; m.shadowMaterial = this.dark; this.object.add(m); this.lists.push({ mesh: m, words: null, n: 0, room: 0 });
    }
    ctx.light.shadowCasters?.add(this.object);
  }
  // Which of the eight shapes, and the size that goes with it (cm): slabs are low, boulders full
  shape(all, w, i, a, b, h, wet, R, kind) {
    const u = R(), k = kind[i] = (wet ? WET : DRY).findIndex(v => u < v), flat = k < 2; h *= flat ? .62 : k > 5 ? 1.12 : .95; b = min(max(b, 1), 255); all[w + 4] = min(max(a, 1), 255) | b << 8 | min(max(h, 1), 255) << 16 | all[w + 4] & 0xff000000; all[w + 5] = all[w + 5] & 0xffffff | (flat ? FLAT : 0) << 24;
  }
  // The small stones of one chunk, in groups around the large ones, most of them no longer than a hand
  litter(c, per) {
    const W = SIZE / 4, n = c.n * per, words = new Uint32Array(n * W), F = new Float32Array(words.buffer), o = c.kids = { n, words, F, long: new Float32Array(n), kind: new Uint8Array(n), state: new Uint8Array(n), per }, A = this.all, B = this.floats;
    for (let i = 0; i < c.n; i++) { const v = (c.at + i) * W, R = chance((c.at + i) * 7 + 5e5), t = (A[v + 4] >>> 24) / 255 * PI, a = (A[v + 4] & 255) / 100, b = (A[v + 4] >>> 8 & 255) / 100, wet = (A[v + 6] & 0xffffff) !== 0;
      for (let k = 0; k < per; k++) { const j = i * per + k, w = j * W, e = R() * 2 * PI, out = .06 + .95 * R() ** 1.7, x = cos(e) * (a + out), z = sin(e) * (b + out), l = .035 + .13 * R() ** 2.4; F[w] = B[v] + x * cos(t) - z * sin(t); F[w + 1] = B[v + 1]; F[w + 2] = B[v + 2] + x * sin(t) + z * cos(t); F[w + 3] = R(); words[w + 4] = R() * 255 << 24; words[w + 5] = tint(A[v + 5] & 0xffffff, R); words[w + 6] = A[v + 6]; this.shape(words, w, j, l * 100, l * (58 + 38 * R()), l * (50 + 38 * R()), wet, R, o.kind); o.long[j] = l; } }
  }
  // A small stone goes onto the ground; none on steep banks. Its water level is counted from its own foot. Gives 0 while the finest heights are not there
  lay(k, j) {
    const W = SIZE / 4, w = j * W, F = k.F, T = this.water.ctx.tiles, x = F[w], z = F[w + 2], e = k.long[j]; if (T.nodeAt && T.nodeAt(x, z) !== T.nodeAt(x, z, false)) return 0; const g = T.heightAt(x, z), p = T.heightAt(x + .25, z), q = T.heightAt(x, z + .25); if (!(g === g && p === p && q === q)) return 0;
    if (Math.hypot(p - g, q - g) > .2 || Math.abs(g - F[w + 1]) > .8) return k.state[j] = 2; const y = g - e * (.15 + Math.hypot(p - g, q - g) * 2), up = Math.round((F[w + 1] - y) * 100), m = k.words[w + 6]; F[w + 1] = y; let o = 0; for (let i = 0; i < 24; i += 8) { const l = m >>> i & 255; o |= (l ? min(max(l + up, 0), 255) : 0) << i; } k.words[w + 6] = o; return k.state[j] = 1;
  }
  // Started at low quality, then set higher: the full look of the stones
  async full() {
    if (!this.small) return; this.small = false; try { const t = { value: await this.water.texture('stone.webp') }; for (const m of new Set(this.lists.map(l => l.mesh.material))) { m.uniforms.uGneiss = t; m.fragmentShader = this.frag; m.needsUpdate = true; } this.uniforms.uGneiss = t; } catch (e) { this.small = true; console.warn(e.message); }
  }
  room(l, n) {                                                             // the buffer of one list, grown in steps
    if (l.room >= n) return; l.room = Math.ceil(n * 1.4 / 128) * 128; const g = l.mesh.geometry, bytes = new Uint8Array(l.room * SIZE), old = l.words; l.words = new Uint32Array(bytes.buffer); if (old) l.words.set(old); l.mesh.geometry.dispose();
    const f = l.a = new THREE.InstancedInterleavedBuffer(new Float32Array(bytes.buffer), SIZE / 4), b = l.b = new THREE.InstancedInterleavedBuffer(bytes, SIZE); f.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', new THREE.InterleavedBufferAttribute(f, 4, 0)); ['iSize', 'iLook', 'iWater'].forEach((a, i) => g.setAttribute(a, new THREE.InterleavedBufferAttribute(b, 4, 16 + 4 * i, true)));
  }
  // A block lies in the bed that is drawn: where the ground beside it is lower than its foot it sinks, so that no gap stays below it. Done once for each, when the camera comes near
  settle(i, w, s) {
    const T = this.water.ctx.tiles, F = this.floats, v = this.all[w + 4], t = (v >>> 24) / 255 * Math.PI, a = (v & 255) * 0.01, b = (v >>> 8 & 255) * 0.01, h = (v >>> 16 & 255) * 0.01, c = Math.cos(t), d = Math.sin(t), x = F[w], z = F[w + 2]; let low = 1e9, sum = 0; if (T.nodeAt && T.nodeAt(x, z) !== T.nodeAt(x, z, false)) return;          // the finest heights are not there yet
    for (let k = 0; k < 6; k++) { const e = k * 1.0472, u = Math.cos(e) * a * 0.85, q = Math.sin(e) * b * 0.85, g = T.heightAt(x + u * c - q * d, z + u * d + q * c); if (g !== g) return; sum += g / 6; low = Math.min(low, g); }
    this.sunk[i] = 1; const want = low * 0.65 + sum * 0.35 - h * 0.12, down = F[w + 1] - want; if (down > 0.01 && down < 1.5) { F[w + 1] -= Math.min(down, 0.75 * h); const by = Math.min(down, 0.75 * h) * 100, m = this.all[w + 6]; let o = m & 0xFF000000; for (let k = 0; k < 24; k += 8) { const l = m >>> k & 255; o |= (l ? Math.min(l + Math.round(by), 255) : 0) << k; } this.all[w + 6] = o >>> 0; }          // the water level is counted from the foot
  }
  put(l, from, at) { if (l.n >= l.room) this.room(l, l.n + 1); const W = SIZE / 4, o = l.n++ * W, w = l.words; for (let k = 0; k < W; k++) w[o + k] = from[at + k]; }
  update(frame) {
    const p = frame.camera.position, q = this.water.quality, R = REACH[q] ?? 170, S = FAR[q] ?? 300, [N, M] = NEAR[q] ?? NEAR.high, per = KIDS[q] ?? 9; this.uniforms.uReach.value.set(R, S); this.eye.value.copy(p);
    const u = this.uniforms, line = Math.round((u.uSnowLine?.value ?? 9e3) / 40) * 40, pack = Math.round((u.uLtMelt?.value.w ?? 0) * 25) / 25e3, snow = line * 10 + pack;       // depth of the snow at height y, on the careful side: (y - line - 60 m) * pack
    if (this.quality === q && this.snow === snow && this.last.distanceToSquared(p) < 9 && !(frame.time > this.again)) return;
    this.quality = q; this.snow = snow; this.last.copy(p); this.again = Infinity; const { all, floats: F, long, kind } = this, W = SIZE / 4, L = this.lists; for (const l of L) l.n = 0; let left = 900;          // left: small stones that may still be laid in this picture, the rest follow in the next ones
    for (const c of this.chunks) { const away = c.box.distanceToPoint(p); if (away > R + 3) { if (c.kids && away > R * 2) c.kids = null; continue; }
      for (let i = c.at; i < c.at + c.n; i++) { const w = i * W, x = F[w] - p.x, y = F[w + 1] - p.y, z = F[w + 2] - p.z, d = Math.sqrt(x * x + y * y + z * z), s = long[i]; if (d > reach(s, R, S) + 3 || (all[w + 4] >>> 16 & 255) * 0.01 < (F[w + 1] - line - 60) * pack) continue;      // too far, or deep under the snow (height in cm)
        if (d < 45 && s > 0.22 && !this.sunk[i]) this.settle(i, w, s); this.put(L[kind[i] * STEPS + (s > N * d ? 0 : s > M * d ? 1 : 2)], all, w); }
      if (away > .165 * S + 3) continue; if (c.kids?.per !== per) this.litter(c, per); const K = c.kids, G = K.F;
      for (let j = 0; j < K.n; j++) { const t = K.state[j]; if (t === 2) continue; const w = j * W, x = G[w] - p.x, y = G[w + 1] - p.y, z = G[w + 2] - p.z, d = Math.sqrt(x * x + y * y + z * z), s = K.long[j]; if (d > s * S + 3 || s < (G[w + 1] - line - 60) * pack) continue;
        if (!t) { if (left <= 0) { this.again = 0; continue; } left--; const r = this.lay(K, j); if (!r) this.again = min(this.again, frame.time + .5); if (r !== 1) continue; } this.put(L[K.kind[j] * STEPS + (s > M * d ? 1 : 2)], K.words, w); } }
    let sum = 0; for (const l of L) { sum += l.n; l.mesh.visible = l.n > 0; l.mesh.geometry.instanceCount = l.n; if (l.n) for (const b of [l.a, l.b]) { b.clearUpdateRanges(); b.addUpdateRange(0, l.n * (b === l.a ? SIZE / 4 : SIZE)); b.needsUpdate = true; } }
    if (sum || this.count) this.water.ctx.light.casterChanged?.(); this.count = sum;
  }
  dispose() { this.water.ctx.light.shadowCasters?.delete(this.object); this.object.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); o.shadowMaterial?.dispose(); }); (this.uniforms?.uGneiss ?? this.uniforms?.uStone)?.value.dispose(); this.uniforms?.uBlocks.value.dispose(); this.object.removeFromParent(); }
}
