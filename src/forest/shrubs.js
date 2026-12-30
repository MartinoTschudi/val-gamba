// Shrubs that grow in carpets and thickets: the dwarf shrub heath (alpenrose, juniper, bilberry) and the green alder. Every plant stands where the aerial picture shows one and has its colour (assets/forest/heath.bin, alder.bin).
// Close by a clump is made of leaves (shrub-plants.js), further away of cards with pictures of those leaves. Heath ends where the picture of the ground shows its tops and gaps well enough; alder is drawn to the horizon.
import { once, SMALL, FINER } from '../core/small.js'; import * as THREE from 'three';
import { grow, pictures, HEATH, ALDER } from './shrub-plants.js';
import { UNIT, OFFSET } from './trees.js'; import { calm } from './config.js'; import { GREEN_GLSL } from '../core/season.js'; import { fetched } from '../core/early.js'; import { bushAside } from './room.js';

const ROW = 2048, WIDTH = 0.08;                                // clumps per row of the data texture; a change of detail happens over 8 % of the distance, by share of the samples of a pixel
// to: distance in metres (on a screen of 1964 lines and 45 degrees) up to which each step of detail is used, clump by clump; cast: how far shadows are thrown into the squares around the camera; room: clumps per draw
// far: cells that begin beyond the last distance are drawn whole. The bands take every clump, every second, every fourth, every eighth and let them grow, so that the thicket stays closed
const SETS = {
  heath: { file: 'heath.bin', list: HEATH, unit: 1, cell: 32, end: 1, steps: 3, room: [128, 1024, 4096], high: { to: [6.8, 19, 78], cast: [14, 46, 78, 0] }, medium: { to: [5, 15, 60], cast: [9, 40, 60, 0] }, low: { to: [0, 11, 45], cast: [0, 24, 0, 0] } },
  alder: { file: 'alder.bin', list: ALDER, unit: 4, cell: 64, end: 0, steps: 4, room: [128, 1024, 3072, 20480], high: { to: [8, 27, 105, 500], cast: [20, 60, 170, 420] }, medium: { to: [7, 20, 80, 380], cast: [16, 50, 150, 300] }, low: { to: [0, 20, 70, 260], cast: [0, 40, 120, 0] }, far: [[500, 1, 1], [1000, 0.5, 1.32], [1900, 0.25, 1.80], [3600, 0.125, 2.50]], farRoom: 327680 } }; if (FINER) { SETS.heath.low = { to: [0, 15, 60], cast: [0, 40, 0, 0] }; SETS.alder.low = { to: [0, 20, 80, 380], cast: [0, 50, 150, 0] }; }          // farRoom: clumps in the first band, half as many in each one after it. Counted from alder.bin at five standpoints, all directions together, the most are 35 000, 60 000, 33 000 and 23 000 in bands one to four

const HEAD = 'precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2D;\nuniform mat4 projectionMatrix, viewMatrix;\n';
const RECORD = S => /* glsl */`
uniform highp usampler2D uHeath; uniform vec4 uMeanColor; uniform vec3 uClump; uniform float uGain;      // of this shape: mean colour of its leaves, kind; radius and height as modelled (m), growth in the far bands; what makes up for the shade inside the pictures
in vec4 aP, aN, aC, aK; in vec2 aU;
#ifdef FAR
in float iI;
#else
in vec4 iI; in vec2 iN;                                       // iI: number of the clump, share of this step that is gone (below 0: how flat it lies on the ground), that is there, height of the drawn ground above the stored one (m); iN: direction of the drawn ground (x, z)
#endif
vec3 linear(uint c) { vec3 v = vec3(uvec3(c, c >> 8, c >> 16) & 255u) / 255.0; return v * (v * (v * 0.305306011 + 0.682171111) + 0.012522878); }
void clump(out vec3 root, out vec3 up, out mat3 F, out vec3 size, out vec3 tint, out float seed, out float sky) {
#ifdef FAR
  uint id = uint(iI); float lift = -0.1;
#else
  uint id = uint(iI.x); float lift = iI.w;
#endif
  uvec4 a = texelFetch(uHeath, ivec2(int(id % ${ROW}u), int(id / ${ROW}u)), 0);
  root = vec3(float(a.x & 0xFFFFFu) / ${UNIT}.0 - ${OFFSET}.0, float(a.z & 0xFFFFu) * 0.05 + lift, float(a.y & 0xFFFFFu) / ${UNIT}.0 - ${OFFSET}.0);
#ifdef FAR
  up = vec3(float(int(a.z << 8u) >> 24), 0.0, float(int(a.z) >> 24)) / 127.0;
#else
  up = vec3(iN.x, 0.0, iN.y);
#endif
  up.y = sqrt(max(1.0 - dot(up.xz, up.xz), 0.08)); seed = float(a.w >> 24) / 256.0; float r = float((a.y >> 20) & 255u) * ${(0.006 * S.unit).toFixed(4)}, h = float((a.x >> 20) & 255u) * ${(0.005 * S.unit).toFixed(4)}, s = r / uClump.x * uClump.z; sky = float(a.y >> 28) / 15.0; size = vec3(s, clamp(h / uClump.y, 0.55 * s, 1.6 * s), s); tint = linear(a.w);
  ${S.unit > 1 ? 'float cliff = smoothstep(0.55, 0.86, length(up.xz)); size *= vec3(1.0 - 0.15 * cliff, 1.0 - 0.50 * cliff, 1.0 + 0.55 * cliff * fract(seed * 3.3));          // on steep rock a flat cushion, drawn out along the ledge' : ''}
  // Dwarf shrubs lie on the slope, turned at random; alder grows up from it and leans downhill
  ${S.unit > 1 ? 'float t = (seed - 0.5) * 0.9 + (dot(up.xz, up.xz) > 1e-4 ? atan(up.z, up.x) : seed * 44.0); vec3 y = normalize(mix(vec3(0.0, 1.0, 0.0), up, 0.75)); if (fract(seed * 13.7) > 0.5) size.z = -size.z;' : 'float t = seed * 43.98; size *= vec3(0.86 + 0.34 * fract(seed * 5.7), 0.70 + 0.75 * fract(seed * 9.1) * fract(seed * 23.7 + 0.3), 0.80 + 0.40 * fract(seed * 17.3)); vec3 y = normalize(mix(vec3(0.0, 1.0, 0.0), up, 0.94));'}
  vec3 x = normalize(vec3(cos(t), 0.0, sin(t)) - y * dot(vec3(cos(t), 0.0, sin(t)), y)); F = mat3(x, y, cross(x, y));
}
`;
const BLOOM = /* glsl */`
// Alpenrose: bloom moves up the slope, about 19 June at 1700 m, 25 June at the huts of Setag, 6 July at 2100 m (photographs of 12 July 2025 show none left at 1850 m); some clumps stay without flowers
float bloom(float y, float seed, float day) { return fract(seed * 7.7) > 0.62 ? 0.0 : 1.0 - smoothstep(6.0, 15.0, abs(day - 170.0 - (y - 1700.0) * 0.042 - (seed - 0.5) * 7.0)); }
`;
const vertex = (LIGHT, S, step, shadow) => HEAD + /* glsl */`
${LIGHT}
${RECORD(S)} ${BLOOM} uniform vec4 uWhen;                      // day of the year, time (s), -, -
flat out vec3 vTint, vSun, vUp, vSide, vAirT, vAirI; flat out vec4 vMore; flat out vec2 vKeep; out vec2 vBlade; flat out mat3 vF; out vec3 vWorld, vN; out vec4 vC; out vec2 vU;
void main() {
  vec3 root, up, size, tint; mat3 F; float seed, sky, deep = 0.0; clump(root, up, F, size, tint, seed, sky); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); float kind = aK.x, white = 0.0, leaves = uSeason.w;
  if (root.y > uSnowLine - 900.0) { white = snow(root, up, 0.85, deep); deep = min(deep, ${S.unit > 1 ? '2.2' : '1.6'}); if (deep > uClump.y * size.y * ${S.unit > 1 ? '0.95' : '1.02'}) return; }              // under the snow
  if (kind > 2.5 && kind < 3.5 && aC.w > bloom(root.y, seed, uWhen.x)) return;
  if (kind > 1.5 && kind < 2.5 && aC.w > leaves * 1.02) return;
  if (kind > 4.5 && kind < 5.5 && leaves < 0.45) return;
  vec3 p = aP.xyz * size; ${step < 2 ? `{ float t = uWhen.y, g = 0.5 + 0.5 * sin(dot(root.xz, vec2(0.21, 0.13)) - t * 0.9) * sin(dot(root.xz, vec2(-0.07, 0.19)) + t * 0.43), b = aP.w * aP.w * ${S.unit > 1 ? '3.0' : '1.0'}; p.xz += b * vec2(0.010 * g + 0.004 * sin(t * 3.1 + p.x * 17.0 / ${S.unit}.0 + seed * 30.0), 0.004 * sin(t * 2.3 + p.z * 19.0 / ${S.unit}.0)); }` : ''}
  ${S.unit > 1 ? '{ float bent = smoothstep(0.3, 1.8, deep) * 0.30; p.y *= 1.0 - bent; p.x += bent * p.y; }          // snow presses the stems down' : ''}
#ifdef FAR
  root.y -= deep * 0.96; { float j = fract(sin(float(gl_VertexID) * 12.9898 + seed * 78.233) * 43758.5453); p *= vec3(0.84 + 0.32 * j, 0.88 + 0.24 * fract(j * 7.1), 0.84 + 0.32 * j); }          // every bush its own outline
#else
  { float low = clamp(-iI.y, 0.0, 1.0); p.y *= 1.0 - low; root.y -= deep * 0.96 + 0.22 * low * low; }
#endif
  vWorld = root + F * p;
#ifdef FAR
  vWorld.y -= step(aP.y, 0.0) * 0.45 * size.x * uClump.x * length(up.xz);          // the foot reaches into the slope on the lower side too, or one looks under the bush as under an umbrella
#endif
  ${shadow ? 'vMore = vec4(kind, 0.0, 0.0, seed); vU = aU; gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);' : `
  float dist = distance(root, uCamera); vec3 v = normalize(uCamera - root), side = normalize(vec3(v.x, 0.10, v.z)), q = root + vec3(0.0, ${S.unit > 1 ? 'uClump.y * size.y * 0.9' : '0.3'}, 0.0); float free = ${S.unit > 1 ? '0.5 + 0.5 * sky' : 'sky * (1.0 - canopyShade(root))'}; vec2 m = ltMountains(q, dist * uLtAirAt.w);
  vSun = ltSunAt(q.y) * m.x * mix(1.0, m.y, uLtSwitch.x > 0.5 ? smoothstep(300.0, 350.0, dist)${S.unit > 1 ? ' * 0.6' : ''} : 1.0) * ltClouds(q); vUp = skyLight(q, up, free); vSide = skyLight(q, side, free${S.unit > 1 ? '' : ' * 0.8'});${S.unit > 1 ? ' { float c = 1.0 + 0.9 * uSeason.w * smoothstep(250.0, 800.0, dist) + (0.9 + 1.2 * smoothstep(50.0, 110.0, dist) * (1.0 - smoothstep(240.0, 520.0, dist))) * smoothstep(0.60, 0.90, length(up.xz)); const vec3 Y = vec3(0.3, 0.6, 0.1); vUp = mix(vUp, dot(vUp, Y) * vec3(1.12, 1.0, 0.82), 0.25) * c; vSide = mix(vSide, dot(vSide, Y) * vec3(1.12, 1.0, 0.82), 0.3) * c; } /* a bush on a wall is open to the light of the valley on all sides but one; sky was measured on the ground below it, its crown sees more. From across the valley one looks at the dim lower sides: without more light there the thickets were black holes in shaded slopes, darker than the spruces */' : ''} vAirI = air(vec3(0.0), q); vAirT = air(vec3(1.0), q) - vAirI;
  vN = F * (aN.xyz / vec3(size.xy, abs(size.z)) * vec3(1.0, 1.0, sign(size.z)));
  // Brightness of the ground picture there; of its hue only a part, a leaf keeps its own green. The factors at the end make up for the shade inside a bush, which the picture from above already contains
  { const vec3 Y = vec3(0.3, 0.6, 0.1); float k = pow(clamp(dot(tint, Y) / dot(uMeanColor.rgb, Y), 0.2, 2.5), 0.8); vec3 h = tint / max(uMeanColor.rgb, vec3(0.004)); h /= max(dot(h, Y), 0.01); h.b = mix(h.b, min(h.b, 1.1 * h.g), uSeason.y); vTint = mix(vec3(1.0), h, mix(0.4, 1.0, smoothstep(${S.unit > 1 ? '15.0, 90.0' : '8.0, 40.0'}, dist))) * k * (0.90 + 0.20 * fract(seed * 5.3))${S.unit > 1 ? ` * ${[1.62, 1.68, 1.80, 2.10, 2.20][step].toFixed(2)}` : step < 2 ? ' * 1.3' : ' * uGain'}; ${S.unit > 1 ? 'vTint *= mix(vec3(1.0), vec3(0.98, 0.86, 1.02), 0.8);' : ''} }
  vC = vec4(aC.rgb * aC.rgb, aN.w); vMore = vec4(kind, aC.w, white * (1.0 - smoothstep(0.0, 0.08, -deep)), seed); vU = aU; vBlade = aK.yz / 254.0; vF = F * mat3(1, 0, 0, 0, 1, 0, 0, 0, sign(size.z));
#ifdef FAR
  vKeep = vec2(0.0, 1.0);
#else
  vKeep = iI.yz;
#endif
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (vWorld - uCamera), 1.0);`}
}`;
// A leaf of green alder at p (along, across), 0..1: x how far inside its toothed outline (in units of its half width), y the veins
const BLADE = /* glsl */`
vec2 blade(vec2 p) {
  float t = clamp(p.x, 0.0, 1.0), a = abs(p.y * 2.0 - 1.0) * 1.05, w = 2.36 * pow(t, 0.55) * pow(1.0 - t, 0.70), s = t - a * 0.30, e = max(fwidth(s) * 8.5, 0.02), f = abs(fract(s * 8.5) - 0.5);
  w *= 1.0 - 0.09 * fract(1.0 - t * 9.0) - 0.06 * fract(1.0 - t * 27.0); return vec2(w - a, max(1.0 - smoothstep(0.04, 0.12 + e, 0.5 - f), 1.0 - smoothstep(0.02, 0.07, a)) * (1.0 - smoothstep(0.15, 0.6, e)));
}
`;
const PICTURE = /* glsl */`
uniform sampler2D uPicA, uPicB; const vec3 WOOD = vec3(0.150, 0.124, 0.098);
float evenNoise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
// Outline of the leaves on a card. Of alder only the net of twigs is left in late autumn and winter (second row of the pictures): cover() is the share of the surface that is still covered
float leafAlpha(vec2 at) { float a = texture(uPicA, at).a; a = clamp((a - 0.45) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0); if (a < 0.05) discard; return a; }
float cover(vec2 at, float leaves) { return mix(clamp(texture(uPicA, at + vec2(0.0, 0.5)).a * 1.5 + 0.10, 0.0, 1.0), 1.0, smoothstep(0.05, 0.75, leaves)); }
`;
const shadowFragment = (LIGHT, S, step) => HEAD + /* glsl */`${PICTURE} uniform float uLeaves; flat in vec4 vMore; in vec2 vU; out vec4 o; void main() { vec2 at = vU * 0.5 + 0.5; if (vMore.x > 3.5 && ${S.unit > 1 ? 'uLeaves > 0.45 && ' : ''}texture(uPicA, at).a < 0.45) discard; ${S.unit > 1 && step > 1 ? 'if (uLeaves < 0.95 && cover(at, uLeaves) < evenNoise(gl_FragCoord.xy)) discard;' : ''} o = vec4(1.0); }`;
const fragment = (LIGHT, S, step, fade) => HEAD + /* glsl */`
${LIGHT} ${GREEN_GLSL}
${PICTURE} ${BLOOM} ${step < 2 ? BLADE : ''} uniform vec4 uMeanColor, uWhen; uniform float uDots; flat in vec3 vTint, vSun, vUp, vSide, vAirT, vAirI; flat in vec4 vMore; flat in vec2 vKeep; in vec2 vBlade; in vec3 vWorld, vN; in vec4 vC; in vec2 vU; flat in mat3 vF; out vec4 outColor;
// Autumn, after the aerial picture of autumn 2025: bilberry turns ochre to dull crimson, every leaf at its own time; alder gets a little yellow and brown before its leaves fall; evergreen leaves turn olive
vec3 autumn(vec3 c, float kind, float chance) {
  float a = uSeason.x, y = dot(c, vec3(0.3, 0.6, 0.1)), q = fract(chance * 9.7); if (kind < 1.5) return c * mix(vec3(1.0), vec3(1.36, 0.98, 1.15) * mix(0.75, 1.05, q), a);
  vec3 late = kind > 2.5 ? y * mix(vec3(1.25, 1.05, 0.40), vec3(1.65, 0.92, 0.42), q) : y * mix(vec3(1.42, 0.62, 0.50), vec3(1.08, 0.86, 0.50), q) * mix(0.52, 0.80, fract(chance * 5.1)); c = mix(c, late, smoothstep(0.12 + 0.35 * chance, 0.40 + 0.40 * chance, a) * (kind > 2.5 ? 0.45 : 1.0));
  return kind > 2.5 ? c : mix(y * vec3(1.05, 0.72, 0.42), c, smoothstep(0.0, 0.6, uSeason.w));          // bare bilberry: a haze of thin red-brown twigs
}
${S.unit > 1 && step < 1 ? 'float vh(vec2 p) { vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); } float vnoise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(vh(i), vh(i + vec2(1, 0)), f.x), mix(vh(i + vec2(0, 1)), vh(i + 1.0), f.x), f.y); }' : ''}
vec3 living(vec3 c, float kind) { return calmGreen(c, kind > 2.5 ? vec3(0.91, 0.93, 0.92) : vec3(0.98, 0.92, 0.97), kind > 2.5 ? 0.73 : 0.85, uSeason.y); }      // alder; heath
float nearShade(vec3 w) {
  vec3 p = uLtNearR * w; for (int i = 0; i < 4; i++) { vec4 c = uLtNearC[i]; vec2 q = (p.xy - c.xy) * c.w; if (c.w <= 0.0 || max(abs(q.x), abs(q.y)) > 0.47) continue; float texel = 2.0 / (c.w * float(textureSize(uLtNear, 0).x)); return shadowTap(uLtNear, vec3((q + 0.5) * 0.5 + vec2(i & 1, i >> 1) * 0.5, (uLtNearZ[i].x - p.z - ${step < 2 ? '2.0' : '3.0'} * texel - ${step === 1 && S.unit > 1 ? '(0.012 + 0.22 * smoothstep(10.0, 17.0, distance(w, uCamera)))' : step < 2 ? '0.012' : S.unit > 1 ? '0.10' : '0.03'}) * uLtNearZ[i].y + 0.5)); }
  return 1.0;
}
void main() {
${fade ? '  float keep = min(vKeep.y, 1.0 - max(vKeep.x, 0.0)); if (uDots > 0.5 && evenNoise(gl_FragCoord.xy) >= keep) discard;          // without several samples per pixel only dots are left' : ''}
  vec3 v = normalize(uCamera - vWorld), n = normalize(vN), c; float open = vC.a, kind = uMeanColor.w, flower = 0.0, leaf = 1.0, alpha = 1.0, rib = 0.0; vec2 at = vU * 0.5 + 0.5;
${step < 2 ? `
  ${step < 2 ? '{ vec2 b = vMore.x > 1.5 && vMore.x < 2.5 ? blade(vBlade) : vec2(1.0, 0.0); alpha = clamp(b.x / max(fwidth(b.x), 1e-4) + 0.5, 0.0, 1.0); if (alpha < 0.05) discard; rib = b.y; }' : ''}
  c = vC.rgb * (1.0 + 0.20 * rib);${S.unit > 1 && step < 1 ? `
  if (vMore.x > 1.5 && vMore.x < 2.5) {                       // a leaf of alder: bulging between its veins, each with its own green, a few eaten or spotted
    float q = vMore.y, near = 1.0 - smoothstep(0.0016, 0.006, length(fwidth(vWorld))); vec3 px = dFdx(vWorld), py = dFdy(vWorld); vec2 ux = dFdx(vBlade), uy = dFdy(vBlade); c *= mix(0.66, 1.34, fract(q * 7.31)) * mix(vec3(1.0), vec3(1.30, 1.10, 0.80), pow(fract(q * 3.7), 4.0));
    if (near > 0.0) { float det = ux.x * uy.y - ux.y * uy.x; vec3 T = (px * uy.y - py * ux.y) * sign(det); T /= max(length(T), 1e-9);
    float a = abs(vBlade.y * 2.0 - 1.0) * 1.05, ph = (vBlade.x - a * 0.30) * 8.5; n = normalize(n - T * sin(6.2831853 * ph) * 0.30 * near * smoothstep(0.02, 0.12, a));
    c *= (1.0 + 0.26 * rib * near) * (1.0 + near * (0.20 * vnoise(vBlade * vec2(9.0, 7.0) + q * 91.0) - 0.10)); }          // only where the veins are wider than a pixel
    float bad = step(0.86, fract(q * 17.9)), sp = bad > 0.5 ? vnoise(vBlade * vec2(6.0, 5.0) + q * 37.0) : 0.0; if (bad > 0.5 && sp > 0.80 && alpha > 0.0) discard; c = mix(c, vec3(0.085, 0.055, 0.022), bad * smoothstep(0.66, 0.78, sp)); } 
  else if (vMore.x < 0.5 && vBlade.x > 0.01) {                // bark of a stem: grey-brown, smooth, with pale pores in short rows across and grey lichen
    float turn = atan(dot(n, vF[2]), dot(n, vF[0])), L = vBlade.x * 2.6; vec2 g = vec2(turn * 2.4, L * 46.0 + 1.7 * vnoise(vec2(turn * 1.3, L * 3.0))), k = floor(g); float h = fract(sin(dot(k, vec2(127.1, 311.7))) * 43758.5453); vec2 f = fract(g) - vec2(0.35 + 0.3 * h, 0.5);
    float near = 1.0 - smoothstep(0.0010, 0.004, length(fwidth(vWorld))), pore = (1.0 - smoothstep(0.55, 1.0, length(f * vec2(2.6, 4.2)))) * step(0.52, h), big = vnoise(vec2(turn * 1.6, L * 7.0) + vMore.w * 40.0), fine = near > 0.0 ? vnoise(vec2(turn * 7.0, L * 120.0)) : 0.5;
    c *= mix(0.62, 1.30, big) * mix(0.82, 1.18, fine * near + 0.5 * (1.0 - near)); c = mix(c, vec3(0.175, 0.150, 0.115), pore * near * 0.75); c = mix(c, vec3(0.185, 0.200, 0.155), smoothstep(0.60, 0.74, vnoise(vec2(turn * 2.2 + 9.0, L * 11.0) + vMore.w * 71.0)) * 0.7);
    vec3 X = dFdx(vWorld), Y = dFdy(vWorld); float hh = pore * 0.0012 + 0.0010 * big + 0.0006 * fine; vec3 r1 = cross(Y, n), r2 = cross(n, X); float dd = dot(X, r1); n = normalize(abs(dd) * n - near * sign(dd) * (dFdx(hh) * r1 + dFdy(hh) * r2)); }` : ''} bool under = dot(n, v) < 0.0; if (under) n = -n; leaf = vMore.x > 0.5 ? 1.0 : 0.0; flower = vMore.x > 2.5 && vMore.x < 3.5 ? 1.0 : 0.0;
  if (vMore.x > 3.5) { alpha = leafAlpha(at); c = pow(texture(uPicA, at).rgb, vec3(2.0)) * 0.36 * ${S.unit > 1 ? '0.55' : '0.50'}; open *= 0.4 + 0.8 * texture(uPicB, at).z; flower = 0.0; }
  if (leaf > 0.5 && flower < 0.5) { c = living(autumn(c, kind, vMore.y) * vTint, kind); if (kind < 0.5 && under) c = mix(c, vec3(0.080, 0.050, 0.020), ${step < 1 ? '0.22' : '0.14'}); if (kind > 2.5 && under) c *= vec3(1.22, 1.18, 1.45); }` : `
  vec4 A = texture(uPicA, at), B = texture(uPicB, at); if (kind < 0.5) { float f = bloom(vWorld.y, vMore.w, uWhen.x); if (f > 0.01) A = mix(A, texture(uPicA, at + vec2(0.0, 0.5)), f); } ${S.unit > 1 && step < 4 ? 'if (vMore.x < 5.5) { vec4 M = textureLod(uPicA, at, 4.0); A.rgb = mix(M.rgb / max(M.a, 0.3) * 0.62, A.rgb, clamp(A.a, 0.0, 1.0)); }          // between the leaves of the core one sees more leaves, not black' : ''}
  c = A.rgb * A.rgb * 0.36; vec3 b = vec3(B.rg * 2.0 - 1.0, 0.0); b.z = sqrt(max(1.0 - dot(b.xy, b.xy), 0.02)); bool front = gl_FrontFacing${S.unit > 1 ? ' == (determinant(vF) > 0.0)' : ''}; if (!front) n = -n; /* every other alder is mirrored */ ${step === 2 ? '{ vec3 px = dFdx(vWorld), py = dFdy(vWorld); vec2 ux = dFdx(vU), uy = dFdy(vU); vec3 T = px * uy.y - py * ux.y, Q = py * ux.x - px * uy.x; float l = 1.0 / sqrt(max(max(dot(T, T), dot(Q, Q)), 1e-20)); if (ux.x * uy.y - ux.y * uy.x < 0.0) l = -l; n = normalize((T * b.x + Q * b.y) * l * 0.8 + n); }' : ''} c = living(autumn(c, kind, fract(vMore.w * 3.1 + 0.5 * (B.z - 0.5) + 0.3 * B.x)) * vTint, kind);
  // Shoots that stand out catch the light, the gaps between them are dim: height against the mean height around
  float out2 = B.a - texture(uPicB, at, 2.5).a, out3 = B.a - texture(uPicB, at, 4.0).a; open = max(vC.a * (0.50 + 0.80 * B.z), 0.25) * clamp(1.0 + 9.0 * out2 + 7.0 * out3, ${step > 2 ? '0.55, 1.20' : '0.35, 1.45'}); c *= vC.r / 0.7;
  ${step < 4 ? 'if (vMore.x > 5.5) alpha = leafAlpha(at); else if (!front) discard;' : ''}
  ${S.unit > 1 ? 'if (uSeason.w < 0.95) { alpha = min(alpha + 1.0 - smoothstep(0.05, 0.75, uSeason.w), 1.0) * cover(at, uSeason.w); float bare = 1.0 - smoothstep(0.05, 0.75, uSeason.w); c = mix(c, WOOD * (0.40 + 0.35 * fract(vMore.w * 9.1)), bare); leaf = 1.0 - bare; open = mix(open, 0.75, bare); alpha += (evenNoise(gl_FragCoord.xy) - 0.5) * 0.25 * step(alpha, 0.99); if (alpha < 0.06) discard; }' : ''}`}
${S.unit > 1 && step === 3 ? '  float tip = 1.0 - smoothstep(60.0, 140.0, distance(vWorld, uCamera)); c /= 1.0 + 2.5 * tip * dot(c, vec3(0.3, 0.6, 0.1));          // near by, single large cards of this step stood in the sun like white flowers\n' : ''}  float nl = dot(n, uSunDir), near = ${step > 3 ? '1.0' : 'nearShade(vWorld)'}, hole = mix(open, open * open, ${step > 1 ? '0.6' : S.unit > 1 ? '0.15' : '1.0'}); vec3 E = vSun * near${S.unit > 1 && step < 2 ? ' * 1.3' : ''}, S = mix(vSide, vUp, clamp(n.y * 0.6 + 0.4, 0.0, 1.0));${S.unit > 1 ? ` hole = mix(hole, 1.0, ${step < 2 ? 'vMore.x < 3.5 ? 0.42 : 0.28' : '0.34 * smoothstep(0.05, 0.75, uSeason.w)'});          // the outer leaves of a bush see half the sky, also low down` : ''}
  float w = vMore.z * smoothstep(0.30, 0.75, n.y + 0.25 * (open - 0.7)) * smoothstep(0.35, 0.8, open); ${S.unit > 1 ? 'w *= mix(0.25, 1.0, uSeason.w);' : ''} c = mix(c, vec3(0.80, 0.83, 0.87), w); leaf *= 1.0 - w;
  float lit = mix(max(nl, 0.0), max((nl + 0.20) / 1.20, 0.0), leaf); vec3 o = c * (E * lit * ${S.unit > 1 && step === 3 ? 'mix(1.0, 0.65, tip * smoothstep(0.2, 0.8, nl)) * ' : ''}${step < 2 ? 'mix(0.35, 1.0, smoothstep(0.15, 0.7, open))' : 'mix(0.40, 1.0, smoothstep(0.20, 0.70, open))'} + S * hole + dot(S, vec3(0.3, 0.6, 0.1)) * (1.0 - hole) * open * ${S.unit > 1 ? 'vec3(0.10, 0.15, 0.08)' : 'vec3(0.10, 0.13, 0.05)'} + vSun * ${S.unit > 1 && step < 2 ? 'vec3(0.022, 0.032, 0.020)' : '0.05'});
  o += c * sqrt(max(c, 0.0)) * vec3(2.4, 2.7, 1.2) * leaf * E * max(0.25 - nl, 0.0) * open * (kind > 1.5 ? 1.0 : 0.3);          // light through the leaves; those of evergreens are leathery
  ${step < 3 ? `{ vec3 h = normalize(uSunDir + v); float nh = max(dot(n, h), 0.0), g = (kind < 0.5 ? 1.0 : ${S.unit > 1 ? '0.50' : '0.35'})${step < 2 ? ' * step(vMore.x, 3.5)' : ''}, f = 0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0); o += leaf * (1.0 - flower) * g * smoothstep(0.2, 0.6, open) * (E * f * ${step < 2 ? S.unit > 1 ? '4.2 * pow(nh, 34.0)' : '3.2 * pow(nh, 26.0)' : '1.1 * pow(nh, 9.0)'} * step(0.0, nl) + S * hole * 0.045 * (0.4 + pow(1.0 - max(dot(n, v), 0.0), 4.0))); }          // alpenrose leaves are waxed: they flash towards the sun and mirror the sky` : ''}
  ${fade ? 'if (uDots < 0.5 && keep < 0.999) { alpha = alpha * keep + (evenNoise(gl_FragCoord.xy) - 0.5) * 0.24; if (alpha < 0.03) discard; }' : ''}
  outColor = vec4(o * 0.31830989 * vAirT + vAirI, alpha);
}`;
// The pictures of leafy twigs (spray() in shrub-plants.js), seen from above. A: colour (root, x 1/0.6), 1 where something is; B: direction of the leaves, open sky, height. In the second row alpenrose is in bloom and alder is bare
const BAKE_V = /* glsl */`precision highp float; in vec4 aP, aN, aC, aK; in vec2 aU; uniform vec3 uBox; out vec2 vBlade; out vec4 vC; out vec3 vN; flat out float vK; out float vHigh; void main() { vBlade = aK.yz / 254.0; vC = vec4(aC.rgb, aN.w); vN = aN.xyz; vK = aK.x; vHigh = 0.8 + aP.y / uBox.x * 0.22; gl_Position = vec4(aU, 0.98 - vHigh * 1.1, 1.0); }`;
const BAKE_F = /* glsl */`precision highp float; ${BLADE} in vec2 vBlade; in vec4 vC; in vec3 vN; flat in float vK; in float vHigh; uniform vec3 uBox; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; void main() { if (uBox.y > 0.5 && vK > 0.5) discard; if (vK > 1.5 && vK < 2.5 && blade(vBlade).x < 0.0) discard; vec3 n = normalize(vN); if (n.y < 0.0) n = -n; oA = vec4(min(vC.rgb / 0.6, 1.0), 1.0); oB = vec4(n.xz * 0.5 + 0.5, vC.a, vHigh / 1.6); }`;

export class Shrubs {
  constructor(ctx, name) { this.ctx = ctx; this.quality = ctx.quality; this.set = SETS[name]; const o = this.object = new THREE.Group(), c = this.casters = new THREE.Group(); o.name = name; o.matrixAutoUpdate = c.matrixAutoUpdate = false; this.stats = { steps: [0, 0, 0, 0, 0], triangles: 0, cpu: 0 }; this.loaded = false; }
  // The shapes and their pictures need no file. Grown while the page still loads, because they hold it up for 40 to 60 ms each
  grow() { return this.growing ??= (async () => { const C = []; for (const c of this.set.list) { C.push(grow(c, SMALL)); await new Promise(ok => setTimeout(ok)); } this.bake(C); return C; })(); }
  async load(url, LIGHT, trails) {
    this.clumps = await this.grow();
    const { ctx, set: S } = this, r = await fetched(url + S.file); if (!r.ok) throw new Error('The list of shrubs did not load: ' + S.file + ' (' + r.status + ')'); const buffer = await r.arrayBuffer(), n = this.count = buffer.byteLength / 16 | 0, rows = Math.max(1, Math.ceil(n / ROW)), d = new Uint32Array(rows * ROW * 4); d.set(new Uint32Array(buffer, 0, n * 4));
    for (const k of ['x', 'y', 'z', 'r', 'dy', 'nx', 'nz']) this[k] = new Float32Array(n); const { x, y, z, r: rad, nx, nz } = this, kind = this.kind = new Uint8Array(n), C = this.cells = []; let c = null, key = -1;
    let t0 = performance.now();
    for (let i = 0, o = 0; i < n; i++, o += 4) { if (!(i & 4095) && performance.now() - t0 > 10) { await new Promise(ok => setTimeout(ok)); t0 = performance.now(); }      // the heath comes while somebody already looks around
      x[i] = (d[o] & 0xFFFFF) / UNIT - OFFSET; z[i] = (d[o + 1] & 0xFFFFF) / UNIT - OFFSET; y[i] = (d[o + 2] & 0xFFFF) * 0.05; rad[i] = (d[o + 1] >>> 20 & 255) * 0.006 * S.unit; kind[i] = d[o] >>> 28; nx[i] = (d[o + 2] << 8 >> 24) / 127; nz[i] = (d[o + 2] >> 24) / 127; const k = Math.floor((z[i] + OFFSET) / S.cell) * 1000 + Math.floor((x[i] + OFFSET) / S.cell);
      // A bush on a footpath is moved aside or cut back (room.js); what would be left of less than a third goes
      const a = trails && bushAside(trails, x[i], z[i], rad[i], S.unit > 1); if (a) { const gone = a.size < 0.34, C = this.aside ??= { moved: 0, trimmed: 0, gone: 0 }; C[gone ? 'gone' : a.size < 1 ? 'trimmed' : 'moved']++; const q = gone ? 0 : a.size, up = Math.sqrt(Math.max(1 - nx[i] * nx[i] - nz[i] * nz[i], 0.08)); y[i] -= (nx[i] * a.dx + nz[i] * a.dz) / up + (gone ? 3 : 0); x[i] += a.dx; z[i] += a.dz; rad[i] = Math.max(rad[i] * q, 0.006 * S.unit); d[o] = Math.round((x[i] + OFFSET) * UNIT) & 0xFFFFF | Math.max(Math.round((d[o] >>> 20 & 255) * q), 1) << 20 | d[o] & 0xF0000000; d[o + 1] = Math.round((z[i] + OFFSET) * UNIT) & 0xFFFFF | Math.max(Math.round((d[o + 1] >>> 20 & 255) * q), 1) << 20 | d[o + 1] & 0xF0000000; d[o + 2] = d[o + 2] & 0xFFFF0000 | Math.round(y[i] * 20) & 0xFFFF; }
      if (k !== key) { key = k; c = { first: i, count: 0, due: 0, hidden: false, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, y0: 1e9, y1: -1e9 }; C.push(c); } c.count++; c.x0 = Math.min(c.x0, x[i]); c.x1 = Math.max(c.x1, x[i]); c.z0 = Math.min(c.z0, z[i]); c.z1 = Math.max(c.z1, z[i]); c.y0 = Math.min(c.y0, y[i]); c.y1 = Math.max(c.y1, y[i]); }
    const t = this.texture = new THREE.DataTexture(d, ROW, rows, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); t.internalFormat = 'RGBA32UI'; t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; t.userData.once = true;
    const { clumps } = this; this.uniforms = { ...ctx.light.uniforms, uHeath: { value: t }, uPicA: { value: this.atlas.textures[0] }, uPicB: { value: this.atlas.textures[1] }, uWhen: { value: new THREE.Vector4(196, 0, 0, 0) }, uLeaves: { value: 1 }, uDots: { value: 0 } };
    // A draw: one shape at one step of detail. far: whole cells, growth
    const sphere = new THREE.Sphere(new THREE.Vector3(), 1e7), slot = (step, k, name, room, group, { shadow = false, fade = false, far = 0, light = 0 } = {}) => {
      const c = clumps[k], g = new THREE.InstancedBufferGeometry(), s = c.steps[step + light], size = far ? 1 : 6; g.setIndex(s.index); once(s.index); for (const a of ['aP', 'aN', 'aC', 'aK', 'aU']) { g.setAttribute(a, s.attributes[a]); once(s.attributes[a]); } const ids = new THREE.InstancedInterleavedBuffer(new Float32Array(room * size), size).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iI', new THREE.InterleavedBufferAttribute(ids, far ? 1 : 4, 0)); if (!far) g.setAttribute('iN', new THREE.InterleavedBufferAttribute(ids, 2, 4)); g.boundingSphere = sphere; g.instanceCount = 0;
      const m = new THREE.Mesh(g, new THREE.RawShaderMaterial({ name: `${S.file} ${name} ${step}`, glslVersion: THREE.GLSL3, defines: far ? { FAR: 1 } : {}, uniforms: { ...this.uniforms, uMeanColor: { value: new THREE.Vector4(...(step > 1 ? c.picture : c.mean), c.type) }, uGain: { value: c.gain }, uClump: { value: new THREE.Vector3(c.r, c.h, far || 1) } }, vertexShader: vertex(LIGHT, S, step, shadow), fragmentShader: shadow ? shadowFragment(LIGHT, S, step) : fragment(LIGHT, S, step, fade), side: THREE.DoubleSide }));
      m.name = `${S.file} ${name} ${k} L${step}`; m.frustumCulled = m.matrixAutoUpdate = m.visible = false; m.renderOrder = -1.5 - 0.1 * (5 - step); if (shadow) m.shadowMaterial = m.material; group.add(m); return { mesh: m, geometry: g, ids, a: ids.array, room, size, step, n: 0, range: { start: 0, count: 0 }, plain: s.userData.plain, all: s.userData.all }; };
    this.draws = []; this.casts = []; const N = S.steps; clumps.forEach((_, k) => { for (let q = 0; q < N; q++) { this.draws[(k * N + q) * 2] = slot(q, k, 'plain', S.room[q], this.object); (this.draws[(k * N + q) * 2 + 1] = slot(q, k, 'fading', S.room[q] >> 1, this.object, { fade: true })).fade = true; if (q) this.casts[k * (N + 1) + q] = slot(q, k, 'shadow', [0, 512, 3072, 8192][q], this.casters, { shadow: true }); } if (S.far) this.casts[k * (N + 1) + N] = slot(N, k, 'shadow', 8192, this.casters, { shadow: true, light: 1 }); });
    if (S.far) { this.far = S.far.map(([, , big], i) => slot(N, 1, 'far', S.farRoom >> i, this.object, { far: big, light: i ? 1 : 0 })); this.numbers = Float32Array.from({ length: n }, (_, i) => i); this.draws.push(...this.far); }
    this.casters.onShadow = i => this.cast(i); this.planes = new Float32Array(24); this.pv = new THREE.Matrix4(); this.loaded = true; return this;
  }
  // Four fields side by side, two rows
  bake(clumps) {
    const r = this.ctx.renderer, bare = this.set.unit > 1, n = this.quality === 'high' ? 384 : 256, t = this.atlas = new THREE.WebGLRenderTarget(n * 4, n * 2, { count: 2, samples: this.quality === 'low' ? 0 : 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }), fields = pictures(this.set.list); for (const x of t.textures) x.anisotropy = 4; const old = r.getRenderTarget(), auto = r.autoClear, color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(); r.autoClear = false;
    const scene = new THREE.Scene(), cam = new THREE.Camera(), mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BAKE_V, fragmentShader: BAKE_F, uniforms: { uBox: { value: new THREE.Vector3() } }, side: THREE.DoubleSide }), q = new THREE.Mesh(fields[0].geometry, mat); q.frustumCulled = false; scene.add(q); r.setRenderTarget(t); r.setClearColor(new THREE.Color().setRGB(0.42, 0.54, 0.28), 0); r.clear(true, true, false); { const gl = r.getContext(); gl.clearBufferfv(gl.COLOR, 1, [0.5, 0.5, 0.7, 0.5]); }          // gaps count as middle height; colour between the leaves is about their own, so that no dark seams appear at a distance
    fields.forEach((f, k) => { for (let row = 0; row < 2; row++) { q.geometry = f.geometry; f.geometry.setDrawRange(0, row ? f.geometry.userData.all : f.geometry.userData.plain); mat.uniforms.uBox.value.set(f.half, bare ? row : 0, 0); mat.uniformsNeedUpdate = true; t.viewport.set((k + 0.04) * n, (row + 0.04) * n, n * 0.92, n * 0.92); r.setRenderTarget(t); r.render(scene, cam); } }); t.viewport.set(0, 0, n * 4, n * 2);
    // Mean colour of the pictures of each species: the cards divide by it, so that a clump is as bright as the ground picture it stands for
    const m = Math.round(n * 0.92), px = new Uint8Array(m * m * 4), pb = new Uint8Array(m * m * 4), sums = {}; fields.forEach((f, k) => { for (const [i, to] of [[0, px], [1, pb]]) r.readRenderTargetPixels(t, Math.round((k + 0.04) * n), Math.round(0.04 * n), m, m, to, undefined, i); const s = sums[f.type] ||= [0, 0, 0, 0, 0, 0]; for (let o = 0; o < px.length; o += 12) if (px[o + 3] > 200) {
      s[3]++; let y = 0; for (let e = 0; e < 3; e++) { const v = (px[o + e] / 255) ** 2 * 0.36; s[e] += v; y += v * [0.3, 0.6, 0.1][e]; }
      // How bright this place looks under sun and sky, as the shader below does it, against flat ground of the same colour
      const u = pb[o] / 127.5 - 1, v = pb[o + 1] / 127.5 - 1, up = 1 / Math.sqrt(1 + 0.64 * (u * u + v * v)), open = 0.75 * (0.5 + 0.8 * pb[o + 2] / 255), h = Math.min(Math.max((open - 0.2) / 0.5, 0), 1); s[4] += y; s[5] += y * (0.75 * up * (0.4 + 0.6 * h * h * (3 - 2 * h)) + 0.25 * (0.4 * open + 0.6 * open * open)); } }); for (const c of clumps) { const s = sums[c.type]; c.picture = [0, 1, 2].map(e => Math.max(s[e] / Math.max(s[3], 1), 0.004)); c.gain = Math.min(Math.max(s[4] / Math.max(s[5], 1e-6), 1), 3) * [2.1, 1.65, 1.35, 1][c.type];          // the factor was found by comparing with the ground picture from 45 m above
      }
    r.setRenderTarget(old); r.autoClear = auto; r.setClearColor(color, alpha); mat.dispose(); for (const f of fields) f.geometry.dispose();
    // Drawn once and never again: the pictures with four samples per pixel behind the atlas go (58 MB for each kind of shrub at high quality), the finished atlas stays
    { const gl = r.getContext(), P = r.properties.get(t); for (const b of [P.__webglColorRenderbuffer, P.__webglDepthRenderbuffer, P.__webglDepthbuffer].flat()) if (b) gl.deleteRenderbuffer(b); P.__webglColorRenderbuffer = P.__webglDepthRenderbuffer = P.__webglDepthbuffer = undefined; }
  }
  put(s, i, gone, there) { const n = s.n; if (n >= s.room) return; const a = s.a, o = n * 6; a[o] = i; a[o + 1] = gone; a[o + 2] = there; a[o + 3] = this.dy[i]; a[o + 4] = this.nx[i]; a[o + 5] = this.nz[i]; s.n = n + 1; }
  // Every clump lies on the ground that is drawn, which differs from the survey by some decimetres. Worked out when a cell comes near, and again now and then, because the mesh of the terrain gets finer
  settle(c) {
    const T = this.ctx.tiles, { x, y, z, r, dy, nx, nz } = this; for (let i = c.first, e = c.first + c.count; i < e; i++) { const w = r[i] * 0.65, X = x[i], Z = z[i], a = T.heightAt(X - w, Z), b = T.heightAt(X + w, Z), u = T.heightAt(X, Z - w), v = T.heightAt(X, Z + w); let g = (a + b + u + v) / 4 - y[i]; dy[i] = Math.abs(g) < 2.5 ? g : 0; const p = Math.min(Math.max((a - b) / (2 * w), -2.5), 2.5), q = Math.min(Math.max((u - v) / (2 * w), -2.5), 2.5), l = 1 / Math.sqrt(1 + p * p + q * q); nx[i] = p * l; nz[i] = q * l; }
  }
  // Is a cell behind a ridge? Three rays to points well above its bushes, against the drawn ground. A narrow ridge may be missed, then the cell is just drawn
  behind(c, P, high) {
    const T = this.ctx.tiles, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2, top = c.y1 + high + 3, d = Math.hypot(cx - P.x, cz - P.z) || 1, ex = -(cz - P.z) / d * 36, ez = (cx - P.x) / d * 36; for (let k = -1; k < 2; k++) { const X = cx + ex * k - P.x, Z = cz + ez * k - P.z, Y = top - P.y; let blocked = false; for (let i = 1; i < 22 && !blocked; i++) { const t = i / 22.5; blocked = T.heightAt(P.x + X * t, P.z + Z * t) > P.y + Y * t + 3; } if (!blocked) return false; } return true;
  }
  update(frame) {
    if (!this.loaded) return; const t0 = performance.now(), cam = frame.camera, P = cam.position, { set: S, x, y, z, r, kind, draws, planes: F, stats } = this, L = S[this.quality], N = S.steps, w = WIDTH, U = this.uniforms, season = frame.season, leaves = season?.leaves ?? 1, day = season?.day ?? 196;
    const zoom = Math.max(frame.view.h * (this.fineness = calm(this.fineness, frame.view.fine ?? frame.view.dpr, frame.dt)), 1500) / (2 * Math.tan(cam.fov * Math.PI / 360)) / 2370, to = this.to ||= new Float32Array(N); for (let q = 0; q < N; q++) to[q] = L.to[q] * (q ? zoom : Math.min(zoom, 16)); if (S.end) to[N - 1] = Math.max(to[N - 1], L.to[N - 1]); const last = to[N - 1]; U.uWhen.value.set(day, frame.time % 3600, 0, 0); U.uDots.value = this.quality === 'low' ? 1 : 0; if (U.uLeaves.value !== leaves) { U.uLeaves.value = leaves; this.ctx.light.casterChanged?.(); } for (const s of draws) s.n = 0;
    const e = this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements; for (let k = 0; k < 3; k++) for (let g = 0; g < 2; g++) { const o = (k * 2 + g) * 4, q = g ? -1 : 1; for (let c = 0; c < 4; c++) F[o + c] = e[c * 4 + 3] + q * e[c * 4 + k]; const l = 1 / Math.hypot(F[o], F[o + 1], F[o + 2]); for (let c = 0; c < 4; c++) F[o + c] *= l; }
    this.frame = (this.frame || 0) + 1; const m = 1.4 * S.unit ** 0.5, high = 1.2 * S.unit ** 0.75; let settled = 0; stats.clumps = 0;
    // Hidden cells are looked for in turn, a few per picture, more after a jump
    if (this.far) { const C = this.cells, at = this.seenFrom ||= P.clone().addScalar(1e6), jump = at.distanceToSquared(P) > 900; if (jump) { at.copy(P); this.hurry = C.length; } let n = this.hurry > 0 ? 160 : 24; this.hurry -= n; this.turn ??= 0; while (n--) { const c = C[this.turn = (this.turn + 1) % C.length], far = Math.hypot((c.x0 + c.x1) / 2 - P.x, (c.z0 + c.z1) / 2 - P.z) > 160; c.hidden = far && this.behind(c, P, high); } }
 if (this.object.visible) for (const c of this.cells) {
      const dx = Math.max(c.x0 - m - P.x, P.x - c.x1 - m, 0), dz = Math.max(c.z0 - m - P.z, P.z - c.z1 - m, 0), dy = Math.max(c.y0 - P.y, P.y - c.y1 - high, 0), near = Math.sqrt(dx * dx + dy * dy + dz * dz); if (c.hidden || near > last && !this.far) continue;
      if (near < 150 && this.frame > c.due) { if (c.due && settled > 1) c.due = this.frame + 1; else { this.settle(c); settled++; c.due = this.frame + 90 + (c.first % 60); } }
      let out = false, whole = true; for (let k = 0; k < 6 && !out; k++) { const o = k * 4, a = F[o], b = F[o + 1], g = F[o + 2], h = F[o + 3]; out = a * (a > 0 ? c.x1 + m : c.x0 - m) + b * (b > 0 ? c.y1 + high : c.y0 - 0.5) + g * (g > 0 ? c.z1 + m : c.z0 - m) + h < 0; whole &&= a * (a > 0 ? c.x0 - m : c.x1 + m) + b * (b > 0 ? c.y0 - 0.5 : c.y1 + high) + g * (g > 0 ? c.z0 - m : c.z1 + m) + h > 0; } if (out) continue;
      if (this.far && near > last * 0.9) { let b = this.far.length - 1; while (b > 0 && near < S.far[b][0] * zoom) b--; const f = this.far[b], k = Math.min(Math.ceil(c.count * S.far[b][1]), f.room - f.n); if (k > 0) { f.a.set(this.numbers.subarray(c.first, c.first + k), f.n); f.n += k; } continue; }
      for (let i = c.first, end = c.first + c.count; i < end; i++) {
        const X = x[i], Y = y[i] + 0.25, Z = z[i], D = Math.hypot(X - P.x, Y - P.y, Z - P.z); if (S.end && D > last) continue; if (!whole) { const l = -r[i] * 1.4 - 0.4 * S.unit; let hid = false; for (let k = 0; k < 5; k++) { const o = k * 4; if (F[o] * X + F[o + 1] * Y + F[o + 2] * Z + F[o + 3] < l) { hid = true; break; } } if (hid) continue; }
        // Near the border of two steps both are drawn, the coarser one coming in over the finer one, which then goes. At its end heath sinks flat into the ground
        const k = kind[i] * N; stats.clumps++; for (let q = 0; q < N; q++) { const hi = q < N - 1 ? to[q] : 1e9, lo = q ? to[q - 1] : 0; if (D > hi * (1 + w) || D < lo * (1 - w)) continue; let gone = 0, there = 1; if (q < N - 1) gone = Math.min(Math.max((D / hi - 1) / w, 0), 1); else if (S.end) { const g = 1 - (last - D) / (last * 0.45); if (g > 0) gone = -g * g * (3 - 2 * g); } if (q) there = Math.min(Math.max((D / lo - 1 + w) / w, 0), 1); if (gone >= 1 || there <= 0) continue; this.put(draws[(k + q) * 2 + (gone > 0 || there < 1 ? 1 : 0)], i, gone, there); }
      }
    }
    const bloom = day > 146 && day < 220, sparse = S.unit > 1 && leaves < 0.95; stats.triangles = 0; stats.steps.fill(0); for (const s of draws) { s.mesh.visible = s.n > 0; s.geometry.instanceCount = s.n; if (!s.n) continue; const m = bloom ? s.all : s.plain; if (s.geometry.drawRange.count !== m) s.geometry.setDrawRange(0, m); s.mesh.material.alphaToCoverage = s.step < 4 || sparse || s.fade; stats.steps[s.step] += s.n; stats.triangles += s.n * m / 3; this.send(s); } stats.cpu += (performance.now() - t0 - stats.cpu) * 0.1;
  }
  send(s) { s.range.count = s.n * s.size; s.ids.updateRanges.length = 0; s.ids.updateRanges.push(s.range); s.ids.needsUpdate = true; }
  // Shadows: leaves in the smallest square, reliefs in the others
  cast({ index, radius }) {
    for (const s of this.casts) if (s) { s.n = 0; s.mesh.visible = false; } const S = this.set, far = S[this.quality].cast[index] ?? 0; if (!far || !this.object.visible) return; const { x, y, z, r, kind } = this, N = S.steps, P = this.ctx.camera.position, reach = Math.min(far * 1.3, radius * 1.45), fine = S.unit > 1 ? 16 : 11, coarse = Math.min(index + 1, S.far ? N : N - 1);
    for (const c of this.cells) { if (c.x0 - P.x > reach || P.x - c.x1 > reach || c.z0 - P.z > reach || P.z - c.z1 > reach) continue; if (!c.due && index < 3) { this.settle(c); c.due = 1; } for (let i = c.first, e = c.first + c.count; i < e; i++) { const d = Math.hypot(x[i] - P.x, y[i] - P.y, z[i] - P.z); if (d - r[i] > reach) continue; this.put(this.casts[kind[i] * (N + 1) + (index === 0 && d < fine ? 1 : Math.max(coarse, 2))], i, 0, 1); } }
    for (const s of this.casts) if (s) { s.mesh.visible = s.n > 0; s.geometry.instanceCount = s.n; if (s.n) { s.geometry.setDrawRange(0, s.plain); this.send(s); } }
  }
  setQuality(q) { this.quality = q; }
  dispose() { this.texture?.dispose(); this.atlas?.dispose(); for (const s of [...(this.draws || []), ...(this.casts || [])]) if (s) { s.geometry.dispose(); s.mesh.material.dispose(); } }
}
