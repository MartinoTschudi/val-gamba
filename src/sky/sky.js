// The sky over the valley as one object: clear air, cumulus panorama, high cloud sheet, a blurred map of it all for reflections, and the light it gives.
// After the sky of the Paloma sea game; here the viewer has a height, the horizon may lie below eye level, and the sun moves with the clock.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { Atmosphere, AIR_GLSL, VIEW_GLSL, SUN_IRRADIANCE, SUN_RADIUS, sunTransmittance, mieFromHaze } from './atmosphere.js';
import { Noise } from './noise.js';
import { Clouds, CLOUD_GLSL } from './clouds.js';
import { CloudView, CLOUD_VIEW_GLSL } from './cloudview.js';
import { Night, MOON_GLSL } from './night.js';

import { AIR_COLS, AIR_ROWS } from '../light/glsl.js';
const SHEET_TILE = 65536;   // metres covered by the cirrus texture
const LOD_BASE = 0.7 * 2 * Math.PI / 2048, LOD_SPAN = 8, LEVELS = 6;    // lobe half-width (rad, one sigma) at lod 0, octaves from there to lod 1, mips used for them
const f = x => { const s = String(+x.toPrecision(8)); return /[.e]/.test(s) ? s : s + '.0'; };

// ---- For modules that mirror the sky (water, wet rock, windows) ---------------------------------------------------------------
// The map looks up at the sky: zenith in the middle, horizon on the rim of the circle, half of its radius for the lowest 20 degrees. This needs no arc functions and has no seam.
const MAP_K = 0.8;
const MAP_UV = /* glsl */`vec2 skyUv(vec3 d) { return d.xz * (0.5 / (1.0 + ${f(MAP_K)} * sqrt(abs(d.y)))) + 0.5; }`;
export const SKY_GLSL = /* glsl */`
#ifndef SKY_GLSL
#define SKY_GLSL
uniform sampler2D uSkyMap;   // the sky without the sun disc, mips blurred on the sphere; use the functions below
uniform float uSkyTop;       // mip level at lod 0 (0, or -1, -2 for the smaller maps of medium and low)
${MAP_UV}
// Radiance without the sun disc. dir must be unit length. The lobe's one-sigma half-width is ${f(LOD_BASE)} * 2^(${LOD_SPAN} lod) radians. Below the horizon it mirrors.
vec3 skyRadiance(vec3 dir, float lod) { return textureLod(uSkyMap, skyUv(dir), max(lod * ${f(LEVELS)} + uSkyTop, 0.0)).rgb; }
// lod for a reflection lobe whose directions scatter by sigma radians (twice the rms slope of the facets).
float skyLod(float sigma) { return clamp(log2(max(sigma, 1e-4) * ${f(1 / LOD_BASE)}) * ${f(1 / LOD_SPAN)}, 0.0, 1.0); }
#endif
`;

// ---- Sky per direction ------------------------------------------------------------------------------------------------------
const SCENE_GLSL = AIR_GLSL + VIEW_GLSL + CLOUD_GLSL + /* glsl */`
uniform sampler2D uSheet, uAmbient; uniform vec4 uHigh; uniform vec4 uSheetMap;   // uHigh: optical depth, fibres 0..1, height above the viewer (m), -; uSheetMap: cos, sin, offset
// Ice cloud as a thin sheet: single scattering with half of the forward peak left in the beam, plus a two-stream term for thick veils.
float phaseIce(float c) { return 0.07 * hg(c, 0.95) + 0.70 * hg(c, 0.62) + 0.23 * 0.0795775; }
float sheetTau(vec3 d, float pix, out float mu) {
  float t = shellAt(d.y, uHigh.z); vec2 p = d.xz * t; p = vec2(p.x * uSheetMap.x + p.y * uSheetMap.y, -p.x * uSheetMap.y + p.y * uSheetMap.x) / ${f(SHEET_TILE)};
  float k = ${f(6371e3)} / (${f(6371e3)} + uHigh.z), ch = k * k * (1.0 - d.y * d.y); mu = sqrt(max(1.0 - ch, 1e-4));
  float lod = log2(max(t * pix / sqrt(mu) * float(textureSize(uSheet, 0).x) / ${f(SHEET_TILE)}, 1.0));
  vec4 a = textureLod(uSheet, p + uSheetMap.zw, lod), b = textureLod(uSheet, (p + uSheetMap.zw) * 5.0 + 0.37, lod + 2.3);
  float patchy = smoothstep(0.40, 0.66, a.a), fib = a.r * (0.45 + 1.1 * b.r) + 0.10 * b.g * patchy;
  float cirrus = patchy * (fib * 1.7 + 0.22 * smoothstep(0.35, 0.75, a.g)), veil = 0.55 + 0.9 * smoothstep(0.25, 0.75, a.g) * (0.75 + 0.5 * b.g) - 0.25 * (a.a - 0.5) + 0.12 * (b.b - 0.5);
  return uHigh.x * mix(veil, cirrus, uHigh.y);
}
// Towards the sun the largest salt grains and droplets add a narrow, very bright aureole, or the disc would stand on the sky like a coin.
float phaseSky(float c) { return 0.95 * phaseM(c) + 0.035 * hg(c, 0.975) + 0.015 * hg(c, 0.993); }
// After sunset the low sky towards the sun glows from yellow to red, and opposite it stands a rosy band above the blue shadow of the Earth. The air tables count light scattered once and evenly spread
// light, and lose most of that colour; this brings it back.
vec3 afterglow(vec3 d) {
  float s = smoothstep(0.030, -0.025, uSunDir.y); if (s <= 0.0) return vec3(1); float h = max(d.y, 0.0), a = clamp(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz)), -1.0, 1.0), w = pow(0.5 + 0.5 * a, 1.7);
  vec3 low = mix(vec3(1.0), mix(vec3(1.50, 0.98, 0.50), vec3(1.75, 0.80, 0.34), exp(-h * 26.0)), exp(-h * 5.5) * w), band = mix(vec3(1.0), vec3(1.26, 0.95, 0.98), exp(-(h - 0.17) * (h - 0.17) / 0.011) * pow(0.5 - 0.5 * a, 1.2));
  return mix(vec3(1), low * band * (1.0 + 0.5 * w * exp(-h * 7.0)), s);
}
// Everything but the sun disc; through = share of the disc that shines through all clouds.
vec3 skyScene(vec3 d, float pix, out float through) {
  float c = dot(d, uSunDir); vec2 uv = viewUv(d); vec3 mie = textureLod(uViewMie, uv, 0.0).rgb * phaseSky(c), L = max(textureLod(uViewSky, uv, 0.0).rgb + mie, vec3(0)); through = 1.0;
#ifndef SCREEN_CLOUDS
  if (d.y < 0.0) return L * ${f(SUN_IRRADIANCE)};      // between the level and the true horizon there is only air
#endif
  if (uHigh.x > 0.001 && d.y >= 0.0) {
    float mu, tau = sheetTau(d, pix, mu), t = shellAt(d.y, uHigh.z), mus = uSunDir.y + dot(d.xz, uSunDir.xz) * t / ${f(6371e3)}, m0 = max(mus, 0.06);
    float ts = tau * 0.55, a = 1.0 - exp(-ts / mu), a0 = 1.0 - exp(-ts / m0); vec4 E = sunTrans(RG + uHighKm, mus);
    vec4 S = E * (phaseIce(c) * a * exp(-0.5 * ts / m0) + a * a0 * max(mus, 0.015) / PI / (1.0 + 0.34 * ts)) + texelFetch(uAmbient, ivec2(2, 0), 0) * (0.75 * a);
    vec3 near = max(textureLod(uViewNear, uv, 0.0).rgb + mie, vec3(0));
    L = near + textureLod(uViewTrans, uv, 0.0).rgb * toRgb(S) + (1.0 - a) * max(L - near, vec3(0)); through = exp(-tau * 0.8 / mu);
  }
#ifdef SCREEN_CLOUDS
  vec4 q = cloudAt(gl_FragCoord.xy * uPixels); float l = dot(L, vec3(0.2126, 0.7152, 0.0722)); L = max(l + (L - l) * 1.18, 0.0) * 1.25 * afterglow(d);      // cameras show a clear sky brighter and purer than it measures against the land
#else
  vec4 q = cumulus(d);
#endif
  through *= q.a; return L * ${f(SUN_IRRADIANCE)} * q.a + q.rgb;
}`;

// Drawn after all opaque things and only where nothing covers it.
const BACK_VS = /* glsl */`
precision highp float; in vec3 position; uniform mat4 projectionMatrix, viewMatrix; out vec3 vDir;
void main() {
  vec3 v = vec3((position.xy + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
  vDir = transpose(mat3(viewMatrix)) * v; gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
const BACK_FS = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
in vec3 vDir; out vec4 o; uniform vec3 uDisc; uniform float uHighKm; uniform vec2 uPixels; uniform sampler2D uAirView; uniform vec4 uMist;      // uPixels: 1 / size of the picture; uAirView: the air of the view, see light/airview.js; uMist: x > 0 where there is mist
#define SCREEN_CLOUDS
` + CLOUD_VIEW_GLSL + SCENE_GLSL + MOON_GLSL + /* glsl */`
void main() {
  vec3 d = normalize(vDir); float pix = length(fwidth(d)) * 0.7071, through; vec3 L = skyScene(d, pix, through); if (d.y > -uDip) L += moon(d, pix) * through;
  float ang = 2.0 * asin(min(1.0, 0.5 * distance(d, uSunDir))), x = ang / ${f(SUN_RADIUS)}, edge = pix / ${f(SUN_RADIUS)};
  if (x < 1.0 + edge && d.y > -uDip) {   // limb darkening after Hestroffer & Magnan 1998: I = mu^alpha, stronger in the blue
    float mu = sqrt(max(1e-4, 1.0 - min(x * x, 1.0))); L += uDisc * pow(vec3(mu), vec3(0.42, 0.50, 0.65)) * (through * smoothstep(1.0 + edge, 1.0 - edge, x));
  }
  if (uMist.x > 0.0) {      // mist between the eye and the sky, from the last slice of the air
    vec2 n = vec2(${f(AIR_COLS)}, ${f(AIR_ROWS)}), tile = vec2(textureSize(uAirView, 0)) / n; vec4 m = textureLod(uAirView, (n - 1.0 + (0.5 + gl_FragCoord.xy * uPixels * (tile - 1.0)) / tile) / n, 0.0); L = L * m.a + m.rgb;
  }
  o = vec4(min(L, vec3(60000)), 1);
}`;

const MAP_DIR = /* glsl */`
#ifndef PI
#define PI 3.14159265359
#endif
vec3 mapDir(vec2 uv) {      // inverse of skyUv by Newton's method for sqrt(sin elevation); beyond the rim the horizon goes on
  vec2 p = uv * 2.0 - 1.0; float r = length(p), s = 0.5; if (r >= 1.0) return vec3(p.x / r, 0.0, p.y / r);
  for (int i = 0; i < 7; i++) { float w = sqrt(1.0 - s * s * s * s); s = clamp(s + (w - r * (1.0 + ${f(MAP_K)} * s)) / (2.0 * s * s * s / w + ${f(MAP_K)} * r), 0.0, 0.99995); }
  float k = 1.0 + ${f(MAP_K)} * s, c = min(r * k, 1.0); return vec3(p.x * k, sqrt(1.0 - c * c), p.y * k);
}
`;
const MAP_FS = '#define COARSE\n' + 'uniform float uHighKm;\n' + SCENE_GLSL + MAP_DIR + /* glsl */`
uniform vec2 uSize; out vec4 o;
void main() {
  vec3 L = vec3(0); float t; if (length(gl_FragCoord.xy / uSize - 0.5) > 0.5 + 3.0 / uSize.x) { o = vec4(0, 0, 0, 1); return; }
  for (int i = 0; i < 4; i++) L += skyScene(mapDir((gl_FragCoord.xy + vec2(i & 1, i >> 1) * 0.5 - 0.25) / uSize), 3.6 / uSize.x, t);   // four samples per texel: the clouds are sharper than this map
  o = vec4(L * 0.25, 1);
}`;
// Gaussian blur on the sphere, from one mip to the next. Working with directions keeps lobes round at the horizon and at the zenith.
const BLUR_FS = MAP_DIR + MAP_UV + /* glsl */`
uniform sampler2D uFrom; uniform vec2 uSize; uniform float uSigma; out vec4 o;
void main() {
  vec3 d = mapDir(gl_FragCoord.xy / uSize), a = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), b = cross(a, d);
  vec4 s = vec4(0); float w = 0.0; if (length(gl_FragCoord.xy / uSize - 0.5) > 0.5 + 2.0 / uSize.x) { o = vec4(0, 0, 0, 1); return; }
  for (int i = 0; i < 40; i++) {      // equal shares of the bell curve on a golden-angle spiral
    float r = min(uSigma * sqrt(-2.0 * log((float(i) + 0.5) / 40.0)), 1.4), p = 2.399963 * float(i), k = sin(r) / r;
    s += k * textureLod(uFrom, skyUv(cos(r) * d + sin(r) * (cos(p) * a + sin(p) * b)), 0.0); w += k;
  }
  o = s / w;
}`;
const COPY_FS = /* glsl */`uniform sampler2D uFrom; out vec4 o; void main() { o = texelFetch(uFrom, ivec2(gl_FragCoord.xy), 0); }`;
// Read back by the CPU: x = 0 sky irradiance on level ground, x = 1 how much sun the cumulus and the high sheet let through, x = 2..10 the sky as spherical harmonics of second order.
export const PROBE_W = 11;
const PROBE_FS = 'uniform float uHighKm;\n' + SCENE_GLSL + SKY_GLSL + /* glsl */`
uniform sampler2D uFrom; out vec4 o;   // uFrom: the sky's own map, blurred by a few degrees
void main() {
  int k = int(gl_FragCoord.x);
  if (k == 0) { vec3 E = vec3(0); for (int i = 0; i < 256; i++) { float s = sqrt((float(i) + 0.5) / 256.0), p = 2.399963 * float(i); E += textureLod(uFrom, skyUv(vec3(s * cos(p), sqrt(1.0 - s * s), s * sin(p))), 0.0).rgb; } o = vec4(E * PI / 256.0, 1); return; }
  if (k > 1) {
    vec3 E = vec3(0); for (int i = 0; i < 512; i++) { float y = (float(i) + 0.5) / 512.0, s = sqrt(1.0 - y * y), p = 2.399963 * float(i); vec3 d = vec3(s * cos(p), y, s * sin(p));
      float b = k == 2 ? 0.282095 : k == 3 ? 0.488603 * d.x : k == 4 ? 0.488603 * d.y : k == 5 ? 0.488603 * d.z : k == 6 ? 1.092548 * d.x * d.z : k == 7 ? 1.092548 * d.x * d.y : k == 8 ? 1.092548 * d.y * d.z : k == 9 ? 0.315392 * (3.0 * d.y * d.y - 1.0) : 0.546274 * (d.x * d.x - d.z * d.z);
      E += b * textureLod(uFrom, skyUv(d), 0.0).rgb; } o = vec4(E * 2.0 * PI / 512.0, 1); return;
  }
  vec3 u = normalize(vec3(uSunDir.x, max(uSunDir.y, 0.004), uSunDir.z)), a = normalize(cross(u, vec3(0.3, 0.9, 0.2))), b = cross(a, u); float c = 0.0, h = 0.0, mu;
  for (int i = 0; i < 24; i++) { float r = 0.012 * sqrt((float(i) + 0.5) / 24.0), p = 2.399963 * float(i); vec3 d = normalize(u + (a * cos(p) + b * sin(p)) * r); d.y = max(d.y, 0.0); c += cumulus(d).a; h += uHigh.x > 0.001 ? exp(-0.55 * sheetTau(d, 0.003, mu) / mu) : 1.0; }
  o = vec4(c / 24.0, h / 24.0, 0, 1);
}`;

// ---- Weather ----------------------------------------------------------------------------------------------------------------
// base (above the sea), cap: heights in m; ice: optical depth of the high sheet per unit of cirrus; fibres 1 = cirrus, 0 = closed veil.
const TYPES = {
  cumulus:  { cumulus: 0.5,  base: 3400, cap: 1100, tall: 0.8, grow: 1.12,  extinction: 1.0, billow: 1.0,  ice: 0.0, fibres: 1, high: 9500 },
  broken:   { cumulus: 1,    base: 3150, cap: 850,  tall: 0.75, grow: 1.12, extinction: 0.9, billow: 1.0,  ice: 0.0, fibres: 1, high: 9000 },
  overcast: { cumulus: 0.06, base: 3150, cap: 420, tall: 0.6,  grow: 0.9,  extinction: 0.6, billow: 1.0,  ice: 3.2, fibres: 0, high: 6200 },
};
const MAP_SIZE = { low: 256, medium: 512, high: 1024 }, FULL_MAP = 1024;
// How the renewal of the sky is spread. slots: one letter per frame, repeated: c = a piece of the cloud panorama, m = a piece of the reflection map or the light probe, . = nothing.
// strips: pieces of the map's first level; rest: pause between two panoramas (s), which wind and viewer shift correctly in the meantime; probe: time between two measurements of the light (s).
const PACE = {
  low:    { slots: 'c.m.', strips: 2, rest: 8, probe: 0.5 },
  medium: { slots: 'cm',   strips: 4, rest: 6, probe: 0.3 },
  high:   { slots: 'cccm', strips: 8, rest: 4, probe: 0.25 },
};
const FADE_SECONDS = 2.0, RUSH = 5;      // RUSH: pieces per frame while the sun or the weather changes
// What a clear sky gives on level ground by the height of the sun: degrees, then red, green, blue as measured here on days 196 and 330, which agree. Between two measurements the light
// follows this curve: they come up to a second late, and in a quick drag out of the night the valley stayed black, or the first picture after it was burnt out.
const CLEAR = [[-5.4, 0.00133, 0.00208, 0.00446], [-5, 0.0024, 0.0038, 0.0085], [-3.4, 0.012, 0.017, 0.0337], [-2.6, 0.0238, 0.0306, 0.0546], [-0.8, 0.081, 0.104, 0.16], [0, 0.12, 0.158, 0.233], [0.9, 0.167, 0.225, 0.324], [1.8, 0.208, 0.295, 0.425], [3, 0.258, 0.387, 0.572], [6, 0.36, 0.58, 0.931], [10.3, 0.455, 0.76, 1.32], [17, 0.54, 0.915, 1.71], [27.5, 0.629, 1.07, 2.08], [41, 0.692, 1.18, 2.35], [59, 0.748, 1.28, 2.58]];
const clearSky = e => { const d = Math.min(Math.max(e * 180 / Math.PI, -5.4), 59), i = Math.max(1, CLEAR.findIndex(c => c[0] >= d)), a = CLEAR[i - 1], b = CLEAR[i], k = (d - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(c => a[c] * (b[c] / a[c]) ** k); };
const smooth = x => x * x * (3 - 2 * x), half = THREE.DataUtils.fromHalfFloat, wrap1 = v => v - Math.floor(v);

// Hands all shader programs to the driver at once. It then compiles them side by side while other work goes on, instead of one after the other when each is first used.
function warm(renderer, materials) {
  const scene = new THREE.Scene(), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  for (const m of materials) scene.add(new THREE.Mesh(g, m)); renderer.compile(scene, new THREE.Camera());
}

// Reads a small half-float target back, at once or without waiting for the GPU.
// Reads one row of half floats without holding up the page. Any reading of the graphics chip by the page itself waits for everything the chip was given before, fence or not:
// 20 to 80 ms, a visible jerk. So the numbers are written as colours into the corner of the canvas (the picture of the same frame covers it), and a worker reads them there.
// Where that does not work (check numbers wrong, no worker), the page reads for itself as before (Readback).
class Away {
  constructor(renderer, w) {
    this.renderer = renderer; this.w = w; this.n = w * 4 + 2; this.plain = new Readback(renderer, w, 1); this.raw = this.plain.raw; this.got = this.wait = false; this.turn = 0;
    this.pass = new Pass(/* glsl */`uniform sampler2D t; out vec4 o; void main() { ivec2 p = ivec2(gl_FragCoord.xy); if (p.y > 0 || p.x >= ${w * 4 + 2}) discard; uint v = p.x == ${w * 4} ? 0xA53Cu : p.x == ${w * 4 + 1} ? 0x17E9u : packHalf2x16(vec2(texelFetch(t, ivec2(p.x >> 2, 0), 0)[p.x & 3], 0.0)) & 0xFFFFu; o = vec4(float(v >> 8u) / 255.0, float(v & 255u) / 255.0, 0.0, 1.0); }`, { t: { value: null } });
    try { if (typeof OffscreenCanvas === 'undefined') throw 0; const k = this.worker = new Worker(new URL('./reader.js', import.meta.url), { type: 'module' }); k.onmessage = e => this.#take(e.data); k.onerror = e => { e.preventDefault?.(); this.#fail(); }; } catch { this.worker = null; }
  }
  get busy() { return this.wait || this.plain.busy; }
  ask(rt) {
    this.got = false; const c = this.renderer.domElement; if (!this.worker || c.width < this.n) { this.plain.ask(rt); return; }
    this.wait = true; const turn = ++this.turn; this.pass.uniforms.t.value = rt.texture; this.pass.render(this.renderer, null); this.rt = rt;
    /* no options here: with them the browser copies the strip on the page's own time and waits */ createImageBitmap(c, 0, c.height - 1, this.n, 1).then(b => { if (turn === this.turn && this.worker) this.worker.postMessage(b, [b]); else b.close(); }, () => this.#fail());
  }
  #take(d) { if (!this.wait) return; const v = i => d[4 * i] << 8 | d[4 * i + 1], n = this.w * 4; if (typeof d === 'string' || v(n) !== 0xA53C || v(n + 1) !== 0x17E9) { this.#fail(); return; } for (let i = 0; i < n; i++) this.raw[i] = v(i); this.wait = false; this.got = true; }
  #fail() { this.worker?.terminate(); this.worker = null; if (this.wait) { this.wait = false; if (this.rt) this.plain.ask(this.rt); } }
  poll() { if (this.got) { this.got = false; return this.raw; } return this.plain.poll(); }
  now(rt) { const v = this.plain.now(rt); if (!this.warmed) { this.warmed = true; this.ask(rt); } return v; }      // the first picture of the canvas costs 70 ms: taken while the page still loads
  drop() { this.turn++; this.wait = this.got = false; this.plain.drop(); }
  dispose() { this.worker?.terminate(); this.worker = null; this.plain.dispose(); this.pass.dispose(); }
}
class Readback {
  constructor(renderer, w, h) { this.renderer = renderer; this.w = w; this.h = h; this.raw = new Uint16Array(w * h * 4); this.sync = null; this.buffer = null; }
  now(rt) { this.renderer.readRenderTargetPixels(rt, 0, 0, this.w, this.h, this.raw); return this.raw; }
  ask(rt) {
    this.drop(); const r = this.renderer, gl = r.getContext(), old = r.getRenderTarget(), face = r.getActiveCubeFace(), level = r.getActiveMipmapLevel();
    if (!this.buffer) { this.buffer = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, this.raw.byteLength, gl.STREAM_READ); }
    r.setRenderTarget(rt); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.readPixels(0, 0, this.w, this.h, gl.RGBA, gl.HALF_FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    r.setRenderTarget(old, face, level); this.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }
  get busy() { return this.sync !== null; }
  poll() {      // the numbers once they are there, else null
    const gl = this.renderer.getContext(); if (!this.sync || gl.clientWaitSync(this.sync, 0, 0) === gl.TIMEOUT_EXPIRED) return null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.raw); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); this.drop(); return this.raw;
  }
  drop() { if (this.sync) this.renderer.getContext().deleteSync(this.sync); this.sync = null; }
  dispose() { this.drop(); if (this.buffer) this.renderer.getContext().deleteBuffer(this.buffer); this.buffer = null; }
}


export class Sky {
  // The constructor only sets things up and starts the shader compiler; everything is drawn in the first update.
  constructor(renderer, { quality = 'high' } = {}) {
    this.renderer = renderer; this.quality = quality; this.pace = PACE[quality];
    this.sunDir = new THREE.Vector3(0, 1, 0); this.sunT = [1, 1, 1]; this.through = [1, 1]; this.irradiance = new THREE.Color(); this.sh = Array.from({ length: 9 }, () => new THREE.Vector3());      // sh: radiance of the upper half, Y00, Y1x, Y1y, Y1z, Y2xz, Y2xy, Y2yz, Y2yy, Y2(xx-zz)
    this.noise = new Noise(quality); this.clouds = new Clouds(renderer, quality, this.noise); this.air = new Atmosphere(renderer);
    const w = MAP_SIZE[quality], top = Math.log2(FULL_MAP / w); this.levels = LEVELS - top + 1; this.top = top; const lin = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.map = target(w, w, { ...lin, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true }); renderer.initRenderTarget(this.map); this.map.texture.generateMipmaps = false;
    this.uniforms = { uSkyMap: { value: this.map.texture }, uSkyTop: { value: -top } };
    this.look = { elevation: 0.7, haze: 0.2, layer: 0, layerTop: 1.9, cover: 0, tau: 0, base: 3300, cap: 1000, tall: 1, grow: 1, extinction: 1, billow: 1, fibres: 1, high: 9500 }; this.azimuth = 0; this.beam = null;
    this.view = new CloudView(renderer, quality, this.clouds); this.viewAt = null;
    const u = this.scene = { ...this.air.uniforms, ...this.clouds.uniforms, uSheet: { value: this.noise.sheet.texture }, uSheetMap: { value: new THREE.Vector4(1, 0, 0, 0) }, uPanoMix: { value: 0 }, uHigh: { value: new THREE.Vector4(0, 1, 8000, 0) } };
    this.mapPass = new Pass(MAP_FS, { ...u, uSize: { value: new THREE.Vector2(w, w) } }); this.probePass = new Pass(PROBE_FS, { ...u, ...this.uniforms, uFrom: { value: null } });
    this.chain = []; for (let i = 0; i < this.levels; i++) this.chain.push(target(w >> i, w >> i, lin));
    this.blurPass = new Pass(BLUR_FS, { uFrom: { value: null }, uSize: { value: new THREE.Vector2() }, uSigma: { value: 0 } }); this.copyPass = new Pass(COPY_FS, { uFrom: { value: null } });
    const pixels = { value: new THREE.Vector2(1, 1) }; this.night = new Night(this.view.uniforms, pixels); this.nightAt = null;
    this.material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BACK_VS, fragmentShader: BACK_FS, uniforms: { ...u, ...this.view.uniforms, ...this.night.uniforms, uDisc: { value: new THREE.Vector3() }, uPixels: pixels, uAirView: { value: null }, uMist: { value: new THREE.Vector4() } }, depthTest: true, depthWrite: false, depthFunc: THREE.LessEqualDepth });
    this.probe = target(PROBE_W, 1); this.probeRead = new Away(renderer, PROBE_W); this.asked = false; this.seekRead = new Readback(renderer, this.clouds.seek.width, this.clouds.seek.height);
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const m = this.background = new THREE.Mesh(tri, this.material); m.frustumCulled = false; m.renderOrder = 1000; m.name = 'sky'; m.userData.noShadow = true; m.add(this.night.stars);

    this.anchor = [0, 0]; this.viewer = [0, 0]; this.eye = 1500; this.drift = [0, 0]; this.offset = [0, 0]; this.taken = [[0, 0], [0, 0]]; this.highDrift = 0; this.sheetAngle = 0.6; this.shift = [0, 0]; this.driftSpeed = [0, 0];
    this.shear = new THREE.Vector2(); this.time = 0; this.front = 0; this.phase = 'begin'; this.fade = 0; this.strip = 0; this.rest = 0; this.probeAge = 0; this.tick = 0; this.hurry = 0; this.fresh = true; this.airAge = 3; this.onshade = null;
    warm(renderer, [...this.clouds.passes, ...this.view.passes, ...this.noise.passes, ...this.air.passes, this.mapPass, this.probePass, this.probeRead.pass, this.blurPass, this.copyPass].map(p => p.material).concat(this.material)); this.renderer.compile(this.night.stars, new THREE.Camera());
  }

  // {haze 0..1, layer: haze in the valleys (1/km), layerTop (km), cloudCover 0..1, cloudType, cirrus 0..1}. now: redraw everything in the next update, else it fades over in a few seconds.
  set(q, now = false) {
    const t = TYPES[q.cloudType] || TYPES.cumulus, cirrus = q.cirrus ?? 0, to = { haze: q.haze, layer: q.layer ?? 0, layerTop: q.layerTop ?? 1.9, cover: q.cloudCover * t.cumulus, tau: t.ice * q.cloudCover + cirrus * 0.55 };
    for (const k of ['base', 'cap', 'tall', 'grow', 'extinction', 'billow', 'fibres', 'high']) to[k] = t[k]; if (t.fibres === 0) to.fibres = 0.12 * cirrus;
    let same = true; for (const k in to) if (this.look[k] !== to[k]) same = false; if (same) return; Object.assign(this.look, to); if (now) this.fresh = true; this.#light(); this.#stale(); this.hurry = 2;
  }
  // The sun's place (rad; azimuth in the model, clockwise from -z). now: everything at once. smooth: without waiting for the graphics chip, because more is to come. stay: the clouds stay where they are
  sun(elevation, azimuth, now = false, smooth = false, stay = smooth) { this.smooth = smooth; this.stay = stay;
    if (elevation === this.look.elevation && azimuth === this.azimuth && !now) return; const moved = Math.hypot(elevation - this.look.elevation, azimuth - this.azimuth);
    this.look.elevation = elevation; this.azimuth = azimuth; if (now) this.fresh = true; this.#light(); this.#stale(); if (moved > 0.003) this.hurry = 2;
  }
  // The tables of the air are drawn anew, in three parts. A round under way is finished first: started again with every picture, the sky kept its old light all through a drag
  #stale() { if (this.airAge < 3) this.again = true; else this.airAge = 0; }
  // Moon, planets and stars at that moment (UTC, ms). They move by a pixel in some seconds; half a minute of the clock is close enough.
  stars(utc) { const n = this.nightAt, h = this.mie; if (n && Math.abs(n[0] - utc) < 3e4 && n[1] === h) return; this.nightAt = [utc, h]; this.night.update(utc, h, this.air.uniforms.uLayer.value, this.sunDir); }
  // Sun position and everything the CPU derives from it; the air tables follow with air.render().
  #light() {
    const n = this.look, az = this.azimuth, a = this.air.uniforms, mu = Math.sin(n.elevation), ce = Math.cos(n.elevation);
    this.sunDir.set(ce * Math.sin(az), mu, -ce * Math.cos(az)); a.uSunDir.value.copy(this.sunDir); a.uSunFlat.value.set(Math.sin(az), -Math.cos(az)); a.uSunMu.value = mu;
    const mie = this.mie = mieFromHaze(n.haze); a.uMie.value = Math.fround(mie); a.uLayer.value.set(n.layer, n.layerTop, 0.22); a.uHighKm.value = n.high / 1000; this.scene.uHigh.value.set(n.tau, n.fibres, n.high - this.eye, 0);
    // Air under clouds gets less direct sun and more diffuse light, or the horizon would glow under an overcast.
    const veil = n.tau * (0.55 + 0.35 * (1 - n.fibres)), ts = veil * 0.55, m0 = Math.max(mu, 0.06), beam = Math.exp(-ts / m0), sheetAll = 1 / (1 + 0.34 * ts), c = Math.min(1, n.cover * 1.1);
    const direct = beam * (1 - 0.85 * c), all = sheetAll * (1 - 0.1 * c - 0.3 * c * c), k = Math.min(1, n.tau * 0.8) * (1 - n.fibres * 0.8);
    a.uShade.value.set((n.base + 300) / 1000 * (1 - k) + n.high / 1000 * k, direct, Math.max(0, all - direct));
    const seen = this.beam ?? beam; a.uVeil.value.set(seen, Math.max(0, sheetAll - seen), n.high / 1000);
    sunTransmittance(mu, mie, this.sunT, Math.max(this.eye, 1500) / 1000, a.uLayer.value);
    // True disc radiance is near 3e5, beyond half floats; it is capped with its colour kept.
    const omega = 2 * Math.PI * (1 - Math.cos(SUN_RADIUS)) * 0.8, L = this.sunT.map(t => SUN_IRRADIANCE * t / omega), top = Math.max(...L, 1e-9); this.material.uniforms.uDisc.value.fromArray(L).multiplyScalar(Math.min(1, 50000 / top));
  }
  update(time, dt, wind, viewer) {
    { const a = this.stood ??= { x: viewer.x, y: viewer.y, z: viewer.z, for: 9, way: 0 }, m = Math.abs(viewer.x - a.x) + Math.abs(viewer.y - a.y) + Math.abs(viewer.z - a.z); a.for = m > 0.02 ? 0 : a.for + dt; if ((a.way += m) > 10) { a.way = 0; this.owed = 2; } a.x = viewer.x; a.y = viewer.y; a.z = viewer.z; }
    this.time = time; this.dt = dt; this.tick++; const speed = wind?.speed ?? 4, dir = wind?.dir ?? 0.6, vx = speed * Math.sin(dir), vz = -speed * Math.cos(dir);
    this.drift[0] += vx * dt; this.drift[1] += vz * dt; this.highDrift += (speed * 1.6 + 6) * dt; this.driftSpeed[0] = vx; this.driftSpeed[1] = vz; this.shear.set(vx * 0.03, vz * 0.03);
    this.viewer[0] = viewer.x; this.viewer[1] = viewer.z; this.offset[0] = viewer.x - this.drift[0]; this.offset[1] = viewer.z - this.drift[1];
    if (Math.abs(viewer.y - this.eye) > 8) { this.eye = viewer.y; this.air.eye(viewer.y); this.scene.uHigh.value.z = this.look.high - viewer.y; this.airAge = Math.min(this.airAge, 1); this.clouds.lift(viewer.y); }
    const ca = Math.cos(this.sheetAngle), sa = Math.sin(this.sheetAngle); this.scene.uSheetMap.value.set(ca, sa, wrap1((viewer.x * ca + viewer.z * sa - this.highDrift) / SHEET_TILE), wrap1((-viewer.x * sa + viewer.z * ca) / SHEET_TILE));
    if (this.fresh) { this.#restart(); return; }
    if (this.airAge < 3) { if (this.airAge === 1) this.airAt = this.look.elevation; this.air.render(this.airAge++); if (this.airAge === 3 && this.again) { this.again = false; this.airAge = 0; } }       // the tables may lag some frames behind a moving sun
    this.hurry -= dt; this.probeAge += dt; if (this.asked && this.#calm() && this.probeRead.poll()) this.#probeUse(this.hurry > 0); this.#ease(1 - Math.exp(-dt * 2.5)); this.#advance(dt); this.#moves();
  }
  // The clouds of the picture itself, for the camera and the target of this frame. depth: {texture, near, far} of the frame before, or null
  draw(camera, width, height, depth) {
    const v = this.view, o = this.offset, l = this.viewAt ??= [o[0], camera.position.y, o[1]], y = camera.position.y; v.resize(width, height); this.material.uniforms.uPixels.value.set(1 / width, 1 / height); (this.moved ??= new THREE.Vector3()).set(o[0] - l[0], y - l[1], o[1] - l[2]); l[0] = o[0]; l[1] = y; l[2] = o[1];
    v.update(this.air, camera, this.look, y, [o[0] + this.shift[0], o[1] + this.shift[1]], this.moved, this.time, depth);
  }
  // The cloud panorama is drawn for the middle of the time it will be on show, lead seconds ahead.
  #place(i, lead) { const x = this.offset[0] - this.driftSpeed[0] * lead, z = this.offset[1] - this.driftSpeed[1] * lead; this.taken[i][0] = x; this.taken[i][1] = z; this.clouds.place(x + this.shift[0], z + this.shift[1]); }
  #moves() { const m = this.scene.uPanoMove.value, [a, b] = this.taken; m.set(this.offset[0] - a[0], this.offset[1] - a[1], this.offset[0] - b[0], this.offset[1] - b[1]); }
  // Offset of the world in the endless cloud field (m): for the map of cloud shadows
  get field() { return [this.shift[0] - this.drift[0], this.shift[1] - this.drift[1]]; }

  #restart() {
    const k = this.clouds, r = this.renderer; this.fresh = false; this.view.fresh = true; this.front = 0; this.noise.draw(r); this.beam = null; this.#light(); this.air.render(-1); this.airAge = 3; this.again = false; this.airAt = this.look.elevation; k.begin(this.look, this.time, this.shear, this.eye); k.drawWeather();
    // Where should the cloud field start, so that the sun is free over the valley?
    k.seekSun(this.air, this.anchor[0] - this.drift[0], this.anchor[1] - this.drift[1], [0.6, -0.8], this.driftSpeed); if (!this.stay) { const b = k.bestStart(this.seekRead.now(k.seek)); this.shift = [b.x, b.z]; }
    this.#place(0, 4); k.drawAll(this.air, 0); this.scene.uPanoMix.value = 0; this.#moves(); for (let s = 0; s < this.pace.strips + this.levels; s++) this.#mapPart(s); this.strip = 0; this.phase = 'begin'; this.rest = this.pace.rest; this.hurry = 0;
    this.#probeDraw(); this.probeRead.drop(); if (this.smooth) { this.probeRead.ask(this.probe); this.asked = true; this.hurry = 2; } else { this.probeRead.now(this.probe); this.#probeUse(true); } this.#ease(0); this.probeAge = 0; this.onshade?.(true);
  }
  // Reading numbers back from the graphics chip waits for everything it was given before, fence or not, and can hold up a picture for 10 to 60 ms. In a flight that is a jerk. So the
  // light is measured while the camera rests, and rarely: often only after a change of hour or weather, twice at a new place
  // (each time when the map of the sky has been drawn anew); on a long walk now and then
  #calm() { return this.stood.for > 0.3 || this.hurry > 0 || this.probeAge > 25; }
  // Everyday work, one piece per frame: a new panorama, the fade to it, and round and round the reflection map.
  #advance(dt) {
    const back = 1 - this.front, k = this.clouds, rush = this.hurry > 0; let slot = this.pace.slots[this.tick % this.pace.slots.length];
    if (this.phase === 'begin') {
      if ((this.rest -= dt) <= 0 || rush) { if (slot === 'c') { slot = ''; k.begin(this.look, this.time + 4, this.shear, this.eye); this.phase = 'march'; } } else if (slot === 'c') slot = '';
    } else if (this.phase === 'march') {
      if (slot === 'c' || rush) { if (slot === 'c') slot = ''; if (k.weatherDone && !k.placed) this.#place(back, 4 + 0.5 * this.pace.rest); if (k.run(this.air, back, rush ? RUSH : 1)) { this.phase = 'fade'; this.fade = 0; this.onshade?.(false); } }
    } else { this.fade = Math.min(1, this.fade + dt / FADE_SECONDS * (rush ? 3 : 1)); const s = smooth(this.fade); this.scene.uPanoMix.value = back === 1 ? s : 1 - s; if (this.fade >= 1) { this.front = back; this.phase = 'begin'; this.rest = this.pace.rest; } if (slot === 'c') slot = ''; }
    if (slot === 'm' || rush) { if (this.probeAge > (rush || this.owed > 0 && this.strip === 0 ? this.pace.probe : 6) && !this.probeRead.busy && this.#calm()) { this.#probeDraw(); this.probeRead.ask(this.probe); this.asked = true; this.probeAge = 0; if (this.owed > 0) this.owed--; } else { this.#mapPart(this.strip); this.strip = (this.strip + 1) % (this.pace.strips + this.levels); } }
  }
  #mapPart(s) {
    const n = this.pace.strips, w = this.chain[0].width / n, r = this.renderer;
    if (s === n >> 1) this.stripAt = this.airAt; if (s === n + 3 - this.top) this.chainAt = this.stripAt;      // under which sun the light was drawn that the probe will find
    if (s < n) { const t = this.chain[0]; t.scissorTest = n > 1; t.scissor.set(s * w, 0, w, t.height); this.mapPass.render(r, t); return; }
    const i = s - n, c = this.chain, b = this.blurPass.uniforms, lobe = l => LOD_BASE * 2 ** (LOD_SPAN / LEVELS * (l + this.top));
    if (i > 0) { b.uFrom.value = c[i - 1].texture; b.uSize.value.set(c[i].width, c[i].height); b.uSigma.value = Math.sqrt(lobe(i) ** 2 - (i > 1 ? lobe(i - 1) ** 2 : 0)); this.blurPass.render(r, c[i]); }
    const m = this.map; this.copyPass.uniforms.uFrom.value = c[i].texture; m.viewport.set(0, 0, c[i].width, c[i].height); this.copyPass.render(r, m, 0, i); m.viewport.set(0, 0, m.width, m.height);
  }
  #probeDraw() { this.probeAt = this.chainAt ?? this.look.elevation; this.probePass.uniforms.uFrom.value = this.chain[3 - this.top].texture; this.probePass.render(this.renderer, this.probe); }
  // now: take the new numbers over at once, else the light goes there within a second
  #probeUse(now) {
    const p = this.probeRead.raw, n = PROBE_W * 4, L = this.lit ??= new Float32Array(n), A = this.eased ??= new Float32Array(n), a = clearSky(this.probeAt), b = clearSky(this.litAt ?? this.probeAt); this.asked = false; this.litAt = this.probeAt;
    for (let i = 0; i < n; i++) { L[i] = half(p[i]); if (i < 4 || i > 7) A[i] *= a[i & 3] / b[i & 3] || 1; } this.easing = 4; if (now) this.#ease(1);
  }
  // clear: a clear sky under this sun, for whoever eases the light once more
  #ease(k) {
    const L = this.lit, A = this.eased, e = this.look.elevation; if (!L) return; const run = this.easing > 0; if (!run && e === this.easedAt) return; this.easedAt = e; const c = this.clear = clearSky(e), b = clearSky(this.litAt), g = c.map((v, i) => v / b[i]);
    if (run) { this.easing = k >= 1 ? 0 : this.easing - this.dt; if (this.easing <= 0) k = 1; for (let i = 0; i < L.length; i++) A[i] += (L[i] - A[i]) * k; this.through[0] = A[4]; this.beam = this.through[1] = A[5]; }
    this.irradiance.setRGB(A[0] * g[0], A[1] * g[1], A[2] * g[2]); for (let i = 0, o = 8; i < 9; i++, o += 4) this.sh[i].set(A[o] * g[0], A[o + 1] * g[1], A[o + 2] * g[2]);
  }
  dispose() { for (const d of [this.air, this.noise, this.clouds, this.view, this.night, this.map, this.probe, this.probeRead, this.seekRead, this.blurPass, this.copyPass, this.mapPass, this.probePass, this.material, this.background.geometry, ...this.chain]) d.dispose(); }
}
