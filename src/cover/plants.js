// Herbs, dwarf shrubs, stones and litter: shapes from assets/cover/plants.bin, one instanced draw per shape and step of detail.
// Places come from the blocks of index.js and lie in one texture; a draw only gets a list of numbers.
import * as THREE from 'three';
import { PLANTS } from './grow.js'; import { GREEN_GLSL } from '../core/season.js'; import { FINER } from '../core/small.js';
import { ground } from './shaders.js'; import { gneissBlocks, breath } from './gneiss.js'; import { ROCK, smallRock } from './rock.js';

const { min, max, sqrt } = Math, step = (a, b, v) => { const t = min(max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
// Size on screen (px) above which a plant is drawn in detail 0, 1, and below which it is left out
// and the sizes below which a dwarf shrub is drawn with a half, a quarter and an eighth of its leaves (see thinned): there a leaf is 5, 3 and 1.5 px long
const LEVELS = { high: [300, 85, 5, 20, 11, 6], medium: [420, 110, 8, 24, 14, 9], low: [1e9, 130, 14, 30, 19, 15] }; if (FINER) LEVELS.low = LEVELS.medium;
const HIGH = 1950, STONE = new Set(['slab', 'block', 'round', 'gneiss', 'rubble']), CUT = new Set(['fern', 'adenostyles', 'adenoleaf', 'petasites']);      // the picture cuts the rim of their leaves

const READ = /* glsl */`precision highp usampler2D; uniform usampler2D uPlants; in vec4 aP, aN, aA, aB; in vec2 aU; in uint iId;
vec3 cvLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
uniform vec4 uCvView, uCvFar;
mat3 stand(uvec4 a, uvec4 b, float follow, out vec3 up) {        // turned about its axis, then leaned with the slope
  float yaw = float(a.w >> 8u & 255u) * ${Math.PI / 128}, c = cos(yaw), s = sin(yaw); up = vec3(float(int(b.z << 8u) >> 24), 0.0, float(int(b.z) >> 24)) / 127.0; up.y = sqrt(max(1.0 - dot(up.xz, up.xz), 0.05)); vec3 y = normalize(mix(vec3(0, 1, 0), up, follow)), x = normalize(vec3(c, 0, s) - y * dot(vec3(c, 0, s), y)); return mat3(x, y, cross(x, y));
}`;
// A hut brings its own ground, which the worker does not know: there a stone leans with that one, sinks where it is humped, and is left out where no stone would stay
const STAND_AT_HUT = /* glsl */`
#ifdef HUT_GROUND
  { vec3 spot; if (hutHere(root.xz, spot) >= 0) { float own = textureLod(uHutGround, spot, 0.0).g; if (own > 0.02) {
    float e = 0.42 * max(size.x, size.z), l = hutHeight(root.xz - vec2(e, 0.0), root.y), r = hutHeight(root.xz + vec2(e, 0.0), root.y), n = hutHeight(root.xz - vec2(0.0, e), root.y), q = hutHeight(root.xz + vec2(0.0, e), root.y);
    up = normalize(mix(up, normalize(vec3((l - r) / (2.0 * e), 1.0, (n - q) / (2.0 * e))), own)); float yaw = float(a.w >> 8u & 255u) * ${Math.PI / 128}; vec3 y = normalize(mix(vec3(0, 1, 0), up, 0.9)), x = vec3(cos(yaw), 0.0, sin(yaw)); x = normalize(x - y * dot(x, y)); F = mat3(x, y, cross(x, y));
    float gap = max(root.y - 0.5 * min(l + r, n + q), 0.0); root.y -= gap + own * 0.16 * size.y; size *= smoothstep(0.62, 0.74, up.y) * (1.0 - smoothstep(0.35, 0.6, gap / max(size.y, 0.01)));
  } } }
#endif
`;
const vertex = (LIGHT, stone, shadow, small) => /* glsl */`precision highp sampler2DArray;
${LIGHT} ${GREEN_GLSL}
${READ}${ground()}
out vec3 vWorld, vNormal, vColor; out vec2 vUv; flat out vec4 vMore; out vec4 vAlso;${small ? ' flat out mat3 vF; out vec4 vOwn;' : ''}
void main() {
  uint id = iId & 0xffffffu; float grown = float(iId >> 24u) / 255.0; uvec4 a = texelFetch(uPlants, ivec2(int(id % ${PLANTS}u) * 2, int(id / ${PLANTS}u)), 0), b = texelFetch(uPlants, ivec2(int(id % ${PLANTS}u) * 2 + 1, int(id / ${PLANTS}u)), 0); vec3 root = uintBitsToFloat(a.xyz); root.y = cvY(root.xz, root.y, float(int(b.z) << 16 >> 16) * 0.001); vec3 size = vec3(b.x & 255u, b.x >> 8u & 255u, b.x >> 16u & 255u) * (b.y >> 24u == 254u ? 0.04 : 0.01), up; float kind = float(b.x >> 24u), seed = float(a.w >> 16u & 255u) / 255.0;
  mat3 F = stand(a, b, ${stone ? '0.9' : 'kind > 1.5 ? 1.0 : 0.30'}, up);${stone ? STAND_AT_HUT : ''} vec3 p = aP.xyz * 2.0 * size; float flex = aP.w, d = cvRim(root, distance(root, uCamera));
  ${stone ? `float reach = uCvFar.w * (b.y >> 24u == 254u ? (aA.a > 0.5 ? 0.45 : 0.68) + 0.32 * min(fract(seed * 5.3) * 0.75 + size.x * 0.12, 1.0) : 1.0);      // a block field does not end along a line, and its small stones end first` : 'float reach = uCvFar.w;'}
  p *= smoothstep(reach, reach * 0.80, d) * grown;
  ${stone ? '' : `if (kind < 1.5) { float t = uCvView.y, gust = sin(dot(root.xz, vec2(0.21, 0.13)) - t * 0.9) * sin(dot(root.xz, vec2(-0.07, 0.19)) + t * 0.43) * 0.5 + 0.5; p.xz += (vec2(0.8, 0.6) * (gust * 0.05 + 0.012 * sin(t * 2.7 + seed * 40.0 + p.x * 9.0)) + vec2(0.006 * sin(t * 6.1 + p.z * 21.0 + seed * 9.0), 0.0)) * flex * clamp(p.y * 2.0, 0.0, 1.0); }`}
  if (root.y > uSnowLine - 900.0) { float deep = 0.0; snow(root, up, 0.9, deep); root.y -= min(deep, 1.5) * 0.9; }      // the snow is not a surface of its own: what stands in it sinks by its depth
  vec3 at = F * p; vWorld = root + at; vNormal = F * (aN.xyz / max(size, vec3(0.01))); vUv = aU;
  ${shadow ? 'gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);' : `
  float sky = float(a.w >> 24u) / 255.0; vec3 tile = cvLinear(vec3(b.y & 255u, b.y >> 8u & 255u, b.y >> 16u & 255u) / 255.0); float weight = float(b.y >> 24u) / 255.0;
  float autumn = smoothstep(seed * 0.5, seed * 0.5 + 0.5, uSeason.x); vec3 own = mix(cvLinear(aA.rgb), cvLinear(aB.rgb), kind < 0.5 ? autumn : 0.0);
  ${stone ? 'vColor = mix(tile, dot(tile, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.02, 1.0, 0.86), b.y >> 24u == 254u ? 0.0 : 0.85) * (b.y >> 24u == 254u ? 1.0 : 0.80 + 0.40 * seed); if (b.y >> 24u == 254u) vColor *= aA.g * 1.992 * mix(vec3(1.0), vec3(1.22, 0.97, 0.68), aA.b) * mix(vec3(1.0), vec3(1.30, 1.28, 1.18), smoothstep(0.35, 0.80, d / uCvFar.w));      // towards the tone of the ground beyond, which has no dark gaps' : `float lum = dot(tile, vec3(0.3, 0.6, 0.1)); vColor = own * (aA.w > 0.0265 && aA.w < 0.0285 || aA.w < 0.001 && max(aA.r, aA.b) > 0.7 ? 0.95 : aA.w > 0.001 ? 0.55 : 0.62) * mix(1.0, clamp(lum / 0.075, 0.45, 1.9), weight); vColor *= 0.86 + 0.28 * fract(seed * 7.31); vColor = calmGreen(vColor, vec3(0.98, 0.92, 0.97), 0.85, uSeason.y * step(max(vColor.r, vColor.b), vColor.g));`}
  vMore = vec4(floor(aA.w * 255.0 + 0.5), seed, kind, aP.y * 2.0 * size.y); vMore.w = 0.0;${stone ? ` if (b.y >> 24u == 254u) vMore.w = -0.2 - 0.02 * min(size.x, 10.0); else if (weight > 0.8 && weight < 0.995) vMore.w = -1.0; else if (weight < 0.8) { float t = weight * 255.0 / 200.0 * 6.2831853; vMore.w = 1.0 + t; vUv = vec2(dot(at.xz, vec2(-sin(t), cos(t))), p.y - 0.25 * size.y); }` : ''} vAlso = vec4(${stone ? '(aP.y + 0.25) * 2.0' : 'aN.w'}, aB.w, sky * (1.0 - canopyShade(root)), ${stone ? 'at.y' : 'p.y'});${small ? ' vF = F; vOwn = vec4(p, aA.r); vMore.x = mix(1.5, 0.62, smoothstep(0.15, 1.1, max(size.x, size.z)));      // small stones show a finer piece of the picture' : ''}
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (vWorld - uCamera), 1.0);`}
}`;
const leafFragment = (LIGHT, k, cut) => /* glsl */`precision highp sampler2DArray;
${LIGHT}
uniform sampler2DArray uLeaves; in vec3 vWorld, vNormal, vColor; in vec2 vUv; flat in vec4 vMore; in vec4 vAlso; out vec4 o;
float dice(vec2 i) { i = fract(i * vec2(0.1031, 0.1130)); i += dot(i, i.yx + 33.33); return fract((i.x + i.y) * i.x); }
float grain(vec2 p) { vec2 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t); return mix(mix(dice(i), dice(i + vec2(1, 0)), t.x), mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), t.x), t.y); }
void main() {
  vec3 rel = vWorld - uCamera, v = -normalize(rel), n = normalize(vNormal), c = vColor; float rough = vMore.z > 1.5 || vMore.x > 7.5 ? 1.0 : 0.80;
  float cover = 1.0, big = vMore.x > 0.5 && vMore.x < 2.5 ? 1.0 : 0.0, under = step(dot(n, v), 0.0);
  ${k < 2 || cut ? `vec4 t = texture(uLeaves, vec3(vUv, vMore.x)); ${cut ? 'cover = clamp((t.a - 0.5) / max(fwidth(t.a), 0.02) + 0.5, 0.0, 1.0); if (cover < 0.08) discard;' : ''} c *= t.r * 2.0;` : ''}
  if (vMore.z > 2.5) { vec2 q = mod(vWorld.xz, 64.0); float a = grain(q * 55.0) * 0.6 + grain(q * 170.0) * 0.4, b = grain(q * 14.0); if (vAlso.w < 0.004 + 0.016 * a * b + 0.010 * b) discard; c = mix(c, vec3(0.062, 0.066, 0.026), 0.65) * mix(0.40, 1.45, a) * mix(vec3(1.0), vec3(1.25, 0.95, 0.70), smoothstep(0.45, 0.8, b)); }      // moss is a cushion of tiny shoots with a frayed rim, brown where it is dry
  // Large leaves: yellower than pure green, uneven from place to place, pale and dull from below
  c *= mix(vec3(1.0), vec3(1.02, 0.98, 0.88) * (0.72 + 0.52 * fract(vMore.y * 5.7 + floor(vAlso.x * 6.0) * 0.37)), big); c = mix(c, (dot(c, vec3(0.3, 0.6, 0.1)) * 0.5 + 0.018) * vec3(1.55, 1.75, 1.05), 0.55 * big * under);${cut ? ' c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.92, 1.20, 0.34), 0.65 * (1.0 - big));          // fern is a dull yellow-green' : ''}
  ${k < 1 || cut && k < 2 ? `vec3 dx = dFdx(vWorld), dy = dFdy(vWorld); vec2 ux = dFdx(vUv), uy = dFdy(vUv); float det = ux.x * uy.y - uy.x * ux.y; if (abs(det) > 1e-12) { vec3 T = (dx * uy.y - dy * ux.y) / det, B = (dy * ux.x - dx * uy.x) / det; vec2 g = t.gb * 2.0 - 1.0; n = normalize(n - 0.9 * (normalize(T + 1e-6) * g.x + normalize(B + 1e-6) * g.y) * (dot(n, v) < 0.0 ? -1.0 : 1.0)); }` : ''}
  if (dot(n, v) < 0.0) n = -n; float ao = vAlso.x, sky = vAlso.z, sunny = sunVisible(vWorld, n, 0.0) * mix(smoothstep(0.02, 0.45, ao), 1.0, 0.25), nl = dot(n, uSunDir);
  vec3 L = shade(c, vWorld, n, v, rough, sky * ao, sunny); vec3 glow = c * sqrt(max(c, 0.0)) * vec3(1.35, 1.45, 0.75); L += glow * 0.31830989 * vAlso.y * (ltSunAt(vWorld.y) * sunny * max(-nl, 0.0) + skyLight(vWorld, -n, sky * ao) * 0.5);
  float depth, white = snow(vWorld, vec3(0, 1, 0), sky, depth) * smoothstep(0.25, 0.75, n.y) * ao; if (white > 0.0) L = mix(L, shade(vec3(0.80, 0.83, 0.86), vWorld, n, v, 0.9, sky * ao, sunny), white);
  o = vec4(air(L, vWorld), cover);
}`;
// Stones: colour measured from above, structure from the same scan of gneiss that the ground uses, lichen like on the blocks at Setaggie
const stoneFragment = LIGHT => /* glsl */`precision highp sampler2DArray;
${LIGHT}
uniform sampler2DArray uDetailC, uDetailP; in vec3 vWorld, vNormal, vColor; in vec2 vUv; flat in vec4 vMore; in vec4 vAlso; out vec4 o;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) { vec3 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), t.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), t.x), t.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), t.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), t.x), t.y), t.z); }
void main() {
  vec3 rel = vWorld - uCamera, v = -normalize(rel), N = normalize(vNormal), n = N, p = mod(vWorld, 256.0) + vMore.y * vec3(17.0, 5.0, 29.0); float dist = length(rel), near = 1.0 - 0.8 * smoothstep(14.0, 60.0, dist), close = 1.0 - smoothstep(2.5, 9.0, dist); vec3 w = n * n; w *= w; w /= w.x + w.y + w.z; const float LAYER = 0.0; float s = vMore.w > -0.5 && vMore.w < -0.1 ? mix(0.8, 0.28, smoothstep(-0.22, -0.26, vMore.w)) : 0.9;      // on a large block the scan has its true size, or its repeats would show
  vec4 a = texture(uDetailP, vec3(p.zy * s, LAYER)), b = texture(uDetailP, vec3(p.xz * s, LAYER)), c = texture(uDetailP, vec3(p.xy * s, LAYER)); vec3 col = texture(uDetailC, vec3(p.zy * s, LAYER)).rgb * w.x + texture(uDetailC, vec3(p.xz * s, LAYER)).rgb * w.y + texture(uDetailC, vec3(p.xy * s, LAYER)).rgb * w.z; col *= col;
  float y = (a.a * a.a * w.x + b.a * b.a * w.y + c.a * c.a * w.z) * 4.0, h = a.b * w.x + b.b * w.y + c.b * w.z; vec3 g = vec3(0, a.g, a.r) * w.x * 4.0 + vec3(b.r, 0, b.g) * w.y * 4.0 + vec3(c.r, c.g, 0) * w.z * 4.0 - 2.0 * (vec3(0, 1, 1) * w.x + vec3(1, 0, 1) * w.y + vec3(1, 1, 0) * w.z); n = normalize(n + (g - n * dot(g, n)) * 0.42);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722)); vec3 rgb = vColor * mix(1.0, y, 0.8) * mix(vec3(1), col / max(lum, 0.01), 0.5) * mix(0.66, 1.14, smoothstep(0.25, 0.75, n3(p * 1.9 + 11.0) * 0.6 + n3(p * 5.3) * 0.4));
  // Gneiss: thin light and dark bands along the bedding, specks of mica and quartz between them, rust along some of them
  float f = n3(p * 13.0) * 0.6 + n3(p * 41.0) * 0.4, big = n3(p * 3.1), open = smoothstep(0.0, 0.7, N.y + 0.35) * (vMore.w < -0.5 ? 0.12 : 1.0);
  if (near > 0.0) { float bed = vAlso.w * 64.0 + n3(p * 5.0) * 4.0 + vMore.y * 9.0, band = n3(vec3(bed, p.xz * 2.0)) * 0.7 + n3(vec3(bed * 2.7, p.zx * 4.0)) * 0.3, speck = n3(p * 150.0) * 0.55 + n3(p * 310.0) * 0.45; rgb *= mix(1.0, 0.66 + 0.68 * band, 0.75 * near) * mix(1.0, 0.62 + 0.76 * smoothstep(0.25, 0.75, speck), close); rgb = mix(rgb, rgb * vec3(1.22, 0.93, 0.62), (vMore.w > -0.5 && vMore.w < -0.1 ? 0.35 : 0.6) * smoothstep(0.62, 0.80, band * 0.5 + big * 0.5) * near); n = normalize(n + (vec3(n3(p * 90.0 + 3.0), n3(p * 90.0 + 31.0), n3(p * 90.0 + 57.0)) - 0.5) * 0.30 * close); }
  float heap = vMore.w < -0.1 && vMore.w > -0.5 ? 1.0 : 0.0;      // a block in a block field: moved and rubbed now and then, washed by the rain, little lichen and no soil at its foot
  // Lichen: grey and whitish crusts, black ones, map lichen in yellow-green flecks; dirt, algae and moss near the ground
  float crust = smoothstep(0.53, 0.60, n3(p * 8.0 + 7.0) * 0.6 + n3(p * 33.0) * 0.4) * open; rgb = mix(rgb, mix(vec3(0.27, 0.275, 0.235), rgb * 0.80, heap * 0.7) * (0.65 + 0.7 * f), mix(0.55, 0.45 * smoothstep(0.35, 0.65, n3(p * 1.3 + 40.0)), heap) * crust * near); float dark = smoothstep(0.60, 0.68, n3(p * 17.0 + 23.0)) * open; rgb = mix(rgb, vec3(0.055, 0.052, 0.045), mix(0.55, 0.40, heap) * dark * near);
  float spot = smoothstep(0.60, 0.66, f) * smoothstep(0.50, 0.72, n3(p * 2.3 + vMore.y * 9.0)) * open; rgb = mix(rgb, vec3(0.26, 0.28, 0.06) * (0.6 + 0.8 * f), mix(0.75, 0.40 * smoothstep(0.55, 0.75, n3(p * 21.0 + 5.0) * 0.6 + n3(p * 57.0) * 0.4) * step(0.6, fract(vMore.y * 13.0)), heap) * spot * near);
  float foot = smoothstep(0.62, 0.10, vAlso.x + 0.35 * (f - 0.5)); rgb = mix(rgb, mix(vec3(0.060, 0.047, 0.030), vec3(0.050, 0.066, 0.018), smoothstep(0.4, 0.6, big)), 0.72 * foot * (vMore.w < -0.5 ? 0.25 : 1.0 - 0.85 * heap));
  if (vMore.w < -0.5) { float mud = smoothstep(0.42, 0.72, n3(p * 5.0 + 3.0) * 0.55 + n3(p * 17.0) * 0.45 + 0.25 * (0.5 - h)); rgb = mix(rgb * vec3(1.01, 0.96, 0.88), vColor * vec3(0.62, 0.50, 0.37), 0.65 * mud); }      // boots carry earth onto the steps
  // Mark of the mountain path: white, red, white, 15 x 10 cm, painted by hand on the side that faces the walker, weathered
  if (vMore.w > 0.5) { float t = vMore.w - 1.0; vec2 q = vUv + (vec2(n3(p * 26.0), n3(p * 26.0 + 9.0)) - 0.5) * 0.016; vec2 e = vec2(0.075, 0.050) - abs(q); float px = max(fwidth(vUv.y), 0.001), on = smoothstep(-px, px, min(e.x, e.y)) * smoothstep(0.15, 0.35, dot(N.xz, vec2(cos(t), sin(t)))) * mix(1.0, smoothstep(0.18, 0.40, n3(p * 60.0) * 0.6 + n3(p * 170.0) * 0.4), 0.8 * close);
    rgb = mix(rgb, mix(vec3(0.74, 0.73, 0.69), vec3(0.40, 0.030, 0.022), 1.0 - smoothstep(0.0165 - px, 0.0165 + px, abs(q.y))) * mix(0.75, 1.1, f), on * 0.94); }
  float ao = mix(0.16, 1.0, smoothstep(0.05, 0.70, vAlso.x + 0.25 * max(N.y, 0.0))) * mix(0.55, 1.0, smoothstep(0.1, 0.6, h)), sky = vAlso.z * ao * mix(0.42, 1.08, smoothstep(-0.5, 0.9, n.y)), sunny = sunVisible(vWorld, N, 0.0) * min(1.0, 2.2 * max(dot(N, uSunDir) + 0.02, 0.0) / max(dot(n, uSunDir), 1e-3));      // on a side the sun only grazes, no bump may shine as if it faced it (white veins on black)
  vec3 L = shade(rgb, vWorld, n, v, 0.9, sky, sunny); float depth, white = snow(vWorld, vec3(0, 1, 0), vAlso.z, depth) * smoothstep(0.35, 0.7, n.y + (h - 0.5) * 0.3); if (white > 0.0) L = mix(L, shade(vec3(0.80, 0.83, 0.86), vWorld, N, v, 0.9, sky, sunny), white);
  o = vec4(air(L, vWorld), 1.0);
}`;

// The same stones on phones: two to four looks into one small picture (rock.js) instead of six into the scans, which phones do not load, and some two hundred numbers of chance
const smallFragment = LIGHT => /* glsl */`precision highp sampler2DArray;
${LIGHT}
${ROCK}in vec3 vWorld, vNormal, vColor; in vec2 vUv; flat in vec4 vMore; in vec4 vAlso, vOwn; flat in mat3 vF; out vec4 o;
void main() {
  vec3 rel = vWorld - uCamera, v = -normalize(rel), N = normalize(vNormal), l = N * vF, p = vOwn.xyz * vMore.x + vMore.y * vec3(7.3, 2.9, 5.1), dx = dFdx(vOwn.xyz) * vMore.x, dy = dFdy(vOwn.xyz) * vMore.x; float dist = length(rel);
  vec3 a = abs(vMore.w < -0.1 && vMore.w > -0.5 ? normalize(cross(dx, dy)) : l);      // the faces of a block are flat; the bent normals along its edges would draw the picture out into a comb
  vec3 g; vec4 t = rock(p, dx, dy, a, 1.0 - smoothstep(2.0, 7.0, dist), g); float tone = t.x, c = t.y, patchy = t.z, crust = t.w;
  g -= l * dot(g, l); vec3 n = vF * normalize(l - g * (1.15 / max(1.0, length(g) * 3.0))); bool heap = vMore.w < -0.1 && vMore.w > -0.5, worn = vMore.w < -0.5; float own = fract(vMore.y * 13.0), open = smoothstep(0.0, 0.7, N.y + 0.35) * (worn ? 0.12 : heap ? 0.55 : 1.0);
  vec3 rgb = vColor * tone * (0.90 + 0.8 * patchy) * mix(vec3(1.03, 1.0, 0.95), vec3(0.98, 1.0, 1.02), own) * (1.0 + 0.20 * vOwn.w);
  rgb = mix(rgb, rgb * vec3(1.16, 0.96, 0.74), (worn ? 0.0 : heap ? 0.25 : 0.42) * mix(0.35, 1.0, smoothstep(-0.3, 0.5, N.y)) * smoothstep(0.06, 0.34, patchy + 0.4 * (fract(vMore.y * 29.0) - 0.75)));      // rust
  rgb = mix(rgb, mix(vec3(0.27, 0.275, 0.235), vec3(0.25, 0.27, 0.07), smoothstep(0.1, 0.5, crust) * step(0.45, own)) * mix(0.6, 1.0, tone), open * max(c, 0.0) * 0.8); rgb = mix(rgb, vec3(0.055, 0.052, 0.045), open * max(-c, 0.0) * 0.75);      // crusts of lichen, grey, yellow-green and black
  float foot = smoothstep(0.62, 0.10, vAlso.x + 0.8 * patchy); rgb = mix(rgb, mix(vec3(0.060, 0.047, 0.030), vec3(0.050, 0.066, 0.018), smoothstep(0.0, 0.2, crust + 0.1)), 0.72 * foot * (worn ? 0.25 : heap ? 0.15 : vMore.w > 0.5 ? 0.40 : 1.0));
  if (worn) rgb = mix(rgb * vec3(0.98, 0.98, 0.96), vColor * vec3(0.62, 0.55, 0.47), 0.35 * smoothstep(-0.1, 0.25, patchy + (tone - 1.0) * 0.4));
  // The painted mark, as above
  if (vMore.w > 0.5) { float k = vMore.w - 1.0; vec2 q = vUv + vec2(tone - 1.0, c) * 0.006; vec2 e = vec2(0.075, 0.050) - abs(q); float px = max(fwidth(vUv.y), 0.001), on = smoothstep(-px, px, min(e.x, e.y)) * smoothstep(0.15, 0.35, dot(N.xz, vec2(cos(k), sin(k)))) * mix(1.0, smoothstep(0.40, 0.70, tone), 0.6);
    rgb = mix(rgb, mix(vec3(0.74, 0.73, 0.69), vec3(0.40, 0.030, 0.022), 1.0 - smoothstep(0.0165 - px, 0.0165 + px, abs(q.y))) * mix(0.85, 1.05, tone * 0.5), on * 0.94); }
  float ao = mix(0.16, 1.0, smoothstep(0.05, 0.70, vAlso.x + 0.25 * max(N.y, 0.0))), sky = vAlso.z * ao * mix(0.42, 1.08, smoothstep(-0.5, 0.9, n.y)), sunny = sunVisible(vWorld, N, 0.0) * min(1.0, 2.2 * max(dot(N, uSunDir) + 0.02, 0.0) / max(dot(n, uSunDir), 1e-3));
  vec3 L = shade(rgb, vWorld, n, v, 0.9, sky, sunny); float depth, white = snow(vWorld, vec3(0, 1, 0), vAlso.z, depth) * smoothstep(0.35, 0.7, n.y + (tone - 1.0) * 0.2); if (white > 0.0) L = mix(L, shade(vec3(0.80, 0.83, 0.86), vWorld, N, v, 0.9, sky, sunny), white);
  o = vec4(air(L, vWorld), 1.0);
}`;

// A dwarf shrub has two hundred to five hundred leaves of four corners. Small on the screen each of them is less than a pixel and costs like a large one.
// One leaf in `every` stays and grows to the area of those it stands for; larger parts stay as they are. Null if there is little to gain.
function thinned(P, Q, T, A, B, I, every) {
  const nv = P.length / 4, up = Int32Array.from({ length: nv }, (_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < I.length; i += 3) { const a = root(I[i]); up[root(I[i + 1])] = a; up[root(I[i + 2])] = a; }
  const parts = new Map(); for (let i = 0; i < I.length; i += 3) { const r = root(I[i]); let l = parts.get(r); if (!l) parts.set(r, l = []); l.push(I[i], I[i + 1], I[i + 2]); } let leaves = 0; for (const l of parts.values()) if (l.length === 6) leaves++; if (leaves < 100) return null;
  const from = [], shift = [], index = []; let k = 0; for (const l of parts.values()) { const leaf = l.length === 6; if (leaf && k++ % every) continue; const own = new Map(), c = [0, 0, 0]; for (const v of l) if (!own.has(v)) { own.set(v, from.length); from.push(v); for (let q = 0; q < 3; q++) c[q] += P[v * 4 + q]; } for (let q = 0; q < 3; q++) c[q] /= own.size; for (let q = 0; q < own.size; q++) shift.push(leaf ? c : null); for (const v of l) index.push(own.get(v)); }
  const grow = Math.sqrt(every), take = (X, n) => { const o = new X.constructor(from.length * n); from.forEach((v, i) => { for (let q = 0; q < n; q++) o[i * n + q] = X[v * n + q]; }); return o; }, p = take(P, 4); shift.forEach((c, i) => { if (c) for (let q = 0; q < 3; q++) p[i * 4 + q] = min(max(c[q] + (p[i * 4 + q] - c[q]) * grow, -32767), 32767); });
  return [p, take(Q, 4), take(T, 2), take(A, 4), take(B, 4), new Uint16Array(index)];
}

export class Plants {
  async load(cover, get) {
    this.cover = cover; const { ctx, uniforms } = cover, small = this.small = ctx.quality === 'low', [info, packed, pic, stones, bin, rock] = await Promise.all([get('plants.json', 'json'), get('plants.bin', 'arrayBuffer'), get('leaves.webp', 'blob'), get('stones.json', 'json').catch(() => null), get('stones.bin', 'arrayBuffer').catch(() => null), small && smallRock(ctx.assets)]);
    const raw = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); this.stones = stones && bin ? { bytes: new Uint8Array(bin), cells: new Map(stones.cells.map(c => [c[0] + '/' + c[1], c])) } : null;
    const b = await createImageBitmap(pic, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), S = ctx.quality === 'high' ? 512 : 256, N = Math.round(b.height / b.width), c = document.createElement('canvas'); c.width = S; c.height = S * N; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(b, 0, 0, S, S * N); b.close();
    const t = this.leaves = new THREE.DataArrayTexture(new Uint8Array(x.getImageData(0, 0, S, S * N).data.buffer), S, S, N); Object.assign(t, { format: THREE.RGBAFormat, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, needsUpdate: true }); const grey = this.grey = new THREE.DataArrayTexture(new Uint8Array([128, 128, 160, 128]), 1, 1, 1); grey.needsUpdate = true;
    const U = this.uniforms = { ...uniforms, uPlants: { value: null }, uLeaves: { value: t }, uDetailC: { value: grey }, uDetailP: { value: grey }, uStone: { value: rock || null } }, L = cover.light, mat = (name, vs, fs, more) => new THREE.ShaderMaterial({ name, glslVersion: THREE.GLSL3, uniforms: U, vertexShader: vs, fragmentShader: fs, ...more });
    const dark = 'out vec4 o; void main() { o = vec4(1.0); }', stone = small ? mat('stones', vertex(L, true, false, true), smallFragment(L)) : mat('stones', vertex(L, true), stoneFragment(L)), leaf = [0, 1, 2].map(k => mat('herbs ' + k, vertex(L, false), leafFragment(L, k, false), { side: THREE.DoubleSide })), cut = [0, 1, 2].map(k => mat('ferns ' + k, vertex(L, false), leafFragment(L, k, true), { side: THREE.DoubleSide, alphaToCoverage: true })), shadeS = mat('stone shadow', vertex(L, true, true), dark, { side: THREE.DoubleSide }), shadeL = mat('herb shadow', vertex(L, false, true), dark, { side: THREE.DoubleSide }); this.materials = [stone, ...leaf, ...cut, shadeS, shadeL];
    this.full = () => { this.small = false; this.hard.fill(0); stone.vertexShader = vertex(L, true); stone.fragmentShader = stoneFragment(L); stone.needsUpdate = true; };      // started at low quality, then set higher
    info.meshes.push(...await gneissBlocks(small)); this.hard = Uint8Array.from(info.meshes, m => small && STONE.has(m.name) ? 1 : 0); this.meshes = info.meshes; this.names = {}; info.meshes.forEach((m, i) => { const e = this.names[m.name] ??= { first: i, count: 0, height: m.height, radius: m.radius }; e.count++; e.height = max(e.height, m.height); e.radius = max(e.radius, m.radius); });
    this.draws = []; this.casts = []; this.steps = new Uint16Array(info.meshes.length * 6); this.group = new THREE.Group(); this.group.name = 'cover plants'; this.casters = new THREE.Group(); this.casters.name = 'cover shadows'; this.casters.matrixAutoUpdate = false; const sphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    for (const [i, m] of info.meshes.entries()) { await breath(); (m.own ?? m.steps).forEach((step, k) => {
      const [va, nv, ia, ni] = m.own ? [0, 0, 0, 0] : step, V = new DataView(raw, va, nv * 24), P = new Int16Array(nv * 4), Q = new Int8Array(nv * 4), T = new Uint16Array(nv * 2), A = new Uint8Array(nv * 4), B = new Uint8Array(nv * 4); for (let j = 0, o = 0; j < nv; j++, o += 24) { for (let q = 0; q < 4; q++) { P[j * 4 + q] = V.getInt16(o + q * 2, true); Q[j * 4 + q] = V.getInt8(o + 8 + q); A[j * 4 + q] = V.getUint8(o + 16 + q); B[j * 4 + q] = V.getUint8(o + 20 + q); } T[j * 2] = V.getUint16(o + 12, true); T[j * 2 + 1] = V.getUint16(o + 14, true); }
      const S = STONE.has(m.name), slot = (parts, index, material, name) => { const g = new THREE.InstancedBufferGeometry(); g.setIndex(index); for (const [n, a] of Object.entries(parts)) g.setAttribute(n, a); g.boundingSphere = sphere; g.instanceCount = 0; const o = new THREE.Mesh(g, material); o.name = name; o.frustumCulled = false; o.matrixAutoUpdate = false; o.visible = false; const s = { mesh: o, geometry: g, ids: null, n: 0, tris: index.count / 3, range: { start: 0, count: 0 } }; this.room(s, 64); return s; };
      const both = (step, P, Q, T, A, B, I) => { const parts = { aP: new THREE.BufferAttribute(P, 4, true), aN: new THREE.BufferAttribute(Q, 4, true), aU: new THREE.BufferAttribute(T, 2, true), aA: new THREE.BufferAttribute(A, 4, true), aB: new THREE.BufferAttribute(B, 4, true) }, index = new THREE.BufferAttribute(I, 1), at = this.steps[i * 6 + step] = this.draws.length;
        const d = this.draws[at] = slot(parts, index, S ? stone : (CUT.has(m.name) ? cut : leaf)[min(step, 2)], `${m.name} ${m.shape} L${step}`); this.group.add(d.mesh); this.casts[at] = null; if (step > 0) { const e = this.casts[at] = slot(parts, index, S ? shadeS : shadeL, `${m.name} shadow`); e.mesh.shadowMaterial = e.mesh.material; this.casters.add(e.mesh); } };
      if (m.own) both(k, ...step); const I = new Uint16Array(raw, ia, ni); if (!m.own) both(k, P, Q, T, A, B, I); if (k === 2) [2, 4, 8].forEach((every, q) => { const t = S ? null : thinned(P, Q, T, A, B, I, every); if (t) both(3 + q, ...t); else this.steps[i * 6 + 3 + q] = this.steps[i * 6 + 2 + q]; }); if (k === 3) this.steps.fill(this.steps[i * 6 + 3], i * 6 + 4, i * 6 + 6); if (k === 2 && S && small && !m.own) this.steps[i * 6] = this.steps[i * 6 + 1];
    }); }
    this.casters.onShadow = i => this.cast(i); this.turn = new Int16Array(info.meshes.length * 8); this.stats = { plants: 0, triangles: 0 }; return this;
  }
  room(s, n) { const a = new THREE.InstancedBufferAttribute(new Uint32Array(n), 1); a.setUsage(THREE.DynamicDrawUsage); if (s.ids) a.array.set(s.ids.array); s.ids = a; s.geometry.setAttribute('iId', a); s.geometry.dispose(); }
  // The upper eight bits say how far it has grown: new blocks come up over half a second, small things shrink away before they are left out
  add(s, id, grown) { if (s.n >= s.ids.array.length) this.room(s, s.ids.array.length * 2); s.ids.array[s.n++] = id | (grown * 255 | 0) << 24; }
  send(s) { s.mesh.visible = s.n > 0; s.geometry.instanceCount = s.n; if (!s.n) return; s.range.count = s.n; s.ids.updateRanges.length = 0; s.ids.updateRanges.push(s.range); s.ids.needsUpdate = true; }
  // Stones of one ground tile: [x, z, length, width, direction, r, g, b, contrast] each
  stonesOf(x, z, size) {
    if (!this.stones) return null; const { bytes: B, cells } = this.stones, out = []; for (let j = 0; j < size / 128; j++) for (let i = 0; i < size / 128; i++) { const ix = (x + 131072) / 128 + i, iz = (z + 131072) / 128 + j, c = cells.get(ix + '/' + iz); if (!c) continue; for (let o = c[2] * 12, e = o + c[3] * 12; o < e; o += 12) out.push(ix * 128 - 131072 + (B[o] | B[o + 1] << 8) / 65535 * 128, iz * 128 - 131072 + (B[o + 2] | B[o + 3] << 8) / 65535 * 128, B[o + 4] / 100, B[o + 5] / 100, B[o + 6] / 256 * Math.PI, B[o + 7], B[o + 8], B[o + 9], B[o + 10]); }
    return new Float32Array(out);
  }
  // Which shape a plant shows on this day. Four groups by chance, so that not all plants of a slope turn on the same day, and twice, below and above HIGH: the alpenrose flowers later up there (shrubs.js has the same weeks). -1: nothing to see
  season(s) {
    const day = s.day; if (this.day === day) return; this.day = day; const names = this.names, N = this.meshes.length, T = this.turn;
    for (let high = 0; high < 2; high++) for (let g = 0; g < 4; g++) { const late = (g - 1.5) * 6, d = day - late; this.meshes.forEach((m, i) => {
      let to = i; const swap = n => names[n].first + m.shape % names[n].count; switch (m.name) {
        case 'dock': to = d < 135 ? -1 : d < 160 ? swap('dockyoung') : d < 252 ? i : swap('dockdead'); break; case 'dockyoung': to = d < 120 ? -1 : d < 300 ? i : -1; break;
        case 'adenostyles': to = d < 145 || d > 285 ? -1 : d < 182 || d > 245 ? swap('adenoleaf') : i; break; case 'petasites': to = d < 130 || d > 290 ? -1 : i; break; case 'fern': to = d < 142 || d > 325 ? -1 : i; break;
        case 'buttercup': case 'clover': case 'umbel': to = d < 146 || d > 214 ? -1 : i; break; case 'hawkbit': to = d < 168 || d > 262 ? -1 : i; break; case 'bell': to = d < 172 || d > 246 ? -1 : i; break; case 'arnica': to = d < 170 || d > 218 ? -1 : i; break; case 'alpenrose': to = Math.abs(day - late * .5 - (high ? 185 : 176)) < 10 && g !== 1 ? swap('alpenrosebloom') : i; break; case 'bilberry': to = d < 125 || d > 318 ? -1 : i; } T[(high * N + i) * 4 + g] = to; }); }
  }
  // Choose what is drawn: called by Cover for every block in view. A stone of a block field beyond its own reach (as in the shader) has shrunk to nothing: left out
  begin(frame) { const cam = frame.camera; this.K = frame.view.h * (frame.view.sharp ?? frame.view.dpr) / (2 * Math.tan(cam.fov * Math.PI / 360)); this.level = LEVELS[this.cover.quality] || LEVELS.high; this.season(frame.season); for (const d of this.draws) d.n = 0; const G = this.cover.ctx.app?.modules.terrain?.ground; if (G?.uDetailP && this.uniforms.uDetailP.value !== G.uDetailP) { this.uniforms.uDetailC.value = G.uDetailC; this.uniforms.uDetailP.value = G.uDetailP; } }
  block(b, P, far, spot) {      // spot: where the binocular points (index.js)
    const F = b.pf, W = b.pw, n = b.count, K = this.K, [a0, a1, a2, a3, a4, a5] = this.level, S = this.steps, D = this.draws, T = this.turn, H = this.hard, N = this.meshes.length, C = this.cover, slot = b.slot * PLANTS, near = b.near, age = b.age, few = this.names.rubble.first; if (F[7] * K / max(near, .3) < a2) return;
    for (let i = 0, o = 0; i < n; i++, o += 8) { const r = F[o + 7]; if (r * K < a2 * near) break; const x = F[o], y = F[o + 1], z = F[o + 2], dx = x - P.x, dy = y - P.y, dz = z - P.z, real = sqrt(dx * dx + dy * dy + dz * dz), px = r * K / max(real - r, .2), d = spot ? Math.max(real * spot.s, min(real, C.off(spot, x, z) * spot.k)) : real; if (px < a2 || d > far || !C.sees(x, y + r * .5, z, r * 1.6)) continue; const w = W[o + 3]; if (d > far * .45 && W[o + 5] >>> 24 === 254 && d > far * (((w & 255) < few ? .68 : .45) + .32 * min((w >>> 16 & 255) / 255 * 5.3 % 1 * .75 + (W[o + 4] & 255) * .0048, 1)) + .5) continue; const m = T[((y > HIGH ? N : 0) + (w & 255)) * 4 + (w >>> 22 & 3)]; if (m < 0) continue; this.add(D[S[m * 6 + (H[m] ? px > 240 ? 0 : px > 95 ? 1 : px > 70 ? 2 : 3 : px > a0 ? 0 : px > a1 ? 1 : px > a3 ? 2 : px > a4 ? 3 : px > a5 ? 4 : 5)]], slot + i, min(age, (px / a2 - 1) * 1.6)); }
  }
  end() { let n = 0, t = 0; for (const d of this.draws) { this.send(d); n += d.n; t += d.n * d.tris; } this.stats.plants = n; this.stats.triangles = t; }
  // Shadows close to the camera, seen from the sun
  cast({ radius, index }) {
    const C = this.casts, P = this.cover.ctx.camera.position, T = this.turn, N = this.meshes.length, small = [.04, .12, .35, 9][index] ?? 9; for (const c of C) if (c) c.n = 0;
    if (small < 9 && this.cover.object.visible) for (const b of this.cover.blocks.values()) { if (b.slot < 0 || !b.count || b.near > radius) continue; const F = b.pf, W = b.pw; for (let i = 0, o = 0; i < b.count; i++, o += 8) { const r = F[o + 7]; if (r < small) break; const d = Math.hypot(F[o] - P.x, F[o + 2] - P.z); if (d > radius * 1.45 + r) continue; const w = W[o + 3], m = T[((F[o + 1] > HIGH ? N : 0) + (w & 255)) * 4 + (w >>> 22 & 3)]; if (m >= 0) this.add(C[this.steps[m * 6 + (index ? 5 : d < 12 ? 1 : 3)]], b.slot * PLANTS + i, 1); } }
    for (const c of C) if (c) this.send(c);
  }
  dispose() { for (const d of [...this.draws, ...this.casts]) d?.geometry.dispose(); for (const m of this.materials) m.dispose(); this.leaves.dispose(); this.grey.dispose(); }
}
