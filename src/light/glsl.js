// What every material pastes into its shaders: sun, shadow, sky, air and snow of the valley. All lookups name their mip level, so the functions work in vertex shaders too.
//
// Six samplers: uLtGround (height of the ground), uLtSun (height below which the sun is hidden, by mountains and by the forest), uLtCover (forest height, sky hidden by the forest, snow collecting),
// uLtNear (sharp shadows close to the camera), uLtAir (light scattered by the air in the view), uLtSoft (cloud shadows, light bounced from slope to slope).
import { FRAME_GLSL } from '../core/frame.js';
import { PLACE_GLSL } from './maps.js';
import { PATH_GLSL, SUN_RADIUS } from '../sky/atmosphere.js';
import { WEATHER_TILE } from '../sky/clouds.js';
import { SNOW_GLSL } from './snow.js'; import { COMPARE_GLSL } from '../gpu/compare.js';

const f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
export const NEAR_RADII = [16, 50, 145, 380];           // m around the camera, one square of the shadow atlas each
export const NEAR_FADE = [300, 350];                    // m: from the drawn trees to the forest map
export const AIR_COLS = 8, AIR_ROWS = 8, AIR_SLICES = 64, AIR_NEAR = 40, AIR_FAR = 200000;     // slices of the view, packed in a picture; distance grows like AIR_NEAR * (exp(k w) - 1)
export const AIR_K = Math.log(AIR_FAR / AIR_NEAR + 1);
export const SOFT_HALF = 8192;                          // m: the bounce map covers the first ring

// Heights and mountain shadows, also used by the passes that fill the air and the bounce map
export const SUN_GLSL = PLACE_GLSL + /* glsl */`
uniform sampler2DArray uLtGround, uLtSun, uLtSoft;
uniform vec4 uLtRay;       // level direction to the sun (x, z), tangent of its elevation, vertical metres of penumbra per metre of distance to the edge (half width)
uniform vec4 uLtCloud;     // offset of the cloud field (tiles), share of the newer map, strength
uniform float uLtGrain;    // size of a texel of uLtSun in full texels: larger while the clock is turned
uniform vec4 uLtSwitch;    // 1 = near shadows drawn, 1 = 32 bit maps filter by themselves, 1 = the forest is shown, size of a texel in full texels
float ltGround(vec3 uv) {
  if (uLtSwitch.y > 0.5) return textureLod(uLtGround, uv, 0.0).r;
  vec2 s = vec2(textureSize(uLtGround, 0).xy), p = uv.xy * s - 0.5, k = floor(p), t = p - k; ivec3 i = ivec3(ivec2(k), int(uv.z + 0.5));
  return mix(mix(texelFetch(uLtGround, i, 0).r, texelFetch(uLtGround, i + ivec3(1, 0, 0), 0).r, t.x), mix(texelFetch(uLtGround, i + ivec3(0, 1, 0), 0).r, texelFetch(uLtGround, i + ivec3(1, 1, 0), 0).r, t.x), t.y);
}
// Share of the sun's disc above an edge: over = metres above the shadow, d = metres to the edge that throws it
float ltDisc(float over, float d, float soft) { float w = d * uLtRay.w + soft; return smoothstep(-w, w, over); }
// Mountains (x) and forest (y), each 0..1. soft: metres over which the edge may blur (size of a pixel)
vec2 ltMountains(vec3 w, float soft, bool forest) {      // forest false: y is not needed
  if (ltInCore(w.xz)) {
    vec2 uv = ltCoreUv(w.xz); float over = w.y - ltGround(vec3(uv, 0)); vec2 a = textureLod(uLtSun, vec3(uv, 0), 0.0).rg, v; float s = 0.10 * uLtGrain + soft * 0.5;
    v.x = ltDisc(over - a.x + 0.25 * uLtGrain, a.y * 4.0, s); v.y = 1.0;
    if (forest && uLtSwitch.z > 0.5 && v.x > 0.0) {
      vec2 b = textureLod(uLtSun, vec3(uv, 1), 0.0).rg; float deep = b.x - over, e = 0.25 + b.y * 4.0 * uLtRay.w + s;          // metres below the shadow of the tree tops
      float t = (1.0 - smoothstep(-e, e + 1.2, deep)) * 0.93 + 0.07 * exp(-max(deep, 0.0) * 0.12);                              // crowns let a little through, less the deeper one stands
      vec2 m = min(w.xz - vec2(-2560.0, -3072.0), vec2(2560.0, 3072.0) - w.xz); v.y = mix(1.0, t, smoothstep(8.0, 120.0, min(m.x, m.y)));
    }
    return v;
  }
  float r; vec2 a = textureLod(uLtSun, vec3(ltRingUv(w.xz, r), 2), 0.0).rg; return vec2(ltDisc(0.10 * r - a.x, a.y * 4.0, 0.12 * r + soft * 0.5), 1.0);
}
vec2 ltMountains(vec3 w, float soft) { return ltMountains(w, soft, true); }
float ltClouds(vec3 w) {
  if (uLtCloud.w <= 0.0) return 1.0; vec2 p = w.xz - uLtRay.xy * (w.y - 1800.0) / max(uLtRay.z, 0.12), s = textureLod(uLtSoft, vec3(p * ${f(1 / WEATHER_TILE)} + uLtCloud.xy, 0), 0.0).rg;
  return mix(1.0, mix(s.r, s.g, uLtCloud.z), uLtCloud.w);
}
`;

export const LIGHT_GLSL = FRAME_GLSL + /* glsl */`
#ifndef LIGHT_GLSL
#define LIGHT_GLSL
precision highp sampler2DArray; precision highp sampler2DShadow;${COMPARE_GLSL}uniform vec3 uSunDir, uSunColor; uniform vec4 uSeason; uniform float uSnowLine;
${SUN_GLSL}
uniform sampler2D uLtCover, uLtAir; uniform highp SHADOWMAP uLtNear;
uniform mat3 uLtNearR; uniform vec4 uLtNearC[4];      // world to light space; per square: centre (light space), 1 / width; w = 0: not drawn yet
uniform vec2 uLtNearZ[4];                             // per square: middle and 1 / length of its depth range
uniform mat4 uLtAirVP; uniform vec4 uLtAirAt;         // projection for which the air was computed; its camera and pixel angle
uniform vec3 uLtTint[2];                              // how sunlight changes with height: exponent per 1500 m, linear and square
uniform vec3 uLtSky[9];                               // irradiance of the sky as polynomials of the normal
uniform vec4 uLtBounce;                               // light from ground beyond the bounce map (irradiance scale rgb), 1 = map ready
${PATH_GLSL}
// Sunlight at a height, before shadows
vec3 ltSunAt(float y) { float t = clamp((y - 1500.0) / 1500.0, -1.0, 2.2); return uSunColor * exp(uLtTint[0] * t + uLtTint[1] * t * t); }

// Nine bilinear taps that together weigh 5 x 5 texels exactly like a smooth tent (after Castano, "Shadow Mapping Summary"): about as wide as the sun's penumbra a few metres behind a twig.
// Their places and weights follow the point inside its texel; taps at fixed distances weigh the texels unevenly, and that shows on the ground as a woven pattern.
#define LT_TAP(x, y) shadowTap(uLtNear, vec3(x, y, q.z))
float ltNearTap(int i, vec3 q, vec2 at) {
  float n = float(textureSize(uLtNear, 0).x); vec2 u = (clamp(q.xy, 0.004, 0.996) * 0.5 + at) * n, b = floor(u + 0.5), s = u + 0.5 - b; b -= 0.5;
  vec2 w0 = 4.0 - 3.0 * s, w2 = 1.0 + 3.0 * s, p0 = (b + (3.0 - 2.0 * s) / w0 - 2.0) / n, p1 = (b + (3.0 + s) / 7.0) / n, p2 = (b + s / w2 + 2.0) / n;
  return (w0.y * (w0.x * LT_TAP(p0.x, p0.y) + 7.0 * LT_TAP(p1.x, p0.y) + w2.x * LT_TAP(p2.x, p0.y)) + 7.0 * (w0.x * LT_TAP(p0.x, p1.y) + 7.0 * LT_TAP(p1.x, p1.y) + w2.x * LT_TAP(p2.x, p1.y)) + w2.y * (w0.x * LT_TAP(p0.x, p2.y) + 7.0 * LT_TAP(p1.x, p2.y) + w2.x * LT_TAP(p2.x, p2.y))) / 144.0;
}
// The same with a tent of 3 x 3 texels, for the wider squares: four reads
float ltNearTap4(int i, vec3 q, vec2 at) {
  float n = float(textureSize(uLtNear, 0).x); vec2 u = (clamp(q.xy, 0.004, 0.996) * 0.5 + at) * n, b = floor(u + 0.5), s = u + 0.5 - b; b -= 0.5;
  vec2 w0 = 3.0 - 2.0 * s, w1 = 1.0 + 2.0 * s, p0 = (b + (2.0 - s) / w0 - 1.0) / n, p1 = (b + s / w1 + 1.0) / n;
  return (w0.y * (w0.x * LT_TAP(p0.x, p0.y) + w1.x * LT_TAP(p1.x, p0.y)) + w1.y * (w0.x * LT_TAP(p0.x, p1.y) + w1.x * LT_TAP(p1.x, p1.y))) / 16.0;
}
// Sharp shadows around the camera; 1 where nothing is drawn. The square is chosen by the distance to the camera, not by the place in the square: a square that is drawn anew somewhere else then changes nothing.
// Written out for the square that reaches this far and the next one, which takes over towards its rim or where the first is not there yet. As a loop over the four squares it cost seven times as much, in every pixel of every large material.
float ltNearSun(vec3 w, vec3 n) {
  float d = distance(w, uCamera); int i = d < ${f(NEAR_RADII[0])} ? 0 : d < ${f(NEAR_RADII[1])} ? 1 : d < ${f(NEAR_RADII[2])} ? 2 : 3; float r = i == 0 ? ${f(NEAR_RADII[0])} : i == 1 ? ${f(NEAR_RADII[1])} : ${f(NEAR_RADII[2])}, k = i == 3 ? 1.0 : 1.0 - smoothstep(0.78 * r, r, d), s = 1.0;
  vec3 o = uLtNearR * w, m = uLtNearR * n * (1.0 + 2.5 * (1.0 - max(dot(n, uSunDir), 0.0))); float px = 2.0 / float(textureSize(uLtNear, 0).x); vec4 c = uLtNearC[i]; vec2 Z = uLtNearZ[i];
  float t = px / max(c.w, 1e-6); vec3 p = o + m * t; vec2 q = (p.xy - c.xy) * c.w; if (c.w <= 0.0 || max(abs(q.x), abs(q.y)) > 0.49) k = 0.0;
  if (k > 0.0) { vec3 a = vec3(q + 0.5, (Z.x - p.z - t) * Z.y + 0.5); vec2 at = vec2(i & 1, i >> 1) * 0.5; s = i == 0 ? ltNearTap(i, a, at) : ltNearTap4(i, a, at); }
  if (k < 1.0 && i < 3) {
    i++; c = uLtNearC[i]; Z = uLtNearZ[i]; t = px / max(c.w, 1e-6); p = o + m * t; q = (p.xy - c.xy) * c.w; float s2 = c.w <= 0.0 || max(abs(q.x), abs(q.y)) > 0.49 ? 1.0 : ltNearTap4(i, vec3(q + 0.5, (Z.x - p.z - t) * Z.y + 0.5), vec2(i & 1, i >> 1) * 0.5);
    s = mix(s2, s, k);
  }
  return s;
}
// Sun that reaches a point: mountains (any distance, soft edge from the sun's size), forest, clouds, sharp near shadows. blur: size of the pixel on the surface (m); 0 = take it from the distance.
float sunVisible(vec3 world, vec3 normal, float blur) {
  float d = distance(world, uCamera), far = uLtSwitch.x > 0.5 ? smoothstep(${f(NEAR_FADE[0])}, ${f(NEAR_FADE[1])}, d) : 1.0; vec2 m = ltMountains(world, blur > 0.0 ? blur : d * uLtAirAt.w, far > 0.0); if (m.x <= 0.0) return 0.0;
  float s = m.x * mix(1.0, m.y, far); if (far < 1.0) s *= mix(ltNearSun(world, normal), 1.0, far); return s * ltClouds(world);
}
vec4 ltCover(vec3 w) { return ltInCore(w.xz) ? textureLod(uLtCover, ltCoreUv(w.xz), clamp(log2(max(distance(w, uCamera) * uLtAirAt.w / 2.0, 1.0)), 0.0, 5.0)) : vec4(0.0, 0.0, 0.5, 1.0); }
// Share of the sky hidden by the forest: full at the ground, none above the crowns. Never all of it: crowns pass on and scatter light (a camera set for the glade still sees the brown of the needles beside it). Multiply skyVis by (1 - it).
float canopyShade(vec3 world) {
  if (!ltInCore(world.xz)) return 0.0; vec4 c = ltCover(world); float up = world.y - ltGround(vec3(ltCoreUv(world.xz), 0)), tall = c.r * 51.0;
  return 0.64 * uLtSwitch.z * c.g * (1.0 - smoothstep(0.35, 1.0, up / max(tall, 3.0))) * mix(smoothstep(2.0, 7.0, tall), 1.0, 0.15 + 0.85 * uSeason.w);          // alder and willow thickets are bare in winter
}
vec3 ltSkyOnly(vec3 n) { return max(uLtSky[0] + uLtSky[1] * n.x + uLtSky[2] * n.y + uLtSky[3] * n.z + uLtSky[4] * n.x * n.z + uLtSky[5] * n.x * n.y + uLtSky[6] * n.y * n.z + uLtSky[7] * (3.0 * n.y * n.y - 1.0) + uLtSky[8] * (n.x * n.x - n.z * n.z), vec3(0)); }
// Light from the slopes around: total flux and its mean direction, spread over a normal after Geomerics' formula for first-order harmonics
vec3 ltBounce(vec3 w, vec3 n) {
  float m = max(abs(w.x), abs(w.z)); if (uLtBounce.w < 0.5 || m > ${f(SOFT_HALF - 40)}) return uLtBounce.rgb * (0.5 - 0.35 * n.y); vec2 uv = w.xz * ${f(0.5 / SOFT_HALF)} + 0.5; vec4 a = textureLod(uLtSoft, vec3(uv, 1), 0.0); vec3 d = textureLod(uLtSoft, vec3(uv, 2), 0.0).xyz;
  float r = clamp(length(d), 1e-3, 0.98), q = 0.5 + 0.5 * dot(n, d) / r, k = (1.0 - r) / (1.0 + r); return mix(a.rgb * 0.25 * (k + (1.0 - k) * (2.0 + 2.0 * r) * pow(max(q, 0.0), 1.0 + 2.0 * r)), uLtBounce.rgb * (0.5 - 0.35 * n.y), smoothstep(${f(SOFT_HALF * .8)}, ${f(SOFT_HALF - 50)}, m));
}
// Irradiance from the sky and from the slopes around. skyVis: share of the sky that is free (terrain, own crevices, forest), 0..1
vec3 skyLight(vec3 world, vec3 normal, float skyVis) { return ltSkyOnly(normal) * skyVis + ltBounce(world, normal) * (0.35 + 0.65 * skyVis); }
// Air between camera and point: takes light by its colour and adds its own, with the shadows of mountains and clouds in it
vec3 air(vec3 color, vec3 world) {
  vec3 c = curve(world); float d = distance(c, uCamera); vec4 p = uLtAirVP * vec4(c, 1); vec2 uv = clamp(p.xy / max(p.w, 1e-3) * 0.5 + 0.5, 0.0, 1.0);
  vec2 tile = vec2(textureSize(uLtAir, 0)) / vec2(${f(AIR_COLS)}, ${f(AIR_ROWS)}), q = (0.5 + uv * (tile - 1.0)) / tile; float s = log(d * ${f(1 / AIR_NEAR)} + 1.0) * ${f((AIR_SLICES - 1) / AIR_K)}, k = min(floor(s), ${f(AIR_SLICES - 2)}), t = min(s - k, 1.0);
  const vec2 N = vec2(${f(1 / AIR_COLS)}, ${f(1 / AIR_ROWS)}); vec4 a = textureLod(uLtAir, (vec2(mod(k, ${f(AIR_COLS)}), floor(k * ${f(1 / AIR_COLS)})) + q) * N, 0.0), b = textureLod(uLtAir, (vec2(mod(k + 1.0, ${f(AIR_COLS)}), floor((k + 1.0) * ${f(1 / AIR_COLS)})) + q) * N, 0.0), m = mix(a, b, t);
  return color * ltThrough(max(uCamera.y, 0.0) * 1e-3, max(world.y, 0.0) * 1e-3, d * 1e-3) * m.a + m.rgb;
}
${SNOW_GLSL}
// Standard surface: Lambert, a broad highlight, the sky's reflection where it is smooth. v points to the camera.
vec3 shade(vec3 albedo, vec3 world, vec3 n, vec3 v, float rough, float skyVis, float sunVis) {
  float white = smoothstep(0.66, 0.77, albedo.g) * smoothstep(0.80, 0.98, albedo.b / max(albedo.r, 0.01)), pix = distance(world, uCamera) * uLtAirAt.w; vec3 glint = vec3(0), ns = n;
  if (white > 0.0) {                                       // snow: its own fine relief, and crystals that flash close by
    vec3 flat0 = n; n = normalize(mix(n, ltSnowNormal(world, n, pix), white)); ns = normalize(n + (n - flat0) * 2.2);      // light of the low sky and of the slopes around picks out the drifts more than the smooth sky of skyLight() does
    if (pix < 0.006 && sunVis > 0.0) { vec2 k = floor(world.xz * 160.0); vec3 r = vec3(ltHash(k), ltHash(k + 17.0), ltHash(k + 41.0)) - 0.5; glint = ltSunAt(world.y) * (sunVis * white * 1.6 * smoothstep(0.9955, 0.9995, dot(normalize(n + r * 1.3), normalize(uSunDir + v))) * smoothstep(0.006, 0.002, pix)); }
  }
  float nl = max(dot(n, uSunDir), 0.0); vec3 c = glint + albedo * 0.31830989 * (ltSunAt(world.y) * nl * sunVis + skyLight(world, ns, skyVis));
  if (rough < 0.95) {
    vec3 h = normalize(uSunDir + v); float a = max(rough * rough, 0.02), a2 = a * a, nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 0.03), t = nh * nh * (a2 - 1.0) + 1.0, k = (rough + 1.0) * (rough + 1.0) * 0.125, F = 0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0);
    c += ltSunAt(world.y) * (sunVis * nl * F * a2 / (3.14159265 * t * t) / (4.0 * mix(nl, 1.0, k) * mix(nv, 1.0, k)));
    c += ltSkyOnly(reflect(-v, n)) * (0.31830989 * skyVis * (0.04 + (max(1.0 - rough, 0.04) - 0.04) * pow(1.0 - nv, 5.0)) * (1.0 - 0.6 * rough));
  }
  return c;
}
#endif
`;
