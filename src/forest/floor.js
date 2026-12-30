// What lies on the ground of a forest: stumps, fallen trunks and dead branches. INVENTED like the young trees (young.js): no survey shows them. Their number follows the measured trees around the camera.
// All three are one kind of thing: a stem between two points of the ground, with its own cross-section. They are light in triangles and exist only within REACH of the camera.
import * as THREE from 'three';
import { TEXEL_GLSL } from './shaders.js';

export const REACH = { high: [85, 42], medium: [65, 28], low: [45, 0] }, KINDS = 3, FLOATS = 12;                                     // stumps and trunks, dead branches (m)
const chance = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };

// ---- Shapes: x along the stem (0..1), y and z across it in units of the radius (or of the length, for branches). uv: turn around the stem, 1 = cut or broken face
const SLIM = 0.016;                                                                                                            // radius of a fallen trunk as a share of its length
class Shape {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  tube(at, rad, turn, along, face = 0) {                                                                                       // at(t): centre, rad(t, a): radius
    const o = this.p.length / 3; for (let i = 0; i <= along; i++) for (let j = 0; j <= turn; j++) { const t = i / along, a = j / turn * 6.2831853, c = at(t), d = at(Math.min(t + 0.01, 1)), e = at(Math.max(t - 0.01, 0)); let x = [d[0] - e[0], d[1] - e[1], d[2] - e[2]]; const l = Math.hypot(...x) || 1; x = x.map(v => v / l);
      const h = Math.abs(x[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]; let s = [x[1] * h[2] - x[2] * h[1], x[2] * h[0] - x[0] * h[2], x[0] * h[1] - x[1] * h[0]]; const m = Math.hypot(...s); s = s.map(v => v / m); const u = [s[1] * x[2] - s[2] * x[1], s[2] * x[0] - s[0] * x[2], s[0] * x[1] - s[1] * x[0]], R = rad(t, a), n = [0, 1, 2].map(k => u[k] * Math.cos(a) + s[k] * Math.sin(a));
      this.p.push(...n.map((v, k) => c[k] + v * R)); this.n.push(...n); this.u.push(j / turn, face); }
    for (let i = 0; i < along; i++) for (let j = 0; j < turn; j++) { const a = o + i * (turn + 1) + j, b = a + turn + 1; this.i.push(a, a + 1, b, a + 1, b + 1, b); } return this;
  }
  cap(x, sign, turn, rad, rough, cy = 0, cz = 0) { const o = this.p.length / 3; this.p.push(x, cy, cz); this.n.push(sign, 0, 0); this.u.push(0, 1); for (let j = 0; j <= turn; j++) { const a = j / turn * 6.2831853, R = rad(a); this.p.push(x + rough * Math.sin(j * 2.7), cy + Math.cos(a) * R, cz + Math.sin(a) * R); this.n.push(sign, 0, 0); this.u.push(j / turn, 1); } for (let j = 0; j < turn; j++) this.i.push(o, o + 1 + j + (sign < 0), o + 2 + j - (sign < 0)); return this; }
  geometry() { const g = new THREE.InstancedBufferGeometry(), a = (n, k, v) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(v), k)); a('position', 3, this.p); a('normal', 3, this.n); a('uv', 2, this.u); g.setIndex(this.i); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7); g.instanceCount = 0; return g; }
}
function shapes() {
  const flare = (t, a) => 1 + 0.75 * Math.exp(-Math.max(t, 0) * 4.5) * (0.55 + 0.45 * Math.cos(5 * a + 0.8)) + 0.05 * Math.sin(3 * a), stump = new Shape(), f = (t, a) => flare((t * 1.5 - 0.5), a); stump.tube(t => [t * 1.5 - 0.5, 0, 0], f, 18, 7).cap(1, 1, 18, a => f(1, a), 0.03);
  const log = new Shape(), R = (t, a) => (1 - 0.52 * t) * (1 + 0.05 * Math.sin(3 * a + 9 * t) + 0.35 * Math.exp(-t * 22) * (0.6 + 0.4 * Math.cos(4 * a))); log.tube(t => [t, 0, 0], R, 12, 10).cap(0, -1, 12, a => R(0, a), -0.004).cap(1, 1, 12, a => R(1, a), 0.012);
  for (let k = 0; k < 11; k++) { const t = 0.30 + 0.062 * k, a = k * 2.4, l = 1.4 + 2.6 * chance(k, 3); const q = log.p.length; log.tube(s => [0, Math.cos(a) * (0.5 + s * l), Math.sin(a) * (0.5 + s * l)], s => 0.12 * (1 - 0.6 * s), 4, 1, 0.5); for (let i = q; i < log.p.length; i += 3) log.p[i] = t + log.p[i] * SLIM; }      // along the trunk lengths count in trunks, across it in radii, so the stub has to be made as much thinner
  const branch = new Shape(), bend = t => [t, 0.05 * Math.sin(t * 3.1) + 0.012, 0.045 * Math.sin(t * 5 + 0.4)]; branch.tube(bend, t => 0.0125 * (1 - 0.8 * t), 5, 6, 0.5).cap(0, -1, 6, () => 0.0125, 0.004, bend(0)[1], bend(0)[2]);
  for (let k = 0; k < 11; k++) { const t = 0.16 + 0.075 * k, c = bend(t), l = (0.34 - 0.22 * t) * (0.6 + 0.7 * chance(k, 5)), e = k & 1 ? 1 : -1; branch.tube(s => [c[0] + l * 0.62 * s, c[1] + l * (0.10 * chance(k, 6) * s - 0.03 * s), c[2] + e * l * 0.8 * s * (1 - 0.2 * s)], s => 0.0048 * (1 - 0.7 * s), 3, 2, 0.5); }
  return [stump, log, branch].map(s => s.geometry());
}

const PLACE = /* glsl */`
in vec4 iA, iB, iC;               // start and size across | end and seed | kind, moss, age, height above the ground
vec3 stem(out vec3 n, out float L) {
  vec3 X = iB.xyz - iA.xyz; L = length(X); vec3 d = X / L, S = normalize(cross(d, abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), U = cross(S, d); float t = position.x, k = iB.w * 6.2831853, c = cos(k), s = sin(k); if (iC.x > 1.5) { c = 0.96; s = sin(k) * 0.28; } vec3 V = U * c + S * s; S = S * c - U * s; U = V;
  n = normalize(d * normal.x + U * normal.y + S * normal.z); vec3 w = iA.xyz + X * t + (U * position.y + S * position.z) * iA.w; if (iC.x > 0.5 && iC.x < 1.5) w += (U * sin(t * 5.0 + k) + S * sin(t * 6.3 + k * 1.7)) * iA.w * 0.35 * t; return w;
}`;
const VERT = frame => frame + PLACE + /* glsl */`
out vec3 vW, vN, vK; out vec2 vU; out vec4 vR; void main() { vec3 n; float L; vec3 w = stem(n, L); vW = w; vN = n; vK = iC.xyz; vU = vec2(uv.x * max(1.0, floor(iA.w * 12.6 + 0.5)), position.x * L); vR = vec4(iB.w, uv.y, length(position.yz), w.y - mix(iA.y, iB.y, iC.x < 0.5 ? 0.0 : position.x) + (iC.x < 0.5 ? 0.0 : iC.w)); gl_Position = projectionMatrix * viewMatrix * vec4(curve(w), 1.0); }`;
const FRAG = LIGHT => LIGHT + TEXEL_GLSL + /* glsl */`
uniform sampler2D uBark, uBarkN; in vec3 vW, vN, vK; in vec2 vU; in vec4 vR; out vec4 outColor;
float lump(vec3 p) { return 0.5 + 0.25 * sin(p.x * 3.7 + 1.3 * sin(p.z * 2.9)) + 0.25 * sin(p.z * 4.3 + 1.7 * sin(p.y * 3.1 + p.x)); }
void main() {
  vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 bark = texture(uBark, vU).rgb, m = texture(uBarkN, vU).xyz; float a = lump(vW + vR.x * 9.0), b = lump(vW * 5.3), g = dot(bark, vec3(0.3, 0.6, 0.1)), cut = step(0.9, vR.y);
  if (cut < 0.5 && vK.x < 1.5) n = cardNormal(n, vW, vU, m.xy);
  // Bark falls off after some years; the wood below turns silver grey, with fine cracks along the grain
  float grain = texture(uBark, vec2(vU.x * 2.0, vU.y * 0.07)).g / 0.10, bare = vK.x > 1.5 ? 0.75 : smoothstep(0.42, 0.62, a * 0.6 + vK.z * 0.75 - 0.20 + 0.15 * (b - 0.5)) * (1.0 - cut); if (vR.y > 0.4 && cut < 0.5) bare = max(bare, 0.7);
  vec3 c = mix(bark, mix(vec3(0.105, 0.088, 0.070), vec3(0.185, 0.172, 0.152), a) * mix(0.70, 1.15, clamp(grain, 0.0, 1.2)), bare);
  if (cut > 0.5) { float r = vR.z * 34.0 + 1.5 * a; c = mix(vec3(0.225, 0.155, 0.085), vec3(0.150, 0.138, 0.120), vK.z) * (0.80 + 0.22 * sin(r * 6.2831853 / 2.0)) * (0.75 + 0.4 * b); }
  float up = n.y, moss = smoothstep(0.40, 0.72, up * 0.40 + vK.y * 0.62 + 0.42 * (a - 0.5) + 0.25 * (b - 0.5) + (vK.x < 0.5 ? 0.35 * smoothstep(0.35, 0.0, vR.w) : 0.0)); float tuft = texture(uBark, vW.xz * 2.3 + vW.y).g / 0.10, fleck = texture(uBark, vW.zx * 0.71 + vW.y * 0.4).g / 0.10; moss *= smoothstep(0.35, 0.9, fleck + 0.35 * moss) * (vK.x > 1.5 ? 0.35 : 1.0); if (vK.x > 1.5) c *= mix(0.42, 1.0, clamp(texture(uBark, vec2(vU.x * 2.0, vU.y * 1.3)).g / 0.10 - 0.3, 0.0, 1.2));      // dead branches keep flakes of bark and little moss
  c = mix(c, mix(vec3(0.030, 0.040, 0.013), vec3(0.075, 0.088, 0.030), b * 0.6 + 0.4 * a) * (0.55 + 0.45 * tuft), moss * 0.85);
  c *= mix(0.45, 1.0, smoothstep(-0.02, 0.10, vR.w)); float sd, sg, white = snow(vW, n, 0.7, sd), around = snow(vW, vec3(0.0, 1.0, 0.0), 0.7, sg); white = max(white, around * smoothstep(1.3, 0.7, vR.w / max(sg, 0.02))); c = mix(c, vec3(0.83, 0.855, 0.88), white);
  float open = mix(0.35, 1.0, smoothstep(-0.7, 0.5, vN.y)) * mix(0.6, 1.0, smoothstep(0.0, 0.25, vR.w)); vec3 lit = shade(c, vW, n, normalize(uCamera - vW), 0.96, open * (1.0 - 0.8 * canopyShade(vW)), sunVisible(vW, normalize(vN), 0.0)); float far = distance(vW, uCamera);
  outColor = vec4(far < 25.0 ? lit : mix(lit, air(lit, vW), smoothstep(25.0, 50.0, far)), 1.0);
}`;

export class Floor {
  constructor(ctx, trees, bark, LIGHT, huts = []) {
    // Paths, water and houses, one bit per square metre (tools/pipeline/forest_feet.py): nothing invented lies there. Without the file only the huts stay clear
    this.taken = null; fetch(ctx.assets + 'forest/taken.bin').then(r => { if (!r.ok) throw new Error(r.status); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); }).then(b => { if (b.byteLength === 640 * 6144) { this.taken = new Uint8Array(b); this.last.set(1e9, 0, 0); } }).catch(() => {});
    this.ctx = ctx; this.trees = trees; this.huts = huts; this.reach = REACH[ctx.quality]; this.object = new THREE.Group(); this.object.matrixAutoUpdate = false; this.last = new THREE.Vector3(1e9, 0, 0); this.lists = [];
    const uniforms = { ...ctx.light.uniforms, uBark: { value: bark.map }, uBarkN: { value: bark.normal } }, frame = LIGHT.split('#ifndef LIGHT_GLSL')[0]; this.material = new THREE.ShaderMaterial({ name: 'forest floor', glslVersion: THREE.GLSL3, uniforms, vertexShader: VERT(frame), fragmentShader: FRAG(LIGHT), side: THREE.DoubleSide });
    this.dark = new THREE.ShaderMaterial({ name: 'forest floor shadow', glslVersion: THREE.GLSL3, vertexShader: PLACE + 'void main() { vec3 n; float L; gl_Position = projectionMatrix * viewMatrix * vec4(stem(n, L), 1.0); }', fragmentShader: 'out vec4 o; void main() { o = vec4(1.0); }', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 });
    shapes().forEach((g, k) => { const room = [192, 192, 2400][k], b = new THREE.InstancedInterleavedBuffer(new Float32Array(room * FLOATS), FLOATS).setUsage(THREE.DynamicDrawUsage); ['iA', 'iB', 'iC'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, 4, i * 4))); const m = new THREE.Mesh(g, this.material); m.name = 'forest floor ' + k; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = -3.5; if (k < 2) m.shadowMaterial = this.dark; this.object.add(m); this.lists.push({ mesh: m, b, n: 0, room, feet: new Float32Array(room) }); });
    this.casters = new THREE.Group(); this.casters.matrixAutoUpdate = false; for (let k = 0; k < 2; k++) { const m = this.lists[k].mesh, c = new THREE.Mesh(m.geometry, this.dark); c.shadowMaterial = this.dark; c.frustumCulled = false; c.matrixAutoUpdate = false; this.casters.add(c); } this.casters.onShadow = i => { this.casters.children.forEach((c, k) => { c.visible = i.index < 2 && this.lists[k].n > 0; }); };
  }
  put(k, ax, ay, az, s, bx, by, bz, seed, moss, age, lift) { const l = this.lists[k]; if (l.n === l.room) return; l.b.array.set([ax, ay, az, s, bx, by, bz, seed, k, moss, age, lift], l.n++ * FLOATS); }
  // Finer ground has arrived and a trunk or stump no longer lies on it
  moved(H) { for (let k = 0; k < 2; k++) { const l = this.lists[k], a = l.b.array; for (let i = 0; i < l.n; i++) { const o = i * FLOATS; if (Math.abs(H(a[o], a[o + 2]) - l.feet[i]) > 0.06) return true; } } return false; }
  update(frame) {
    const P = frame.camera.position, H = (x, z) => this.ctx.tiles.heightAt(x, z), g = H(P.x, P.z), R = this.reach, on = g === g && P.y - g < R[0]; this.object.visible = on; if (!on) return; if (Math.hypot(P.x - this.last.x, P.z - this.last.z) < 5 && (this.age = (this.age || 0) + 1) < 240 && !(this.age % 15 === 0 && this.moved(H))) return;
    this.age = 0; this.last.copy(P); for (const l of this.lists) l.n = 0; const { cells, x, y, z, h, r, sp } = this.trees, near = [];
    const W = this.trees.trails, onPath = (X, Z, m) => W && W.near(X, Z) && W.d < W.half + m; for (const c of cells) { if (P.x < c.x0 - R[0] || P.x > c.x1 + R[0] || P.z < c.z0 - R[0] || P.z > c.z1 + R[0]) continue; for (let i = c.first; i < c.first + c.count; i++) if (h[i] > 7 && sp[i] < 4 && Math.hypot(x[i] - P.x, z[i] - P.z) < R[0]) near.push(i); }
    const T = this.taken, clear = (X, Z) => { if (T) { const a = Math.floor(X + 2560), b = Math.floor(Z + 3072); if (a >= 0 && b >= 0 && a < 5120 && b < 6144 && T[b * 640 + (a >> 3)] >> (a & 7) & 1) return false; } if (onPath(X, Z, 0.45)) return false; return !this.huts.some(q => Math.hypot(X - q[0], Z - q[1]) < 22); };
    for (const i of near) {
      const d = Math.hypot(x[i] - P.x, z[i] - P.z), q = chance(i, 1), a = chance(i, 2) * 6.2831853, s = chance(i, 4), X = x[i] + Math.cos(a) * (1.6 + 1.6 * s), Z = z[i] + Math.sin(a) * (1.6 + 1.6 * s); if (!clear(X, Z)) continue;
      if (q < 0.12) { const e = H(X, Z), w = 0.13 + 0.17 * chance(i, 5), t = 0.22 + 0.40 * chance(i, 6); if (e === e && !near.some(j => j !== i && Math.hypot(X - x[j], Z - z[j]) < 0.7 + h[j] * 0.03)) this.put(0, X, e, Z, w, X + 0.05 * (s - 0.5), e + t, Z + 0.05, s, chance(i, 7), 0.2 + 0.8 * chance(i, 8), 0); }
      else if (q < 0.38 && sp[i] !== 3) { const l = 3.5 + 8 * chance(i, 5) * Math.min(1, h[i] / 18), b = chance(i, 9) * 6.2831853, X2 = X + Math.cos(b) * l, Z2 = Z + Math.sin(b) * l, e = H(X, Z), f = H(X2, Z2), k = H((X + X2) / 2, (Z + Z2) / 2), w = 0.07 + 0.12 * chance(i, 6); if (!clear(X2, Z2) || !clear((X + X2) / 2, (Z + Z2) / 2) || !clear(X * 0.75 + X2 * 0.25, Z * 0.75 + Z2 * 0.25) || !clear(X * 0.25 + X2 * 0.75, Z * 0.25 + Z2 * 0.75) || !(Math.abs(e - f) < l * 0.75) || !(Math.abs((e + f) / 2 - k) < 0.45)) continue;
        if (near.some(j => { const t = Math.min(1, Math.max(0, ((x[j] - X) * (X2 - X) + (z[j] - Z) * (Z2 - Z)) / (l * l))); return Math.hypot(X + (X2 - X) * t - x[j], Z + (Z2 - Z) * t - z[j]) < 0.35 + h[j] * 0.012; })) continue; { let across = false; for (let t = 0, n = Math.ceil(l / 0.6); t <= n && !across; t++) across = onPath(X + (X2 - X) * t / n, Z + (Z2 - Z) * t / n, 0.25); if (across) continue; }          // a trunk that lay across a path was sawn through and rolled aside long ago
        const up = Math.max(0, k - (e + f) / 2) * 0.7; this.put(1, X, e + w * 0.62 + up, Z, w, X2, f + w * 0.35 + up, Z2, s, chance(i, 7), chance(i, 8), w * 0.62); }
      if (d < R[1]) for (let j = 0, m = Math.floor(chance(i, 11) * 13); j < m; j++) { const b = chance(i, 12 + j) * 6.2831853, t = 0.7 + 4.3 * chance(i, 20 + j), l = 0.6 + 1.9 * chance(i, 30 + j) ** 2, k = chance(i, 40 + j) * 6.2831853, X1 = x[i] + Math.cos(b) * t, Z1 = z[i] + Math.sin(b) * t, X2 = X1 + Math.cos(k) * l, Z2 = Z1 + Math.sin(k) * l, e = H(X1, Z1), f = H(X2, Z2); if (e === e && f === f && !onPath(X1, Z1, 0.05) && !onPath(X2, Z2, 0.05) && !onPath((X1 + X2) / 2, (Z1 + Z2) / 2, 0.05)) this.put(2, X1, e + 0.02, Z1, l, X2, f + 0.03, Z2, chance(i, 50 + j), 0.25 * chance(i, 60 + j), chance(i, 61 + j), 0.02); }
    }
    for (let k = 0; k < 2; k++) { const l = this.lists[k], a = l.b.array; for (let i = 0; i < l.n; i++) l.feet[i] = H(a[i * FLOATS], a[i * FLOATS + 2]); }
    for (const l of this.lists) { l.mesh.visible = l.n > 0; l.mesh.geometry.instanceCount = l.n; l.b.needsUpdate = true; }
  }
  dispose() { for (const l of this.lists) l.mesh.geometry.dispose(); this.material.dispose(); this.dark.dispose(); }
}
