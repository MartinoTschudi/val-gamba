// Soft light in one small array texture: layer 0 cloud shadows (two states, cross-faded), layers 1 and 2 the light that slopes throw onto each other.
// The bounce is gathered on a 32 m grid: from every place 16 directions are followed over the ground, and each piece of slope that can be seen adds its brightness and direction.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { SUN_GLSL, SOFT_HALF } from './glsl.js';
import { SNOW_GLSL } from './snow.js';
import { SHADE_FLOOR } from '../sky/clouds.js';

const N = 512, f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
const SHADE_FS = /* glsl */`uniform sampler2D uNew; uniform sampler2D uOld; uniform vec2 uMoved; uniform float uFade, uDepth; out vec4 o;
void main() { vec2 h = 0.6 / vec2(textureSize(uNew, 0)); float s = 0.25 * (textureLod(uNew, vUv + h, 0.0).r + textureLod(uNew, vUv - h, 0.0).r + textureLod(uNew, vUv + vec2(h.x, -h.y), 0.0).r + textureLod(uNew, vUv + vec2(-h.x, h.y), 0.0).r);
  vec2 a = textureLod(uOld, vUv - uMoved, 0.0).rg; o = vec4(mix(a.r, a.g, uFade), mix(1.0, max(sqrt(s), ${f(SHADE_FLOOR)}), uDepth), 0, 1); }`;
// Brightness of the ground seen from anywhere: rgb radiance, a height above 1000 m
const GLOW_FS = 'precision highp sampler2DArray;\nuniform vec3 uCamera; uniform vec3 uSunDir, uSunColor; uniform vec4 uSeason; uniform float uSnowLine; uniform vec4 uLtAirAt; uniform sampler2D uLtCover;\n' + SUN_GLSL + 'vec4 ltCover(vec3 w) { return ltInCore(w.xz) ? textureLod(uLtCover, ltCoreUv(w.xz), 3.5) : vec4(0.0, 0.0, 0.5, 1.0); }\n' + SNOW_GLSL + /* glsl */`
uniform vec3 uLtSky[9]; uniform sampler2D uBefore; uniform float uAgain; out vec4 o;
float H(vec2 p) { float r; return ltGround(vec3(ltRingUv(p, r), 1)); }
void main() {
  vec2 p = (vUv - 0.5) * ${f(2 * SOFT_HALF)}; float h = H(p), e = 32.0; vec3 n = normalize(vec3(H(p - vec2(e, 0)) - H(p + vec2(e, 0)), 2.0 * e, H(p - vec2(0, e)) - H(p + vec2(0, e)))), w = vec3(p.x, h, p.y), sum = vec3(0); float s = 0.0;
  for (int i = 0; i < 9; i++) { vec2 q = p + (vec2(i % 3, i / 3) - 1.0) * 10.0; vec3 a = vec3(q.x, H(q) + 1.0, q.y); vec2 m = ltMountains(a, 6.0); s += m.x * mix(0.55, 1.0, m.y) / 9.0; }
  // Albedo from height and slope: forest, meadow, rock
  float rock = smoothstep(0.80, 0.62, n.y), high = smoothstep(1750.0, 2250.0, h); vec4 c = ltCover(w); vec3 A = mix(mix(vec3(0.050, 0.075, 0.028), vec3(0.115, 0.125, 0.060), max(high, 1.0 - smoothstep(0.1, 0.5, c.g))), vec3(0.19, 0.185, 0.175), max(rock * (0.35 + 0.65 * high), high * 0.35)); A = mix(A, vec3(0.16, 0.12, 0.075), 0.5 * uSeason.x * (1.0 - rock) * high);
  float depth, white = snow(w, n, 0.85, depth) * (1.0 - 0.55 * smoothstep(0.2, 0.7, c.g)); A = mix(A, vec3(0.80, 0.82, 0.84), white);
  vec3 E = uSunColor * max(dot(n, uSunDir), 0.0) * s + max(uLtSky[0] + uLtSky[2] * n.y + uLtSky[1] * n.x + uLtSky[3] * n.z, vec3(0)) * 0.85 + texelFetch(uBefore, ivec2(gl_FragCoord.xy), 0).rgb * (0.25 * uAgain);
  o = vec4(A * E * ${f(1 / Math.PI)}, h - 1000.0);
}`;
const GATHER_FS = /* glsl */`
uniform sampler2D uGlow; uniform bool uDirs; out vec4 o; const float CELL = ${f(2 * SOFT_HALF / N)};
void main() {
  float h0 = texelFetch(uGlow, ivec2(gl_FragCoord.xy), 0).a + 3.0; vec3 F = vec3(0), D = vec3(0); float W = 0.0;
  for (int k = 0; k < 16; k++) {
    float a = (float(k) + 0.5) * ${f(Math.PI / 8)}; vec2 u = vec2(cos(a), sin(a)); float last = -1.0, d = 1.2;       // sine of the elevation up to which the ground is seen so far
    for (int i = 0; i < 22; i++) {
      vec4 g = textureLod(uGlow, vUv + u * d / ${f(N)}, 0.0); float m = d * CELL, y = g.a - h0, s = y / sqrt(m * m + y * y);
      if (s > last) { float mid = 0.5 * (s + max(last, -1.0)), c = sqrt(max(1.0 - mid * mid, 0.0)), dw = (s - last) * ${f(Math.PI / 8)}; vec3 L = g.rgb * dw; F += L; float l = dot(L, vec3(0.2126, 0.7152, 0.0722)); D += l * vec3(u.x * c, mid, u.y * c); W += l; last = s; }
      d *= 1.27; if (d > 220.0) break;
    }
  }
  o = uDirs ? vec4(D / max(W, 1e-6), 1) : vec4(F, 1);
}`;

export class SoftLight {
  constructor(renderer, uniforms) {
    this.renderer = renderer; const U = v => ({ value: v }), linear = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.map = new THREE.WebGLArrayRenderTarget(N, N, 3, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, ...linear, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, depthBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
    this.shade = target(N, N, { ...linear, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); this.glow = target(N, N, linear); this.sum = target(N, N, linear);
    this.shadePass = new Pass(SHADE_FS, { uNew: U(null), uOld: U(this.shade.texture), uMoved: U(new THREE.Vector2()), uFade: U(1), uDepth: U(1) }); this.copy = new Pass('uniform sampler2D t; out vec4 o; void main() { o = texelFetch(t, ivec2(gl_FragCoord.xy), 0); }', { t: U(null) });
    this.glowPass = new Pass(GLOW_FS, { ...uniforms, uBefore: U(this.sum.texture), uAgain: U(0) }); this.gather = new Pass(GATHER_FS, { uGlow: U(this.glow.texture), uDirs: U(false) }); this.passes = [this.shadePass, this.copy, this.glowPass, this.gather]; this.step = 9; this.shadeTmp = target(N, N);
    for (let i = 0; i < 2; i++) this.clouds(this.glow.texture, [0, 0], 1, 0);      // until the first clouds are drawn the ground is lit
  }
  // A new map of cloud shadows beside the old one. moved: shift between the two cloud fields (tiles), fade: how far the old pair had been faded, depth 0 = no shadows
  clouds(raw, moved, fade, depth) {
    const u = this.shadePass.uniforms, r = this.renderer; u.uNew.value = raw; u.uMoved.value.set(...moved); u.uFade.value = fade; u.uDepth.value = depth; this.shadePass.render(r, this.shadeTmp);
    this.copy.uniforms.t.value = this.shadeTmp.texture; this.copy.render(r, this.shade); this.copy.render(r, this.map, 0);
  }
  // The bounce in four small steps, twice around for the second bounce
  begin() { if (this.step >= 6) this.step = 0; else this.again = true; }
  run(all = false) {
    const r = this.renderer, g = this.gather.uniforms;
    while (this.step < 6) {
      const s = this.step % 3; if (s === 0) { this.glowPass.uniforms.uAgain.value = this.step > 0 || (this.ready && !all) ? 1 : 0;      // after a leap of the clock the last picture belongs to another hour: four hundredths of midday are still far too much for the night
        this.glowPass.render(r, this.glow); }
      if (s === 1) { g.uDirs.value = false; this.gather.render(r, this.sum); this.copy.uniforms.t.value = this.sum.texture; this.copy.render(r, this.map, 1); }
      if (s === 2) { g.uDirs.value = true; this.gather.render(r, this.map, 2); this.ready = true; }
      if (++this.step >= 6 && this.again) { this.again = false; this.step = 0; if (all) this.again = false; } if (!all) return;
    }
  }
  dispose() { for (const t of [this.map, this.shade, this.shadeTmp, this.glow, this.sum]) t.dispose(); for (const p of this.passes) p.dispose(); }
}
