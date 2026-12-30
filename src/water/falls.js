// Waterfalls: a sheet along the path a thrown volume of water takes over the measured cliff (tools/pipeline/water_extra.py), and spray where it hits rock.
// A high fall is three layers: the wet rock, a core that comes apart on the way down, and a wide veil of drops around it that sways in the air. Low falls (under 25 m) are one sheet.
// The pattern on the sheet belongs to the water: it is a function of (time of flight - time), so it speeds up and stretches as the real one does.
import * as THREE from 'three';

const VERT = frame => frame + /* glsl */`
in vec3 aAt; in vec4 aSide; in vec4 aWay; in vec4 aFlow; in vec3 aQ;       // aSide: direction of the fall (xz), normal in its plane; aWay: time of flight, speed, touches rock, way fallen; aFlow: u, seed (+2 core of a high fall, +5 veil, +10 rock), start 0..1, end 0..1; aQ: discharge
uniform float uLevel, uTime, uPixel; out vec3 vW, vN; out vec4 vF; out vec4 vE; out vec2 vWet;
float wave(float x) { return sin(x) * 0.6 + sin(x * 2.37 + 1.3) * 0.4; }
void main() {
  float q = uLevel < 1.0 ? mix(aQ.x, aQ.y, uLevel) : mix(aQ.y, aQ.z, uLevel - 1.0), way = aWay.w, high = step(2.0, aFlow.y) * step(aFlow.y, 9.0), veil = step(5.0, aFlow.y) * high, rock = step(9.0, aFlow.y), w = (0.30 + 5.0 * sqrt(q)) * (1.0 + 0.026 * way) * (1.0 + 0.35 * wave(way * 0.35 + aFlow.y * 9.0)), dist = distance(aAt, uCamera), pix = dist * uPixel; if (veil > 0.5) w = (0.9 + 5.0 * sqrt(q)) * (1.0 + 0.075 * min(way, 45.0)); else if (high > 0.5) w = (0.45 + 5.5 * sqrt(q)) * (1.0 + 0.024 * way) * (1.0 + 0.18 * wave(way * 0.23 + aFlow.y * 9.0));
  float wide = max(w, 1.5 * pix), full = rock < 0.5 ? wide : wide * 1.2 + min(1.0 + 0.9 * w, 3.0) * mix(2.0, 3.4, smoothstep(12.0, 45.0, way)), sway = veil * way * (0.012 * sin(uTime * 0.31 - way * 0.05) + 0.008 * sin(uTime * 0.83 - way * 0.11 + aFlow.y * 7.0));
  vec3 side = vec3(-aSide.y, 0.0, aSide.x), n = vec3(aSide.x * aSide.z, aSide.w, aSide.y * aSide.z); vec3 p = aAt + side * (aFlow.x * full * 0.5 + 0.22 * wave(way * 0.21 + fract(aFlow.y) * 5.0) + sway) + n * (rock < 0.5 ? 0.10 + 0.10 * (1.0 - aFlow.x * aFlow.x) * min(w, 2.0) + 0.35 * veil : 0.06);
  vW = p; vN = normalize(n + side * aFlow.x * 0.7); vF = vec4(aFlow.x * full * 0.5, aWay.x, aFlow.x * full / wide, aFlow.y); vWet = vec2(rock, full / wide); vE = vec4(w / wide, smoothstep(0.4, 2.2, way) * smoothstep(0.0, 1.0, min(aFlow.w * 6.0, 1.0)), way, aWay.z);
  vec3 c = curve(p); vec4 g = projectionMatrix * viewMatrix * vec4(c, 1.0); vec3 near = c + (uCamera - c) / dist * min(((rock < 0.5 ? 0.25 + 0.55 * high : 0.12 + 1.4 * smoothstep(12.0, 45.0, way)) + (0.006 + 0.005 * max(high, rock * smoothstep(12.0, 45.0, way))) * dist) * smoothstep(0.5, 5.0, way), 0.5 * dist); vec4 b = projectionMatrix * viewMatrix * vec4(near, 1.0); g.z = b.z / b.w * g.w; gl_Position = g;
}`;
const FRAG = LIGHT => LIGHT + /* glsl */`
uniform sampler2D uRipple; uniform float uTime, uPixel; uniform vec2 uCold; in vec3 vW, vN; in vec4 vF, vE; in vec2 vWet; out vec4 outColor;
float dice(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
// Falling water comes apart into plumes: a dense head below, a tail that gets wide and thin above it. p.x: across in widths of a plume, p.y: grows downwards, in lengths
float plumes(vec2 p, float seed) {
  float c = 0.0; for (int j = -1; j < 2; j++) { float i = floor(p.x) + float(j), h = dice(vec2(i, seed)), y = p.y * (0.75 + 0.5 * h) + h * 17.0, k = floor(y), f = y - k, g = dice(vec2(k, i * 3.1 + seed)), d = (p.x - i - 0.5 - 0.8 * (g - 0.5)) / mix(1.05, 0.40, f); c += exp(-d * d * 3.0) * smoothstep(0.0, 0.8, f) * (1.0 - smoothstep(0.88, 1.0, f)) * mix(0.35, 1.0, g); } return c;
}
void main() {
  float cold = smoothstep(1.0, -4.0, uCold.x - 0.0055 * (vW.y - 1500.0)), T = uTime * (1.0 - step(0.6, cold)), s = fract(vF.w) * 13.0;                          // frozen falls stand still
  if (vWet.x > 0.5) {                                                                                       // the rock behind and beside it is wet and nearly black, in streaks
    float r1 = texture(uRipple, vec2(vF.x * 0.27 + s, vE.z * 0.018 + s)).z, r2 = texture(uRipple, vec2(vF.x * 0.9 - s, vE.z * 0.05)).z, r3 = texture(uRipple, vec2(vF.x * 0.07 + s, vE.z * 0.045)).z, d = abs(vF.z) / vWet.y + mix((r1 - 0.5) * 1.5 + (r2 - 0.5) * 0.5, (r1 - 0.5) * 0.6 + (r3 - 0.5) * 1.3 + (r2 - 0.5) * 0.25, smoothstep(12.0, 45.0, vE.z)), tall = smoothstep(12.0, 45.0, vE.z), k = smoothstep(mix(0.80, 1.0, tall), 0.35, d) * (1.0 - cold) * vE.y * mix(0.58, 0.68, tall) * mix(1.0, 0.75 + 0.5 * r2, tall); if (k < 0.004) discard; outColor = vec4(air(vec3(0.0), vW) * k, k); return; }                      // darker rock, but the air in front of it stays as bright
  if (vF.w > 2.0) {                                                                                       // a high fall: core and veil
    float across = abs(vF.z), veil = step(5.0, vF.w), melt = 1.0 - smoothstep(0.35, 0.65, cold), t = vF.y - T, far = distance(vW, uCamera) * uPixel, bend = (texture(uRipple, vec2(vF.x * 0.10 + s, vE.z * 0.021)).z - 0.5) * 1.6, air_ = smoothstep(4.0, 38.0, vE.z) * (1.0 - 0.5 * vE.w);
    float grain = texture(uRipple, vec2(vF.x * 0.55 + s, vF.y * 0.9 - fract(T * 0.9))).z, fine = texture(uRipple, vec2(vF.x * 1.7 - s, vF.y * 2.0 - fract(T * 2.0))).z, body = exp(-across * across * mix(2.4, 3.2, veil)) * (1.0 - smoothstep(0.75, 1.0, across + (grain - 0.5) * 0.5));
    float big = plumes(vec2(vF.x / mix(0.55, 1.15, veil) + bend, t / mix(0.42, 0.60, veil)), s), small = plumes(vec2(vF.x / 0.30 + bend * 2.0 + 5.0, t / 0.24), s + 7.0) * (1.0 - smoothstep(0.03, 0.12, far));
    float thick = veil < 0.5 ? mix(1.25, 0.34, air_) + mix(0.15, 0.95, air_) * big + 0.30 * small * air_ : smoothstep(3.0, 18.0, vE.z) * (0.07 + 0.42 * big + 0.12 * small) * mix(1.0, 0.8, vE.w); thick *= mix(0.62, 1.38, grain) * mix(0.75, 1.25, fine); thick = mix(1.1 * (0.5 + grain) * (1.0 - veil), thick, melt);
    float alpha = (1.0 - exp(-1.9 * thick * body)) * vE.x * vE.y * smoothstep(0.9, 2.8, vE.z); if (alpha < 0.004) discard; vec3 n = normalize(vN); float sun = sunVisible(vW + vN * 0.6, vN, 1.0), open = 1.0 - 0.7 * canopyShade(vW), through = pow(max(dot(normalize(vW - uCamera), uSunDir), 0.0), 3.0);
    vec3 white = mix(vec3(0.86, 0.89, 0.90), vec3(0.66, 0.76, 0.80), cold * 0.6), light = white / 3.14159265 * (ltSunAt(vW.y) * sun * (0.42 + 0.50 * max(dot(n, uSunDir), 0.0) + 0.9 * through) + skyLight(vW, normalize(n + vec3(0.0, 0.6, 0.0)), 0.95 * open)) * (0.80 + 0.28 * min(thick, 1.2));
    outColor = vec4(air(light, vW) * alpha, alpha); return; }
  float a = texture(uRipple, vec2(vF.x * 0.62 + s, vF.y * 0.55 - fract(T * 0.55))).z, b = texture(uRipple, vec2(vF.x * 1.45 + s * 1.7, vF.y * 1.30 - fract(T * 1.30))).z, c = texture(uRipple, vec2(vF.x * 0.21 + s, vF.y * 0.30 - fract(T * 0.30))).z;
  float rank = 0.5 + ((a - 0.5) * 0.60 + (b - 0.5) * 0.45 + (c - 0.5) * 0.45) * 1.15, edge = 1.0 - pow(min(abs(vF.z), 1.0), 2.4);
  float strand = texture(uRipple, vec2(vF.x * 0.42 + s, vE.z * 0.021 + s)).z, gap = texture(uRipple, vec2(vF.x * 0.16 - s, vE.z * 0.075 + s * 0.3)).z;                              // strands and gaps stay where the rock parts the water
  float share = edge * (mix(0.80, 0.46, smoothstep(3.0, 60.0, vE.z)) * mix(0.55, 1.30, smoothstep(0.30, 0.62, strand)) * mix(0.62, 1.15, smoothstep(0.32, 0.60, gap))) + 0.35 * cold * edge;
  float soft = 0.20 + min(distance(vW, uCamera) * uPixel * 1.2, 0.35), alpha = (smoothstep(1.0 - share - soft, 1.0 - share + soft, rank) * 0.80 + 0.20 * smoothstep(0.0, 0.9, share)) * vE.x * vE.y * mix(0.80, 0.96, cold) * smoothstep(0.0, 0.25, edge);
  if (alpha < 0.004) discard; float sun = sunVisible(vW + vN * 0.6, vN, 1.0); vec3 n = normalize(vN); float open = 1.0 - 0.7 * canopyShade(vW);
  vec3 white = mix(vec3(0.84, 0.87, 0.88), vec3(0.66, 0.76, 0.80), cold * (0.5 + 0.5 * c)), light = white / 3.14159265 * (ltSunAt(vW.y) * sun * (0.32 + 0.68 * max(dot(n, uSunDir), 0.0)) + skyLight(vW, n, 0.8 * open)) * (0.72 + 0.35 * rank);
  outColor = vec4(air(light, vW) * alpha, alpha);
}`;
const MIST_VERT = frame => frame + /* glsl */`
in vec4 iAt; in vec4 iDir; uniform float uTime, uLevel; out vec2 vP; out float vA; out vec3 vW; out float vS;   // iAt: place, seed; iDir: way of the fall, speed at the impact, strength
void main() {
  float s = iAt.w, life = 1.5 + 1.2 * fract(s * 7.7), t = fract(uTime / life + s), k = iDir.w * mix(0.45, 1.0, clamp(uLevel * 0.5, 0.0, 1.0)), v = iDir.z; vec3 to = vec3(iDir.x, 0.0, iDir.y), side = vec3(-to.z, 0.0, to.x);
  vec3 c = iAt.xyz + (to * (0.25 + 0.9 * fract(s * 3.3)) + side * (fract(s * 5.1) - 0.5) * 2.6 + vec3(0.0, 0.50 * fract(s * 9.7) - 0.10 - 0.55 * t, 0.0)) * v * 0.34 * t * (2.0 - t); float size = (0.35 + 0.16 * v * (0.35 + t)) * (0.7 + 0.6 * fract(s * 2.9));
  vec3 z = normalize(uCamera - c), x = normalize(cross(vec3(0.0, 1.0, 0.0), z)), y = cross(z, x); vec3 w = c + (x * position.x + y * position.y) * size; float d = distance(w, uCamera); vP = position.xy; vA = k * smoothstep(0.0, 0.15, t) * (1.0 - t) * (1.0 - t) * (1.0 - smoothstep(350.0, 600.0, d)) * smoothstep(0.5, 3.0, d); vW = w; vS = s;
  gl_Position = projectionMatrix * viewMatrix * vec4(curve(w), 1.0); if (vA < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const MIST_FRAG = LIGHT => LIGHT + /* glsl */`
uniform sampler2D uRipple; in vec2 vP; in float vA, vS; in vec3 vW; out vec4 outColor;
void main() { float r = length(vP), a = vA * smoothstep(1.0, 0.1, r) * (0.45 + 0.9 * texture(uRipple, vP * 0.13 + vS * 17.0).z); if (a < 0.003) discard; vec3 l = vec3(0.86, 0.89, 0.90) / 3.14159265 * (ltSunAt(vW.y) * sunVisible(vW, vec3(0.0, 1.0, 0.0), 1.0) * 0.55 + skyLight(vW, vec3(0.0, 1.0, 0.0), 0.8)); outColor = vec4(air(l, vW) * a, a); }`;

export class Falls {
  constructor(water) { this.water = water; this.object = new THREE.Group(); this.object.matrixAutoUpdate = false; }
  make(list, light, slot, blend) {
    const { uniforms: U, ctx } = this.water, L = light.LIGHT_GLSL, frame = L.split('#ifndef LIGHT_GLSL')[0], real = 'uLtSun' in ctx.light.uniforms, extra = real ? '' : '#define ltSunAt(y) uSunColor\n', COLS = 10, at = [], side = [], way = [], flow = [], Q = [], ix = [], mist = [], dirs = [];
    const strip = (pts, cols, add) => { const v0 = at.length / 3, n = pts.length; pts.forEach((p, i) => { for (let c = 0; c <= cols; c++) add(p, c / cols * 2 - 1, i / (n - 1)); });
      for (let i = 0; i < n - 1; i++) for (let c = 0; c < cols; c++) { const a = v0 + i * (cols + 1) + c; ix.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2); } };
    list.forEach((f, id) => {
      const n = f.pts.length, seed = (id * 0.381 + 0.13) % 1, high = f.drop > 25;
      if (f.rock) strip(f.rock, 6, (p, u, t) => { at.push(p[0], p[1], p[2]); side.push(p[3], p[4], p[5], p[6]); way.push(0, 0, 1, p[7]); flow.push(u, 10 + seed, t, 1 - t); Q.push(...f.q); });      // first, so that the water lies over it
      for (const layer of high ? [5, 2] : [0]) strip(f.pts, COLS, (p, u, t) => { at.push(p[0], p[1], p[2]); side.push(p[3], p[4], p[5], p[6]); way.push(p[7], p[8], p[9], p[10]); flow.push(u, layer + Math.min(seed, 0.95), t, 1 - t); Q.push(...f.q); });
      for (const [i, v] of f.hits) { const p = f.pts[Math.min(i, n - 1)], foot = high && i > n * 0.82, m = Math.min(Math.round(v * (foot ? 7 : 4)), 96), give = 0.022 + 0.0030 * Math.min(v, 16); for (let k = 0; k < m; k++) { mist.push(p[0], p[1] + 0.15, p[2], (k * 0.6180339 + id * 0.17 + i * 0.013) % 1); dirs.push(p[3], p[4], Math.min(v, 18) * (foot ? 1.35 : 1), give * (foot ? 1.9 : high ? 1.4 : 1)); } }
    });
    const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['aAt', at, 3], ['aSide', side, 4], ['aWay', way, 4], ['aFlow', flow, 4], ['aQ', Q, 3]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s)); g.setIndex(ix);
    const u = { ...ctx.light.uniforms, uRipple: U.uRipple, uTime: U.uTime, uLevel: U.uLevel, uPixel: U.uPixel, uCold: U.uCold };
    const m = this.sheet = new THREE.Mesh(g, new THREE.ShaderMaterial({ name: 'waterfalls', glslVersion: THREE.GLSL3, uniforms: u, vertexShader: VERT(frame), fragmentShader: extra + FRAG(L), side: THREE.DoubleSide, ...blend })); m.frustumCulled = false; m.renderOrder = 21; this.object.add(m);
    if (mist.length) { const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); q.setIndex([0, 1, 2, 0, 2, 3]); q.setAttribute('iAt', new THREE.InstancedBufferAttribute(new Float32Array(mist), 4)); q.setAttribute('iDir', new THREE.InstancedBufferAttribute(new Float32Array(dirs), 4)); q.instanceCount = mist.length / 4;
      const s = this.mist = new THREE.Mesh(q, new THREE.ShaderMaterial({ name: 'spray', glslVersion: THREE.GLSL3, uniforms: u, vertexShader: MIST_VERT(frame), fragmentShader: extra + MIST_FRAG(L), ...blend })); s.frustumCulled = false; s.renderOrder = 22; this.object.add(s); }
    for (const o of this.object.children) { o.matrixAutoUpdate = false; o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5); }
  }
  dispose() { for (const o of this.object.children) { o.geometry.dispose(); o.material.dispose(); } this.object.removeFromParent(); }
}
