// The air in the view as a volume: 64 slices from the camera to 200 km, packed in one picture. Each slice holds the light that the air in front of it scatters towards the camera
// (rgb) and what mist leaves of the light behind (a). Sunlight in it is shaded by mountains and clouds, so a valley in shadow has blue air under a bright haze.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { AIR_GLSL, CLEAR_GLSL, SUN_IRRADIANCE } from '../sky/atmosphere.js';
import { SHAPE_TILE } from '../sky/noise.js';
import { CURVE_RADIUS } from '../core/frame.js';
import { SUN_GLSL, AIR_COLS, AIR_ROWS, AIR_SLICES, AIR_NEAR, AIR_K } from './glsl.js';

const f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; }, CELLS = { high: [104, 68], medium: [96, 62], low: [72, 48] };
const HEAD = /* glsl */`
const float COLS = ${f(AIR_COLS)}, ROWS = ${f(AIR_ROWS)}, SLICES = ${f(AIR_SLICES)};
uniform vec3 uCam, uRight, uUp, uFwd; uniform vec2 uCells; uniform vec4 uMist;   // uRight, uUp: scaled by the tangents of the view; uMist: extinction 1/m, top m, softness m, -
float far(float s) { return ${f(AIR_NEAR)} * (exp(s * ${f(AIR_K / (AIR_SLICES - 1))}) - 1.0); }      // distance of slice s
vec3 cell(out float slice) { vec2 t = floor(gl_FragCoord.xy / uCells), q = (gl_FragCoord.xy - t * uCells - 0.5) / (uCells - 1.0) * 2.0 - 1.0; slice = t.y * COLS + t.x; return normalize(uFwd + uRight * q.x + uUp * q.y); }
`;
// What one cell adds: spectral source without the air's own loss (rgba: 4 wavelengths) and, in the second picture, mist
const FILL_FS = AIR_GLSL + 'precision highp sampler2DArray;\n' + SUN_GLSL + HEAD + /* glsl */`
uniform vec3 uSunDir, uMistLight; uniform sampler3D uShape; uniform vec3 uDrift; layout(location = 0) out vec4 o; layout(location = 1) out vec4 oMist;
float groundAt(vec2 x) { if (ltInCore(x)) return ltGround(vec3(ltCoreUv(x), 0)); float q; return ltGround(vec3(ltRingUv(x, q), 1)); }
void main() {
  float s; vec3 d = cell(s); float r = far(s - 0.5), t = max(r, 1.0), g, h; vec3 p, w;
  // The slice in which the ground is met reaches into the slope. There the air just in front of it counts, not what lies behind the ridge; only far inside, where nobody looks, the point is lifted above the ground.
  for (int i = 0; i < 4; i++) {
    p = uCam + d * t; p.y += dot(d.xz, d.xz) * t * t * ${f(0.5 / CURVE_RADIUS)}; g = groundAt(p.xz);
    if (p.y > g + 4.0 || i == 3) break; t *= 0.94;
  }
  if (p.y <= g + 4.0) { t = max(r, 1.0); p = uCam + d * t; p.y += dot(d.xz, d.xz) * t * t * ${f(0.5 / CURVE_RADIUS)}; g = groundAt(p.xz); }
  h = p.y * 1e-3; float mus = uSunDir.y + dot(p.xz, uSunDir.xz) * ${f(1 / 6371000)}, c = dot(d, uSunDir); vec4 sR, sM, e; air(h, sR, sM, e); float R = RG + max(h, 0.0);
  w = vec3(p.x, max(p.y, g + 12.0), p.z); float sun = 0.0;
  // On mist a shadow is plain to see, and a far cell is hundreds of metres wide: there the sun is the mean of five places in the cell
  if (uMist.x > 0.0 && t > 2500.0) for (int i = 0; i < 5; i++) {
    vec2 j = vec2(float(i) - 2.0, mod(float(i) * 2.0, 5.0) - 2.0) * 0.45; float u = mix(far(s - 1.0), far(s), (float(i * 3 % 5) + 0.5) * 0.2); vec3 m = uCam + (d + uRight * (2.0 * j.x / uCells.x) + uUp * (2.0 * j.y / uCells.y)) * u;
    m.y += dot(d.xz, d.xz) * u * u * ${f(0.5 / CURVE_RADIUS)}; m.y = max(m.y, groundAt(m.xz) + 12.0); sun += 0.2 * ltMountains(m, 25.0 + t * 0.01).x * ltClouds(m);
  } else sun = ltMountains(w, 25.0).x * ltClouds(w);
  // In a valley part of the sky is hidden and what the ground returns is dim: estimated from the height above ground
  float open = mix(0.62, 1.0, smoothstep(0.0, 900.0, p.y - g)); vec4 T = sunTrans(R, mus) * sun, soft = multi(R, mus) * open;
  o = sR * T * phaseR(c) + sM * T * min(phaseM(c), 6.0) + (sR + sM) * soft;
  oMist = vec4(0, 0, 0, 1);
  if (uMist.x > 0.0) {
    // Far slices are kilometres long and a bank is thin: four samples along the slice, and only those above the ground count
    float k = 0.0, n = 0.0, top = uMist.y, r0 = far(s - 1.0), r1 = far(s);
    for (int i = 0; i < 4; i++) {
      float u = max(mix(r0, r1, (float(i) + 0.5) * 0.25), 1.0), gm; vec3 m = uCam + d * u; m.y += dot(d.xz, d.xz) * u * u * ${f(0.5 / CURVE_RADIUS)}; gm = groundAt(m.xz); float up = m.y - gm; if (up < 0.0 && (i < 3 || n > 0.0)) continue;
      vec3 q = (m - uDrift) / ${f(SHAPE_TILE)}; float lod = max(log2(u * 0.05 / 32.0), 0.0), wide = uMist.z + u * 0.012, c0 = textureLod(uShape, q * vec3(2.3, 3.1, 2.3), lod).r * 0.65 + textureLod(uShape, q * 7.7, lod + 1.7).r * 0.35, hi = uMist.y + (c0 - 0.5) * 420.0; up = max(up, 0.0); m.y = gm + up;
      k += (1.0 - smoothstep(hi - wide, hi + wide, m.y)) * mix(smoothstep(0.30, 0.62, c0 + 0.10 * (1.0 - smoothstep(0.0, 160.0, up))), 0.7, smoothstep(5000.0, 16000.0, u)); top = hi; n += 1.0;
    }
    k *= uMist.x / max(n, 1.0);
    // Droplets: strongly forward, and inside a bank the light goes round many times
    float deep = max(top + uMist.z - p.y, 0.0) * uMist.x * 0.5; vec3 S = toRgb(T) * (0.60 * hg(c, 0.80) * exp(-deep * 0.25) + 0.24 / PI * (0.35 + 0.65 * exp(-deep * 0.12))) * ${f(SUN_IRRADIANCE)} + uMistLight * (0.55 + 0.45 * exp(-deep * 0.1)); oMist = vec4(S, k);
  } else oMist.a = 0.0;
}`;
const SUM_FS = AIR_GLSL + CLEAR_GLSL + HEAD + /* glsl */`
uniform sampler2D uFill, uFillMist; uniform float uExact; out vec4 o;
void main() {
  float s; vec3 d = cell(s); ivec2 q = ivec2(gl_FragCoord.xy - floor(gl_FragCoord.xy / uCells) * uCells), n = ivec2(uCells); vec4 T = vec4(1), S = vec4(0); vec3 M = vec3(0), V = vec3(0); vec4 C = vec4(0); float Tm = 1.0, a = 0.0;
  for (int i = 1; i <= int(s); i++) {
    float b = far(float(i)), m = far(float(i) - 0.5), len = b - a; ivec2 at = ivec2(i % ${AIR_COLS}, i / ${AIR_COLS}) * n + q; vec4 src = texelFetch(uFill, at, 0), sR, sM, e;
    air((uCam.y + d.y * m + dot(d.xz, d.xz) * m * m * ${f(0.5 / CURVE_RADIUS)}) * 1e-3, sR, sM, e); vec4 st = exp(-e * (ltAirWay(b * 1e-3) - ltAirWay(a * 1e-3))); vec4 A = T * src * (1.0 - st) / e; S += A * Tm; C += A;
    if (uMist.x > 0.0) { vec4 k = texelFetch(uFillMist, at, 0); float t = exp(-k.a * len); float w = Tm * (1.0 - t); M += toRgb(T) * k.rgb * w; V += TO_RGB * C * w; Tm *= t; }
    T *= st; a = b;
  }
  // The last slice, farther than any land, is for the sky, which has its air already: the mist, and the air in front of it (V) that goes when the sky behind is dimmed.
  if (s > SLICES - 1.5) { o = vec4(M + max(V, vec3(0)) * ${f(SUN_IRRADIANCE)}, Tm); return; }
  o = vec4(max(TO_RGB * S, vec3(0)) * ${f(SUN_IRRADIANCE)} + M, Tm);
}`;

export class AirView {
  constructor(renderer, quality, uniforms, sky) {
    this.renderer = renderer; const [w, h] = CELLS[quality], U = v => ({ value: v }), W = w * AIR_COLS, H = h * AIR_ROWS; this.fill = target(W, H, { count: 2 }); this.sum = target(W, H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const own = this.own = { uCam: U(new THREE.Vector3()), uRight: U(new THREE.Vector3()), uUp: U(new THREE.Vector3()), uFwd: U(new THREE.Vector3()), uCells: U(new THREE.Vector2(w, h)), uMist: U(new THREE.Vector4(0, 1500, 60, 0)), uMistLight: U(new THREE.Vector3()), uDrift: U(new THREE.Vector3()) };
    this.fillPass = new Pass(FILL_FS, { ...sky.air.uniforms, ...uniforms, ...own, uShape: U(sky.noise.shape.texture) }); this.sumPass = new Pass(SUM_FS, { ...sky.air.uniforms, ...own, uFill: U(this.fill.textures[0]), uFillMist: U(this.fill.textures[1]) }); this.passes = [this.fillPass, this.sumPass]; const b = sky.material.uniforms; b.uAirView.value = this.sum.texture; b.uMist = own.uMist;
  }
  // A view that stands still is only refreshed now and then, for the drift of clouds and mist
  update(camera, uniforms, sun) {
    const key = [...camera.matrixWorld.elements, ...camera.projectionMatrix.elements, sun.x, sun.y, sun.z], still = this.key?.every((v, i) => v === key[i]); this.key = key; this.rest = still ? (this.rest ?? 0) + 1 : 0; if (still && this.rest > 4 && this.rest % 4) return;
    const e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, o = this.own; o.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    o.uRight.value.set(e[0], e[1], e[2]).divideScalar(p[0]); o.uUp.value.set(e[4], e[5], e[6]).divideScalar(p[5]); o.uFwd.value.set(-e[8], -e[9], -e[10]); uniforms.uLtAirVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.fillPass.render(this.renderer, this.fill); this.sumPass.render(this.renderer, this.sum);
  }
  dispose() { this.fill.dispose(); this.sum.dispose(); for (const p of this.passes) p.dispose(); }
}
