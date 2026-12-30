// Shaders of the dead larch and of the deer. Colours come per point; bark cracks, year rings and hair are made here.
const HEAD = /* glsl */`
precision highp float; precision highp int;
`, TURN = /* glsl */`
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`, NOISE = /* glsl */`
float hs(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ns(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + vec2(1, 1)), f.x), f.y); }
`;
export const woodVertex = light => HEAD + light + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uAt;
in vec4 position, normal, tint; in vec2 along; out vec3 vW, vN; out vec4 vC; out vec2 vU; flat out int vK;
void main() { vW = position.xyz * 0.001 + uAt.xyz; vN = normal.xyz; vC = tint; vU = along * 0.001; vK = int(position.w + 0.5); gl_Position = projectionMatrix * viewMatrix * vec4(curve(vW), 1.0); }`;
export const woodFragment = light => HEAD + light + NOISE + /* glsl */`
in vec3 vW, vN; in vec4 vC; in vec2 vU; flat in int vK; out vec4 o;
// Bare weathered wood: fine fibres along the trunk, here and there a drying crack. x: light and dark, y: how deep in a crack; h: height (m) for the light, without the cracks, whose edges are too sharp for it
vec2 relief(vec2 u, out float h) {
  float w = ns(u * vec2(22.0, 7.0)), f = ns(u * vec2(210.0, 9.0)), g = ns(u * vec2(90.0, 30.0) + 3.0), s = abs(2.0 * ns(u * vec2(48.0, 1.7) + vec2(4.0, w * 0.5)) - 1.0);
  h = 0.0030 * w + 0.0011 * f + 0.0022 * g; return vec2(0.45 * f + 0.25 * w + 0.30 * g, smoothstep(0.26, 0.05, s) * smoothstep(0.45, 0.70, ns(u * vec2(9.0, 2.6) + 7.0)));
}
void main() {
  vec3 a = pow(vC.rgb, vec3(2.2)), n = normalize(vN), G = n, v = normalize(uCamera - vW); float px = length(fwidth(vW)), ao = 1.0, near = smoothstep(0.012, 0.003, px);
  if (vK == 1) { float r = vU.x + 0.0016 * ns(vU * vec2(120.0, 40.0)), k = 0.5 + 0.5 * sin(r * 2100.0); a *= mix(1.0, 0.80 + 0.32 * k, smoothstep(0.0022, 0.0007, px)); a *= 0.90 + 0.2 * ns(vW.xz * 60.0 + vW.y * 40.0); }
  else {
    float e = max(0.0016, px * 0.8), h0, h1, h2; vec2 k0 = relief(vU, h0); relief(vU + vec2(e, 0), h1); relief(vU + vec2(0, e), h2);
    // Directions around and along the trunk, from the way the picture lies on it
    vec3 X = dFdx(vW), Y = dFdy(vW); vec2 x = dFdx(vU), y = dFdy(vU); float det = x.x * y.y - x.y * y.x; vec3 A = (X * y.y - Y * x.y) * sign(det), B = (Y * x.x - X * y.x) * sign(det); A -= n * dot(A, n); B -= n * dot(B, n);
    vec2 g = clamp(vec2(h1 - h0, h2 - h0) / e, -0.7, 0.7) * near; n = normalize(n - A / max(length(A), 1e-9) * g.x - B / max(length(B), 1e-9) * g.y);
    a *= mix(1.0, (0.62 + 0.76 * k0.x) * (1.0 - 0.62 * k0.y * smoothstep(0.0040, 0.0018, px)), near);
  }
  a = mix(vec3(dot(a, vec3(0.3, 0.6, 0.1))), a, 0.72);
  float open = 1.0 - canopyShade(vW); ao *= mix(0.62, 1.0, smoothstep(-0.9, 0.5, G.y)); float sky = 0.92 * ao * open, depth, white = snow(vW, G, 0.92 * open, depth) * smoothstep(0.25, 0.6, G.y); white *= smoothstep(0.0, 0.05, depth); float rough = vC.a;
  if (white > 0.0) { a = mix(a, vec3(0.80, 0.83, 0.86), white); n = normalize(mix(n, G, white * 0.8)); }
  o = vec4(air(shade(a, vW, n, v, rough, sky, sunVisible(vW, G, 0.0)), vW), 1.0);
}`;
const SKIN = /* glsl */`
uniform vec4 uJ[72], uAt, uTurn; in vec4 position, joints, weights;
vec3 skin(vec3 p) { vec3 s = vec3(0); for (int k = 0; k < 4; k++) { float w = weights[k]; if (w <= 0.0) continue; int j = int(joints[k] + 0.5) * 2; s += w * (turn(uJ[j], p) + uJ[j + 1].xyz); } return s; }
`;
export const deerVertex = light => HEAD + light + TURN + SKIN + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix; in vec4 normal, tint; out vec3 vW, vN, vP, vB; out vec4 vC; flat out int vK;
void main() {
  vP = position.xyz / 12000.0; vB = skin(vP); vec3 m = vec3(0); for (int k = 0; k < 4; k++) if (weights[k] > 0.0) m += weights[k] * turn(uJ[int(joints[k] + 0.5) * 2], normal.xyz);
  vN = turn(uTurn, m); vW = uAt.xyz + turn(uTurn, vB); vC = tint; vK = int(position.w + 0.5); gl_Position = projectionMatrix * viewMatrix * vec4(curve(vW), 1.0);
}`;
export const deerFragment = light => HEAD + light + TURN + NOISE + /* glsl */`
uniform vec4 uTrunk[2], uTurn; uniform vec4 uCoat; in vec3 vW, vN, vP, vB; in vec4 vC; flat in int vK; out vec4 o;
// How much of a wide or narrow light the trunk of the animal itself takes from a point: a rounded bar from chest to hips
float bar(vec3 p, vec3 d, float wide) { vec3 a = uTrunk[1].xyz, b = uTrunk[0].xyz, ab = b - a, w = p - a; float ld = dot(d, ab), l2 = dot(ab, ab), h = dot(w, ab), q = l2 - ld * ld, t = clamp((h - dot(w, d) * ld) / max(q, 1e-4), 0.0, 1.0); vec3 c = a + ab * t - p; float s = dot(c, d); if (s <= 0.0) return 1.0; return smoothstep(-wide, wide, (length(c - d * s) - uTrunk[1].w) / s); }
void main() {
  vec3 a = vC.rgb * vC.rgb * 0.62, n = normalize(vN), v = normalize(uCamera - vW); float px = length(fwidth(vW)), rough = vC.a, ao = 1.0;
  if (vK == 0) {
    float g = dot(a, vec3(0.3, 0.5, 0.2)); a = mix(vec3(g), a, 0.74); a = mix(a, vec3(g) * uCoat.rgb * smoothstep(0.7, 0.25, g) + a * smoothstep(0.25, 0.7, g), uCoat.w);      // winter coat; white parts stay white
    vec2 u = vec2(vP.x * 1.0 + vP.y * 0.45, vP.y + vP.z * 1.7); float near = smoothstep(0.010, 0.002, px), k = ns(u * vec2(70.0, 260.0)), m = ns(u * vec2(16.0, 48.0) + 5.0), l = ns(u * 6.0 + 2.0); a *= mix(1.0, 0.70 + 0.60 * k, near) * mix(1.0, 0.76 + 0.48 * m, smoothstep(0.03, 0.006, px)) * (0.93 + 0.14 * l); n = normalize(n + (vec3(k, m, k * m) - vec3(0.5, 0.5, 0.25)) * 0.22 * near); rough = max(rough, 0.72);
    a *= 1.0 + 0.30 * pow(1.0 - max(dot(n, v), 0.0), 3.0);                                                          // hair catches light at the outline
  }
  if (vK == 1) rough = 0.12;
  // Its own shadow comes from the bar, not from the shadow map: the map is drawn now and then only, and the head moves
  vec4 iq = vec4(-uTurn.xyz, uTurn.w); vec3 d = turn(iq, uSunDir), nb = turn(iq, n); float gap = distance(vB, uTrunk[1].xyz + clamp(dot(vB - uTrunk[1].xyz, uTrunk[0].xyz - uTrunk[1].xyz) / max(dot(uTrunk[0].xyz - uTrunk[1].xyz, uTrunk[0].xyz - uTrunk[1].xyz), 1e-4), 0.0, 1.0) * (uTrunk[0].xyz - uTrunk[1].xyz)); float under = smoothstep(1.10, 1.75, gap / uTrunk[1].w);
  float self = mix(1.0, bar(vB, d, 0.25), under); ao *= mix(1.0, mix(0.45, 1.0, bar(vB, vec3(0, 1, 0), 0.9)), under * smoothstep(0.05, -0.05, vB.y - uTrunk[1].y)) * mix(0.55, 1.0, smoothstep(-1.0, 0.3, n.y)) * mix(0.6, 1.0, smoothstep(0.0, 0.35, vB.y));
  float open = 1.0 - canopyShade(vW), sun = sunVisible(vW + uSunDir * 1.3, n, 0.0) * self;
  o = vec4(air(shade(a, vW, n, v, rough, 0.95 * ao * open, sun), vW), 1.0);
}`;
export const darkVertex = deer => HEAD + (deer ? TURN + SKIN : 'uniform vec4 uAt; in vec4 position;') + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix;
void main() { vec3 w = ${deer ? 'uAt.xyz + turn(uTurn, skin(position.xyz / 12000.0))' : 'position.xyz * 0.001 + uAt.xyz'}; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`;
export const darkFragment = HEAD + 'out vec4 o; void main() { o = vec4(1.0); }';
// The light line round the animal in the binocular: its back faces, blown up by the width of the line and pushed back a little, so that the line runs only round the outside. uLine: width per metre of distance, push (m), brightness
export const lineVertex = light => HEAD + light + TURN + SKIN + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix; uniform vec4 uLine; in vec4 normal;
void main() {
  vec3 m = vec3(0); for (int k = 0; k < 4; k++) if (weights[k] > 0.0) m += weights[k] * turn(uJ[int(joints[k] + 0.5) * 2], normal.xyz);
  vec3 w = uAt.xyz + turn(uTurn, skin(position.xyz / 12000.0)), d = w - uCamera; float l = length(d); w += normalize(turn(uTurn, m)) * uLine.x * l; vec4 b = projectionMatrix * viewMatrix * vec4(curve(w + d / l * uLine.y), 1.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(curve(w), 1.0); gl_Position.z = b.z / b.w * gl_Position.w;
}`;
export const lineFragment = HEAD + 'uniform vec4 uLine; out vec4 o; void main() { o = vec4(vec3(1.0, 0.93, 0.82) * uLine.z, 1.0); }';
