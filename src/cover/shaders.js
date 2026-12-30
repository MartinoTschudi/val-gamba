// Shaders of the turf. All light is worked out per vertex: a blade is one or two pixels wide, and there are a hundred thousand of them.
import { SPAN, TUFTS, SIDE } from './grow.js';
import { SEASON_GLSL } from '../core/season.js';

const f = x => { const s = String(+x); return /[.e]/.test(s) ? s : s + '.0'; };
// Steps of detail: blades per tuft, tufts per patch, and which of the six points of a blade are used (the last one is the tip)
export const STEPS = [{ blades: 64, tufts: 128, rows: [0, 1, 2, 3, 4, 5] }, { blades: 20, tufts: 128, rows: [0, 2, 3, 5] }, { blades: 10, tufts: 96, rows: [0, 2, 5] }, { blades: 6, tufts: 40, rows: [1, 4] }];
export const vertsOf = s => (s.rows.length - 1) * 2 + 1;

// Fetches shared by the turf and by the shade below it. p = running number of the patch (slot * 64 + place in its block)
export const FETCH = /* glsl */`
precision highp usampler2D; uniform usampler2D uTufts;
ivec2 cvAt(int p, int k) { return ivec2((p & ${SIDE - 1}) * ${SPAN} + k, p / ${SIDE}); }
vec3 cvLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
float cvHash(uint n) { n = (n ^ 61u) ^ (n >> 16u); n *= 9u; n ^= n >> 4u; n *= 0x27d4eb2du; n ^= n >> 15u; return float(n & 0xffffffu) / 16777215.0; }
`;
// Where the ground is drawn: the terrain slides towards its coarser level (0..1 on a grid of 128 m around the camera), and the huts bring some ground of their own
const NONE = 'float hutHeight(vec2 p, float y) { return y; }'; let HUT = NONE; export const setHutGround = glsl => { HUT = glsl || NONE; };
export const ground = () => /* glsl */`${HUT}
uniform vec4 uCvMorph[4]; uniform vec2 uCvCorner;
float cvMorph(vec2 p) { vec2 g = clamp((p - uCvCorner) / 128.0, 0.0, 2.999); ivec2 i = ivec2(g); g -= vec2(i); vec4 a = uCvMorph[i.y], b = uCvMorph[i.y + 1]; return mix(mix(a[i.x], a[i.x + 1], g.x), mix(b[i.x], b[i.x + 1], g.x), g.y); }
// The binocular (uCvSpot: x, z of the place it points at; how much nearer everything seems; end of the turf / radius of the second meadow that grows there; 0 = no glass): the distance that counts for the end of the turf
uniform vec4 uCvSpot; uniform vec2 uCvLine; float cvOff(vec2 q) { return length(q - uCvLine * clamp(dot(q, uCvLine) / max(dot(uCvLine, uCvLine), 1e-3), 0.0, 1.0)); } float cvRim(vec3 p, float d) { return uCvSpot.w > 0.0 ? max(d * uCvSpot.z, min(d, cvOff(p.xz - uCvSpot.xy) * uCvSpot.w)) : d; }
float cvY(vec2 p, float y, float rise) { return hutHeight(p, y + rise * smoothstep(0.0, 0.25, cvMorph(p))); }
`;
const VIEW = /* glsl */`uniform vec4 uCvView;      // size of a pixel at 1 m, time, -, gain
uniform float uCvLeast; uniform vec4 uCvFar;       // distances (m) at which the steps of detail change
uniform vec4 uCvClass[8];  // per class of tuft: first shape, height of its canopy (m), kind of colour, share of light that comes through
`;
export const grassVertex = (LIGHT, step) => { const S = STEPS[step], V = vertsOf(S), R = S.rows; return /* glsl */`precision highp sampler2DArray;
${LIGHT}
${SEASON_GLSL}uniform sampler2D uNoise; float turfNoise(vec2 p) { vec2 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t); return textureLod(uNoise, (i + t + 0.5) / 64.0, 0.0).r; }
${FETCH}${VIEW}${ground()}
uniform usampler2D uShapes; in vec4 iPatch; in vec4 iMore; out vec3 vColor;${step ? '' : ' out float vAcross;'}
const int ROW[${R.length}] = int[${R.length}](${R.join(',')});
vec3 s10(uint v) { ivec3 i = ivec3(int(v << 22u) >> 22, int(v << 12u) >> 22, int(v << 2u) >> 22); return vec3(i) * (1.0 / 511.0); }
// Blades per tuft and tufts per patch at a distance, each falling evenly between the steps
vec2 cvCount(float d) {
  vec4 F = uCvFar; if (d < F.x) { float t = smoothstep(F.x * 0.45, F.x, d); return vec2(mix(64.0, 20.0, t), 128.0); }
  if (d < F.y) { float t = (d - F.x) / (F.y - F.x); return vec2(mix(20.0, 10.0, t), mix(128.0, 96.0, t)); }
  if (d < F.z) { float t = (d - F.y) / (F.z - F.y); return vec2(mix(10.0, 6.0, t), mix(96.0, 40.0, t)); }
  return vec2(6.0, mix(40.0, 12.0, clamp((d - F.z) / (F.w - F.z), 0.0, 1.0)));
}
void main() {
  gl_Position = vec4(0.0, 0.0, -2.0, 1.0); vColor = vec3(0.0);
  int v = gl_VertexID, t = v / ${S.blades * V}, r = v - t * ${S.blades * V}, b = r / ${V}, k = r - b * ${V}, row = ROW[k >> 1]; float side = k == ${V - 1} ? 0.0 : float(k & 1) * 2.0 - 1.0;
  uvec4 T = texelFetch(uTufts, cvAt(int(iPatch.w), t), 0); if (T.y >> 16u == 0u || (T.y >> 16u & 255u) == 0u) return;
  vec2 off = vec2(float(T.x & 4095u), float(T.x >> 12u & 4095u)) * ${f(2 / 4095)}; vec3 root = vec3(iPatch.x + off.x, iPatch.y + (float(T.y & 65535u) - 32768.0) * 0.0005, iPatch.z + off.y); root.y = cvY(root.xz, root.y, float(int(T.z) >> 24) * 0.01);
  vec3 up = vec3(float(int(T.w << 8u) >> 24), 0.0, float(int(T.w) >> 24)) / 127.0; up.y = sqrt(max(1.0 - dot(up.xz, up.xz), 0.05)); vec2 tilt = -up.xz / up.y; float again = iMore.z;
  if (again > 0.0) { float a = float(t) * 2.399963; vec2 m = vec2(cos(a), sin(a)) * 0.11; root += vec3(m.x, dot(m, tilt), m.y); }      // the second layer at one's feet: the same tufts moved a hand's breadth
  vec4 where = projectionMatrix * vec4(mat3(viewMatrix) * (root - uCamera), 1.0); vec2 edge = vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * 0.7; if (where.w < -0.7 || where.w > 0.0 && any(greaterThan(abs(where.xy), where.ww + edge))) return;      // a tuft beside the picture costs nothing more
  float real = distance(root, uCamera), d = uCvSpot.w > 0.0 ? max(real * uCvSpot.z, uCvLeast) : real; vec2 N = again > 0.0 ? vec2(20.0, 128.0) : cvCount(d); float keep = clamp(N.y - float(t), 0.0, 1.0) * clamp(N.x - float(b), 0.0, 1.0) * iMore.y * (again > 0.0 ? (1.0 - smoothstep(uCvFar.x * 0.55, uCvFar.x * 0.95, d)) * smoothstep(0.9, 1.7, d) : 1.0); if (keep <= 0.0) return;
  int shape = int(T.x >> 24u & 63u); uint seed = uint(iPatch.w) * 8192u + uint(t); float tone = cvHash(seed + 77u), size = float(T.y >> 16u & 255u) * 0.01 * smoothstep(uCvFar.w, uCvFar.w * 0.75, cvRim(root, real)); int C = 7; for (int i = 1; i < 8; i++) if (float(shape) < uCvClass[i].x) { C = i - 1; break; } vec4 K = uCvClass[C];
  uvec4 q = texelFetch(uShapes, ivec2(b * 6 + row, shape), 0); ${step ? '' : 'vAcross = side;'} vec3 p = vec3(float(int(q.x << 16u) >> 16), float(int(q.x) >> 16), float(int(q.y << 16u) >> 16)) * (1.0 / 32767.0), dir = s10(q.z), across = s10(q.w); if (tone > 0.5) { p.z = -p.z; dir.z = -dir.z; across.z = -across.z; } float w = float(q.y >> 16u & 255u) * ${f(0.012 / 255)}, dead = float(q.y >> 24u) / 255.0;
  float own = cvHash(seed * 64u + uint(b)), turned = cvHash(seed * 64u + uint(b) + 411u), yaw = float(T.y >> 24u) * ${f(Math.PI / 128)} + again * 0.7 + (turned - 0.5) * 1.1, cy = cos(yaw), sy = sin(yaw); mat2 Y = mat2(cy, sy, -sy, cy); p.xz = Y * p.xz; dir.xz = Y * dir.xz; across.xz = Y * across.xz; p *= size * (0.74 + 0.46 * fract(turned * 7.0));
  vec3 state = turfState(root.y); p.y *= 1.0 - 0.55 * state.z; p.xz *= 1.0 + 0.30 * state.z;      // pressed down by the snow until the new grass is up
  float along = float(row) * 0.2, H = max(K.y * size * (1.0 - 0.55 * state.z), 0.02), y = p.y / H;
  // Wind: slow gusts that run over the slope, and a quick tremble of each blade
  float time = uCvView.y, gust = sin(dot(root.xz, vec2(0.21, 0.13)) - time * 0.9) * sin(dot(root.xz, vec2(-0.07, 0.19)) + time * 0.43) * 0.5 + 0.5; vec2 sway = vec2(0.80, 0.60) * (gust * 0.10 + 0.012 * sin(time * (4.0 + 3.0 * own) + own * 40.0)) * p.y * along * (1.0 - 0.8 * dead); p.xz += sway;
  float depth = 0.0, white = 0.0; vec3 world = root + vec3(p.x, p.y + dot(p.xz, tilt), p.z); vec3 T3 = normalize(vec3(dir.x, dir.y + dot(dir.xz, tilt), dir.z));
  float sky = iMore.x * (1.0 - canopyShade(root)); if (root.y > uSnowLine - 900.0) { white = snow(root, up, sky, depth); float left = 1.0 - smoothstep(0.35, 1.1, depth / (H * 1.3)); if (left <= 0.01 && white > 0.5) return; p.y *= mix(1.0, left, white); }
  // Never thinner than a good half pixel, otherwise it would sparkle; what is left out is made up for by width
  float px = real * uCvView.x, more = min((64.0 * 128.0) / (N.x * N.y), 40.0); vec3 eye = normalize(uCamera - world), flat_ = cross(T3, eye); float l = length(flat_); flat_ = l > 1e-3 ? flat_ / l : across; float show = max(abs(dot(across, flat_)), 0.30);
  float full = clamp(w * size * more, 0.0, max(w * size, 1.5 * px)) * show, wide = max(full, 0.62 * px * (along > 0.9 ? 0.5 : 1.0)); wide *= keep; world += flat_ * (side * 0.5 * wide);

  // ---- Colour: that of the aerial picture under the tuft on average, spread over green, straw and rust from blade to blade ----
  vec3 base = cvLinear(vec3(T.z & 255u, T.z >> 8u & 255u, T.z >> 16u & 255u) / 255.0), turn = vec3(float(T.w & 31u) / 31.0, float(T.w >> 5u & 63u) / 63.0, float(T.w >> 11u & 31u) / 31.0) * 2.0; float autumn = 1.0 - state.x;
  if (state.x < 0.999) { float blot = turfNoise(root.xz * 0.19) * 0.5 + turfNoise(root.xz * 0.83 + 9.0) * 0.5, rust = smoothstep(0.58, 0.86, turfNoise(root.xz * 0.055 + 3.0) * 0.6 + blot * 0.4); base = turfColor(base, turn, root.y, state, clamp(blot * 1.3 - 0.15 + (tone - 0.5) * 0.4, 0.0, 1.0), rust); }      // the same places as on the ground (terrain/material.js)
  float far = smoothstep(uCvFar.x, uCvFar.z, d), dry = clamp(smoothstep(0.70, 1.25, base.r / max(base.g, 1e-3)) * 0.75 + 0.10 + 0.12 * autumn, 0.0, 0.9), pick = clamp(own * 0.75 + tone * 0.35 - 0.05 + 0.18 * dead, 0.0, 1.0), straw = max(smoothstep(1.0 - dry - 0.12, 1.0 - dry + 0.12, pick), step(0.9, dead)); straw = max(straw, smoothstep(0.72, 1.0, along) * (mix(0.08, 0.35, far) + 0.4 * autumn));
  float lum = dot(base, vec3(0.3, 0.6, 0.1)), k2 = 1.0 - 0.45 * far; vec3 pale = lum * mix(vec3(1.18, 1.02, 0.50), vec3(1.26, 1.00, 0.56), autumn) * 1.38, fresh = mix(base, lum * vec3(0.92, 1.08, 0.34), 0.35 * autumn) * 0.80, c = mix(fresh, pale, straw), even = mix(fresh, pale, clamp(dry * 0.85 + 0.10 + 0.10 * autumn, 0.0, 1.0)); c = mix(c, base * c / max(even, vec3(1e-3)), 0.85); c = mix(base, c, k2);
  if (K.z > 0.5 && K.z < 1.5) c = mix(c, lum * mix(vec3(1.0, 1.05, 0.55), vec3(1.78, 0.86, 0.38), smoothstep(0.25, 0.85, autumn)), 0.35 + 0.35 * own - 0.18 * autumn);       // deergrass turns rust red
  if (K.z > 1.5 && K.z < 2.5) c = mix(c, lum * mix(vec3(1.25, 1.10, 0.62), vec3(1.75, 1.22, 0.62), autumn), 0.70);                                                                 // ripe stalks
  c *= 0.78 + 0.44 * cvHash(seed * 64u + uint(b) + 977u); c = mix(c, c * vec3(1.06, 0.97, 0.84), (1.0 - along) * 0.5 * (1.0 - far));
  // From tuft to tuft: some stand dark and lush, some pale; a hand's breadth apart they are alike
  if (far < 0.98) { float clump = turfNoise(root.xz * 2.1 + 5.0), k = clamp(clump * 0.75 + tone * 0.45 - 0.10, 0.0, 1.0), hue = fract(tone * 13.7) * 0.5 + clump * 0.5; c *= mix(vec3(1.0), mix(mix(0.57, 0.72, autumn), mix(1.55, 1.42, autumn), k) * mix(mix(vec3(0.79, 1.02, 0.88), vec3(0.96, 0.98, 0.90), autumn), mix(vec3(1.05, 1.02, 0.80), vec3(1.10, 1.0, 0.84), autumn), hue) * mix(mix(0.72, 0.85, autumn), 1.24, fract(own * 17.0)), 1.0 - far); }
  c *= mix(1.80, 1.24, far) * mix(vec3(1.0, 0.99, mix(0.86, 1.10, far)), vec3(0.95, 0.98, mix(1.02, 1.20, far)), autumn) * (1.0 + 0.30 * smoothstep(0.25, 0.95, dot(eye, up)));      // the picture from the air shows leaves and the shade between them, a leaf alone is this much brighter

  c = turfCalm(c, state.x);
  // ---- Light: a blade deep in the turf sees little sun and little sky; blades glow when the sun is behind them ----
  float deep = clamp(1.0 - y, 0.0, 1.0) * mix(0.62, 1.0, smoothstep(0.03, 0.15, H)), dryLeaf = 0.55 * autumn, ao = mix(mix(0.12 + 0.2 * dryLeaf, 1.0, pow(1.0 - deep, 1.25 - 0.5 * dryLeaf)), 1.0, far * 0.75), sunUp = max(uSunDir.y, 0.12), pass = mix(exp(-3.4 * (1.0 - 0.7 * dryLeaf) * pow(deep, 1.4) / (0.35 + sunUp)), 1.0, far * 0.75);
  if (far < 0.98) { vec2 beam = world.xz - uSunDir.xz / max(uSunDir.y, 0.3) * p.y; float shaft = smoothstep(0.32, 0.65, turfNoise(beam * 15.0)); pass *= mix(1.0, mix(0.22, 0.45, dryLeaf) + 0.95 * shaft * (1.0 - 0.3 * dryLeaf), smoothstep(-0.15, 0.45, deep) * (1.0 - far)); }      // shafts of sun between the neighbours
  float vis = sunVisible(root + vec3(0.0, p.y + 0.02, 0.0), up, 0.0);
  vec3 n = normalize(cross(T3, across)); if (dot(n, eye) < 0.0) n = -n; n = normalize(n + flat_ * side * 0.45 * (1.0 - far)); float nl = dot(n, uSunDir), ground = max(dot(up, uSunDir), 0.0), lit = mix(max(nl, 0.0) * mix(mix(1.55, 1.25, autumn), 0.8, far) + 0.22 * sqrt(max(1.0 - dot(T3, uSunDir) * dot(T3, uSunDir), 0.0)), ground, 0.20 + 0.65 * far), through = max(-nl, 0.0) * K.w * (1.0 - 0.6 * straw) * mix(1.42, 0.5, far);
  vec3 sun = ltSunAt(root.y) * vis * pass; vec3 E = sun * lit + skyLight(root, normalize(up + n * 0.35), sky) * ao; vec3 L = c * E * 0.31830989 + c * sqrt(max(c, 0.0)) * mix(vec3(1.24, 1.44, 0.74), vec3(1.3, 1.6, 0.8), autumn) * sun * through * 0.31830989; L += sun * (0.030 * (1.0 - 0.6 * far) * (1.0 - 0.5 * autumn)) * pow(max(dot(n, normalize(uSunDir + eye)), 0.0), 6.0);      // the waxy skin of the blade gives back a little white light
  vec3 hv = normalize(uSunDir + eye); float th = dot(T3, hv), shine = pow(max(1.0 - th * th, 0.0), 40.0) * 0.022 * (1.0 - 0.8 * dead); L += sun * shine * 0.31830989 * (1.0 - 0.6 * far);
  L *= uCvView.w; if (white > 0.0) L = mix(L, vec3(0.80, 0.83, 0.87) * E * 0.31830989, white * smoothstep(1.2, 0.0, p.y / max(depth, 0.02)) * 0.8);
  vColor = air(L, world); gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (world - uCamera), 1.0);
}`; };
// At one's feet a blade is wide enough to show its keel and its lighter edge
export const grassFragment = step => step ? /* glsl */`in vec3 vColor; out vec4 o; void main() { o = vec4(vColor, 1.0); }` : /* glsl */`in vec3 vColor; in float vAcross; out vec4 o; void main() { float x = abs(vAcross), w = fwidth(vAcross); o = vec4(vColor * mix(0.80 + 0.32 * smoothstep(0.04, 0.42, x) - 0.10 * smoothstep(0.55, 1.0, x), 1.0, smoothstep(0.25, 0.8, w)), 1.0); }`;
