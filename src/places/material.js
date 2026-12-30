// Shaders of the pieces: weathered gneiss, roof slabs, timber, plaster, corrugated iron. The colours arrive per piece; the grain is made here.
const HEAD = /* glsl */`
precision highp float; precision highp int; precision highp sampler3D;
#define GNEISS 0
#define SLAB 1
#define WOOD 2
#define PLASTER 3
#define GALV 4
#define RUST 5
#define PAINT 6
#define DARK 7
#define GLASS 8
#define FARWALL 9
#define SLATE 10
#define PIPE 11
#define PANEL 12
#define PAVE 13
`;
export const pieceVertex = light => HEAD + light + /* glsl */`
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
in vec3 position; in vec4 iPos, iQuat, iSize, iCol, iExt;
#ifndef SHADOW
flat out vec4 vQ, vExt; flat out vec3 vCol, vHalf; flat out ivec2 vMat; flat out vec2 vPar; out vec3 vL, vN, vW;
#endif
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 rnd(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3(v >> 8u) * (1.0 / 16777216.0); }
void main() {
  vec3 h = iSize.xyz * 0.0005, p, n; int mat = int(iCol.w * 255.0 + 0.5); uint seed = uint(iSize.w + 0.5); vec4 q = normalize(iQuat);
#if defined(BOX)
  bool stone = mat == GNEISS || mat == PAVE, slab = mat == SLAB; vec3 r3 = rnd(uvec3(seed, 77u, 5u)); float m = min(h.x, min(h.y, h.z)), r = stone ? min(mat == PAVE ? mix(0.012, 0.045, r3.x) : mix(0.010, 0.030, r3.x), m * 0.7) : slab ? min(0.007, m * 0.6) : mat == WOOD ? min(0.004, m * 0.4) : mat == PLASTER ? 0.00005 : min(0.002, m * 0.3);
  bool flatFace = max(abs(position.x), max(abs(position.y), abs(position.z))) > 2.5;
  if (flatFace) { p = clamp(position, -2.0, 2.0) * 0.5 * h; n = step(2.5, abs(position)) * sign(position); }
  else { vec3 a = abs(position); p = sign(position) * mix(h - r, h, step(1.5, a)); vec3 c = clamp(p, r - h, h - r), d = p - c; n = normalize(d); p = c + n * r; }
  // Hand-broken stone: the eight corners move
  if (stone || slab) {
    vec3 amp = stone ? (mat == PAVE ? h * vec3(0.34, 0.42, 0.34) : vec3(min(h.x * 0.16, 0.05), h.y * 0.30, 0.018)) : vec3(min(h.x * 0.16, 0.045), min(h.y * 0.35, 0.010), 0.045), t = clamp(p / h * 0.5 + 0.5, 0.0, 1.0); mat3 J = mat3(1.0); vec3 o = vec3(0);
    for (int i = 0; i < 8; i++) { vec3 s = vec3(i & 1, (i >> 1) & 1, i >> 2), w = mix(1.0 - t, t, s), dw = (s - 0.5) / h, k = (rnd(uvec3(seed, uint(i), 11u)) * 2.0 - 1.0) * amp; o += k * w.x * w.y * w.z; J[0] += k * dw.x * w.y * w.z; J[1] += k * w.x * dw.y * w.z; J[2] += k * w.x * w.y * dw.z; }
    p += o; n = normalize(mat3(cross(J[1], J[2]), cross(J[2], J[0]), cross(J[0], J[1])) * n);
  }
#elif defined(SHEET)
  p = position * vec3(h.x, 0, h.z); n = vec3(0, 1, 0);
#ifndef SHADOW
  if (iPos.w > 0.0) { float w = 6.2831853 / (iPos.w * 0.001), c = cos(p.x * w); p.y = h.y * (iPos.w > 120.0 ? clamp(c * 2.2 - 0.6, -1.0, 1.0) : c); }
#endif
#else
  bool cap = abs(position.y) > 1.5; p = vec3(position.x * h.x, sign(position.y) * h.y, position.z * h.z); n = cap ? vec3(0, sign(position.y), 0) : normalize(vec3(position.x, 0, position.z));
  if (mat == WOOD) { float k = p.y / max(h.y, 1e-3); vec3 a = rnd(uvec3(seed, 3u, 9u)) - 0.5; p.xz *= 1.0 + 0.10 * a.x * k; p.xz += a.yz * min(h.y * 0.02, 0.05) * (1.0 - k * k); }
#endif
  vec3 w = (modelMatrix * vec4(iPos.xyz * 0.001 + turn(q, p), 1)).xyz;
#ifdef SHADOW
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1);
#else
  vQ = q; vExt = vec4(iExt.xyz, float(seed) / 65536.0); vCol = pow(iCol.rgb, vec3(2.2)); vHalf = h; vMat = ivec2(mat, seed); vPar = vec2(iPos.w * 0.001, 0); vL = p; vN = n; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(curve(w), 1);
#endif
}`;
export const shadowFragment = 'precision highp float; out vec4 o; void main() { o = vec4(0); }';

export const pieceFragment = light => HEAD + light + /* glsl */`
uniform sampler3D uNoise;
flat in vec4 vQ, vExt; flat in vec3 vCol, vHalf; flat in ivec2 vMat; flat in vec2 vPar; in vec3 vL, vN, vW; out vec4 o;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// value (0..1) and slope per metre of a noise with f waves per metre
vec4 grain(vec3 p, vec3 f) { vec4 t = texture(uNoise, p * f * 0.125); return vec4(t.x, (t.yzw - 0.5) * (255.0 / 60.0) * f); }

void rock(vec3 q, float lichen, float wet, inout vec3 a, inout vec3 n, inout float ao, float strength) {
  // Foliation lies in the flat plane of the stone (y); quartz and feldspar layers stand out between dark mica
  vec4 big = grain(q + 3.1, vec3(5.0)), warp = grain(q.zxy + 1.7, vec3(9.0)); vec3 l = q; l.y += 0.030 * (warp.x - 0.5) + 0.015 * (big.x - 0.5);
  vec4 band = grain(l, vec3(8.0, 48.0, 8.0)), chip = grain(q + 9.3, vec3(26.0, 38.0, 26.0)), sand = grain(q * 1.0 + 5.0, vec3(210.0, 300.0, 210.0)), pit = grain(q.yzx + 14.0, vec3(85.0));
  vec3 g = big.yzw * 0.016 + band.yzw * 0.0011 + chip.yzw * 0.0040 + pit.yzw * 0.0010 + sand.yzw * 0.00026; g *= strength; n = normalize(n - (g - n * dot(g, n)));
  float b = band.x * 0.34 + chip.x * 0.34 + pit.x * 0.32; a *= 0.70 + 0.62 * smoothstep(0.28, 0.72, b); a *= 0.74 + 0.52 * sand.x; a = mix(a, a * vec3(1.10, 0.96, 0.78), smoothstep(0.55, 0.8, big.x) * 0.55); ao *= 0.80 + 0.20 * smoothstep(0.2, 0.55, chip.x);
  // Crusts of lichen: pale grey discs, a little yellow-green map lichen, black on the wet side
  float d1 = grain(q + 21.0, vec3(11.0)).x * 0.42 + grain(q.zxy + 2.0, vec3(37.0)).x * 0.33 + pit.x * 0.25, d2 = grain(q.yzx + 33.0, vec3(31.0)).x * 0.6 + pit.x * 0.25 + sand.x * 0.15, d3 = grain(q.zxy + 11.0, vec3(8.0)).x;
  a = mix(a, vec3(0.36, 0.37, 0.32) * (0.85 + 0.3 * sand.x), smoothstep(0.66 - 0.18 * lichen, 0.78 - 0.16 * lichen, d1) * 0.62 * min(lichen * 1.6, 1.0)); a = mix(a, vec3(0.30, 0.33, 0.10) * (0.8 + 0.4 * sand.x), smoothstep(0.72 - 0.10 * lichen, 0.78 - 0.10 * lichen, d2) * 0.6 * lichen);
  a *= 1.0 - (0.26 + 0.18 * wet) * smoothstep(0.50, 0.85, d3 * 0.7 + chip.x * 0.3);
}
void main() {
  int mat = vMat.x; vec3 n = normalize(vN), a = vCol, v = normalize(uCamera - vW), q = vL + vec3(vExt.w * 37.0, vExt.w * 91.0, vExt.w * 53.0); float rough = 0.95, ao = vExt.x, px = max(length(fwidth(vL)), 1e-5), seed = vExt.w, cover = 1.0;
  if (mat == GNEISS || mat == FARWALL) a = mix(vec3(dot(a, vec3(0.30, 0.55, 0.15))) * vec3(1.03, 1.0, 0.94), a, 0.18) * 0.76;                         // the gneiss of the valley is grey, only here and there it rusts
  if (mat == GNEISS && abs(vN.y) < 0.7 && px < 0.03) {
    // One piece is laid of several thin plates: rows of uneven height, broken here and there
    bool end = abs(vN.x) > abs(vN.z); float x = end ? vL.z : vL.x, wide = end ? vHalf.z : vHalf.x, H = 2.0 * vHalf.y, s7 = seed * 911.0, near = smoothstep(0.03, 0.008, px), rows = clamp(floor(H / 0.062 + hash(vec2(s7, 1.0)) - 0.35), 1.0, 5.0), u = vL.y / H + 0.5;
    u += 0.11 * (hash(vec2(s7, 2.0)) * 2.0 - 1.0) * sin(6.2831853 * clamp(u, 0.0, 1.0)) + (grain(q, vec3(3.0)).x - 0.5) * 0.35 / rows + (grain(q, vec3(14.0)).x - 0.5) * 0.10 / rows; float r = clamp(floor(u * rows), 0.0, rows - 1.0), fy = u * rows - r, high = H / rows, len = 0.14 + 0.36 * hash(vec2(s7, r + 3.0)), cx = (x + wide + 0.05 * (grain(q.zyx, vec3(6.0)).x - 0.5)) / len + hash(vec2(r, s7)), c = floor(cx), fx = cx - c;
    float ey = min(r > 0.5 ? fy : 1.0, r < rows - 1.5 ? 1.0 - fy : 1.0) * high, ex = min(cx - c > 0.5 ? 1.0 - fx : fx, 1.0) * len; vec3 k = vec3(hash(vec2(s7 + r, c)), hash(vec2(c, s7 + r + 9.0)), hash(vec2(c + 5.0, s7 - r))); float gap = 0.006 + 0.010 * k.z, joint = smoothstep(gap, gap * 0.3, min(ex, ey)) * near;
    a *= mix(vec3(1.0), (0.68 + 0.64 * k.x) * mix(vec3(0.95, 1.0, 1.06), vec3(1.16, 1.0, 0.80), k.y * k.y * k.y), 0.4 + 0.6 * near); ao *= 1.0 - 0.90 * joint; a *= 1.0 - 0.45 * joint;
    vec2 tilt = vec2((fx - 0.5) * 2.0 * smoothstep(0.022, 0.0, ex), (fy - 0.5) * 2.0 * smoothstep(0.018, 0.0, ey)) * 0.9 + (k.xz - 0.5) * 0.16; n = normalize(n + (end ? vec3(0, tilt.y, tilt.x) : vec3(tilt, 0)) * near);
  }
  if (mat == GNEISS || mat == PAVE) {
    rock(q, vExt.z, 0.0, a, n, ao, 1.0);
    if (mat == GNEISS) { float in_ = vHalf.z - vL.z; if (vPar.x != 0.0) in_ = min(in_, max(vHalf.x - sign(vPar.x) * vL.x, 0.0)); ao *= mix(mix(0.13, 0.5, vExt.y), 1.0, exp(-max(in_ - 0.014, 0.0) * mix(38.0, 14.0, vExt.y))); }                        // joints are deep and dark
    else ao *= mix(0.45, 1.0, smoothstep(-1.0, 0.4, vL.y / vHalf.y));
  } else if (mat == SLAB) {
    rock(q.xyz, vExt.z, 0.6, a, n, ao, 0.8); float e = vPar.x, s = vL.z - (vHalf.z - e); ao *= mix(0.42, 1.0, smoothstep(-0.005, 0.055, s)) * mix(0.35, 1.0, smoothstep(-1.0, 0.5, vL.y / vHalf.y)); a *= 1.0 + 0.10 * smoothstep(e * 0.6, e, s);
  } else if (mat == SLATE) {
    vec4 g = grain(q, vec3(12.0, 12.0, 60.0)); a *= 0.88 + 0.24 * g.x; float s = vL.z - (vHalf.z - vPar.x); ao *= mix(0.6, 1.0, smoothstep(0.0, 0.03, s)); rough = 0.6;
  } else if (mat == WOOD) {
    // fibres run along the longest side
#ifdef POLE
    vec3 t = vec3(vL.y, atan(vL.z, vL.x) * vHalf.x, 0.0); bool end = abs(vN.y) > 0.9;
#else
    bool ex = vHalf.x >= vHalf.y && vHalf.x >= vHalf.z, ey = !ex && vHalf.y >= vHalf.z, end = false; vec3 t = ex ? vL : ey ? vL.yxz : vL.zyx; end = abs(ex ? vN.x : ey ? vN.y : vN.z) > 0.9;
#endif
    if (end) { float r = length(vL.xz); 
#ifndef POLE
      r = length(t.yz + vHalf.yz * 1.7);
#endif
      float k = grain(q, vec3(20.0)).x; a *= (0.86 + 0.30 * smoothstep(0.3, 0.7, 0.5 + 0.5 * sin((r + 0.01 * k) * 900.0) * smoothstep(0.003, 0.0008, px))) * (0.8 + 0.4 * k) * vec3(1.12, 1.0, 0.86); }
    else {
      vec3 u = t + seed * 40.0; vec4 f = grain(u, vec3(2.2, 95.0, 95.0)), c = grain(u + 7.0, vec3(0.9, 14.0, 14.0)); a *= 0.72 + 0.56 * smoothstep(0.2, 0.85, f.x * 0.7 + c.x * 0.3); a = mix(a, vec3(dot(a, vec3(0.33))) * vec3(1.05, 1.0, 0.93), 0.25 + 0.45 * c.x);
#ifndef POLE
      vec3 g = (ex ? f.yzw : ey ? f.zyw : f.wzy) * 0.00045; n = normalize(n - (g - n * dot(g, n)));
      float K = floor(t.x / 0.42), wide = ex ? max(vHalf.y, vHalf.z) : ey ? max(vHalf.x, vHalf.z) : max(vHalf.x, vHalf.y); vec2 kn = vec2(hash(vec2(K, seed * 91.0)), hash(vec2(K + 7.0, seed * 57.0))); float across = ex ? (vHalf.y > vHalf.z ? vL.y : vL.z) : ey ? (vHalf.x > vHalf.z ? vL.x : vL.z) : (vHalf.x > vHalf.y ? vL.x : vL.y), kd = length(vec2((fract(t.x / 0.42) - 0.15 - 0.7 * kn.x) * 0.42 / 1.7, across - (kn.y - 0.5) * 1.4 * wide)) / (0.007 + 0.010 * kn.y);     // a knot here and there, a fingertip wide
      a *= 1.0 - (0.50 * smoothstep(1.15, 0.75, kd) + 0.12 * smoothstep(2.6, 1.0, kd)) * step(0.45, kn.x * 0.6 + kn.y * 0.6);
#endif
    }
  } else if (mat == PLASTER) {                                                                       // lime plaster thrown over rubble: it follows the stones, runs, splashes from the ground, and flakes off low down
    vec4 b = grain(vW * vec3(1, 0.6, 1), vec3(1.7)), d = grain(vW + 7.3, vec3(4.6)), c = grain(vW, vec3(13.0)), f = grain(vW, vec3(120.0)), run = grain(vW * vec3(1, 0.10, 1), vec3(5.0)), foot = grain(vW * vec3(1, 0.5, 1) + 3.1, vec3(2.6));
    vec3 ln = b.yzw * 0.0045 + d.yzw * 0.0034 + c.yzw * 0.0012 + f.yzw * 0.00025; vec4 iq = vec4(-vQ.xyz, vQ.w); ln = turn(iq, ln); vec3 n0 = n; n = normalize(n - (ln - n * dot(ln, n)));
    a *= 0.84 + 0.22 * b.x + 0.14 * (d.x - 0.5) + 0.14 * (c.x - 0.5) + 0.12 * (f.x - 0.5); a = mix(a, a * vec3(0.80, 0.76, 0.68), smoothstep(0.52, 0.8, b.x) * 0.7); a *= 1.0 - 0.20 * smoothstep(0.55, 0.80, run.x);
    if (vExt.y > 0.5) {                                                                              // height above the ground
      float y = vL.y + vHalf.y - 0.7, splash = exp(-max(y, 0.0) / (0.12 + 0.55 * foot.x)); a = mix(a, a * vec3(0.52, 0.47, 0.39), splash * 0.85);
      float off = smoothstep(0.0, 0.05, foot.x + 0.30 * (c.x - 0.5) + 0.10 * (f.x - 0.5) + 0.34 * exp(-max(y, 0.0) / 0.5) - 0.98); if (off > 0.0) { vec3 a2 = vec3(0.33, 0.305, 0.265), n2 = n0; float ao2 = ao; rock(q, 0.2, 0.0, a2, n2, ao2, 1.0); a = mix(a, a2, off); n = normalize(mix(n, n2, off)); ao = mix(ao, ao2 * 0.92, off); }
    }
  } else if (mat == GALV || mat == RUST || mat == PAINT || mat == PIPE) {
#ifdef SHEET
    float pitch = vPar.x; if (pitch > 0.0) { float w = 6.2831853 / pitch, s = sin(vL.x * w), c = cos(vL.x * w), k = -vHalf.y * w * s; if (pitch > 0.12) k *= 2.2 * step(abs(c * 2.2 - 0.6), 1.0); k *= smoothstep(pitch * 0.45, pitch * 0.12, px); n = normalize(vec3(-k, 1.0, 0.0)); ao *= 0.86 + 0.14 * mix(0.0, c, smoothstep(pitch * 0.45, pitch * 0.12, px)); if (!gl_FrontFacing) n = -n; }
    vec2 s2 = vec2(vL.x, vL.z);
#else
    vec2 s2 = vL.xz;
#endif
    vec3 u = vec3(s2.x, s2.y, seed * 71.0); float run = grain(u, vec3(16.0, 1.3, 1.0)).x, spot = grain(u + 4.0, vec3(5.0, 3.2, 1.0)).x, fine = grain(u, vec3(90.0, 60.0, 1.0)).x, down = vL.z / vHalf.z * 0.5 + 0.5, r = vExt.y;
    float k = smoothstep(0.62, 0.40, 1.0 - (0.45 * run + 0.4 * spot + 0.15 * fine) + 0.42 - r * 0.85 - 0.10 * abs(down * 2.0 - 1.0) * step(0.03, r));
    vec3 rust = mix(vec3(0.200, 0.115, 0.086), vec3(0.108, 0.062, 0.048), spot) * (0.72 + 0.56 * fine);
    if (mat == RUST) { a = a * mix(vec3(1.18, 1.08, 1.0), vec3(0.76), spot) * (0.72 + 0.5 * run); a = mix(a, rust, 0.35 * k); rough = 0.95; }
    else if (mat == GALV) { a *= 0.86 + 0.20 * run + 0.10 * (fine - 0.5); a = mix(a, rust * 1.15, k * step(0.005, r)); rough = mix(0.42, 0.95, k); }
    else if (mat == PAINT) { a *= 0.88 + 0.24 * run; rough = 0.50; } else { a *= 0.8 + 0.4 * spot; rough = 0.5; }
    // rows of nails in the crests
#ifdef SHEET
    if (px < 0.012 && vPar.x > 0.0 && vPar.x < 0.12 && mat != PIPE) { float cx = vL.x / vPar.x, cr = abs(fract(cx + 0.5) - 0.5) * vPar.x, id = mod(floor(cx + 0.5), 3.0), z = abs(fract(vL.z / 0.72) - 0.5) * 0.72, d = length(vec2(cr, z)); float nail = smoothstep(0.008, 0.006, d) * step(id, 0.5); a = mix(a, vec3(0.09, 0.07, 0.06), nail * 0.8); a = mix(a, rust, step(id, 0.5) * smoothstep(0.012, 0.0, cr) * smoothstep(0.30, 0.0, fract(vL.z / 0.72 + 0.5) * 0.72) * 0.45); }
#endif
  } else if (mat == GLASS) rough = 0.06; else if (mat == PANEL) { vec2 g = abs(fract(vL.xz / 0.156) - 0.5); a = mix(a, vec3(0.16, 0.18, 0.21), smoothstep(0.47, 0.49, max(g.x, g.y)) * smoothstep(0.03, 0.01, px)); rough = 0.12; }
  else if (mat == FARWALL) {
    // the same coursed stones without geometry
    float x = dot(turn(vQ, vec3(1, 0, 0)), vW), y = vW.y + 0.05 * grain(vW, vec3(0.5)).x, B = floor(y / 0.54), hs = hash(vec2(B, floor(x / 1.1 + hash(vec2(B, 2.0))))), H = hs < 0.35 ? 0.054 : hs < 0.8 ? 0.077 : 0.108, row = floor(y / H) + B * 7.0, w = 0.15 + 0.32 * hash(vec2(row, 3.0)), cx = x / w + hash(vec2(row, 1.0)), c = floor(cx), far = smoothstep(0.12, 0.03, px); vec3 k = vec3(hash(vec2(row, c)), hash(vec2(c, row + 9.0)), hash(vec2(c + 5.0, row)));
    vec2 e = 0.5 - abs(fract(vec2(cx, y / H)) - 0.5); float joint = smoothstep(0.018, 0.0, min(e.x * w, e.y * H)); a *= mix(vec3(1.09, 1.12, 1.17), (0.74 + 0.80 * k.x) * mix(vec3(1.0, 1.04, 1.10), vec3(1.12, 1.0, 0.82), k.y * k.y) * (1.0 - 0.75 * joint * (1.0 - vExt.y)), far);
  }
  vec3 N = normalize(turn(vQ, n)), G = normalize(turn(vQ, normalize(vN)));
#ifdef SHEET
  if (!gl_FrontFacing) G = -G;
#endif
  float open = 1.0 - canopyShade(vW), sky = 0.92 * ao * open, depth, white = snow(vW, G, 0.92 * open, depth) * step(0.3, G.y); white *= smoothstep(0.0, 0.05, depth) * mix(1.0, 0.0, smoothstep(0.6, 0.2, ao)); 
  if (white > 0.0) { a = mix(a, vec3(0.80, 0.83, 0.86), white); N = normalize(mix(N, G, white * 0.8)); rough = mix(rough, 0.85, white); }
  float sun = sunVisible(vW, G, 0.0) * mix(1.0, smoothstep(0.10, 0.45, ao), 0.7); o = vec4(air(shade(a, vW, N, v, rough, sky, sun), vW), 1.0);
}`;
