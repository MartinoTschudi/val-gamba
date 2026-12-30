// GLSL shared by the tree meshes, the impostors, the baker of the impostor pictures and the shadow casters.
// All of them light a tree with the same function in the space of the 1 m tree, so a tree does not change its look when its detail changes.
import { ROW, UNIT, OFFSET } from './trees.js';
import { NEAR_SUN_TO } from './config.js'; import { WAY_GLSL } from './room.js'; import { GREEN_GLSL } from '../core/season.js';

const HEAD = 'precision highp float; precision highp int; precision highp sampler2DArray; precision highp usampler2D;\n', MATRICES = 'uniform mat4 projectionMatrix, viewMatrix;\n';
const IGN = 'float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }\n';                        // even noise per pixel

const WILD_GLSL = /* glsl */`
// No two trees are alike: each has its own lean, a ragged crown with gaps where branches broke or never grew, and some a dead top. Worked out from the tree's turn alone (d: its cosine and sine, 256 cases), so meshes, pictures and shadows agree.
// form: crown radius of the 1 m tree, crown base (share), how ragged the species grows (0..1), share of trees with a dead top
float dice(vec2 d, float k) { return fract(dot(d, vec2(37.7, 91.3)) * k + 0.31 * k); }
float leanOf(vec2 d, float wild) { float f = dice(d, 0.71); return wild * (0.015 + 0.11 * f * f * f * f); }                                       // sideways at the top, share of the height
float crownKeep(vec3 p, vec2 d, vec4 form) {
  float l = length(p.xz), t = clamp((1.0 - p.y) / max(1.0 - form.y, 0.1), 0.0, 1.2), a = dice(d, 1.0), b = dice(d, 1.9), s = a * 6.2831853, u = b * 6.2831853; vec2 e = p.xz / max(l, 1e-4);
  float reach = form.x * 1.35 * pow(t, 0.72) + 0.012, y = p.y * (0.85 + 0.4 * b), lump = sin(y * 21.0 + s + 2.1 * dot(e, d)) * 0.5 + sin(y * 37.0 - u + 2.7 * dot(e, vec2(-d.y, d.x))) * 0.3 + sin(y * 9.0 + u * 2.0 + 1.6 * e.x) * 0.45;
  float rough = form.z * (0.25 + 0.75 * dice(d, 2.7)), rim = 1.12 - rough * (0.42 + 0.42 * lump + 0.20 * dot(e, d)), keep = 1.0 - smoothstep(rim - 0.10, rim + 0.16, l / reach);        // one side of a crown is poorer than the other
  keep *= 1.0 - rough * 0.95 * smoothstep(0.30, 0.95, sin(y * 63.0 + 3.0 * s + 2.4 * e.x) * sin(y * 29.0 + 5.0 * u - 2.0 * e.y) + 0.15 * lump) * smoothstep(0.04, 0.35, l / reach);        // whole branches are missing
  float c = dice(d, 3.3); if (c < form.w) { float top = 0.72 + 0.22 * c / form.w; keep *= 1.0 - smoothstep(top - 0.05, top + 0.05, p.y + 0.10 * l / reach); } return keep;
}
`;
// ---- One tree from the data texture ----
export const TREE_GLSL = /* glsl */`
uniform highp usampler2D uTrees;
uniform vec4 uLook[8];            // per species: 1 = the crown is a cone, 0 = an ellipsoid; how fast light fades inside it (1/m); kind (1 larch, 2 broadleaf); light through leaves
uniform vec4 uBox[32];            // per variant (species * 4 + variant): half width, half height, half depth of the box around the 1 m tree, crown radius of the 1 m tree
uniform vec4 uTie[32];            // per variant: first layer of its pictures, 1 = bare twigs, -, -
uniform vec4 uForm[32];           // per variant: see crownKeep
uniform vec4 uView;               // pixels per radian, impostor below this height in pixels, half width of the change of detail (share), time (s)
uniform vec4 uSunLocal;           // tangent of the sun's elevation, its azimuth in eighths of a turn, wind 0..1, -
struct Tree { vec3 foot; float h, r, base, seed; int sp, kind; vec3 color; uvec4 hz; };
ivec2 placeOf(uint id) { return ivec2(int(id % ${ROW}u) * 2, int(id / ${ROW}u)); }
Tree treeAt(uint id) {
  uvec4 a = texelFetch(uTrees, placeOf(id), 0); Tree t;
  t.foot = vec3(float(a.x & 0xFFFFFu) / ${UNIT}.0 - ${OFFSET}.0, float(a.z & 0xFFFFu) * 0.05, float(a.y & 0xFFFFFu) / ${UNIT}.0 - ${OFFSET}.0);
  t.h = float((a.x >> 20) & 255u) * 0.2; t.r = float((a.y >> 20) & 255u) * 0.05; t.sp = int((a.x >> 28) & 7u); t.kind = t.sp * 4 + int((a.y >> 28) & 3u); t.base = float((a.z >> 16) & 255u) / 255.0; t.seed = float(a.z >> 24) / 256.0;
  vec3 c = vec3(uvec3(a.w, a.w >> 8, a.w >> 16) & 255u) / 255.0; t.color = c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); return t;
}
float hash1(float s) { return fract(sin(s * 91.345 + 47.853) * 43758.5453); }
vec2 turnOf(float seed) { float a = seed * 43.9823; return vec2(cos(a), sin(a)); }                       // each tree stands turned by its own angle
vec2 intoTree(vec2 v, vec2 t) { return vec2(v.x * t.x + v.y * t.y, -v.x * t.y + v.y * t.x); }
vec2 outOfTree(vec2 v, vec2 t) { return vec2(v.x * t.x - v.y * t.y, v.x * t.y + v.y * t.x); }
// Change of detail: the coarser tree fades in over the finer one, and only when it is complete the finer one fades out. x: share of the finer that is gone, y: share of the coarser that is there
vec2 change(float px, float edge) { float t = (edge * (1.0 + uView.z) - px) / (edge * uView.z); return clamp(vec2(t - 1.0, t), 0.0, 1.0); }
float sizeOf(Tree t) { float e = max(t.h, 3.0 * t.r); return e < 20.0 ? sqrt(20.0 * e) : e; }                  // as in trees.js
float sizeJitter(float seed) { return 0.86 + 0.28 * fract(seed * 158.217); }                                // so that the change of detail is not at one distance
vec3 scaleOf(Tree t) { float s = t.r / uBox[t.kind].w; return vec3(s, t.h, s); }
`;

// ---- Light that is worked out once per tree ----
// A pass over all visible trees writes colour, sun, sky, neighbours, snow and air of each one into three textures (one texel per tree), and the fragments of meshes and pictures read them.
// Packing: colours as 9 + 9 + 9 bits with a shared exponent, shares as bytes, the rest as half floats.
const VALUES = 'vec3 fLeaf, fBark, fSunL, fSunE, fSkyUp, fSkySide, fAirT, fAirI; vec4 fNb, fForm, fMore, fLook; float vSun, fMoss;';
export const lightVertex = (LIGHT, hasLight, rows) => HEAD + /* glsl */`
${LIGHT} ${GREEN_GLSL} ${TREE_GLSL}
flat out uvec4 a0, a1, a2;
uint colour(vec3 c) { c = max(c, 0.0); float e = clamp(ceil(log2(max(max(c.r, c.g), max(c.b, 1e-6)))), -15.0, 16.0); uvec3 q = min(uvec3(c * exp2(9.0 - e) + 0.5), 511u); return q.r | q.g << 9 | q.b << 18 | uint(e + 15.0) << 27; }
uint bytes(vec4 v) { uvec4 q = uvec4(clamp(v, 0.0, 1.0) * 255.0 + 0.5); return q.x | q.y << 8 | q.z << 16 | q.w << 24; }
// Autumn: every tree turns on its own day, the high ones first. A larch goes from green over lemon to amber within about eighteen days; birches turn yellow, beeches copper. uTurf.y: day of the year from August on
uniform vec3 uTurf;
vec3 seasonColor(vec3 c, float kind, float seed, int sp, float alt) {
  float a = hash1(seed + 0.7), b = hash1(seed + 0.2), a2 = hash1(seed + 0.45), y = dot(c, vec3(0.3, 0.6, 0.1)); vec3 g = sp == 6 ? c : sp < 3 ? calmGreen(c, vec3(0.84, 0.85, sp == 1 ? 0.74 : 0.87), 0.88, uSeason.y) : calmGreen(c, vec3(0.93, 0.92, 1.00), 0.85, uSeason.y);      // g: the green it has today; the gold starts from the colour of the survey
  if (kind < 0.5) { float cold = 1.0 - smoothstep(0.0, 0.35, uSeason.w); return mix(g, y * mix(vec3(0.74, 0.86, 0.50), vec3(0.88, 0.80, 0.50), 0.5 * b), 0.70 * cold); }      // in winter needles are dull olive, some with a brown cast
  if (kind < 1.5) {
    float own = 284.0 - 11.0 * clamp((alt - 1450.0) / 600.0, -1.0, 1.2) + 26.0 * (mix(a, a2, 0.3) - 0.5), p = (uTurf.y - own) / 18.0;
    if (uTurf.y < 1.0 || uSeason.z <= 0.0) return mix(g, y * mix(vec3(1.50, 2.05, 0.78), vec3(1.25, 1.90, 0.72), b), 0.9 * (1.0 - smoothstep(138.0, 172.0, uTurf.x - 0.03 * (alt - 1450.0) + 8.0 * (a - 0.5))));      // new needles: light yellow-green until mid June, higher up until July
    vec3 lemon = y * mix(vec3(2.0, 1.85, 0.42), vec3(2.2, 1.80, 0.40), b), gold = y * mix(vec3(2.9, 1.95, 0.30), vec3(2.7, 1.65, 0.24), b), amber = y * mix(vec3(2.5, 1.25, 0.22), vec3(2.1, 0.95, 0.20), b);
    return mix(mix(mix(g, lemon, smoothstep(-0.25, 0.30, p)), gold, smoothstep(0.25, 0.75, p)), amber, smoothstep(0.95, 1.7, p));
  }
  float own = uSeason.x * smoothstep(0.0, 0.06, uSeason.w) * 1.6 - 0.65 * a + 0.15 * clamp((alt - 1450.0) / 600.0, -1.0, 1.0); own = smoothstep(0.0, 0.9, own);
  return mix(g, y * mix(vec3(2.6, 1.85, 0.36), vec3(2.3, 1.05, 0.32), b * b) * 1.0, own);
}
const vec3 TINT[8] = vec3[8](vec3(0.80, 0.86, 0.74), vec3(0.98, 0.98, 0.84), vec3(0.78, 0.86, 0.72), vec3(1.34, 1.36, 1.00), vec3(1.0), vec3(1.0), vec3(1.0), vec3(1.0));       // spruce, larch, fir, broadleaf
// Among trees part of the sky's light has met sunlit crowns and slopes first: as bright, but less blue (in SWISSIMAGE the shaded crowns are bluish grey, not teal). In summer photographs the woods are blue-green, and little of it is left
vec3 among(vec3 s, float k) { return mix(s, dot(s, vec3(0.3, 0.6, 0.1)) * mix(vec3(1.12, 1.0, 0.82), vec3(1.04, 1.0, 0.95), uSeason.y), k * (1.0 - 0.35 * uSeason.y)); }
// The sun is asked for above the crowns: mountains and clouds only. The neighbours' shade comes from the horizon stored with every tree.
float sunAbove(vec3 w) {
${hasLight ? '  return ltMountains(w, 1.0).x * ltClouds(w);' : '  return sunVisible(w, vec3(0.0, 1.0, 0.0), 1.0);'}
}
// Tangent of the neighbours' horizon towards the sun, seen from the lower and the upper crown; open share of the sky there
vec4 neighbours(uvec4 hz) {
  float a = mod(uSunLocal.y, 8.0); int i = int(a), j = (i + 1) & 7; float f = a - float(i); uint u = hz[i >> 1] >> uint((i & 1) * 14), w = hz[j >> 1] >> uint((j & 1) * 14); vec2 e = (vec2(mix(float(u & 127u), float(w & 127u), f), mix(float((u >> 7) & 127u), float((w >> 7) & 127u), f)) / 127.0 * 120.0 - 30.0) * 0.0174532925;
  return vec4(tan(min(e, 1.5)), vec2(float((hz.x >> 28) | ((hz.y >> 28) << 4)), float((hz.z >> 28) | ((hz.w >> 28) << 4))) / 255.0);
}
void main() {
  uint id = uint(gl_VertexID); Tree t = treeAt(id); uvec4 hz = texelFetch(uTrees, placeOf(id) + ivec2(1, 0), 0); vec3 S = scaleOf(t), mid = t.foot + vec3(0.0, 0.6 * t.h, 0.0), v = normalize(uCamera - mid), up = vec3(0.0, 1.0, 0.0), side = normalize(vec3(v.x, 0.12, v.z)); vec4 nb = neighbours(hz);
  vec3 c = t.color; if (t.sp != 6) { c.r = clamp(c.r, c.g * 0.54, c.g * 0.95); c.b = clamp(c.b, c.g * 0.32, c.g * 0.60); c *= TINT[t.sp]; }                     // measured colours of trees half in the shade can turn blue or red; living leaves do not. TINT: the aerial pictures hold haze and blue sky light; measured against photographs taken in the valley (June 2018, July 2020), crowns are yellower
  vec3 dark = air(vec3(0.0), mid), sun = vec3(intoTree(uSunDir.xz, turnOf(t.seed)), uSunDir.y).xzy / S; float depth, s = snow(vec3(mid.x, t.foot.y, mid.z), up, 0.7, depth);
  a0 = uvec4(colour(seasonColor(c, uLook[t.sp].z, t.seed, t.sp, t.foot.y)), colour(${hasLight ? 'ltSunAt(mid.y)' : 'uSunColor'}), colour(among(skyLight(mid, up, 1.0), 0.35)), colour(among(skyLight(mid, side, 1.0), 0.6)));
  a1 = uvec4(colour(air(vec3(1.0), mid) - dark), colour(dark), bytes(vec4(sunAbove(t.foot + vec3(0.0, 0.4 * t.h, 0.0)), sunAbove(t.foot + vec3(0.0, 1.2 * t.h, 0.0)), s * smoothstep(0.05, 0.6, depth) * (0.62 + 0.3 * hash1(t.seed + 0.9)), dot(-v, uSunDir))), bytes(vec4(uBox[t.kind].w * 2.0, t.base, nb.zw)));
  a2 = uvec4(packHalf2x16(nb.xy), packHalf2x16(sun.xy), packHalf2x16(vec2(sun.z, float(t.kind))), packHalf2x16(S.xy));
  gl_PointSize = 1.0; gl_Position = vec4((float(id % ${ROW}u) + 0.5) / ${ROW}.0 * 2.0 - 1.0, (float(id / ${ROW}u) + 0.5) / ${rows}.0 * 2.0 - 1.0, 0.0, 1.0);
}`;
// some: which of the three textures are written. Three at once are 384 bits per pixel, more than older graphics chips of phones take; those get two passes
export const lightFragment = (some = [0, 1, 2]) => HEAD + `
flat in uvec4 a0, a1, a2; ${some.map((k, i) => `layout(location = ${i}) out uvec4 o${k};`).join(' ')} void main() { ${some.map(k => `o${k} = a${k};`).join(' ')} }`;

// ---- Light inside a crown, per point. p and n are in the space of the 1 m tree (foot at 0, height 1) ----
export const CROWN_GLSL = /* glsl */`
uniform vec4 uTune;               // brightness of leaves, share of the crown's own shade where sharp shadows exist, -, -
uniform vec4 uLook[8], uBark[32]; uniform highp usampler2D uLit0, uLit1, uLit2;
${VALUES} ${IGN}
vec3 colour(uint v) { return vec3(uvec3(v, v >> 9, v >> 18) & 511u) * exp2(float(v >> 27) - 24.0); }
vec4 bytes(uint v) { return vec4(uvec4(v, v >> 8, v >> 16, v >> 24) & 255u) / 255.0; }
void readTree(uint id, float height) {
  ivec2 at = ivec2(int(id % ${ROW}u), int(id / ${ROW}u)); uvec4 a = texelFetch(uLit0, at, 0), b = texelFetch(uLit1, at, 0), c = texelFetch(uLit2, at, 0); vec4 s = bytes(b.z), f = bytes(b.w); vec2 z = unpackHalf2x16(c.z), S = unpackHalf2x16(c.w); int kind = int(z.y + 0.5);
  fLeaf = colour(a.x); fSunE = colour(a.y); fSkyUp = colour(a.z); fSkySide = colour(a.w); fAirT = colour(b.x); fAirI = colour(b.y); vSun = mix(s.x, s.y, clamp(height, 0.0, 1.0)); fMore = vec4(s.w, s.z, 0.0, 0.0); fForm = vec4(S, f.y, f.x * 0.5); fNb = vec4(unpackHalf2x16(c.x), f.zw); fSunL = vec3(unpackHalf2x16(c.y), z.x); fBark = uBark[kind].rgb; fLook = uLook[kind >> 2]; fMoss = uBark[kind].w;
}
// Way of the sunlight through the crown (m). The crown is |q|^2 = A + B t + C t^2 around the trunk: a cone for conifers, an ellipsoid for the others
float crownWay(vec3 p, float cone) {
  float k = 1.0 - fForm.z, t = (p.y - fForm.z) / k; vec3 P = mix(vec3(0.0, 4.0, -4.0), vec3(1.10, -2.10, 1.0), cone), l = fSunL; vec2 q = p.xz / fForm.w, d = l.xz / fForm.w; float y = l.y / k;
  float a = max(dot(d, d) - P.z * y * y, 1e-5), b = dot(q, d) - (0.5 * P.y + P.z * t) * y, c = dot(q, q) - (P.x + P.y * t + P.z * t * t), D = b * b - a * c; if (D <= 0.0) return 0.0; D = sqrt(D);
  return max((D - b) / a - max(-(b + D) / a, 0.0), 0.0);
}
// Where the needles of a dead top or a broken branch are gone, no crown shades the wood any more, and wind and sun have bleached it. bare: 0..1
void bareWood(float bare) { fLook.y *= 1.0 - 0.9 * bare; fBark = mix(fBark, max(fBark, vec3(0.150, 0.135, 0.115)), 0.75 * bare); }
// The shadow map knows only full or no shade; a crown lets some light through many small gaps, broad leaves more than needles
// rel: brightness and warmth of the texture around its mean; leaf: 1 needle or leaf, 0 wood; open: sky seen from this point inside the crown; near: sharp shadow, < 0 where there is none
vec3 treeLight(vec2 rel, float leaf, float open, vec3 p, vec3 n, float near) {
  vec4 look = fLook; vec3 m = n / vec3(fForm.x, fForm.y, fForm.x); float len = length(m), ndl = dot(n, fSunL) / len, ny = m.y / len, t = clamp(p.y, 0.0, 1.0);
  float free = smoothstep(-0.30, 0.30, (uSunLocal.x - mix(fNb.x, fNb.y, clamp((t - 0.25) / 0.65, -0.2, 1.1))) / (0.6 + uSunLocal.x)), way = crownWay(p, look.x) * look.y;    // the tops of the neighbours are ragged: a wide edge
  if (near >= 0.0) way *= uTune.y; else vSun *= uTune.z * smoothstep(0.05, 0.75, open);                 // without a shadow map: gaps between the branches are dark, ridges are lit
  float sky = mix(fNb.z, fNb.w, smoothstep(0.15, 0.95, t)) * open, lit = mix(clamp(ndl, 0.0, 1.0), clamp((ndl + 0.25) / 1.25, 0.0, 1.0), leaf);
  vec3 c = mix(fBark, fLeaf * uTune.x * mix(vec3(0.80, 1.0, 1.25), vec3(1.20, 1.0, 0.75), rel.y), leaf) * rel.x; float w = 0.0; if (fMore.y > 0.0) { vec3 k = p * vec3(fForm.x, fForm.y, fForm.x); w = smoothstep(0.28, 0.58, fMore.z + ny * 0.85 + open * 0.42 - 0.74 + 0.42 * fMore.y + 0.16 * sin(k.x * 5.1 + 1.7 * k.y) * sin(k.z * 4.7 - 2.3 * k.y) + 0.22 * (rel.x - 1.0)) * min(1.0, fMore.y * 1.6); }        // snow lies in pads on what faces up, not on every needle
  c = mix(c, vec3(0.80, 0.83, 0.87), w); leaf *= 1.0 - w;
  vec3 E = fSunE * (near >= 0.0 ? mix(near * mix(1.0, 0.25 + 0.75 * smoothstep(0.04, 0.46, open), leaf), vSun * free, leaf * (look.z > 1.5 ? 0.38 : 0.10) * exp(-way)) : vSun * free), s = ny > 0.0 ? mix(fSkySide, fSkyUp, ny) : fSkySide * (1.0 + 0.55 * ny);
  // What the crown and its neighbours hide of the sky is not black: needles pass on a little of the light, and it turns green on the way. Their wax mirrors a little of the sky
  vec3 o = 0.006 * leaf * s * sky + c * (E * exp(-way) * lit + s * sky + dot(s, vec3(0.3, 0.6, 0.1)) * (1.0 - sky) * vec3(0.12, 0.17, 0.06));
  o += leaf * look.w * c * (look.z > 1.5 ? vec3(1.10, 1.22, 0.62) : vec3(0.95, 1.06, 0.55)) * E * (0.25 * clamp(0.35 - ndl, 0.0, 1.0) + 0.85 * fMore.x * fMore.x * fMore.x * fMore.x) * exp(-way * 0.45);       // needles let light through, most of it towards the viewer
  return o * 0.31830989 * fAirT + fAirI;
}
`;
// Sharp shadow of a point near the camera. Mountains and clouds are already in vSun, once per tree; foliage is so rough that one filtered look into the light module's map does (its own function takes nine)
// soft: trunks and branches are smooth, on them a single look would show the squares of the map
const NEAR_SUN = (LIGHT, soft = false) => LIGHT.includes('uLtNearR') ? /* glsl */`
float nearSun(vec3 w) {
  if (uLtNearC[0].w <= 0.0 && uLtNearC[1].w <= 0.0) return -1.0;          // no shadow map: the shade inside the crown is estimated instead
  vec3 p = uLtNearR * w; for (int i = 0; i < 4; i++) { vec4 c = uLtNearC[i]; vec2 q = (p.xy - c.xy) * c.w; if (c.w <= 0.0 || max(abs(q.x), abs(q.y)) > 0.47) continue; float texel = 2.0 / (c.w * float(textureSize(uLtNear, 0).x)); float z = (uLtNearZ[i].x - p.z - 3.0 * texel) * uLtNearZ[i].y + 0.5; return vSun * ${soft && LIGHT.includes('float ltNearTap(int i, vec3 q, vec2 at)') ? 'ltNearTap(i, vec3(q + 0.5, z), vec2(i & 1, i >> 1) * 0.5)' : 'shadowTap(uLtNear, vec3((q + 0.5) * 0.5 + vec2(i & 1, i >> 1) * 0.5, z))'}; }
  return vSun;
}` : 'float nearSun(vec3 w) { return sunVisible(w, uSunDir, 0.0); }';
// picture: a picture is flat between its branches, so the ridges measured when it was made stand in for the shade the needles of a mesh throw on each other (brightness then agrees with the mesh within a few per cent)
const LIT = picture => /* glsl */`
vec3 litNear(vec3 w, vec2 rel, float leaf, float open, vec3 p, vec3 n) {
  float d = distance(w, uCamera), near = d < ${NEAR_SUN_TO[1]}.0 ? nearSun(w)${picture ? ' * 1.15 * smoothstep(0.05, 0.80, open)' : ''} : -1.0;${picture ? '' : ' if (near < 0.0) open *= 0.72;'} vec3 o = treeLight(rel, leaf, open, p, n, near);
  if (near >= 0.0 && d > ${NEAR_SUN_TO[0]}.0) o = mix(o, treeLight(rel, leaf, open, p, n, -1.0), (d - ${NEAR_SUN_TO[0]}.0) / ${NEAR_SUN_TO[1] - NEAR_SUN_TO[0]}.0); return o;
}
`;

// Brightness and warmth of a texture colour relative to the mean of its texture: leaves take their colour from the data of the tree, wood from the species
export const TEXEL_GLSL = /* glsl */`
uniform vec4 uMean;               // brightness and warmth of the mean leaf, brightness of the mean wood
vec2 relative(vec3 c, float leaf) { float b = dot(c, vec3(0.3, 0.6, 0.1)) / mix(uMean.z, uMean.x, leaf); b = mix(b, b * b, 0.8 * leaf); return vec2(min(b, 2.4), clamp(0.5 + (c.r - c.b) / max(c.r + c.g + c.b, 1e-4) - uMean.y, 0.0, 1.0)); }
// Twigs are drawn on flat cards; light sees a round, rough crown. So the normal leans outwards from the trunk
vec3 crownNormal(vec3 n, vec3 p, float leaf) { return normalize(n + leaf * vec3(p.x, 0.0, p.z) * (0.75 / max(length(p.xz), 0.012))); }
// Normal from a picture, turned into the frame of the surface without stored tangents
vec3 cardNormal(vec3 n, vec3 p, vec2 uv, vec2 t) { vec2 m = t * 2.0 - 1.0; vec3 px = dFdx(p), py = dFdy(p); vec2 tx = dFdx(uv), ty = dFdy(uv); vec3 qy = cross(py, n), qx = cross(n, px), T = qy * tx.x + qx * ty.x, B = qy * tx.y + qx * ty.y; float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); return normalize(n * sqrt(max(0.05, 1.0 - dot(m, m))) + (T * m.x + B * m.y) * s); }
`;

// ---- Impostors ----
// Picture A: brightness, leaf share, warmth (all times coverage), coverage. Picture B: normal x, y and depth in the frame of the picture (0.5 = zero, weighted with coverage), open sky times coverage.
// 'mid': three pictures blended, sharp shadows near the camera; 'depth': only the outline of those, so that each pixel of 'mid' is lit once; 'far': small trees, one of the two nearest pictures per pixel; 'shadow': seen from the sun, for the depth map
const blended = mode => mode === 'mid' || mode === 'depth';
export const impostorVertex = (LIGHT, F, mode) => HEAD + MATRICES + /* glsl */`
${LIGHT} ${TREE_GLSL} ${WILD_GLSL}
const float AZ = ${F.az}.0, EL = ${F.el}.0, EL0 = ${F.el0.toFixed(5)}, DEL = ${F.dEl.toFixed(5)};
uniform sampler2D uTaper;         // per variant and elevation: how much narrower the outline is at the top (positive) or at the bottom (negative)
uniform vec3 uToSun; uniform float uCasters;          // smallest tree that casts a shadow into this square (m)
// direction of view in the space of the 1 m tree; tree, pictures, shares (packed); place on the plane through the middle of the tree
invariant gl_Position; flat out vec3 vD; flat out uvec3 vId; out vec4 vUv01; ${blended(mode) ? 'flat out vec3 vW; flat out vec4 vPar01; flat out vec2 vPar2; out vec2 vUv2;' : ''} out vec2 vQ; flat out vec3 vTurn; flat out vec4 vForm;        // the tree's turn and the depth of its box; see crownKeep
vec3 qP; vec3 qD; vec4 qB;
void frameUv(float az, float el, out vec2 u, out vec2 par) {
  float ae = EL0 + DEL * el, aa = az / AZ * 6.2831853, ce = cos(ae), se = sin(ae); vec3 r = vec3(sin(aa), 0.0, -cos(aa)), f = vec3(-ce * r.z, se, ce * r.x), up = vec3(se * r.z, ce, -se * r.x);
  float hf = qB.y * ce + qB.x * abs(se), g = max(dot(qD, f), 0.3); vec3 s = qP - qD * dot(qP, f) / g; u = vec2(dot(s, r) / qB.x, dot(s, up) / hf) * 0.5 + 0.5; par = -vec2(dot(qD, r) / qB.x, dot(qD, up) / hf) * 0.5 / g * qB.z;
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); uint id = uint(gl_VertexID) >> 2; Tree t = treeAt(id); vec2 c = vec2((gl_VertexID & 1) * 2 - 1, (gl_VertexID & 2) - 1), turn = turnOf(t.seed); vec3 S = scaleOf(t), mid = t.foot + vec3(0.0, 0.5 * t.h, 0.0);
${mode === 'shadow' ? `  if (t.h < uCasters) return; vec3 D = uToSun; float keep = 1.0;` : `  vec3 to = uCamera - mid; float dist = length(to), px = sizeOf(t) * uView.x / dist, keep = change(px, uView.y * sizeJitter(t.seed)).y; vec3 D = to / dist; if (keep <= 0.0) return;       // a mesh stands here`}
  vec3 d = D / S; d.xz = intoTree(d.xz, turn); d = normalize(d); vec4 bx = qB = uBox[t.kind];
  float el = (asin(clamp(d.y, -1.0, 1.0)) - EL0) / DEL, az = atan(d.z, d.x) / 6.2831853 * AZ; el = clamp(el, 0.0, EL - 1.001); az = mod(az + AZ, AZ); uint first = uint(uTie[t.kind].x);
  vec3 R = dot(d.xz, d.xz) < 1e-8 ? vec3(0.0, 0.0, -1.0) : normalize(vec3(d.z, 0.0, -d.x)), U = cross(d, R);
  float ce = sqrt(max(1.0 - d.y * d.y, 0.0)), hh = bx.y * ce + bx.x * abs(d.y), e0 = floor(el), t0 = texelFetch(uTaper, ivec2(int(e0), t.kind), 0).r, t1 = texelFetch(uTaper, ivec2(int(e0) + 1, t.kind), 0).r, tp = t0 * t1 <= 0.0 ? 0.0 : sign(t0) * min(abs(t0), abs(t1));
  vec2 q2 = vec2(c.x * bx.x * (tp * c.y > 0.0 ? 1.0 - abs(tp) : 1.0), c.y * hh); vec3 q = qP = R * q2.x + U * q2.y; qD = vD = d; vQ = q2; vTurn = vec3(turn, bx.z); vForm = uForm[t.kind];
${blended(mode) ? `  float fe = el - e0, a0 = floor(az), fa = az - a0, se = smoothstep(0.08, 0.92, fe), sa = smoothstep(0.08, 0.92, fa), a1 = mod(a0 + 1.0, AZ); bool right = sa > se; vW = right ? vec3(1.0 - sa, sa - se, se) : vec3(1.0 - se, se - sa, sa);      // the three pictures around the direction of view
  vW = max(vW - 0.15, 0.0); vW /= vW.x + vW.y + vW.z;             // a picture with little weight is left out: fewer texture reads, sharper twigs
  vec2 m = right ? vec2(a1, e0) : vec2(a0, e0 + 1.0); frameUv(a0, e0, vUv01.xy, vPar01.xy); frameUv(m.x, m.y, vUv01.zw, vPar01.zw); frameUv(a1, e0 + 1.0, vUv2, vPar2); vId = uvec3(id, first + uint(e0 * AZ + a0) | (first + uint(m.y * AZ + m.x)) << 16, first + uint((e0 + 1.0) * AZ + a1) | uint(keep * 255.0 + 0.5) << 16 | (uTie[t.kind].y > 0.5 ? 32768u : 0u) | (uLook[t.sp].z == 1.0 ? 16777216u : 0u));`
: `  float en = floor(el + 0.5), an = floor(az + 0.5), de = el - en, da = az - an, w = 0.0; vec2 o, no; if (abs(da) * cos(EL0 + DEL * en) > abs(de)) { o = vec2(sign(da), 0.0); w = abs(da); } else { o = vec2(0.0, sign(de)); w = abs(de); }
  w = smoothstep(0.25, 0.75, w); vec2 A = vec2(mod(an, AZ), en), B = vec2(mod(an + o.x + AZ, AZ), clamp(en + o.y, 0.0, EL - 1.0)); frameUv(A.x, A.y, vUv01.xy, no); frameUv(B.x, B.y, vUv01.zw, no); vId = uvec3(id, first + uint(A.y * AZ + A.x) | (first + uint(B.y * AZ + B.x)) << 16, uint(w * 255.0 + 0.5) | uint(keep * 255.0 + 0.5) << 16 | (uTie[t.kind].y > 0.5 ? 32768u : 0u) | (uLook[t.sp].z == 1.0 ? 16777216u : 0u));`}
  q.y += 0.5; vec3 W = q * S; W.xz = outOfTree(W.xz, turn) + turn * (leanOf(turn, uForm[t.kind].z) * t.h * max(q.y, 0.0)); vec3 world = t.foot + W;
  gl_Position = projectionMatrix * viewMatrix * vec4(${mode === 'shadow' ? 'world - uToSun * t.r' : 'curve(world)'}, 1.0);                       // shadow quads stand one crown radius behind the tree, so that they do not darken its sunny side
}`;

export const impostorFragment = (LIGHT, F, mode) => HEAD + /* glsl */`
${mode === 'shadow' || mode === 'depth' ? IGN : LIGHT + CROWN_GLSL.replace('uniform vec4 uTune;', 'uniform vec4 uSunLocal, uTune;') + (mode === 'mid' ? TREE_GLSL.replace(/uniform vec4 (uLook\[8\]|uSunLocal);.*\n/g, '') + NEAR_SUN(LIGHT) + LIT(true) : TREE_GLSL.replace(/uniform vec4 (uLook\[8\]|uSunLocal);.*\n/g, ''))} ${mode === 'shadow' ? '' : WILD_GLSL}
uniform sampler2DArray uPicA, uPicB;
flat in vec3 vD; flat in uvec3 vId; in vec4 vUv01; ${blended(mode) ? 'flat in vec3 vW; flat in vec4 vPar01; flat in vec2 vPar2; in vec2 vUv2;' : ''} in vec2 vQ; flat in vec3 vTurn; flat in vec4 vForm; out vec4 outColor;
const vec2 SIZE = vec2(${F.w}.0, ${F.h}.0);
// Coverage of a pixel. A little contrast: many half covered layers behind each other would flicker as the camera moves. Bare trees are thin everywhere and keep their coverage
// So do larches (airy): their crowns are veils, and a threshold would make blobs of them. But seen from far away a veil is solid: with the bare share of the pixel covered the tree was a pale ghost above its dark shadow.
// So it counts as three layers of twigs, and what lies inside gets the shade of a full crown (inside), as the mesh of the same tree has it. Where a pixel is all or nothing, the noise decides
bool airy() { return (vId.z & 16777216u) != 0u; }
float veil(float a) { a = 1.0 - min(a, 1.0); return max(1.0 - 1.07 * a * a * a, 0.0); }
float solid(float a) { return (vId.z & 32768u) != 0u ? min(1.0, a * (airy() ? 1.5 : 1.25)) : airy() ? veil(a) : clamp(a * 2.0 - 0.45, 0.0, 1.0); }
float held(float a) { return airy() && (vId.z & 32768u) == 0u ? veil(a) : a; }
// Noise in grains of one or two pixels that stay with the tree, not with the screen, so that a moving picture does not shimmer
float grain(vec2 dx, vec2 dy) { vec2 g = floor(vUv01.xy * SIZE / exp2(ceil(log2(max(1.0, max(length(dx * SIZE), length(dy * SIZE)))) + 1.0))); return fract(sin(dot(g, vec2(12.9898, 78.233)) + float(vId.x % 1000u)) * 43758.5453); }
float least(vec2 dx, vec2 dy) { return ${F.cut > 0.1 ? `airy() ? ((vId.z & 32768u) != 0u ? mix(0.36, 0.50, grain(dx, dy)) : mix(0.16, 0.86, grain(dx, dy))) : ${F.cut.toFixed(2)}` : F.cut.toFixed(2)}; }
#define LOOK(uv, par, layer, w) if (w > 0.01) { vec3 at = vec3(uv, layer); at.xy += par * (textureGrad(uPicB, at, dx, dy).z * 2.0 - 1.0); A += w * textureGrad(uPicA, at, dx, dy); B += w * textureGrad(uPicB, at, dx, dy); }
#define THREE_LOOKS LOOK(vUv01.xy, vPar01.xy, float(vId.y & 65535u), vW.x) LOOK(vUv01.zw, vPar01.zw, float(vId.y >> 16), vW.y) LOOK(vUv2, vPar2, float(vId.z & 32767u), vW.z)
void frame(out vec3 R, out vec3 U) { R = dot(vD.xz, vD.xz) < 1e-8 ? vec3(0.0, 0.0, -1.0) : normalize(vec3(vD.z, 0.0, -vD.x)); U = cross(vD, R); }
${mode === 'shadow' || mode === 'depth' ? '' : 'void inside(inout float open) { if (airy()) { open *= (vId.z & 32768u) != 0u ? 0.6 : 0.8; fLook.yw *= vec2(1.5, 0.5); } }\n'}${mode === 'shadow' ? '' : `// Gaps and dead tops: needles go, wood stays
// Of the wood only the trunk stays there: the pictures hold twigs as crumbs, and without their needles those would be single dark dots in the sky. x: share that stays, y: how bare the place is
vec2 wild(vec4 A, vec4 B) { float k = 1.0 / max(A.a, 0.004); vec3 R, U; frame(R, U); vec3 p = R * vQ.x + U * vQ.y + vD * (B.z * 2.0 - 1.0) * k * vTurn.z; p.y += 0.5; float w = crownKeep(p, vTurn.xy, vForm), n = smoothstep(0.32, 0.68, w), twig = (vId.z & 32768u) != 0u ? 0.0 : smoothstep(0.012, 0.040, abs(vQ.x) + 0.35 * length(p.xz)); return vec2(mix(mix(1.0, n, twig), n, clamp(A.g * k, 0.0, 1.0)), 1.0 - n); }`}
void main() {
${{ shadow: '  if (texture(uPicA, vec3(vUv01.xy, float(vId.y & 65535u))).a < (airy() ? 0.12 + 0.55 * ign(gl_FragCoord.xy) : 0.42)) discard; outColor = vec4(1.0);',
    depth: `
  vec2 dx = dFdx(vUv01.xy), dy = dFdy(vUv01.xy), fx = fwidth(vUv01.xy) * SIZE; vec4 A = vec4(0.0), B = vec4(0.0); THREE_LOOKS
  vec2 wd = wild(A, B); A *= wd.x;
  // Enlarged pictures get a crisp edge; reduced ones already hold the share of the pixel that is covered
  float a = A.a, far = smoothstep(0.6, 1.8, max(fx.x, fx.y)); a = airy() ? solid(a) : mix(clamp((a - 0.45) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0), solid(a), far); a = max(a, min(A.a * 1.5, 1.0) * smoothstep(0.3, 0.9, wd.y));      // a bare trunk against the sky is thin: a threshold would cut it into dashes
  // A picture that takes over from a mesh grows from the dense heart of the crown to its rim, while the mesh is still complete: no pattern of dots
  float keep = float((vId.z >> 16) & 255u) / 255.0; if (keep < 1.0) a *= clamp((A.a - 1.0 + keep) * 4.0, 0.0, 1.0); if (a < least(dx, dy)) discard; outColor = vec4(0.0, 0.0, 0.0, a);`,
    mid: `
  vec2 dx = dFdx(vUv01.xy), dy = dFdy(vUv01.xy); vec4 A = vec4(0.0), B = vec4(0.0); THREE_LOOKS
  Tree t = treeAt(vId.x); float k = 1.0 / max(A.a, 0.004); vec3 R, U, b = (B.xyz * 2.0 - 1.0) * k; frame(R, U); vec3 n = R * b.x + U * b.y + vD * sqrt(max(1.0 - dot(b.xy, b.xy), 0.04)), p = R * vQ.x + U * vQ.y + vD * b.z * uBox[t.kind].z; p.y += 0.5;
  readTree(vId.x, p.y); fMore.z = 0.10; { float bare = 1.0 - smoothstep(0.15, 0.85, crownKeep(p, vTurn.xy, vForm)); bareWood(bare); B.a = mix(B.a, max(B.a, 0.75 * A.a), bare); inside(B.a); } vec3 w = p * fForm.xyx; w.xz = outOfTree(w.xz, turnOf(t.seed)) + turnOf(t.seed) * (leanOf(turnOf(t.seed), uForm[t.kind].z) * t.h * max(p.y, 0.0)); outColor = vec4(litNear(w + t.foot, vec2(A.r * k * 2.5, A.b * k), A.g * k, B.a * k, p, n), 1.0);`,
    far: `
  vec2 dx = dFdx(vUv01.xy), dy = dFdy(vUv01.xy); bool other = grain(dx, dy) < float(vId.z & 255u) / 255.0; vec3 at = other ? vec3(vUv01.zw, float(vId.y >> 16)) : vec3(vUv01.xy, float(vId.y & 65535u)); vec4 A = textureGrad(uPicA, at, dx, dy); float cut = least(dx, dy); if (held(A.a) < cut || A.a < 1.0 - float((vId.z >> 16) & 255u) / 255.0) discard; vec4 B = textureGrad(uPicB, at, dx, dy); float whole = A.a; vec2 wd = wild(A, B); A *= wd.x; if (held(A.a) < cut) discard;
  float k = 1.0 / max(A.a, 0.004), j = 1.0 / whole; vec3 R, U, b = (B.xyz * 2.0 - 1.0) * j; frame(R, U); vec3 n = R * b.x + U * b.y + vD * sqrt(max(1.0 - dot(b.xy, b.xy), 0.04)), p = R * vQ.x + U * vQ.y; p.y += 0.5; readTree(vId.x, p.y); fMore.z = 0.10; bareWood(wd.y); B.a = mix(B.a, max(B.a, 0.75 * whole), wd.y); inside(B.a); p += vD * b.z * max(fForm.w * 1.3, 0.51);
  outColor = vec4(treeLight(vec2(A.r * k * 2.5, A.b * k), A.g * k, B.a * j, p, n, -1.0), solid(A.a));` }[mode]}
}`;

// ---- Meshes: positions in units of the tree's height ----
// pass: 'color' draws, 'depth' only fills the depth buffer with the leaves (so that each pixel is lit once), 'shadow' draws into the shadow map
export const meshVertex = (LIGHT, pass) => HEAD + MATRICES + /* glsl */`
${LIGHT} ${WILD_GLSL}
uniform vec4 uOwn, uView; uniform vec2 uShift; uniform float uFoot, uTime, uTwigs;             // place of the bare twigs in the texture; how far trunks reach into the ground (share of the height); time (s); how much twigs move in the wind (m)
// What belongs to the tree comes ready from the CPU: millions of corners share a few hundred trees
in vec4 tree0, tree1, tree2, tree3;      // tree3: a path below the crown (way from the foot to it, its height above the foot, how it climbs) or 0 | foot, height | crown scale times cosine and sine of its turn, trunk width relative to the crown, number | share of the detail that is gone, that is there, lean in the wind (m)
in vec3 position, normal; in vec2 uv; in vec4 color;
flat out uint vTree; flat out vec2 vKeep; out vec3 vWorld, vRel, vN, vP; out vec2 vUv; out vec4 vC; ${pass === 'color' ? '' : 'out float vWild;'} out vec2 vWay; invariant gl_Position;
void main() {
  vec2 turn = normalize(tree1.xy); ${pass === 'color' ? '' : 'vWild = crownKeep(position, turn, uOwn);'}
  float hy = max(position.y, 0.0), id = tree1.w; vec2 q = position.xz * mix(tree1.z, 1.0, smoothstep(0.02, 0.05, length(position.xz)));                 // trunks follow the height more than the width of the crown
  vec3 W = vec3(q.x * tree1.x - q.y * tree1.y, position.y * tree0.w, q.x * tree1.y + q.y * tree1.x); if (uFoot > 0.0) W.y -= (uFoot * tree0.w + 0.4) * smoothstep(0.018, 0.003, position.y); W.xz += tree2.zw * hy * hy + turn * (leanOf(turn, uOwn.z) * tree0.w * hy);      // the foot of the trunk reaches into the slope
  if (uTwigs > 0.0) { float ph = id * 0.61 + floor(position.y * 24.0) * 1.7; W += vec3(0.4, 1.0, 0.3) * uTwigs * color.b * color.b * (sin(uTime * 1.7 + ph) + 0.4 * sin(uTime * 4.3 + ph * 2.0 + W.x * 2.3 + W.z * 1.9)); }        // branches rock, twigs tremble
${pass === 'color' ? '  if (uFoot > 0.0) { vec3 o = normalize(vec3(normal.x * turn.x - normal.z * turn.y, normal.y, normal.x * turn.y + normal.z * turn.x) + 1e-6); W += o * 0.35 * length(tree0.xyz - uCamera + W) / uView.x; }          // no branch is thinner than most of a pixel, or it would break up into dashes against the sky\n' : ''}  vTree = uint(id); vKeep = tree2.xy; vP = position; vN = normal; vWorld = tree0.xyz + W; vRel = tree0.xyz - uCamera + W; vUv = uv + uShift; vC = color; ${pass === 'color' ? 'if (uFoot > 0.0) vC.b = crownKeep(position, turn, uOwn);          // how much of the crown stands around this piece of wood' : ''}
  vWay = vec2(9.0); { float l = length(tree3.xy); if (l > 0.0 && length(position.xz) > 0.022) { vec2 n = tree3.xy / l; vWay = vec2(abs(dot(W.xz, n) - l), W.y - tree3.z - dot(W.xz, vec2(-n.y, n.x)) * tree3.w); } }      // across the path below, above it (m); trunks stay
  gl_Position = projectionMatrix * viewMatrix * vec4(${pass === 'shadow' ? 'vWorld' : 'curve(vWorld)'}, 1.0);
}`;
// Share of the pixel that is covered. Enlarged pictures of twigs get a crisp edge; reduced ones already hold the share, which is used as it is, with noise because MSAA knows four steps only.
// One step finer than usual (-1): twigs stay twigs instead of melting into plates.
const COVER = IGN + /* glsl */`uniform vec4 uKnob;
float twigs(vec2 uv, float gain, float id) { vec2 x = dFdx(uv) * uCard.x, y = dFdy(uv) * uCard.y; float lod = max(0.0, 0.5 * log2(max(dot(x, x), dot(y, y))) - uKnob.x), a = texture(uTex, uv, -uKnob.x).a, edge = clamp((a - 0.42) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0), noise = ign(gl_FragCoord.xy + id * 61.7) - 0.5; return mix(edge, a <= 0.004 ? 0.0 : clamp(a * gain + noise * 0.35 * min(1.0, a * 4.0), 0.0, 1.0), smoothstep(uKnob.y, uKnob.z, lod)); }
`;
const CARD = 'uniform vec4 uCard;               // size of the texture (texels), gain of coverage in the distance, share of leaves on the tree\n';
export const meshDepth = shadow => HEAD + CARD + /* glsl */`
uniform sampler2D uTex; flat in vec2 vKeep; in vec2 vUv; in vec4 vC; in vec3 vRel; in float vWild;          // vRel: from the camera. Steps between pixels are taken from it: a place in the world is only exact to 0.1 mm, and near leaves had holes
 uniform float uNeedles; in vec2 vWay; out vec4 outColor; ${COVER} ${WAY_GLSL}
void main() {
  if (vWay.x < 1.2 && inWay(vWay, fract(floor(vC.g * 255.0 + 0.5) * 0.7548777 + vC.a * 0.37))) discard;          // cut back over the path
${shadow ? '' : '  if (uNeedles > 0.0 && length(vRel) < uNeedles) discard;          // here the needles stand (needles.js)\n'}  float keep = vC.a > 0.999 ? fract(floor(vC.g * 255.0 + 0.5) * 0.3819660 + 0.17) : vC.a;       // strips carry no share of their own: each branch gets one
  if (keep > uCard.w + 0.001 || vWild < 0.2 + 0.6 * fract(floor(vC.g * 255.0 + 0.5) * 0.3819660 + vC.a * 0.51)) discard;
${shadow ? '  if (texture(uTex, vUv, -0.5).a < 0.40) discard; outColor = vec4(1.0);' : `  float d = fract(floor(vC.g * 255.0 + 0.5) * 0.6180340 + vC.a * 0.77); if (d < vKeep.x || d >= vKeep.y) discard;          // a step of detail comes and goes twig by twig, not in a pattern of dots: the number belongs to the card
  float a = twigs(vUv, uCard.z, vC.a); { vec3 g = cross(dFdx(vRel), dFdy(vRel)); float by = 1.0 - smoothstep(2.0, 7.0, length(vRel)); a *= smoothstep(0.03 + 0.17 * by, 0.20 + 0.25 * by, abs(dot(g, normalize(vRel))) / max(length(g), 1e-12)); if (by > 0.5 && a < 0.5) discard; if (by > 0.5) a = 1.0; }          // a card seen from its edge would be a dark slab, and close by its leaves would be drawn out to slivers
  if (a < uKnob.w) discard; outColor = vec4(0.0, 0.0, 0.0, a);`}
}`;
const STROKE = `uniform float uNeedly;          // 1 = needles, 0 = leaves
float stroke(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); vec4 h = fract(sin(vec4(0.0, 12.9898, 78.233, 91.2228) + dot(mod(i, 289.0), vec2(12.9898, 78.233))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
`;
// Smooth noise in space, 0..1
const LUMP = `float dot3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float lump3(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(dot3(i), dot3(i + vec3(1, 0, 0)), f.x), mix(dot3(i + vec3(0, 1, 0)), dot3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(dot3(i + vec3(0, 0, 1)), dot3(i + vec3(1, 0, 1)), f.x), mix(dot3(i + vec3(0, 1, 1)), dot3(i + 1.0), f.x), f.y), f.z); }
`;
// Snow: seen from below a branch shows its dark side
export const meshFragment = (LIGHT, leaf, normals) => HEAD + /* glsl */`
uniform vec4 uSunLocal;
${leaf ? STROKE + CARD : LUMP}${LIGHT} ${CROWN_GLSL} ${NEAR_SUN(LIGHT, !leaf)} ${LIT(false)} ${TEXEL_GLSL}
uniform sampler2D uTex, uNor;
flat in uint vTree; flat in vec2 vKeep; in vec3 vWorld, vRel, vN, vP; in vec2 vUv; in vec4 vC; in vec2 vWay; out vec4 outColor;${leaf ? '' : WAY_GLSL}
void main() {
${leaf ? '' : '  if (vKeep.x >= 0.5 || vKeep.y <= 0.5 || vWay.x < 1.2 && inWay(vWay, 0.5)) discard;'}
  readTree(vTree, vP.y); ${leaf ? 'fBark = mix(fBark, vec3(dot(fBark, vec3(0.3, 0.6, 0.1))), 0.6); if (fMore.y > 0.0) { vec3 g = cross(dFdx(vRel), dFdy(vRel)); g *= sign(dot(g, -vRel)); fMore.y *= mix(0.12, 1.0, smoothstep(-0.30, 0.25, g.y / max(length(g), 1e-9))); }' : ''} vec4 c = texture(uTex, vUv${leaf ? ', -1.0' : ''}); vec3 n = normalize(vN); float leaf = ${leaf ? '1.0' : '0.0'}; ${normals ? `vec3 m = texture(uNor, vUv).xyz; n = cardNormal(n, vP, vUv, m.xy); ${leaf ? 'leaf = m.z;' : ''}` : ''} ${leaf ? 'n = crownNormal(n, vP, leaf);' : ''}
  vec2 rel = relative(c.rgb, leaf); float open = vC.r;${leaf ? `
  // Close by the pictures of twigs run together into flat plates: strokes along both sides of the twig bring the single needles back
  if (uNeedly > 0.5) { vec2 q = vUv * uCard.xy; float k = 1.0 - smoothstep(1.4, 3.2, max(length(dFdx(q)), length(dFdy(q)))); if (k > 0.0) { float a = q.x + q.y, b = q.y - q.x, m = max(stroke(vec2(a * 0.21, b * 0.045)), stroke(vec2(b * 0.21, a * 0.045) + 37.0)); rel.x *= mix(1.0, 0.24 + 1.16 * smoothstep(0.30, 0.86, m), 0.85 * k * leaf); }
    // The thick middle of a twig is dark in its picture, and from some metres away that was a soft black patch: half of this broad shade is taken out, the fine one stays
    rel.x *= pow(clamp(dot(textureLod(uTex, vUv, 5.0).rgb, vec3(0.3, 0.6, 0.1)) / uMean.x, 0.35, 2.2), -0.9 * leaf); }` + ' rel.x = 0.30 + 0.74 * rel.x;          /* light also comes through from the other side, the heart of a twig is not black */' : ` rel.x = 1.0; fMore.y *= smoothstep(0.15, 0.55, normalize(vN).y); { float up = vP.y * fForm.y, big = sin(vWorld.x * 3.1 + vWorld.y * 0.9) * sin(vWorld.z * 2.7 - vWorld.y * 1.3) * 0.5 + 0.5, fine = dot(c.rgb, vec3(0.3, 0.6, 0.1)) / uMean.z; fBark = mix(c.rgb, vec3(dot(c.rgb, vec3(0.3, 0.6, 0.1))), 0.42) * mix(0.78, 1.18, big) * mix(0.72, 1.0, smoothstep(0.0, 1.1, up));
    float moss = smoothstep(0.35, 0.75, (1.0 - smoothstep(0.0, 1.0 + 1.6 * big, up)) * (0.72 - 0.35 * vN.z) + 0.30 * (1.0 - min(fine, 1.6))) * fMoss; fBark = mix(fBark, vec3(0.050, 0.060, 0.024) * (0.6 + 0.6 * fine), 0.80 * moss); } { float bare = 1.0 - smoothstep(0.15, 0.85, vC.b); bareWood(bare); open = mix(vC.r, max(vC.r, 0.75), bare); }
  // At arm's length bark is rough and carries grey crusts of lichen; the picture of the bark is too coarse for that
  { float close = 1.0 - smoothstep(0.0010, 0.0045, length(fwidth(vRel))); if (close > 0.0) { vec3 q = vP * fForm.xyx; float a = lump3(q * 23.0), b = lump3(q * 88.0 + 7.0), d = lump3(q * vec3(310.0, 150.0, 310.0)), crust = smoothstep(0.52, 0.64, 0.66 * a + 0.34 * b) * smoothstep(0.25, 0.55, d);
    fBark *= mix(1.0, (0.62 + 0.76 * b) * (0.72 + 0.56 * d), close); fBark = mix(fBark, vec3(0.175, 0.185, 0.150) * (0.75 + 0.5 * d), 0.60 * crust * close);
    vec3 X = dFdx(q), Y = dFdy(q), m0 = normalize(n / fForm.xyx), r1 = cross(Y, m0), r2 = cross(m0, X); float hh = 0.0030 * b + 0.0011 * d + 0.0010 * crust, dd = dot(X, r1); n = normalize(normalize(abs(dd) * m0 - close * sign(dd) * (dFdx(hh) * r1 + dFdy(hh) * r2)) * fForm.xyx); } }`} rel.x *= mix(0.65, 1.35, vC.g); outColor = vec4(litNear(vWorld, rel, leaf, open, vP, n), 1.0);
}`;

// ---- Twigs needle by needle, close to the camera (needles.js) ----
// Each corner is lit by itself: a needle is hardly wider than a pixel, so there is nothing to work out between its corners
export const needleVertex = LIGHT => HEAD + MATRICES + `uniform vec4 uSunLocal;\n${LIGHT} ${CROWN_GLSL} ${NEAR_SUN(LIGHT)} ${LIT(false)}` + /* glsl */`
uniform vec4 uView, uTwig; uniform float uTime, uKnobWind;                 // uTwig: how far the twig reaches behind its cut end, its length, breadth, how much wider needles are drawn because some are left out
in vec4 aBase, aDir, aTone, i0, i1, i2, i3, i4, i5; out vec3 vColor;     // corner: 0 1 2 = needle, 3 4 = wood | cut end, tree; tip, open sky; the two sides, tone, swing; place in the 1 m tree, turn; sky side times size, turn
vec3 onTwig(vec3 q) { float t = (q.x + uTwig.x) / (uTwig.y + uTwig.x), y = q.y / (0.5 * uTwig.z); return mix(i0.xyz, i1.xyz, t) + (y > 0.0 ? i2.xyz : i3.xyz) * abs(y) + i5.xyz * q.z; }
void main() {
  int corner = int(aBase.w * 32767.0 / 8000.0 + 0.5); vec3 a = onTwig(aBase.xyz), b = onTwig(aBase.xyz + aDir.xyz * 0.045), axis = normalize(b - a), v = uCamera - a; float d = length(v); v /= d; vec3 side = cross(axis, v); side /= max(length(side), 1e-4);
  bool wood = corner > 2; float w = max(aTone.z * 0.006 * (wood ? 1.0 : uTwig.w), 0.30 * d / uView.x), ph = i0.w * 0.61 + floor(i4.y * 24.0) * 1.7; vec3 W = corner == 2 ? b : a + side * (corner == 0 || corner == 3 ? -w : w);
  vec2 turn = vec2(i4.w, i5.w); vec3 n = normalize(cross(side, axis) * 0.8 + axis * (corner == 2 ? 0.35 : 0.0)), l = vec3(intoTurn(n.xz, turn), n.y).xzy;
  readTree(uint(i0.w), i4.y); float leaf = wood ? 0.0 : 1.0; vec3 out3 = vec3(i4.x, 0.0, i4.z) / max(length(i4.xz), 0.012), m = normalize(normalize(l) + leaf * 0.75 * out3) * fForm.xyx;
  float shade = (0.24 + aTone.x * 1.99) * (wood ? 0.9 : corner == 2 ? 1.18 : 0.80); vColor = litNear(W, vec2(min(shade * mix(0.65, 1.35, i2.w), 2.4), clamp(0.5 + (aTone.y - 0.502) * 0.64, 0.0, 1.0)), leaf, i1.w, i4.xyz, m);
  W += vec3(0.4, 1.0, 0.3) * uKnobWind * i3.w * i3.w * (sin(uTime * 1.7 + ph) + 0.4 * sin(uTime * 4.3 + ph * 2.0 + (W.x - uCamera.x) * 2.3)); gl_Position = projectionMatrix * viewMatrix * vec4(curve(W), 1.0);
}`.replace('void main() {', 'vec2 intoTurn(vec2 v, vec2 t) { return vec2(v.x * t.x + v.y * t.y, -v.x * t.y + v.y * t.x); }\nvoid main() {');
export const needleFragment = HEAD + 'in vec3 vColor; out vec4 outColor; void main() { outColor = vec4(vColor, 1.0); }';

// ---- Baking the pictures from the finest mesh ----
export const bakeVertex = HEAD + /* glsl */`
in vec3 position, normal; in vec2 uv; in vec4 color; uniform vec3 uR, uU, uF; uniform vec4 uExt; out vec3 vQ, vN, vP; out vec2 vUv; out vec4 vC; uniform vec2 uShift;
void main() { vec3 q = position - vec3(0.0, 0.5, 0.0); vP = position; vQ = vec3(dot(q, uR) / uExt.x, dot(q, uU) / uExt.y, dot(q, uF) / uExt.z); vN = normal; vUv = uv + uShift; vC = color; gl_Position = vec4(vQ.xy, -vQ.z * 0.5, 1.0); }`;
export const bakeFragment = HEAD + CARD + /* glsl */`
${IGN} ${TEXEL_GLSL} uniform sampler2D uTex, uNor; uniform vec3 uR, uU, uF; uniform vec2 uPart; in vec3 vQ, vN, vP; in vec2 vUv; in vec4 vC; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
void main() {
  float leaf = uPart.x; vec4 c = texture(uTex, vUv); if (leaf > 0.5) { vec2 x = dFdx(vUv) * uCard.x, y = dFdy(vUv) * uCard.y; float lod = max(0.0, 0.5 * log2(max(dot(x, x), dot(y, y)))); if (c.a < mix(0.42, 0.06 + 0.88 * ign(gl_FragCoord.xy + vC.a * 61.7), smoothstep(0.6, 1.6, lod)) || vC.a > uCard.w + 0.001) discard; }
  vec3 n = normalize(vN); if (uPart.y > 0.5) { vec3 m = texture(uNor, vUv).xyz; n = cardNormal(n, vP, vUv, m.xy); if (leaf > 0.5) leaf = m.z; } n = crownNormal(n, vP, leaf);
  n = normalize(vec3(dot(n, uR), dot(n, uU), dot(n, uF))); if (n.z < 0.05) n = normalize(vec3(n.xy, 0.05)); vec2 r = relative(c.rgb, leaf); r.x *= mix(0.65, 1.35, vC.g); oA = vec4(r.x / 2.5, leaf, r.y, 1.0); oB = vec4(n.xy * 0.5 + 0.5, clamp(vQ.z, -1.0, 1.0) * 0.5 + 0.5, vC.r); }`;
// Ridges and gaps between the branches: at half resolution, how far a point stands out of the mean of two opposite neighbours, over three distances and four directions. 0.5 = flat, 0 = deep in a gap, 1 = on a ridge
export const ridgeFragment = /* glsl */`
precision highp float; uniform sampler2D uB; uniform ivec2 uFrame; uniform vec3 uScale; out vec4 o;      // uFrame: size of one picture; uScale: half width, height and depth it shows (1 m tree)
float at(ivec2 p, ivec2 lo, vec2 d, float z, float r) { ivec2 q = p + ivec2(floor(d + 0.5)); if (any(lessThan(q, lo)) || any(greaterThanEqual(q, lo + uFrame))) return z - r; vec4 b = texelFetch(uB, q, 0); return b.a <= 0.0 ? z - r : max((b.z * 2.0 - 1.0) * uScale.z, z - 2.0 * r); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2, lo = ivec2(p.x / uFrame.x * uFrame.x, 0); vec4 b = texelFetch(uB, p, 0); if (b.a <= 0.0) b = texelFetch(uB, p + 1, 0); if (b.a <= 0.0) { o = vec4(0.5); return; } float z = (b.z * 2.0 - 1.0) * uScale.z, s = 0.0, turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.7853982;
  for (int i = 0; i < 3; i++) { float r = i == 0 ? 0.008 : i == 1 ? 0.018 : 0.04; for (int k = 0; k < 4; k++) { float a = turn + float(k) * 0.7853982; vec2 d = vec2(cos(a), sin(a)) * r * 0.5 * vec2(uFrame) / uScale.xy; s += clamp((z - 0.5 * (at(p, lo, d, z, r) + at(p, lo, -d, z, r))) / r, -1.0, 1.0); } }
  o = vec4(clamp(0.5 + s / 12.0, 0.0, 1.0));
}`;
// Average of s x s texels; the sources are already multiplied by their coverage
export const reduceFragment = /* glsl */`
precision highp float; uniform sampler2D uA, uB, uC; uniform ivec3 uFrom; layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB;
void main() { ivec2 p = ivec2(gl_FragCoord.xy) * uFrom.z + uFrom.xy; vec4 a = vec4(0.0), b = vec4(0.0); for (int j = 0; j < uFrom.z; j++) for (int i = 0; i < uFrom.z; i++) { a += texelFetch(uA, p + ivec2(i, j), 0); vec4 q = texelFetch(uB, p + ivec2(i, j), 0); q.a = min(1.0, q.a * (0.15 + 1.35 * texelFetch(uC, (p + ivec2(i, j)) / 2, 0).r)); b += q; } float k = 1.0 / float(uFrom.z * uFrom.z); oA = a * k; oB = b * k; }`;
