// The surface of the ground. The survey picture gives the colour of every place down to 12 cm; what is finer comes from photo
// scans that only carry deviations from their own neighbourhood (ground2.bin), chosen by the class masks and by the colour itself.
// On cliffs the picture, taken from above, is smeared: there its local mean tints rock projected from the side.
import * as THREE from 'three'; import { PLAIN, INKED_GLSL } from '../gpu/phoneblocks.js';
import { bytes } from '../core/bytes.js'; import { SEASON_GLSL, seasonUniforms } from '../core/season.js'; import { SUN_GLSL } from '../light/glsl.js';

const WALLS = ['slab', 'ledges', 'plates', 'flakes', 'broken'];      // height and free sky apart, no brightness
export const LAYERS = ['gneiss', 'ledges', 'scree', 'rubble', 'pebbles', 'turf', 'forest', 'slab', 'sward', 'snow', 'plates', 'flakes', 'broken'];
// Low quality (DETAIL 0, all phones) has only the layers of assets/ground/small.bin (tools/pipeline/ground_small.py): walls, blocks, scree and turf. The rest of the ground is the picture alone
const FEW = ['gneiss', 'ledges', 'scree', 'slab', 'sward', 'plates', 'flakes', 'broken'], layersOf = few => few ? FEW : LAYERS;
// few: the small pack is loaded, so its numbers count, whatever quality has been chosen since
export const groundDefines = (detail, few) => ({ DETAIL: few ? 0 : detail, ...Object.fromEntries(LAYERS.map(n => [n.toUpperCase(), Math.max(layersOf(few).indexOf(n), 0) + '.0'])) });
// Metres per tile on the ground. All divide 256 m, so that coordinates can be taken modulo 256 m (float precision near the camera)
const T = n => 256 / n, SIZE = { gneiss: T(72), ledges: T(88), scree: T(68), rubble: T(110), pebbles: T(110), turf: T(160), forest: T(116), slab: T(60), meso: T(28), snow: T(64), cliff: T(17), wall: T(4), grit: T(196) };
// Bedding of the gneiss: mean of the measured dips on the GeoCover sheet Mesocco (25 stations 8 to 12 km north-west): 33 degrees towards 55 degrees
const DIP = 33 * Math.PI / 180, DIR = 55 * Math.PI / 180;
// The frame in which rock is textured: upright, turned so that most walls of the valley (they face WSW and ENE) lie in one of its sides. The bedding is a slant within
// each side (BED: rise of y per metre along x and z), not a tilt of the frame: seen from the valley the ledges then stay straight where the wall bulges
const YAW = -20 / 180 * Math.PI, strata = new THREE.Matrix3().set(Math.cos(YAW), 0, Math.sin(YAW), 0, 1, 0, -Math.sin(YAW), 0, Math.cos(YAW)), BED = (() => { const x = Math.sin(DIR), z = -Math.cos(DIR), t = Math.tan(DIP); return [t * (x * Math.cos(YAW) + z * Math.sin(YAW)), t * (-x * Math.sin(YAW) + z * Math.cos(YAW))]; })();
const f = x => { const s = String(+(+x).toPrecision(8)); return /[.e]/.test(s) ? s : s + '.0'; };

const VERTEX = /* glsl */`
precision highp sampler2DArray; precision highp usampler2DArray; uniform usampler2DArray uHeights;
in vec4 iPlace;   // corner x, z; metres per cell; number of the patch (0..15)
in vec4 iMap;     // height layer, of the parent; which quarter of the parent
in vec4 iMorph;   // at the four corners: 0 = this level, 1 = shape of the parent
in vec4 iRise;    // metres = (stored height + x) * y; the same for the parent
in vec4 iOwn, iUp;// picture: layer, scale, offset; the same for the picture of the parent
in vec4 iMore;    // share of the parent's picture while the own one fades in; level; metres per texel
out vec3 vWorld, vRel, vUv; out vec4 vRibs; flat out vec4 vOwn, vUp, vMore;
uniform vec3 uFine;   // x, z of the camera; radius (m) of the mesh with every height
float fold(vec2 g) { vec2 k = g / 256.0; return mix(mix(iMorph.x, iMorph.y, k.x), mix(iMorph.z, iMorph.w, k.x), k.y); }
// Vertex g of the node (cells) while the node turns into its parent by t: slides into the parent's vertex. Exact at both ends, so that edges fit bit by bit
vec3 slide(vec2 g, float t) {
  vec2 e = g - mod(g, 4.0); float a = (float(texelFetch(uHeights, ivec3(ivec2(g) + 1, int(iMap.x)), 0).r) + iRise.x) * iRise.y; if (t <= 0.0) return vec3(g.x, a, g.y);
  float b = (float(texelFetch(uHeights, ivec3(ivec2(iMap.zw * 128.0 + e * 0.5) + 1, int(iMap.y)), 0).r) + iRise.z) * iRise.w; return t >= 1.0 ? vec3(e.x, b, e.y) : mix(vec3(g.x, a, g.y), vec3(e.x, b, e.y), t);
}
void main() {
  // The mesh takes every second height. Near the camera a finer one (position.y = 1) takes all; its odd vertices slide into the even ones towards the rim
  vec2 g = position.xz + vec2(mod(iPlace.w, 4.0), floor(iPlace.w * 0.25)) * 64.0, o = g - mod(g, 2.0); float t = fold(o); vec3 s;
  if (position.y < 0.5) s = slide(g, t);
  else { float w = max(smoothstep(0.7, 0.98, distance(iPlace.xy + g * iPlace.z, uFine.xy) / uFine.z), smoothstep(0.0, 0.25, fold(g))); s = w >= 1.0 || o == g ? slide(o, t) : w <= 0.0 ? slide(g, 0.0) : mix(slide(g, 0.0), slide(o, t), w); }
  vec2 q = s.xz; float y = s.y;
  vWorld = vec3(iPlace.x + q.x * iPlace.z, y, iPlace.y + q.y * iPlace.z); vUv = vec3(q / 256.0, fold(q)); vOwn = iOwn; vUp = iUp; vMore = iMore; vRel = curve(vWorld) - uCamera; vRibs.xy = ribs(vWorld.xz); vRibs.zw = tilt;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vRel, 1.0);
}`;

// Pillars and gullies: how far (m) the contour line of a wall swings to and fro over 18 m (x), and how far it bends inwards, as in a gully (y). From the height map of the whole valley (light/maps.js):
// it knows no borders of tiles, and a value per vertex is enough. The factor makes up for coarser maps (medium, low), which show less of it.
const RIBS = /* glsl */`
vec4 heights4(vec2 a, vec2 b, vec2 c, vec2 d) { return vec4(ltGround(vec3(ltCoreUv(a), 0)), ltGround(vec3(ltCoreUv(b), 0)), ltGround(vec3(ltCoreUv(c), 0)), ltGround(vec3(ltCoreUv(d), 0))); }
vec2 tilt = vec2(0.0);      // the slope over 24 m, as x and z of the normal
vec2 ribs(vec2 p) {
  const vec2 o = vec2(12.0, -12.0); if (ltInCore(p)) {
    vec4 h = heights4(p + o.xx, p + o.xy, p + o.yx, p + o.yy); vec2 g = vec2(h.z + h.w - h.x - h.y, h.y + h.w - h.x - h.z) / 48.0; float l = length(g); tilt = g / sqrt(1.0 + l * l);
    if (l > 0.4) { vec2 t = vec2(-g.y, g.x) / l; h = heights4(p - t * 9.0, p - t * 3.0, p + t * 3.0, p + t * 9.0) * (0.87 + 0.13 * uLtSwitch.w) / l; float a = dot(h, vec4(0.25, -0.25, -0.25, 0.25)); return vec2(length(vec2(a, dot(h, vec4(-0.112, 0.335, -0.335, 0.112)))), a); }
  }
  return vec2(0.0);
}`;
const FRAGMENT = /* glsl */`
uniform sampler2DArray uColor, uRelief, uMasks, uWet, uDetailC, uDetailP;
vec4 colorLod(vec3 p, float l) { return inked(textureLod(uColor, p, l)); }
vec4 colorGrad(vec3 p, vec2 x, vec2 y) { return inked(textureGrad(uColor, p, x, y)); }
uniform sampler2D uDrape, uNoise;      // uDrape: the map while one is shown, else the ground map of the cover (16 textures are the limit)
uniform float uDrapeMix, uSurface, uPixel, uDebug; uniform vec3 uNear; uniform vec4 uStrataCam; const float BED_X = ${f(BED[0])}, BED_Z = ${f(BED[1])}; uniform float uEven[${LAYERS.length}], uDeep[${LAYERS.length}]; uniform mat3 uStrata; uniform vec4 uCvReach, uCvSpot; uniform vec2 uCvLine; float cvOff(vec2 q) { return length(q - uCvLine * clamp(dot(q, uCvLine) / max(dot(uCvLine, uCvLine), 1e-3), 0.0, 1.0)); } float cvRim(vec3 p, float d) { return uCvSpot.w > 0.0 ? max(d * uCvSpot.z, min(d, cvOff(p.xz - uCvSpot.xy) * uCvSpot.w)) : d; }      // uCvSpot: the binocular, as in cover/shaders.js; uCvReach: distances (m) over which the turf of the cover thins out and ends, 1 = it is drawn
in vec3 vWorld, vRel, vUv; in vec4 vRibs; flat in vec4 vOwn, vUp, vMore; out vec4 oColor;

float noise(vec2 p) { vec2 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t); return textureLod(uNoise, (i + t + 0.5) / 64.0, 0.0).r; }      // smooth random field, one value per unit
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

struct Fine { float y, h; vec2 slope; vec2 at, dx, dy; };        // brightness ratio, height (with occlusion in it), slope, place in the scan and its change per pixel
vec4 fine(float layer, vec2 p, vec2 dx, vec2 dy) { return textureGrad(uDetailP, vec3(p, layer), dx, dy); }
vec2 copyAt(float i) { return fract(sin(vec2(3.1, 7.7) * i) * 43.7); }
// A scan without visible repetition: copies at random offsets, exchanged where a slow noise says so (after Inigo Quilez). Mostly one lookup.
Fine scan(float layer, vec2 p, vec2 dx, vec2 dy, float k) {
  float i = floor(k), t = k - i; vec2 at = p + copyAt(t > 0.61 ? i + 1.0 : i); vec4 q = fine(layer, at, dx, dy);
  if (t >= 0.39 && t <= 0.61) { vec2 b = p + copyAt(i + 1.0); vec4 qb = fine(layer, b, dx, dy); float s = smoothstep(0.45, 0.55, t + (qb.b - q.b) * 0.06); q = mix(q, qb, s); if (s >= 0.5) at = b; }
  return Fine(q.a * q.a * 4.0, q.b, q.rg * 4.0 - 2.0, at, dx, dy);
}
// Turf and loose stones laid flat: hexagons of the scan (side to side L metres), each turned, mirrored and moved by chance, so that no tuft and no gap comes back at an even distance. scan() only moves its few copies: from afar and in
// the binocular the dark gaps of the turf stood in rows. The edges are frayed by the height, as there. Mostly one lookup.
// at: place in the scan, m: way in the world -> way in the scan. Measured from the middle of the piece, so it stays exact far from the origin
const float PIECE = 4.6, SOD = 1.3;      // side to side of a piece (m): tussocks (9 m scan), grass close by (1.6 m scan)
struct Bed { vec2 at; mat2 m; };
Bed bedOf(vec2 id, float L, float s) {
  vec4 q = fract(mod(id, 289.0).xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099)); q += dot(q, q.wzxy + 33.33); q = fract((q.xxyz + q.yzzw) * q.zywx); vec2 e = normalize(q.xy - vec2(0.503, 0.497)); float f = q.x + q.y > 1.0 ? q.z > 0.5 ? 1.0 : -1.0 : q.w > 0.5 ? 1.0 : -1.0; mat2 m = mat2(e.x, e.y, -e.y * f, e.x * f);
  return Bed(m * (vRel.xz + (uCamera.xz - vec2(id.x + 0.5 * id.y, 0.8660254 * id.y) * L)) * s + q.zw, m);
}
// Which piece lies at a place (xy) and which one is next (zw). rim: how far off their border is, 0 on it, about 1 in the middle
vec4 bedsAt(vec2 w, float L, out float rim) {
  w /= L; w.y *= 1.1547005; w.x -= 0.5 * w.y; vec2 i = floor(w), f = w - i; float up = step(1.0, f.x + f.y); vec3 k = up > 0.5 ? vec3(f.x + f.y - 1.0, 1.0 - f.x, 1.0 - f.y) : vec3(1.0 - f.x - f.y, f.y, f.x);      // three corners: (0,0) or (1,1), (0,1), (1,0)
  vec2 a = i + up, b = i + vec2(0.0, 1.0), c = i + vec2(1.0, 0.0); if (k.y > k.x) { k.xy = k.yx; vec2 o = a; a = b; b = o; } if (k.z > k.x) { k.xz = k.zx; vec2 o = a; a = c; c = o; } if (k.z > k.y) { k.yz = k.zy; b = c; } rim = k.x - k.y; return vec4(a, b);
}
// Tussocks stand in groups, with smoother grass between them. Without this the gaps are spread so evenly that a far slope looks dotted. Close by nothing changes (strong)
float gather = 1.0; float warp() { return noise(vWorld.xz * 0.53); } float grouped(float y) { return 1.0 + (y - 1.0) * gather; } void group(float strong, float w) { if (strong > 0.15) gather = mix(1.0, 0.36 + 0.92 * smoothstep(0.34, 0.72, noise(vWorld.xz * 0.043 + 11.0) * 0.6 + w * 0.4), smoothstep(0.15, 0.7, strong)); }
Fine strewn(float layer, Bed a, vec4 beds, float rim, float L, float s, vec2 walk, vec2 dx, vec2 dy) {      // walk, dx, dy: m in the world
  mat2 m = a.m * s; vec2 at = a.at + m * walk; vec4 q = fine(layer, at, m * dx, m * dy); q.rg = (q.rg * 4.0 - 2.0) * a.m;
  if (rim < 0.08) { Bed b = bedOf(beds.zw, L, s); mat2 n = b.m * s; vec2 ab = b.at + n * walk; vec4 p = fine(layer, ab, n * dx, n * dy); p.rg = (p.rg * 4.0 - 2.0) * b.m; float w = 0.5 * smoothstep(0.08, 0.0, rim), t = smoothstep(0.25, 0.75, w + (p.b - q.b) * smoothstep(0.0, 0.15, w)); q = mix(q, p, t); if (t > 0.5) { at = ab; m = n; } }
  return Fine(q.a * q.a * 4.0, q.b, q.rg, at, m * dx, m * dy);
}
// Rock from the side (or the two) it faces most. p: x, z, and the height along the bedding for the side towards x and towards z (m), n: normal in the same frame. g: change of the normal
Fine rock(float layer, vec4 p, vec4 dx, vec4 dy, vec3 n, float size, float k, out vec3 g) {
  vec3 w = n * vec3(1.0, 0.6, 1.0); w *= w; w *= w; w /= w.x + w.y + w.z; w = max(w - 0.75 * max(w.x, max(w.y, w.z)), 0.0); w /= w.x + w.y + w.z; Fine a = Fine(0.0, 0.0, vec2(0), vec2(0), vec2(0), vec2(0)); g = vec3(0); float s = 1.0 / size;
  if (w.x > 0.0) { Fine q = scan(layer, vec2(p.y, -p.z) * s, vec2(dx.y, -dx.z) * s, vec2(dy.y, -dy.z) * s, k); g += vec3(0, -q.slope.y, q.slope.x - BED_Z * q.slope.y) * w.x; a = Fine(q.y * w.x, q.h * w.x, q.slope, q.at, q.dx, q.dy); }
  if (w.y > 0.0) { Fine q = scan(layer, p.xy * s, dx.xy * s, dy.xy * s, k + 3.0); g += vec3(q.slope.x, 0, q.slope.y) * w.y; a.y += q.y * w.y; a.h += q.h * w.y; if (w.y > 0.5) { a.at = q.at; a.dx = q.dx; a.dy = q.dy; } }
  if (w.z > 0.0) { Fine q = scan(layer, vec2(p.x, -p.w) * s, vec2(dx.x, -dx.w) * s, vec2(dy.x, -dy.w) * s, k + 5.0); g += vec3(q.slope.x - BED_X * q.slope.y, -q.slope.y, 0) * w.z; a.y += q.y * w.z; a.h += q.h * w.z; if (w.z > 0.5) { a.at = q.at; a.dx = q.dx; a.dy = q.dy; } }
  return a;
}
// The same for one flat face of jointed rock: laid flat on it (on the nearest of some seventy fixed planes, so that a face keeps its place), with the grain along the bedding. One lookup, nothing stretched. g: change of the normal, in the world
vec3 planeOf(float e, float a) { e *= 0.3927; a = abs(e) > 1.5 ? 0.0 : a * 0.3927; return vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)); }
Fine laid(float layer, vec3 q, vec3 wx, vec3 wy, float size, float k, out vec3 g) {
  vec3 t = cross(vec3(0.22, 1.0, 0.13), q); t = normalize(t * (t.x * q.z - t.z * q.x < 0.0 ? -1.0 : 1.0)); vec3 up = cross(q, t); up *= up.y < 0.0 ? -1.0 : 1.0;
  float s = 1.0 / size; vec2 o = mod(vec2(dot(uCamera, t), -dot(uCamera, up)), size * 8.0); Fine f = scan(layer, (vec2(dot(vRel, t), -dot(vRel, up)) + o) * s, vec2(dot(wx, t), -dot(wx, up)) * s, vec2(dot(wy, t), -dot(wy, up)) * s, k); g = t * f.slope.x - up * f.slope.y; return f;
}
Fine facet(float layer, vec3 n, vec3 wx, vec3 wy, float size, float k, out vec3 g) {
  float e = asin(clamp(n.y, -1.0, 1.0)) * 2.5465, a = atan(n.z, n.x) * 2.5465, e0 = floor(e + 0.5), a0 = floor(a + 0.5), de = e - e0, da = abs(e0) > 3.5 ? 0.0 : a - a0, edge = max(abs(de), abs(da)); Fine f = laid(layer, planeOf(e0, a0), wx, wy, size, k, g);
  if (edge > 0.40) { vec3 g2; Fine b = laid(layer, abs(de) > abs(da) ? planeOf(e0 + sign(de), a0) : planeOf(e0, a0 + sign(da)), wx, wy, size, k, g2); float w = smoothstep(0.30, 0.70, 0.5 * smoothstep(0.40, 0.5, edge) + (b.h - f.h) * 0.28); f.y = mix(f.y, b.y, w); f.h = mix(f.h, b.h, w); g = mix(g, g2, w); }      // rounded rock crosses from one plane to the next: there both are laid over each other, else it shows as a line
  return f;
}
vec4 bedded(vec3 v) { vec3 q = uStrata * v; return vec4(q.x, q.z, q.y + BED_Z * q.z, q.y + BED_X * q.x); }
// ---- Walls ----
// A wall is seen from the nearest of eight upright sides, so that nothing is stretched by more than a twelfth. x of the layer runs along the wall, y down; the foliation is a slant in it.
// The relief is real depth: the look goes on into it until it meets rock (parallax), and the rock throws shade on itself
// DEEPEST: free sky left at the bottom of a crevice. Without real depth and its shade the darkness is all in here: lighter, or in full sun every joint is a black line
// JOIN, TURN: how wide two kinds of rock, and two sides, are laid over each other (each needs two more looks); NEAR: pixel sizes (m) between which the 15 m layer fades out; LUSH: pixel size up to which turf on rock has tufts
#if DETAIL > 0
const float DEEPEST = 0.20;
#else
const float DEEPEST = 0.36;
#endif
#if DETAIL > 0
const float JOIN = 0.08, TURN = 0.38, LUSH = 0.7; const vec2 NEAR = vec2(0.05, 0.22);
#else
const float JOIN = 0.04, TURN = 0.44, LUSH = 0.3; const vec2 NEAR = vec2(0.04, 0.15);
#endif
const vec3 FALL = vec3(${f(Math.tan(DIP) * Math.sin(DIR) * 0.62)}, 0.0, ${f(-Math.tan(DIP) * Math.cos(DIR) * 0.62)});      // fall of the foliation per metre, a little less than measured: the turf, the streaks and the ledges of the layers follow gravity
float faceOf(float i) { float k = mod(i, 3.0); return k < 0.5 ? SLAB : k < 1.5 ? PLATES : BROKEN; }      // calm faces, plates and broken rock take turns along a wall
// The copies of the layers take turns along a slow noise k. Gives the one that shows, the next one and how far off their border is. Every n-th, the busiest (the first of them: busy), makes way for its neighbours where thin goes to 1:
// ribs and gullies cut its many short ledges into narrow strips, and those look like ladders
vec3 turns(float k, float n, float busy, float thin) {
  float c = floor((k - busy) / n + 0.5) * n + busy, a = abs(k - c), s = k < c ? -1.0 : 1.0, w = 0.5 - 0.62 * thin, z; if (a >= 1.0) { c = floor(k); a = k - c; return a > 0.5 ? vec3(c + 1.0, c, a - 0.5) : vec3(c, c + 1.0, 0.5 - a); }
  z = (w < 0.0 ? a : abs(a - w)) * JOIN * 1.25 / clamp(max(a, abs(w)), 1e-4, JOIN * 1.25);      // three copies meet at a = w = 0: towards that point the overlap gets narrower, else the partner would change at a visible share
  return w < 0.0 ? vec3(c + s, c - s, z) : a < w ? vec3(c, c + s, z) : vec3(c + s, c, z);
}
struct Side { vec3 t; float slant; };
struct Rock { vec3 c; float turf; vec2 s; float h, ao; };
Side sideOf(float i) { float a = i * 0.7853982; vec3 t = vec3(sin(a), 0.0, -cos(a)); return Side(t, dot(t, FALL)); }
vec2 onSide(Side q, vec3 v) { float u = dot(v, q.t); return vec2(u, -v.y - q.slant * u); }      // a way in the world -> metres on the layer
vec2 placeOn(Side q, float size) { return (onSide(q, vRel) + mod(onSide(q, uCamera), size * 8.0)) / size; }
Rock rockAt(float layer, vec2 at, vec2 dx, vec2 dy) { vec4 p = textureGrad(uDetailP, vec3(at, layer), dx, dy), c = textureGrad(uDetailC, vec3(at, layer), dx, dy); return Rock(c.rgb * c.rgb * 4.0, c.a, p.rg * 4.0 - 2.0, p.b, p.a); }
Rock mixRock(Rock a, Rock b, float t) { return Rock(mix(a.c, b.c, t), mix(a.turf, b.turf, t), mix(a.s, b.s, t), mix(a.h, b.h, t), mix(a.ao, b.ao, t)); }
// A second rock laid over the first with weight w (0..0.5): the higher of the two wins. Its height is read first, its colour only where it shows. Gives its share, s: its slope
float joinRock(inout Rock a, float layer, vec2 at, vec2 dx, vec2 dy, float w, out vec2 s) {
  vec4 p = textureGrad(uDetailP, vec3(at, layer), dx, dy); s = p.rg * 4.0 - 2.0; float t = smoothstep(0.25, 0.75, w + (p.b - a.h) * smoothstep(0.0, 0.15, w)); if (t <= 0.02) return 0.0;
  vec4 c = textureGrad(uDetailC, vec3(at, layer), dx, dy); a = mixRock(a, Rock(c.rgb * c.rgb * 4.0, c.a, s, p.b, p.a), t); return t;
}
vec3 bend(Side q, vec2 s) { return vec3(q.t.x, 0.0, q.t.z) * (s.x - q.slant * s.y) - vec3(0.0, s.y, 0.0); }
// How deep (0..1) the look goes into the layer from a place; go: way on the layer for the whole depth
// Four places are read at a time: one after the other the chip would wait for each
vec4 tops(float layer, vec2 at, vec2 go, vec4 d, float lod) { return 1.0 - vec4(textureLod(uDetailP, vec3(at + go * d.x, layer), lod).b, textureLod(uDetailP, vec3(at + go * d.y, layer), lod).b, textureLod(uDetailP, vec3(at + go * d.z, layer), lod).b, textureLod(uDetailP, vec3(at + go * d.w, layer), lod).b); }
float deepAt(float layer, vec2 at, vec2 go, float lod, int n) {      // n: 4 or 8 steps
  float gap = 0.0, k = 1.0 / float(n);
  for (int i = 0; i < n; i += 4) { vec4 d = (vec4(1.0, 2.0, 3.0, 4.0) + float(i)) * k, r = tops(layer, at, go, d, lod) - d;
    if (min(min(r.x, r.y), min(r.z, r.w)) <= 0.0) { vec3 q = r.x <= 0.0 ? vec3(d.x, gap, r.x) : r.y <= 0.0 ? vec3(d.y, r.xy) : r.z <= 0.0 ? vec3(d.z, r.yz) : vec3(d.w, r.zw); return q.x + k * q.z / max(q.y - q.z, 1e-3); } gap = r.w; }
  return 1.0;
}
float shadeIn(float layer, vec2 at, vec2 go, float deep, float lod, float soft) {      // go: way towards the sun for the whole depth
  vec4 d = deep * vec4(0.12, 0.34, 0.56, 0.80), over = deep - d - tops(layer, at, go, d, lod); return 1.0 - smoothstep(0.0, soft, max(max(over.x, over.y), max(over.z, over.w)));
}
float hollow(float h) { return mix(0.30, 1.0, smoothstep(0.05, 0.62, h)); }      // free sky at the bottom of a crevice of the scan
// ---- Footpaths ----
// The second half of the cover's map of the ground (bare() in cover/grow.js): place across the path (m), half width (m), how trodden (0..1), stones all around (0..1). Beyond its reach the path is in the picture of the ground (places_stamp.py)
vec4 pathAt(vec2 p) { p /= 256.0; vec4 q = texture(uDrape, vec2(p.x, 0.5 + 0.5 * clamp(fract(p.y), 0.0005, 0.9995))); return vec4((q.r * 255.0 - 128.0) / 80.0, q.b * 2.55, q.g, q.a); }
// Beaten earth with stones set in it, roots where it leads under trees. c: colour of the picture there; wood: 0..1. Gives colour, slope, height (0..1) and the light that small hollows let in
vec3 trodden(vec3 c, vec4 way, float wood, float pix, vec3 wx, vec3 wy, out vec3 g, out float ao) {
  vec2 p = vWorld.xz; float a = noise(p * 0.9 + 31.0), b = noise(p * 3.7 + 5.0), d = noise(p * 13.0), e = noise(p * 41.0 + 3.0), f = noise(p * 117.0), fine = 1.0 - smoothstep(0.003, 0.012, pix), lum = luma(c); g = vec3(0); ao = 1.0;
  // Dry and pale in the open, dark humus under trees; darker in the middle where feet press it, dusty at the rim
  vec3 earth = mix(mix(vec3(0.170, 0.138, 0.096), vec3(0.232, 0.196, 0.142), b * 0.6 + a * 0.4), mix(vec3(0.062, 0.048, 0.034), vec3(0.112, 0.090, 0.066), b * 0.6 + a * 0.4), wood); earth *= (0.80 + 0.40 * d) * mix(1.0, 0.72 + 0.56 * mix(e, f, 0.45), fine);
  vec3 grit = mix(vec3(0.232, 0.220, 0.196), vec3(0.112, 0.103, 0.087), wood) * (0.85 + 0.3 * b), rgb = earth; { vec3 dust = mix(c, lum * vec3(1.07, 1.0, 0.88), 0.7); grit = mix(grit, dust * 1.50 + 0.050, 0.85 * way.w); earth = mix(earth, dust * 1.15 + 0.030, 0.85 * way.w); }          // across scree: rubbed clean, fine grit trodden into the gaps
#if DETAIL > 0
  { vec3 q = vRel + uNear; float s = ${f(1 / SIZE.rubble)} * (way.w > 0.6 ? 1.45 : 1.0); Fine k = scan(RUBBLE, q.xz * s, wx.xz * s, wy.xz * s, noise(p * 0.43) * 6.0);      // only what stands highest in the scan of gravel looks out of the earth
    float much = clamp(0.10 + 0.80 * way.w + 1.10 * (a - 0.45) + 0.50 * (b - 0.5) + 0.25 * (d - 0.5) - 0.38 * wood, 0.0, 1.0), out_ = smoothstep(0.86, 0.74, 1.0 - k.h + mix(0.56, 0.0, much)), y = clamp(pow(max(k.y * uEven[int(RUBBLE)], 0.0), 1.0 + 0.45 * way.w), 0.30, 1.8);
    rgb = mix(earth * mix(1.0, 0.75 + 0.35 * y, 0.6), mix(grit * y, earth, 0.30 * (0.4 + d)), out_); g = vec3(k.slope.x, 0.0, k.slope.y) * mix(0.22, 0.75, out_); ao = mix(1.0, hollow(k.h), mix(0.45, 0.85, way.w) * out_ + 0.25 * (1.0 - out_));
#if DETAIL > 1
    if (fine > 0.0) { const float o = 0.004; float h0 = e * 0.6 + f * 0.4, hx = noise((p + vec2(o, 0.0)) * 41.0 + 3.0) * 0.6 + noise((p + vec2(o, 0.0)) * 117.0) * 0.4, hz = noise((p + vec2(0.0, o)) * 41.0 + 3.0) * 0.6 + noise((p + vec2(0.0, o)) * 117.0) * 0.4; g += vec3(h0 - hx, 0.0, h0 - hz) * 1.3 * fine * (1.0 - out_); }
#endif
  }
#else
  rgb = mix(earth, grit, clamp(0.30 + 0.6 * way.w + 0.6 * (b - 0.5), 0.0, 1.0)); { float s = d * 0.45 + e * 0.55, on = smoothstep(0.57, 0.64, s) * (1.0 - smoothstep(0.006, 0.02, pix)) * (1.0 - way.w); rgb = mix(rgb * (1.0 - 0.35 * smoothstep(0.50, 0.57, s) * (1.0 - on) * (1.0 - way.w)), grit * (1.05 + 0.5 * f), 0.75 * on); }
  if (way.w > 0.05) { float s = ${f(1 / SIZE.scree)}; Fine k = scan(SCREE, (vRel + uNear).xz * s, wx.xz * s, wy.xz * s, noise(p * 0.43) * 6.0); rgb *= mix(1.0, clamp(k.y * uEven[int(SCREE)], 0.35, 1.7), way.w); g = vec3(k.slope.x, 0.0, k.slope.y) * 0.5 * way.w; ao = mix(1.0, hollow(k.h), 0.7 * way.w); }      // among stones: the scan of the scree instead of drawn pebbles
#endif
  // Roots: round strands that come up out of the earth, cross the way and dive again. Each square of 1.1 m may hold one with a side arm; worn smooth and pale on top, earth in their shade
  if (wood > 0.2 && pix < 0.03) {
    float top = 0.0, side = 9.0, grain = 0.5; vec2 lean = vec2(0.0), home = floor(p / 1.1); p += (vec2(e, noise(p * 41.0 + 60.0)) - 0.5) * 0.006;
    for (int k = 0; k < 9; k++) {
      vec2 c0 = home + vec2(float(k % 3 - 1), float(k / 3 - 1)); vec4 q = fract(sin(vec4(0.0, 12.9898, 78.233, 37.719) + dot(mod(c0, 256.0), vec2(127.1, 311.7))) * 43758.5453); if (noise(c0 * 0.35 + 23.0) + 0.45 * q.x < 0.80) continue;
      vec2 w = p - (c0 + 0.2 + 0.6 * q.yz) * 1.1, dir = vec2(cos(q.w * 6.2832), sin(q.w * 6.2832)); float u = dot(w, dir), v0 = dot(w, vec2(-dir.y, dir.x)), t = clamp(u / 2.1 + 0.5, 0.0, 1.0), ends = smoothstep(0.0, 0.14, t) * smoothstep(1.0, 0.72, t);
      float bent = 0.055 * sin(u * 5.1 + q.x * 20.0) + 0.018 * sin(u * 13.0 + q.y * 20.0) + (q.z - 0.5) * 0.28 * u * u, v = v0 - bent, thick = mix(0.044, 0.016, t) * (0.65 + 0.6 * q.x), fork = u - 0.55 * (q.y - 0.5);
      float down = 0.45 + 0.75 * (0.5 + 0.5 * sin(u * 3.7 + q.z * 17.0)) + 2.0 * (1.0 - ends), hh = sqrt(max(thick * thick - v * v, 0.0)) - thick * min(down, 1.4), dv = v / max(sqrt(max(thick * thick - v * v, 0.0)), 0.35 * thick); side = min(side, max(abs(v) - thick * 0.8, 0.0) + 0.04 * smoothstep(0.70, 1.0, down));
      if (hh > top) { top = hh; lean = vec2(-dir.y, dir.x) * dv; grain = noise(vec2(u * 9.0, v * 260.0 + q.x * 90.0)); }
      if (fork > 0.0) { float s2 = q.w > 0.5 ? 1.0 : -1.0, v2 = v - s2 * (0.62 * fork + 0.03 * sin(fork * 9.0)), r2 = thick * 0.62, h2 = sqrt(max(r2 * r2 - v2 * v2, 0.0)) - r2 * min(down * 0.9 + 1.6 * smoothstep(0.35, 0.8, fork), 1.4); if (h2 > top) { top = h2; lean = vec2(-dir.y, dir.x) * v2 / max(sqrt(max(r2 * r2 - v2 * v2, 0.0)), 0.35 * r2); grain = noise(vec2(u * 9.0, v2 * 260.0 + 31.0)); } }
    }
    float seen_ = smoothstep(0.2, 0.7, wood) * (1.0 - smoothstep(0.015, 0.03, pix)), on = smoothstep(0.0, 0.0025 + 0.5 * pix, top) * seen_, by = (1.0 - smoothstep(0.0, 0.035, side)) * (1.0 - on) * seen_; rgb *= 1.0 - 0.30 * by; ao *= 1.0 - 0.30 * by;
    vec3 skin_ = mix(vec3(0.098, 0.077, 0.057), vec3(0.182, 0.153, 0.120), smoothstep(0.002, 0.016, top)) * (0.72 + 0.56 * grain) * (0.86 + 0.28 * d); rgb = mix(rgb, skin_, on); g = mix(g, vec3(lean.x, 0.0, lean.y) * 0.75, on); ao = mix(ao, 0.6 + 0.4 * smoothstep(0.0, 0.012, top), on);
  }
  return rgb;
}

void main() {
  // ---- What the survey knows about this place ----
  vec3 A = vec3(vUv.xy * vOwn.y + vOwn.zw, vOwn.x), B = vec3(vUv.xy * vUp.y + vUp.zw, vUp.x); vec2 ux = dFdx(vUv.xy), uy = dFdy(vUv.xy), ax = ux * vOwn.y, ay = uy * vOwn.y, bx = ux * vUp.y, by = uy * vUp.y;
  vec3 wx = dFdx(vRel), wy = dFdy(vRel); float dist = length(vRel), pix = sqrt(length(wx) * length(wy)), texel = vMore.z, t = max(smoothstep(0.88, 1.0, vUv.z), vMore.x), across = texel * float(textureSize(uColor, 0).x);      // across: metres of the whole picture
  vec2 r = textureGrad(uRelief, A, ax, ay).rg; vec4 m = textureGrad(uMasks, A, ax, ay), wet = textureGrad(uWet, A, ax, ay); if (t > 0.0) { r = mix(r, textureGrad(uRelief, B, bx, by).rg, t); m = mix(m, textureGrad(uMasks, B, bx, by), t); wet = mix(wet, textureGrad(uWet, B, bx, by), t); }
  r = r * 2.0 - 256.0 / 255.0; vec3 N = normalize(vec3(r.x, sqrt(max(1.0 - dot(r, r), 0.0025)), r.y)), V = -vRel / max(dist, 1e-3); float skyVis = m.a, shade0 = 1.0; vec2 toSun = uSunDir.xz / max(length(uSunDir.xz), 1e-3);
  Fine tuft = Fine(1.0, 0.5, vec2(0), vec2(0), vec2(0), vec2(0)); vec3 tuftC = vec3(1);
  // The footpath close to the camera: bare tread with an uneven edge, and its worn margin
  vec4 way = vec4(0.0); float trod = 0.0, worn = 0.0, turf = cvRim(vWorld, dist); if (uCvReach.w > 0.5 && turf < uCvReach.z) { way = pathAt(vWorld.xz); if (way.z > 0.01) {
    vec2 p = vWorld.xz; float near = 1.0 - smoothstep(0.62, 0.96, turf / uCvReach.z), rag = (noise(p * 2.3 + 7.0) - 0.5) * 0.16 + (noise(p * 7.0 + 1.0) - 0.5) * 0.11 + (noise(p * 23.0) - 0.5) * 0.06, d = abs(way.x) - way.y + rag, hold = clamp((way.z - 0.16) / 0.84, 0.0, 1.0);
    trod = (1.0 - smoothstep(-0.03 - pix, 0.03 + pix, d)) * hold * near; worn = (1.0 - smoothstep(-0.05, 0.42, d)) * smoothstep(0.0, 0.16, way.z) * (0.4 + 0.6 * hold) * near; } }
#if DETAIL > 0
  // Tussocks (9 m scan). Seen flat they stand up: the look goes on through their relief until it meets one, and the survey is read there too. Without this a meadow at 15 to 150 m is a smooth carpet
  float tufted = (1.0 - smoothstep(0.22, 0.60, pix)) * (m.g > 0.5 ? smoothstep(0.62, 0.80, N.y) : 1.0) * (1.0 - trod), strong = smoothstep(0.004, 0.055, pix);      // strong: from afar a pixel holds many blades and their light and shade cancel out in the scan; in the open they do not, so the contrast grows
  if (m.g <= 0.5 && N.y < mix(0.60, 0.46, smoothstep(0.06, 0.20, pix))) tufted = 0.0;      // all wall: the turf there is laid on the rock further down
  bool tufts = false; float flatView = smoothstep(0.05, 0.32, dot(N, V));      // 0 = seen along the ground
  bool blocks = m.g > 0.5; float body = SWARD, brook = 0.0;
  if (blocks) { brook = textureLod(uWet, A, clamp(log2(7.0 / (across / 256.0)), 0.0, 7.0)).a + (noise(vWorld.xz * 0.9) - 0.5) * 0.05; body = brook > 0.045 ? PEBBLES : SCREE; }      // scree and block fields the same way, with stones of 1 to 2 m; along the water they are round
  if (tufted > 0.0 && (blocks || m.r + m.g < 0.92 && m.b < 0.92)) {
    const float s = ${f(1 / SIZE.meso)}; vec2 walk = vec2(0); float rim; float w_ = warp(); group(strong, w_); vec4 beds = bedsAt(vWorld.xz + (w_ - 0.5) * vec2(1.7, -1.3), PIECE, rim); Bed bed = bedOf(beds.xy, PIECE, s); float tall = (blocks ? mix(0.14, 0.26, strong) * smoothstep(0.05, 0.30, dot(N, V)) * smoothstep(0.50, 0.75, m.g) * smoothstep(0.007, 0.02, pix) : mix(0.18, 0.34, strong) * clamp(1.0 - m.r - m.g * 2.0 - 0.8 * smoothstep(0.62, 0.92, m.b), 0.0, 1.0)) * smoothstep(0.36, 0.16, pix) * smoothstep(0.004, 0.009, pix) * smoothstep(0.0, 0.12, rim);
#if DETAIL > 1
    if (tall > 0.01 && !blocks) { vec3 q = colorLod(A, max(log2(max(pix, 0.35) / texel), 0.0)).rgb; tall *= smoothstep(0.275, 0.215, q.b / (q.r + q.g + q.b + 1e-4)); }      // stones among the turf stay whole
    if (tall > 0.01) {
      vec2 at = bed.at; mat2 into = bed.m * s; float lod = log2(max(pix, 0.012) * ${f(1024 / SIZE.meso)}), up = max(dot(N, V), blocks ? 0.40 : 0.24), was = 0.0, gap = 0.0; vec2 go = -V.xz * tall * N.y / up, go_ = into * go;
      for (int i = 1; i <= 4; i++) { float d = float(i) / 4.0, h = (1.0 - textureLod(uDetailP, vec3(at + go_ * d, body), lod).b) * 1.25; if (d >= h) { float a = h - was, b = d - h; walk = go * (d - b / max(gap + b, 1e-3) / 4.0); break; } gap = h - d; was = h; if (i == 4) walk = go; }
      at += into * walk; float here = textureLod(uDetailP, vec3(at, body), lod).b, tan0 = uSunDir.y / max(length(uSunDir.xz), 1e-3), reach = min(tall * 0.7 / max(tan0, 0.2), 0.45);      // and they stand in each other's shade
      { float d = reach * 0.7; shade0 = min(shade0, 1.0 - smoothstep(0.0, 0.05, (textureLod(uDetailP, vec3(at + into * toSun * d, body), lod).b - here) * tall * 1.25 - d * tan0)); }
      shade0 = mix(1.0, shade0, blocks ? 0.6 : 0.5);
    }
#endif
    { float crisp = blocks ? 0.85 : 0.62; tuft = strewn(body, bed, beds, rim, PIECE, s, walk, wx.xz * crisp, wy.xz * crisp); }      // the turf of a slope seen flat would blur before the pixels do
    tufts = true; vec2 off = (walk + tuft.slope * 0.02 * tufted) / across; A.xy += off; B.xy += off * vUp.y / vOwn.y;
    if (pix < 0.25 && pix > 0.005) { tuftC = textureGrad(uDetailC, vec3(tuft.at, body), tuft.dx, tuft.dy).rgb; tuftC *= tuftC; tuftC = mix(vec3(1), tuftC / max(luma(tuftC), 0.01), smoothstep(0.25, 0.12, pix) * smoothstep(0.005, 0.009, pix)); }
  }
#endif
#if DETAIL == 0
  // Low quality: the same tussocks and stones, laid flat, one look for each point
  bool blocks = m.g > 0.5; float strong = smoothstep(0.004, 0.055, pix), body = blocks ? SCREE : SWARD, tufted = (1.0 - smoothstep(0.22, 0.45, pix)) * smoothstep(0.62, 0.74, N.y) * (1.0 - trod);
  if (blocks) { vec2 q = textureLod(uMasks, A, clamp(log2(10.0 / (across / 256.0)), 0.0, 7.0)).rg; tufted *= mix(1.0, min(smoothstep(0.50, 0.85, m.g), smoothstep(0.12, 0.45, q.g)), smoothstep(0.10, 0.40, q.r)); }      // a patch of scree in the middle of rock must not end like cut out; in a meadow it may
  if (tufted > 0.02 && (blocks || m.r + m.g < 0.92 && m.b < 0.92)) { const float s = ${f(1 / SIZE.meso)}; float rim; float w_ = warp(); group(strong, w_); vec4 beds = bedsAt(vWorld.xz + (w_ - 0.5) * vec2(1.7, -1.3), PIECE, rim); Bed bed = bedOf(beds.xy, PIECE, s); tuft = strewn(body, bed, beds, rim, PIECE, s, vec2(0), wx.xz * 0.7, wy.xz * 0.7); }
  else tufted = 0.0;
  bool tufts = tufted > 0.0;
#endif
  vec3 c = colorGrad(A, ax, ay).rgb; if (t > 0.0) c = mix(c, colorGrad(B, bx, by).rgb, t);

  // Forest floor needs a forest. Under a single tree grass grows up to the trunk, and where a wood ends the edge is ragged
  if (m.b > 0.55) { float wood_ = textureLod(uMasks, A, clamp(log2(14.0 / (across / 256.0)), 0.0, 7.0)).b; m.b = min(m.b, mix(0.45, 1.0, smoothstep(0.30, 0.62, wood_ + (noise(vWorld.xz * 0.37) + noise(vWorld.xz * 1.3) - 1.0) * 0.35))); }

  // ---- What the ground is made of: masks at 0.5 m, sharpened by the colour at 0.12 m (rock is grey, plants have little blue) ----
  float sum = c.r + c.g + c.b + 1e-4, lum = luma(c), grey = smoothstep(0.22, 0.28, c.b / sum) * (1.0 - smoothstep(0.37, 0.41, c.g / sum)) * smoothstep(0.02, 0.05, sum), steep = smoothstep(mix(0.80, 0.70, smoothstep(0.06, 0.20, pix)), mix(0.60, 0.46, smoothstep(0.06, 0.20, pix)), N.y);      // close by the picture on a slope of 45 degrees is already too coarse
  float bare = clamp(m.r + m.g, 0.0, 1.0), water = wet.a, stone = clamp(bare * mix(0.35, 1.25, grey) + grey * 0.75 * (1.0 - m.b), 0.0, 1.0), loose = m.g / max(m.r + m.g, 0.05), wooded = smoothstep(0.62, 0.92, m.b);      // shrubs (up to 0.7) stand on turf
#if defined(HUT_GROUND) && DETAIL == 0
  tufted *= 1.0 - hutOwn * (blocks ? 1.0 : smoothstep(0.92, 1.08, c.r / max(c.g, 1e-3))); blocks = blocks && hutOwn < 0.5;      // the hut brings its own ground: no turf and no blocks of the survey on a bare terrace
#endif
  // Turf seen along the ground: every pale tuft and little stone of the picture would be drawn out into a level dash, like fish scales. Standing grass hides them from the side, so there the picture gives only
  // the colour of the wider place and the tussocks give the structure. Stones stay whole
  float level = 0.95 * (1.0 - smoothstep(0.2, 0.5, dot(N, V))) * smoothstep(25.0, 70.0, dist) * (1.0 - wooded) * (1.0 - smoothstep(0.35, 0.8, stone)) * (1.0 - steep);
  if (level > 0.01) { float l = max(log2(min(0.003 * dist / max(dot(N, V), 0.05), 4.0) / texel), 0.0); vec3 q = colorLod(A, l).rgb; if (t > 0.0) q = mix(q, colorLod(B, max(l - log2(vOwn.y / vUp.y), 0.0)).rgb, t); c = mix(c, q, level); lum = luma(c); sum = c.r + c.g + c.b + 1e-4; }
  c.r += stone * max(0.49 * (c.g + c.b) - c.r, 0.0);      // where the picture lay in shade its light was taken out, but stone has kept a cast of blue-green
  vec3 rgb = c, n = N, add = vec3(0); float ao = 1.0, h = 0.5, rise = 0.08, rough = 1.0, low = 1.0;      // low: shade of single stones and tufts from the sun

  // ---- Season of the turf, before anything finer is laid over it ----
  float herb = (1.0 - stone) * (1.0 - 0.5 * wooded); vec3 state = turfState(vWorld.y), turn = wet.rgb * (255.0 / 128.0);
  float blot = 0.5;
  blot = noise(vWorld.xz * 0.19) * 0.5 + noise(vWorld.xz * 0.83 + 9.0) * 0.5; float pickT = clamp(blot * 1.3 - 0.15 + (tuftC.r - tuftC.g) * 0.8 + (tuft.h - 0.55) * 0.5, 0.0, 1.0);
  if (state.x > 0.99) rgb = mix(c, turfLush(c, state, pickT), herb);      // high summer: green everywhere
  else {
    float rust = clamp(smoothstep(0.58, 0.86, noise(vWorld.xz * 0.055 + 3.0) * 0.6 + blot * 0.4) + smoothstep(0.15, 0.6, m.b) * 0.45, 0.0, 1.0);
    rgb = mix(c * mix(vec3(1.0), turn, uSeason.x * (1.0 - stone)), turfColor(c, turn, vWorld.y, state, pickT, rust), herb);
  }
  rgb = mix(rgb, turfCalm(rgb, state.x), herb);
  rgb *= mix(1.0, 0.74, stone * smoothstep(0.10, 0.25, lum));      // the survey sees stones from above, where they are palest
  // From some way off ground and rock hold a thousand small shadows that no pixel shows. Without them sunlit slopes were pale and even (photograph of the gable of Alp de Setag); in the shade nothing is missing.
  // Hollows are darker than their surroundings; in turf no tuft gets brighter, or it would be speckled
  float tone = 1.0, afar = smoothstep(0.03, 0.15, pix); if (afar > 0.0) { float around = luma(colorLod(A, max(log2(max(pix * 8.0, 5.0) / texel), 0.0)).rgb); tone = mix(1.0, pow(clamp(lum / max(around, 1e-3), 0.35, mix(1.12, 1.6, smoothstep(0.3, 0.7, m.g))), 0.7) * mix(0.76, 0.47, stone), afar * (1.0 - 0.6 * wooded)); }
  vec3 plain = rgb;

  // ---- Cliffs: the picture is stretched there. Rock from the side, bedded like the gneiss of the region ----
  // No scree lies on a wall, whatever the mask says at its foot; but a steep side of a block in a block field is no wall: the slope over 8 m decides
  float wall = 0.0; if (N.y < 0.72 && m.g > 0.2) { vec2 q = textureLod(uRelief, A, max(log2(max(pix, 8.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; wall = smoothstep(0.70, 0.58, sqrt(max(1.0 - dot(q, q), 0.0))); }
  float cliff = steep * smoothstep(0.15, 0.55, max(stone, steep * 0.75)) * (1.0 - 0.9 * loose * smoothstep(0.25, 0.6, m.g) * (1.0 - wall) * smoothstep(0.66, 0.84, N.y)), ledge = 0.0;
  // Bare rock that is no wall keeps the picture; close by it gets the relief of the 15 m layer
  float bedrock = smoothstep(0.45, 0.75, stone * (1.0 - loose)) * (1.0 - smoothstep(0.025, 0.07, pix)) * (1.0 - cliff), sort = noise(vWorld.xz * 0.11 + vWorld.y * 0.13) * 6.0; vec3 skin = N; vec2 r3 = N.xz;      // skin: the face without the finest folds, on which the scans are laid
  if (max(cliff, bedrock) > 0.01) { r3 = textureLod(uRelief, A, max(log2(max(pix, 2.6) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; if (pix < 1.5) skin = normalize(vec3(r3.x, sqrt(max(1.0 - dot(r3, r3), 0.0025)), r3.y)); }
  if (cliff > 0.01) {
    // Colour of the surroundings, about 2 m (more where it is upright, a cell of the picture is drawn out there): how much of it is green says how much turf the wall carries, the rest is gneiss
    float lod = max(log2(max(pix, 2.0 + 14.0 * smoothstep(0.50, 0.20, N.y)) / texel), 0.0); vec3 mean = colorLod(A, lod).rgb; if (t > 0.0) mean = mix(mean, colorLod(B, max(lod - log2(vOwn.y / vUp.y), 0.0)).rgb, t); float ms = mean.r + mean.g + mean.b + 1e-4, ml = luma(mean);
    float leafy = smoothstep(0.335, 0.425, mean.g / ms) * smoothstep(0.34, 0.24, mean.b / ms + 0.02), share = leafy * mix(0.22, 0.95, smoothstep(0.30, 0.64, N.y)) * smoothstep(2750.0, 2450.0, vWorld.y);
    // Up to some 60 degrees the picture still shows the real joints, streaks and ledges of this very place, drawn out twofold at most: from some way off they lead
    float real_ = smoothstep(0.40, 0.64, N.y) * mix(0.25, 0.9, smoothstep(0.05, 0.30, pix)); share = mix(share, smoothstep(0.335, 0.425, c.g / sum) * smoothstep(0.34, 0.24, c.b / sum + 0.02) * smoothstep(2750.0, 2450.0, vWorld.y), real_ * 0.8);
    float broad = noise(vWorld.xz * 0.013 + vWorld.y * 0.015); vec3 gneiss = mix(vec3(1.03, 1.0, 0.94), mean / ms * 3.0, 0.30 * (1.0 - leafy)) * mix(ml * (1.0 + 0.9 * leafy), 0.150, 0.55) * mix(1.0, clamp(lum / max(ml, 1e-3), 0.45, 1.7), real_ * (1.0 - 0.5 * leafy));

    // A boulder is steep too, but no wall: the slope over 9 m decides, or a drop that no boulder has whether the 64 m face belongs here
#if DETAIL > 0
    vec2 r9 = textureLod(uRelief, A, max(log2(max(pix, 9.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; float mass = max(smoothstep(0.84, 0.70, sqrt(max(1.0 - dot(r9, r9), 0.0))), smoothstep(0.62, 0.42, sqrt(max(1.0 - dot(r3, r3), 0.0))));
    if (mass < 1.0) { vec2 r40 = textureLod(uRelief, A, max(log2(40.0 / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; mass = max(mass, smoothstep(0.88, 0.78, sqrt(max(1.0 - dot(r40, r40), 0.0)))); }      // a gully in a wall: its two sides cancel out over 9 m, but blocks lie on gentler ground
    // Which side it faces: from the slope over 6 m (on a boulder less), so that the change from one side to the next lies on the big edges
    vec2 r4 = textureLod(uRelief, A, max(log2(max(pix, mix(0.7, 6.0, mass)) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; 
#else
    // (one look less: the slope over 6 m says both, only a boulder looks a second time)
    // At the rim of a tile both neighbours take the slope from the vertices, else each reads another one there and a wall is cut along a plumb line (outside the core of the valley there is none)
    vec2 rim_ = min(A.xy, 1.0 - A.xy) * across; float rim = dot(vRibs.zw, vRibs.zw) > 1e-4 ? min(rim_.x, rim_.y) : 1e4;
    vec2 r4 = mix(vRibs.zw, textureLod(uRelief, A, max(log2(max(pix, 6.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0, smoothstep(1.0, 10.0 + 2.0 * pix, rim)); float mass = max(smoothstep(0.84, 0.70, sqrt(max(1.0 - dot(r4, r4), 0.0))), smoothstep(0.62, 0.42, sqrt(max(1.0 - dot(r3, r3), 0.0))));
    if (mass < 0.98) { vec2 r40 = mix(vRibs.zw, textureLod(uRelief, A, max(log2(40.0 / texel), 0.0)).rg * 2.0 - 256.0 / 255.0, smoothstep(1.0, 30.0, rim)); mass = max(mass, smoothstep(0.88, 0.78, sqrt(max(1.0 - dot(r40, r40), 0.0)))); if (mass < 0.6) r4 = mix(textureLod(uRelief, A, max(log2(max(pix, 1.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0, r4, smoothstep(0.3, 0.6, mass)); }
#endif
    { float a_ = length(r3), b_ = length(r4); if (a_ > 0.55) r4 = mix(r4, r3, smoothstep(0.80, 0.45, dot(r3, r4) / max(a_ * b_, 1e-3))); } float az = atan(r4.y, r4.x) * 1.2732395, i0 = floor(az + 0.5), off = az - i0, turn2 = smoothstep(TURN, 0.5, abs(off)) * 0.5; Side q0 = sideOf(i0);
    vec3 g = vec3(0), y = vec3(1); float k = 1.0, over = 0.5, ht = 0.5, sunIn = 1.0; vec2 walk = vec2(0);
    // The relief goes in the way the layer is laid on: level, straight into the side. The face it starts from is the one over some metres: with every small bump in it the beds would bend like cloth. On a boulder the grain follows its own sides as well, else it is drawn out there
    vec3 nv = normalize(vec3(r4.x, sqrt(max(1.0 - dot(r4, r4), 0.0025)), r4.y)); skin = normalize(mix(skin, nv, cliff * (1.0 - mass))); float vn = max(dot(V, nv), 0.22), ln = dot(uSunDir, nv), hn = clamp(dot(nv, vec3(-q0.t.z, 0.0, q0.t.x)), 0.15, 1.0), back = 0.0; vec2 inV = -onSide(q0, V) * hn / vn, toL = onSide(q0, uSunDir) * hn / max(ln, 0.12);      // back: way along the look (m) until it meets rock
    float fray = vRibs.x > 0.2 ? 1.0 + (noise(vWorld.xz * 0.23 + vWorld.y * vec2(0.248, -0.322) + 3.0) * 0.55 + noise(vWorld.xz * 0.83 + vWorld.y * vec2(0.755, -0.971)) * 0.45 - 0.5) * 1.7 : 1.0;      // vRibs knows no height: without this its borders are plumb lines. As a factor, so that a place without ribs stays as it is
    if (mass > 0.02) { // The face of 64 m
      const float s = ${f(1 / SIZE.wall)}; vec3 turn = turns(broad * 6.0, 3.0, 1.0, smoothstep(0.8, 1.5, vRibs.y * fray)); float L0 = faceOf(turn.x), L1 = faceOf(turn.y); vec2 at = placeOn(q0, ${f(SIZE.wall)}) + copyAt(turn.x), dx = onSide(q0, wx) * s, dy = onSide(q0, wy) * s;
#if DETAIL > 1
      float deep = 0.65 * uDeep[int(L0)] * smoothstep(0.60, 0.25, pix) * cliff * mass;      // the survey has the big steps already
      if (deep > 0.02) { vec2 go = inV * deep; float far_ = length(go), part = min(1.0, 5.0 / max(far_, 1e-3)); go *= part; float lod_ = log2(max(pix, max(0.02, 0.0625 * far_ * part)) * ${f(1024 / SIZE.wall)}), d = deepAt(L0, at, go * s, lod_, 8); walk = go * d; back = deep * part * d * hn / vn; at += walk * s;      // not finer than half a step: else single steps show as slices
        if (d > 0.03 && ln > 0.02 && uSunDir.y > 0.0) { vec2 way = toL * deep; way *= min(1.0, 7.0 / max(length(way), 1e-3)); sunIn = shadeIn(L0, at, way * s, d, max(lod_, log2(0.08 * length(way) * d * ${f(1024 / SIZE.wall)} + 0.01)), 0.08 + 0.10 * smoothstep(0.05, 0.4, pix)); } }
#endif
      Rock R = rockAt(L0, at, dx, dy); vec2 s2; if (turn.z < JOIN) joinRock(R, L1, placeOn(q0, ${f(SIZE.wall)}) + walk * s + copyAt(turn.y), dx, dy, 0.5 * smoothstep(JOIN * 1.25, 0.0, turn.z), s2);
      g = bend(q0, R.s); if (turn2 > 0.04) { Side q1 = sideOf(i0 + sign(off)); float w = joinRock(R, L0, placeOn(q1, ${f(SIZE.wall)}) - onSide(q1, V) * back * s + copyAt(turn.x), onSide(q1, wx) * s, onSide(q1, wy) * s, turn2, s2); g = mix(g, bend(q1, s2), w); }
      g *= 0.85 * mass; y = mix(vec3(1), mix(vec3(luma(R.c)), R.c, 0.65), 0.95 * mass); k = mix(1.0, R.ao, mass); over = mix(0.5, R.turf, mass); ht = mix(0.5, R.h, mass);
#if DETAIL == 0
      { float seen = smoothstep(0.004, 0.030, pix); k = mix(1.0, k, 0.15 + 0.85 * seen); y = mix(vec3(1), y, 0.15 + 0.85 * seen); g *= 0.25 + 0.75 * seen; }      // the small picture ends at 12 cm: from close by its crevices would be broad smears of ink
#endif
    }
    float near = 1.0 - smoothstep(NEAR.x, NEAR.y, pix);
    if (near > 0.02) { // and the same rock from close by, 15 m. in_: it moves on with the depth, else the side of a step would be one row of the layer drawn out into threads
      const float s = ${f(1 / SIZE.cliff)}; vec3 turn = turns(noise(vWorld.xz * 0.047 + vWorld.y * 0.051 + 7.0) * 6.0, 2.0, 1.0, smoothstep(0.7, 1.2, vRibs.x * max(fray, 0.8))); float L0 = mod(turn.x, 2.0) < 0.5 ? LEDGES : FLAKES, L1 = mod(turn.y, 2.0) < 0.5 ? LEDGES : FLAKES; vec2 in_ = back * vec2(0.22, 0.30) * s, at = placeOn(q0, ${f(SIZE.cliff)}) + walk * s + in_ + copyAt(turn.x), dx = onSide(q0, wx) * s, dy = onSide(q0, wy) * s;
#if DETAIL > 1
      float deep = uDeep[int(L0)] * smoothstep(0.050, 0.020, pix) * cliff * mix(0.10, 1.0, mass);
      if (deep > 0.01) { vec2 go = inV * deep; float far_ = length(go), part = min(1.0, 1.2 / max(far_, 1e-3)); go *= part; float lod_ = log2(max(pix, max(0.004, 0.07 * far_ * part)) * ${f(1024 / SIZE.cliff)}), d = deepAt(L0, at, go * s, lod_, 4); at += go * d * s; walk += go * d; back += deep * part * d * hn / vn;
        if (d > 0.03 && ln > 0.02 && uSunDir.y > 0.0 && sunIn > 0.02) { vec2 way = toL * deep; way *= min(1.0, 1.6 / max(length(way), 1e-3)); sunIn = min(sunIn, shadeIn(L0, at, way * s, d, max(lod_, log2(0.10 * length(way) * d * ${f(1024 / SIZE.cliff)} + 0.01)), 0.12)); } }
#endif
      Rock R = rockAt(L0, at, dx, dy); vec2 s2; if (turn.z < JOIN) joinRock(R, L1, placeOn(q0, ${f(SIZE.cliff)}) + walk * s + in_ + copyAt(turn.y), dx, dy, 0.5 * smoothstep(JOIN * 1.25, 0.0, turn.z), s2);
      vec3 g1 = bend(q0, R.s); if (turn2 > 0.04) { Side q1 = sideOf(i0 + sign(off)); float w = joinRock(R, L0, placeOn(q1, ${f(SIZE.cliff)}) - onSide(q1, V) * back * s + in_ + copyAt(turn.x), onSide(q1, wx) * s, onSide(q1, wy) * s, turn2, s2); g1 = mix(g1, bend(q1, s2), w); }
      g += g1 * near * mix(0.5, 1.0, mass); y *= mix(vec3(1), mix(vec3(luma(R.c)), R.c, 0.65), 0.8 * near); k *= mix(1.0, R.ao * sqrt(R.ao), near * mix(0.6, 1.0, mass)); over = mix(over, over * 0.72 + R.turf * 0.30, near); ht = mix(ht, ht * 0.6 + R.h * 0.4, near);
    }
    // Water runs down below the ledges and leaves dark bands
    gneiss *= mix(0.80, 1.20, smoothstep(0.2, 0.8, broad));
    if (N.y < 0.62 && pix < 1.6) {
      // Water follows the face down from ledges and cracks: thin dark tongues, strongest right below, never an even band
#if DETAIL > 0
      float side_ = dot(vWorld, q0.t) + walk.x, bow = noise(vWorld.xz * 0.05 + vWorld.y * 0.09) * 1.6, run = noise(vec2(side_ * 0.33 + bow + 115.0, vWorld.y * 0.021)), hair = noise(vec2(side_ * 0.95 + bow * 2.0, vWorld.y * 0.05 + 40.0)), seep = smoothstep(0.66, 1.05, run + (broad - 0.60) * 0.6 + (hair - 0.5) * 0.40 + (0.5 - ht) * 0.5) * smoothstep(0.62, 0.40, N.y) * smoothstep(1.6, 1.0, pix);
#else
      float seep = smoothstep(0.66, 1.05, noise(vec2((dot(vWorld, q0.t)) * 0.45 + broad * 1.6 + 115.0, vWorld.y * 0.021)) + (broad - 0.60) * 0.6 + (0.5 - ht) * 0.6) * smoothstep(0.62, 0.40, N.y) * smoothstep(1.6, 1.0, pix);
#endif
      gneiss *= mix(vec3(1), vec3(0.62, 0.62, 0.60), seep); rough = mix(1.0, 0.62, seep * cliff);
    }
    float soft = 0.05 + 0.16 * smoothstep(0.1, 1.5, pix); float lush = over + share * 1.06 - 0.03, blade = 0.70 + 0.30 * tuft.y; vec3 lay_ = vec3(0);
    if (lush > 0.70 && pix < LUSH) { Fine q = tuft; if (tufts) lay_ = vec3(q.slope.x, 0.0, q.slope.y); else q = facet(SWARD, skin, wx, wy, ${f(SIZE.meso)}, blot * 4.0, lay_); lush += (q.h - 0.55) * 0.55; blade = clamp(pow(q.y * uEven[int(SWARD)], mix(1.2, 2.0, strong)), 0.45, 1.8) * mix(0.62, 1.12, smoothstep(0.34, 0.74, q.h)); }      // turf on rock has tufts too: they fray its edge
    ledge = smoothstep(1.0 - soft, 1.0 + soft, lush); vec3 green = mix(mean, mix(vec3(1.00, 1.04, 0.44), vec3(0.82, 1.06, 0.42), state.x) * mix(min(ml, 0.16), 0.085, 0.6), 0.75); if (state.x < 0.999) green = turfColor(green, vec3(1.7, 1.3, 1.5), vWorld.y, state, blot, 0.55); green = turfCalm(green, state.x);
#if DETAIL == 0
    green *= mix(1.0, clamp(lum / max(ml, 1e-3), 0.55, 1.6), 0.8 * smoothstep(0.08, 0.3, pix));      // no tufts from here on: the picture gives light and dark, else it is a flat plate
#endif
    tone = mix(tone, mix(1.0, mix(0.47, 0.80, ledge), afar), cliff);
    vec3 face = mix(gneiss * y, green * blade, ledge); rgb = mix(rgb, face, cliff); add += (g * (1.0 - 0.75 * ledge) + lay_ * 0.8 * ledge) * cliff; ao = mix(1.0, mix(DEEPEST + (1.0 - DEEPEST) * k, 1.0, 0.4 * ledge), cliff); h = mix(h, ht, cliff); low *= mix(1.0, 0.10 + 0.90 * sunIn, cliff);      // 0.10: from sunlit rock opposite
  }
#if DETAIL > 0
  // ---- Single stones, tufts and shrubs of the picture, 0.2 m to some metres: bright against the side of the sun stands in the light, dark behind something bright lies in its shade ----
  float grain = smoothstep(0.012, 0.05, pix) * (1.0 - smoothstep(0.6, 1.4, pix)) * (1.0 - cliff) * (1.0 - wooded) * (1.0 - level) * step(0.02, uSunDir.y);
  if (grain > 0.01) {
    float lb = luma(colorGrad(vec3(A.xy + toSun * max(texel * 1.25, pix * 1.2) / across, A.z), ax, ay).rgb), d = (lum - lb) / (lum + lb + 0.01); low += grain * (1.0 - t * 0.7) * mix(0.9, 2.1, stone) * (d < 0.0 ? 1.25 * max(d, -0.32) : 0.8 * min(d, 0.30)); rgb *= 1.0 + 0.35 * (low - 1.0);
  }
  rgb *= 1.0 - 0.16 * herb * (1.0 - cliff) * state.x * smoothstep(0.04, 0.16, pix);      // from afar one sees the shade between the tufts as well
  // ---- Close range ----
  float lump = blocks ? smoothstep(0.80, 0.60, N.y) : 0.0, fade = 1.0 - (blocks ? smoothstep(mix(0.007, 0.020, lump), mix(0.024, 0.060, lump), pix) : smoothstep(0.010, 0.034, pix));      // blocks: small stones close by, large ones further off
  if (fade > 0.0) {
    vec3 p = vRel + uNear; float k = noise(vWorld.xz * 0.43) * 6.0;
    // Weights: rock, scree, rubble, pebbles, turf, forest floor. The two strongest are drawn, the higher grain wins
    float bed = smoothstep(0.15, 0.6, water) * (1.0 - steep), dry = 1.0 - bed, coarse = smoothstep(0.35, 0.65, noise(vWorld.xz * 0.07) + (loose - 0.5) * 0.3) * smoothstep(0.95, 0.84, N.y), w[6];
    w[0] = (stone * (1.0 - loose) + cliff * (1.0 - ledge)) * dry; w[1] = stone * loose * coarse * dry; w[2] = stone * loose * (1.0 - coarse) * dry; w[3] = max(bed * 1.2, blocks ? smoothstep(0.02, 0.06, brook) * stone * loose * 1.15 : 0.0); w[1] *= 1.0 - w[3] * 0.7; w[2] *= 1.0 - w[3] * 0.5; w[4] = (1.0 - stone) * (1.0 - wooded) * dry; w[5] = wooded * (1.0 - stone) * dry; { float flatly_ = mix(1.0, smoothstep(0.30, 0.55, N.y), cliff); w[3] *= flatly_; w[4] *= flatly_; w[5] *= flatly_; w[1] *= 1.0 - cliff * wall; w[2] *= 1.0 - cliff * wall; }      // these are laid from above: on a wall they would be drawn out into threads
    int i1 = 0, i2 = 1; if (w[1] > w[0]) { i1 = 1; i2 = 0; } for (int i = 2; i < 6; i++) if (w[i] > w[i1]) { i2 = i1; i1 = i; } else if (w[i] > w[i2]) i2 = i;
    vec3 g = vec3(0), gq; float hi = -9.0, y = 1.0, solid = 0.0, hue = 0.0, wood = 0.0; vec2 at; Fine q;
    // (written out twice: as a loop it takes longer)
    ${[['i1', '1.0', 'true'], ['i2', 'smoothstep(-0.07, 0.07, top - hi)', 'w[i2] > 0.02 && w[i2] >= w[i1] - 0.5']].map(([i, x, when]) => /* glsl */`if (${when}) {
      int i = ${i}; float wi = w[i], L;
      if (i == 0) { L = GNEISS;      // its grain runs along the bedding
        vec3 f_ = max(cliff, bedrock) > 0.01 ? skin : N; float c_ = sort; q = facet(L, f_, wx, wy, ${f(SIZE.gneiss)}, c_, gq);
#if DETAIL > 1
        if (pix < 0.004) { vec3 g2; float f = 1.0 - smoothstep(0.002, 0.004, pix); Fine b = facet(L, f_, wx, wy, 0.61, c_ + 2.0, g2); float d = b.y * uEven[int(L)]; q.y *= mix(1.0, clamp(d * d, 0.4, 1.9), 0.75 * f); gq += g2 * 0.7 * f; }      // the grain of the stone, where the scan has no more to show
#endif
        gq *= mix(0.6, 0.22, cliff); q.y = pow(max(q.y * uEven[int(L)], 0.0), mix(1.0, 0.45, cliff)) / uEven[int(L)]; q.h = mix(q.h, 0.5 + (q.h - 0.5) * 0.4, cliff);
      }
      else if (i < 3) { L = i == 1 ? SCREE : RUBBLE;      // sn: which side a stone shows. Mostly from the drawn triangle: the normal of the survey is smooth across a fold, and the scan would be drawn out there
        vec3 sn = cross(wx, wy); sn *= dot(sn, V) < 0.0 ? -1.0 : 1.0; sn *= inversesqrt(max(dot(sn, sn), 1e-20)); q = rock(L, bedded(vRel) + uStrataCam, bedded(wx), bedded(wy), (cliff > 0.01 ? sn : uStrata * normalize(N * 0.35 + sn)) * vec3(1.0, 1.7, 1.0), i == 1 ? ${f(SIZE.scree)} : ${f(SIZE.rubble)}, k, gq);
        gq = gq * uStrata; }
      else { float s = i == 3 ? ${f(1 / SIZE.pebbles)} : i == 4 ? ${f(1 / SIZE.turf)} : ${f(1 / SIZE.forest)}; float e = s; L = i == 3 ? PEBBLES : i == 4 ? TURF : FOREST; if (i == 4) { float rim; vec4 beds = bedsAt(vWorld.xz + (noise(vWorld.xz * 2.1) - 0.5) * 0.5, SOD, rim); q = strewn(L, bedOf(beds.xy, SOD, s), beds, rim, SOD, s, vec2(0), wx.xz * 0.6, wy.xz * 0.6); } else q = scan(L, p.xz * s, wx.xz * e, wy.xz * e, k); if (i == 4) { float d = q.y * uEven[int(L)]; q.y *= clamp(d, 0.35, 1.8) * mix(0.62, 1.22, smoothstep(0.25, 0.75, q.h)); q.slope *= 1.5; }      // seen flat the stems hide each other: more light and shade than from above
        gq = vec3(q.slope.x, 0.0, q.slope.y); }
      float top = wi + q.h * 0.7, x = ${x}; y = mix(y, q.y * uEven[int(L)], x); g = mix(g, gq, x); h = mix(h, q.h, x); rise = mix(rise, i == 1 ? 0.30 : i == 0 ? 0.12 : i == 4 ? 0.06 : 0.08, x); solid = mix(solid, i < 4 ? 1.0 : 0.0, x); wood = mix(wood, i == 5 ? 1.0 : 0.0, x); if (x > 0.5) { hue = L; at = q.at; } hi = max(hi, top);
    }`).join('\n    ')}
    // The picture mixes stone and plants over 12 to 25 cm. Close up the scan decides which of the two a point is, and it gets that one's colour
    float near = fade * (1.0 - smoothstep(0.012, 0.035, pix)), pl = luma(plain); vec3 bareC = mix(plain, pl * vec3(1.05, 1.0, 0.92), 0.6 * (1.0 - grey)) * (1.0 + 0.5 * (1.0 - grey) * (1.0 - bare)), green = mix(plain, mix(vec3(1.15, 1.0, 0.50), vec3(0.92, 1.05, 0.42), state.x) * min(pl, 0.10 + 0.25 * pl), grey);
    // Under trees the survey saw the crowns, not the ground: needles and moss get a colour of their own (estimated)
    green = mix(green, vec3(0.068, 0.059, 0.038) * (0.6 + 6.0 * min(lum, 0.12)), wood * wooded * 0.85);
    if (cliff < 0.5) rgb = mix(rgb, mix(green, bareC, solid), near * (1.0 - 2.0 * cliff)); if (blocks) y = mix(1.0, clamp(y, 0.40, 1.8), 0.35 + 0.55 * flatView); rgb *= mix(1.0, y, fade);
    if (near > 0.0) { vec3 t3 = texture(uDetailC, vec3(at, hue), -0.5).rgb; t3 *= t3; rgb *= mix(vec3(1), t3 / max(luma(t3), 0.01), near * (hue < 0.5 ? 1.0 - 0.55 * cliff : 1.0)); }      // the lichens of the grain are too gaudy for a whole wall
    add += g * fade * (solid > 0.5 ? (blocks ? 0.25 + 0.55 * flatView : 0.9) : 0.7); ao *= mix(1.0, hollow(h), fade * (1.0 - 0.55 * loose * bare * (1.0 - 0.6 * flatView)));
  }
  // ---- Middle distance: hummocks, tussocks and blocks of 0.1 to 1 m, between the grain of the scans and the pixels of the survey ----
  float meadow = (1.0 - stone) * (1.0 - wooded), middle = (1.0 - 0.85 * lump) * max(smoothstep(0.006, 0.022, pix), blocks ? 0.0 : 0.4 * meadow) * tufted * (1.0 - cliff);
  if (middle > 0.0) {
    vec3 lay = vec3(0); float flatly = 1.0; Fine q = tuft; float L = body; if (!blocks && stone > 0.5 || wooded > 0.5) { L = stone > 0.5 ? (loose > 0.5 ? SCREE : LEDGES) : FOREST; const float s = ${f(1 / SIZE.meso)}; if (L == LEDGES) { q = facet(L, skin, wx, wy, ${f(SIZE.cliff)}, sort, lay); q.y = 1.0; flatly = 0.0; } else q = scan(L, (vRel + uNear).xz * s, wx.xz * s, wy.xz * s, noise(vWorld.xz * 0.061 + 17.0) * 6.0); }
    middle *= smoothstep(0.0, 0.25, abs(stone - 0.5)) * 0.4 + 0.6; float y = q.y * uEven[int(L)]; if (L == SWARD) { y = clamp(pow(y, mix(1.3, 2.4, strong)), 0.45, 1.9) * mix(1.0, mix(0.70, 1.14, smoothstep(0.34, 0.74, q.h)), strong) / (1.0 + 0.06 * strong); y = grouped(y); rgb *= mix(vec3(1), tuftC, 0.8 * middle); low *= mix(1.0, shade0, middle); }
    else if (blocks) { y = clamp(pow(y, mix(0.9, 1.35, strong)), 0.45, 1.9) * mix(0.72, 1.08, smoothstep(0.10, 0.45, q.h)); rgb *= mix(vec3(1), tuftC, 0.6 * middle); low *= mix(1.0, shade0, middle); middle *= 0.35 + 0.65 * flatView; }
    rgb *= mix(1.0, y, (flatly > 0.5 ? 0.9 : 0.5) * middle); add += mix(lay * 0.6, vec3(q.slope.x, 0.0, q.slope.y), flatly) * (L == SWARD ? mix(0.8, 1.05, strong) : 0.9) * middle; ao *= mix(1.0, L == SWARD ? grouped(hollow(q.h)) : hollow(q.h), 0.7 * middle);
  }
  // Cattle steps: treads and risers along the slope, in patches
  float tread = meadow * (1.0 - smoothstep(0.06, 0.17, pix)) * smoothstep(0.93, 0.86, N.y) * smoothstep(0.66, 0.76, N.y); if (tread > 0.0) tread *= smoothstep(0.42, 0.68, noise(vWorld.xz * 0.031 + 5.0));
  if (tread > 0.01) { float q = fract(vWorld.y * 2.1 + noise(vWorld.xz * 0.33) * 1.7 + noise(vWorld.xz * 1.1 + 3.0) * 0.6), a = smoothstep(0.0, 0.18, q) * (1.0 - smoothstep(0.5, 0.95, q)); vec2 d = N.xz / max(length(N.xz), 1e-3); add.xz += d * (0.5 - a) * 0.34 * tread; rgb *= 1.0 + (a - 0.55) * 0.18 * tread; }
#else
  // ---- Low quality: the grain of the stone close by, on all rock; turf, scree and blocks from the one look above ----
  if (tufted > 0.01) {
    float y = clamp(pow(max(tuft.y * uEven[int(body)], 0.02), blocks ? mix(0.9, 1.35, strong) : mix(1.3, 2.2, strong)), 0.45, 1.9) * (blocks ? mix(0.72, 1.08, smoothstep(0.10, 0.45, tuft.h)) : mix(1.0, mix(0.70, 1.14, smoothstep(0.34, 0.74, tuft.h)), strong)), on = tufted * (1.0 - cliff) * (blocks ? 1.0 : (1.0 - 0.75 * stone) * (1.0 - 0.7 * wooded) * (1.0 - smoothstep(0.05, 0.5, water)) * smoothstep(0.0025, 0.0065, pix) * max(smoothstep(0.006, 0.022, pix), 0.4));      // on wet ground each tuft would shine, and right at the feet the small picture is only dark smears
    if (!blocks) y = grouped(y);
    rgb *= mix(1.0, y, 0.9 * on); add += vec3(tuft.slope.x, 0.0, tuft.slope.y) * 0.8 * on; ao *= mix(1.0, hollow(tuft.h), 0.7 * on);
  }
  { float heap = smoothstep(0.35, 0.7, stone) * (blocks ? 1.0 - smoothstep(0.15, 0.6, water) : smoothstep(0.02, 0.10, water)), fade = (1.0 - smoothstep(0.010, 0.034, pix)) * max(cliff * (1.0 - ledge), max(bedrock, heap)); if (fade > 0.01) { vec3 g_; Fine q;
      float lie = heap > 0.5 ? smoothstep(0.82, 0.90, N.y) : 0.0; Fine lying; vec3 gLie = vec3(0); if (lie > 0.0) { const float s = ${f(1 / SIZE.scree)}; lying = scan(SCREE, (vRel + uNear).xz * s, wx.xz * s, wy.xz * s, noise(vWorld.xz * 0.43) * 6.0); gLie = vec3(lying.slope.x, 0.0, lying.slope.y); lying.y *= uEven[int(SCREE)] / uEven[int(GNEISS)]; } if (lie < 1.0) { q = facet(GNEISS, heap > 0.5 ? N : skin, wx, wy, ${f(SIZE.gneiss)}, sort, g_);
#if DETAIL < 1
        float hair_ = 1.0 - smoothstep(0.0015, 0.005, pix); if (hair_ > 0.01) { vec3 g2; Fine q2 = facet(GNEISS, heap > 0.5 ? N : skin, wx, wy, ${f(SIZE.gneiss * 0.19)}, sort + 2.4, g2); q.y *= mix(1.0, pow(max(q2.y * uEven[int(GNEISS)], 0.05), 1.25), hair_); q.h = mix(q.h, q.h * 0.55 + q2.h * 0.45, hair_); g_ += g2 * 0.7 * hair_; }      // the small scans end at 6 mm: within some 5 m the same rock once more, five times finer
#endif
      } if (lie > 0.0) { if (lie < 1.0) { q.y = mix(q.y, lying.y, lie); q.h = mix(q.h, lying.h, lie); g_ = mix(g_, gLie, lie); } else { q = lying; g_ = gLie; } } rgb *= mix(1.0, pow(max(q.y * uEven[int(GNEISS)], 0.05), mix(1.0, 0.45, cliff)), fade); add += g_ * mix(0.55, 0.22, cliff) * fade; ao *= mix(1.0, hollow(mix(q.h, 0.5 + (q.h - 0.5) * 0.4, cliff)), fade); } }
#ifdef HUT_GROUND
  // The hut's own ground knows 12 cm per point. Closer by it is beaten earth with grit, and small stones where the scan of the scree stands highest: the scan is there already, one texture more would be the 17th
  if (hutOwn > 0.02 && pix < 0.06) {
    const float s = ${f(1 / SIZE.grit)}; vec2 p = vWorld.xz; float clod = noise(p * 2.7), grit = noise(p * 11.0) * 0.5 + noise(p * 31.0) * 0.5, on = hutOwn * smoothstep(0.06, 0.012, pix), rubbly = smoothstep(0.25, 0.60, grey + 0.6 * (clod - 0.5)); bool turfy = c.r < c.g * (0.98 - 0.10 * (grit - 0.5)) && rubbly < 0.5;
    float L = turfy ? SWARD : SCREE; Fine k = scan(L, (vRel + uNear).xz * s, wx.xz * s, wy.xz * s, noise(p * 1.3) * 6.0); float y = clamp(k.y * uEven[int(L)], 0.35, 1.8), out_ = turfy ? 0.0 : smoothstep(0.80, 0.90, k.h + 0.45 * (clod - 0.5) + 0.30 * rubbly);
    rgb *= mix(1.0, mix(0.84, 1.12, clod) * mix(0.66, 1.26, grit) * mix(1.0, y, turfy ? 0.8 : mix(0.35, 0.9, rubbly)), on); rgb = mix(rgb, mix(mix(vec3(0.15, 0.14, 0.125), vec3(0.29, 0.27, 0.235), noise(p * 3.9)), vec3(luma(plain)) * vec3(1.03, 1.0, 0.94), 0.5 * rubbly) * y, 0.75 * out_ * on);
    add += vec3(k.slope.x, 0.0, k.slope.y) * (turfy ? 0.6 : mix(0.22, 0.80, max(out_, rubbly))) * on; ao *= mix(1.0, hollow(k.h), (turfy ? 0.6 : mix(0.35, 0.8, rubbly)) * on);
  }
#endif
#endif
  if (worn > 0.0) {
    float under = smoothstep(0.35, 0.75, textureLod(uMasks, A, clamp(log2(6.0 / (across / 256.0)), 0.0, 7.0)).b), rocky = smoothstep(0.35, 0.8, way.w); rgb = mix(rgb, rgb * vec3(1.22, 1.03, 0.92), worn * (1.0 - trod) * (1.0 - rocky) * 0.7);      // trampled grass is thin and yellowish
    if (trod > 0.0) { vec3 g; float light; vec3 e = trodden(c, way, under, pix, wx, wy, g, light);
      // Across scree and blocks there is no earth: the same stones, cleaner and paler where boots have rubbed off the lichen, small ones trodden in between
      e = mix(e, rgb * 1.20 + vec3(0.036, 0.034, 0.031), 0.10 * rocky); float k = trod * mix(1.0, 0.88 * (1.0 - 0.75 * smoothstep(0.55, 0.80, h + 0.5 * (noise(vWorld.xz * 2.7 + 13.0) - 0.5))), rocky) * (1.0 - smoothstep(0.12, 0.45, water));       // where the way fords a stream the water sorts the gravel, not the boots
      rgb = mix(rgb, e, k); add = mix(add, g, k * (1.0 - 0.2 * rocky)); ao = mix(ao, light, k); low = mix(low, 1.0, k); h = mix(h, 0.5, k); }
  }
  rgb.rb += max(vec2(0.62, 0.22) * rgb.g - rgb.rb, 0.0) * vec2(0.75, 0.6);      // no plant of the valley is greener than this (photographs)
  n = normalize(n + add * (1.0 - 0.15 * steep));
  low *= tone;
  // ---- Water, snow ----
  float damp = smoothstep(0.05, 0.5, water); rgb *= mix(1.0, 0.55, damp); rough = mix(rough, 0.45, damp);
  // How much has fallen says the light; where it holds on a wall says the shape of the rock, down to the plates. A short bank between meadows is no wall: the relief of the 64 m face must not tear holes into its snow
  float depth, white = snow(vWorld, normalize(vec3(N.x, max(N.y, 0.88), N.z)), skyVis, depth);
  rgb *= mix(vec3(1.0), vec3(0.84, 0.88, 1.03), cliff * (1.0 - white) * smoothstep(0.20, -0.45, n.y));      // the underside of a ledge sees the grey rock below it, not the sunlit meadows whose light skyLight() sends up
  if (white > 0.0) {
    vec2 w9 = textureLod(uRelief, A, max(log2(max(pix, 9.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; float big = smoothstep(0.88, 0.74, sqrt(max(1.0 - dot(w9, w9), 0.0)));
    float hold = 0.5 * smoothstep(0.1, 1.2, depth), lie = smoothstep(0.50 - 0.10 * hold, 0.76 - 0.16 * hold, mix(N.y, mix(max(n.y, N.y), n.y, big), 0.55 * cliff) + (h - 0.55) * 0.20 * steep * big); white *= smoothstep(0.02, 0.4, lie); depth *= lie;
    float s = white * smoothstep(-0.04, 0.05, depth - h * rise); vec2 q = textureLod(uRelief, A, max(log2(max(pix, depth * 3.0) / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; vec3 soft = normalize(vec3(q.x, sqrt(max(1.0 - dot(q, q), 0.0025)), q.y)); vec3 fresh = vec3(0.83, 0.855, 0.88); float under = 1.0;
#if DETAIL > 0
    float close = 1.0 - smoothstep(0.02, 0.09, pix);      // wind-carved surface (the flashing crystals come from shade() of the light)
    if (close > 0.0) {
      vec2 p = (vRel + uNear).xz * ${f(1 / SIZE.snow)}; Fine w = scan(SNOW, p, wx.xz * ${f(1 / SIZE.snow)}, wy.xz * ${f(1 / SIZE.snow)}, noise(vWorld.xz * 0.083 + 5.0) * 6.0); soft = normalize(soft + vec3(w.slope.x, 0.0, w.slope.y) * 0.6 * close * smoothstep(0.02, 0.15, depth)); fresh *= mix(1.0, w.y, close); under = mix(1.0, 0.88 + 0.12 * w.h, close);
    }
#endif
    rgb = mix(rgb, fresh, s); n = normalize(mix(n, soft, s)); ao = mix(ao, under, s); rough = mix(rough, 0.8, s); low = mix(low, 1.0, s);
  }
  // ---- Under the standing turf of the cover: shade between the stems, contact shade of stones and shrubs, ground that has changed since the survey ----
  if (uCvReach.w > 0.5 && turf < uCvReach.z) {
    float thin = 1.0 - smoothstep(uCvReach.x, uCvReach.y, turf), foot = 1.0 - smoothstep(uCvReach.y, uCvReach.z, turf), clear = 1.0 - white * smoothstep(0.02, 0.25, depth); vec4 g = texture(uDrape, vec2(vWorld.x / 256.0, 0.5 * clamp(fract(vWorld.z / 256.0), 0.0005, 0.9995))); float open = smoothstep(0.35, 0.95, noise(vWorld.xz * 11.0) * 0.65 + noise(vWorld.xz * 47.0 + 9.0) * 0.35), down = smoothstep(0.25, 0.95, V.y);      // looking straight down one sees between the stems: as bright there as the picture from the air. Not on steep stone: laid from above it would run down there in threads
    rgb *= mix(vec3(1.0), mix(mix(vec3(0.42, 0.40, 0.38), vec3(0.66, 0.65, 0.64), down), mix(vec3(0.94, 0.92, 0.89), vec3(1.14, 1.15, 1.15), down), open), clamp(g.a * 1.25, 0.0, 1.0) * thin * clear * (1.0 - cliff)) * mix(vec3(1.0), g.rgb * ${f(255 / 127)}, foot * (0.3 + 0.7 * clear));
  }
  // ---- Maps instead of the picture ----
  if (uDrapeMix > 0.0) {
    vec2 q = (vWorld.xz - vec2(-2560.0, -3072.0)) / vec2(5120.0, 6144.0); float inside = step(abs(q.x - 0.5), 0.5) * step(abs(q.y - 0.5), 0.5); vec3 d = texture(uDrape, q).rgb;
    if (uSurface > 1.5) { vec2 g = textureLod(uRelief, A, max(log2(8.0 / texel), 0.0)).rg * 2.0 - 256.0 / 255.0; float a = degrees(acos(sqrt(max(1.0 - dot(g, g), 0.0))));      // over about 8 m, like the official slope classes
      vec3 k = a < 30.0 ? vec3(0.80) : a < 35.0 ? vec3(0.90, 0.80, 0.08) : a < 40.0 ? vec3(0.85, 0.32, 0.03) : a < 45.0 ? vec3(0.65, 0.05, 0.05) : vec3(0.28, 0.12, 0.35); d = k; inside = 1.0; }
    rgb = mix(rgb, d, uDrapeMix * inside); n = normalize(mix(n, N, uDrapeMix * inside)); ao = mix(ao, 1.0, uDrapeMix * inside); low = mix(low, 1.0, uDrapeMix * inside); rough = mix(rough, 1.0, uDrapeMix);
  }
  // ---- Light: small hollows keep out sky and low sun ----
  float gap = ao * ao * 2.0, micro = clamp(dot(n, uSunDir) + gap - 1.0, 0.0, 1.0); micro = mix(micro, 1.0, smoothstep(0.9, 1.0, ao));
  micro *= max(low, 0.0); float sun = micro > 0.004 ? sunVisible(vWorld, N, pix) * micro : 0.0;      // most of the light's work is the shadow: none where the ground turns away from the sun
  skyVis *= ao * (1.0 - canopyShade(vWorld));
  vec3 lit = shade(rgb, vWorld, n, V, rough, skyVis, sun);
  if (uDebug > 5.5) { oColor = vec4(vWorld, 1.0); return; }
  if (uDebug > 0.5) { if (uDebug < 1.5) lit = mix(vec3(0.02, 0.05, 0.3), vec3(0.6, 0.1, 0.02), vUv.z) * (0.6 + 0.4 * mod(vMore.y, 2.0)) * (0.3 + 0.7 * n.y) * 6.0; else if (uDebug < 2.5) lit = rgb * 6.0; else if (uDebug < 3.5) lit = (n * 0.5 + 0.5) * 6.0; else if (uDebug < 4.5) lit = vec3(stone * (1.0 - loose), stone * loose, m.b) * 6.0; else lit = vec3(ao, micro, grey) * 6.0; oColor = vec4(lit, 1.0); return; }
  oColor = vec4(air(lit, vWorld), 1.0);
}`;

function noiseTexture() {                                  // 64 x 64 even random numbers, the same in every session
  const d = new Uint8Array(4096); let x = 12345; for (let i = 0; i < 4096; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; d[i] = x >>> 24; }
  const t = new THREE.DataTexture(d, 64, 64, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export async function terrainMaterial(terrain) {
  const p = terrain.pool.textures, U = terrain.ctx.light.uniforms, { LIGHT_GLSL } = await ('uLtSun' in U ? import('../light/index.js') : import('../light/stub.js'));      // the stand-in light has fewer uniforms
  const v = value => ({ value }), grey = new THREE.DataArrayTexture(new Uint8Array([128, 128, 255, 128]), 1, 1, 1); grey.needsUpdate = true; const plain_ = new THREE.DataArrayTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, 1); plain_.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    name: 'terrain', glslVersion: THREE.GLSL3, defines: { ...PLAIN, ...groundDefines(terrain.q.detail, terrain.few) },
    uniforms: { ...U, ...seasonUniforms, uCvReach: v(new THREE.Vector4(20, 30, 80, 0)), uCvSpot: v(new THREE.Vector4()), uCvLine: v(new THREE.Vector2()), uColor: v(p.color), uRelief: v(p.relief), uMasks: v(p.masks), uWet: v(p.wet), uHeights: v(p.heights), uFine: v(new THREE.Vector3(0, 0, 1)), uDetailC: v(plain_), uDetailP: v(grey), uDrape: v(null), uNoise: v(noiseTexture()), uDrapeMix: v(0), uSurface: v(0), uPixel: v(1e-3), uDebug: v(0), uNear: v(new THREE.Vector3()), uStrataCam: v(new THREE.Vector4()), uStrata: v(strata), uEven: v(new Array(LAYERS.length).fill(1)), uDeep: v(new Array(LAYERS.length).fill(0)) },
    vertexShader: 'precision highp sampler2DArray;\n' + LIGHT_GLSL.split('#ifndef LIGHT_GLSL')[0] + SUN_GLSL + RIBS + VERTEX, fragmentShader: 'precision highp sampler2DArray;\n' + LIGHT_GLSL + SEASON_GLSL + INKED_GLSL + FRAGMENT,
  });
  // For the shadow atlas: the same mesh without the earth's curvature (nothing is far there)
  const depth = VERTEX.replace('in vec4 iOwn, iUp;', '').replace('in vec4 iMore;', '').replace(/out vec3 vWorld.*\n/, '\n').replace(/vWorld = /, 'vec3 vWorld = ').replace(/vUv = .*\n/, '\n').replace(/gl_Position = .*\n/, 'gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);\n').replace(/\/\/ (picture|share).*\n/g, '\n');
  material.userData.shadow = new THREE.ShaderMaterial({ name: 'terrain shadow', glslVersion: THREE.GLSL3, uniforms: { uHeights: material.uniforms.uHeights, uFine: v(new THREE.Vector3(0, 0, 1)), uPush: v(new THREE.Vector3()) }, vertexShader: 'uniform vec3 uPush;\n' + depth.replace('vec4(vWorld, 1.0)', 'vec4(vWorld - uPush, 1.0)'), fragmentShader: 'out vec4 o; void main() { o = vec4(1.0); }', side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2.5, polygonOffsetUnits: 4 });
  return material;
}
// Camera position modulo 256 m, plain and in the frame of the bedding, in double precision
export function placeMaterial(material, p) { const u = material.uniforms, e = strata.elements, w = x => x - Math.round(x / 256) * 256; u.uNear.value.set(w(p.x), w(p.y), w(p.z)); const x = e[0] * p.x + e[6] * p.z, z = e[2] * p.x + e[8] * p.z; u.uStrataCam.value.set(w(x), w(z), w(p.y + BED[1] * z), w(p.y + BED[0] * x)); }

// ---- The scans: ground2.bin -> two texture arrays (colour; slopes, height, brightness ratio) with mip levels made here ----
// Every layer goes to the graphics chip as soon as it is read: all of them at once would take 40 (medium) to 150 MB (high) of the page
export async function loadGround(ctx, q) {
  const base = ctx.assets + 'ground/', J = JSON.parse(new TextDecoder().decode(await bytes(base + (q.detail ? 'ground2' : 'small') + '.json'))), bin = await bytes(base + J.file);
  const S = q.detail > 1 ? 1024 : 512, names = layersOf(!q.detail), L = names.length, levels = Math.log2(S) + 1, r = ctx.renderer, gl = r.getContext(), af = gl.getExtension('EXT_texture_filter_anisotropic'), Y = gl.TEXTURE_2D_ARRAY, even = [];
  const read = async ([o, n], size) => { const v = new Uint8Array(bin, o, n), b = await createImageBitmap(new Blob([v], { type: v[4] === 0x66 ? 'image/avif' : 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d', { willReadFrequently: true, alpha: false }); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, size, size); b.close(); const d = g.getImageData(0, 0, size, size).data; c.width = c.height = 0; return d; };
  // three.js has no array textures with own mip levels
  const bound = (t, f) => { const st = r.state; st.activeTexture(gl.TEXTURE0); st.bindTexture(Y, t); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); st.pixelStorei(gl.UNPACK_IMAGE_HEIGHT, 0); f(); st.unbindTexture(); return t; };
  const make = () => bound(gl.createTexture(), () => { gl.texStorage3D(Y, levels, gl.RGBA8, S, S, L); gl.texParameteri(Y, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(Y, gl.TEXTURE_MAG_FILTER, gl.LINEAR); if (af) gl.texParameterf(Y, af.TEXTURE_MAX_ANISOTROPY_EXT, q.detail ? 4 : 2); }), texC = make(), texP = make(), put = (t, l, M) => bound(t, () => M.forEach((d, i) => gl.texSubImage3D(Y, i, 0, 0, l, S >> i, S >> i, 1, gl.RGBA, gl.UNSIGNED_BYTE, d)));
  const by = n => J.layers.find(l => l.name === n), C = [], P = []; for (let s = S; s >= 1; s >>= 1) { C.push(new Uint8Array(s * s * 4)); P.push(new Uint8Array(s * s * 4)); }
  for (const [l, name] of names.entries()) {
    const e = by(name), c = await read(e.c, S), p = await read(e.p, S * 2), x4 = e.x ? await read(e.x, S) : null, W = S * 2 * 4, own = WALLS.includes(name), C0 = C[0], P0 = P[0];
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) { C0[i] = c[i]; C0[i + 1] = c[i + 1]; C0[i + 2] = c[i + 2]; C0[i + 3] = x4 ? x4[i] : 255; const a = y * W + x * 4, b = a + S * W; P0[i] = p[a]; P0[i + 1] = p[a + S * 4]; P0[i + 2] = own ? p[b + S * 4] : p[b + S * 4] * (0.35 + 0.65 * p[b] / 255); P0[i + 3] = own ? p[b] : Math.sqrt(0.2126 * c[i] ** 2 + 0.7152 * c[i + 1] ** 2 + 0.0722 * c[i + 2] ** 2); }
    // Heights of all scans get the same middle, so that one rule for hollows fits them all
    if (!own) { const H = new Uint32Array(256); for (let i = 0; i < S * S; i += 7) H[P0[i * 4 + 2]]++; let mid = 0, sum = 0; const half = H.reduce((a, b) => a + b) / 2; while (sum < half) sum += H[mid++]; const g = Math.log(0.58) / Math.log(Math.min(Math.max(mid / 255, 0.05), 0.95)), G = Uint8Array.from({ length: 256 }, (_, i) => 255 * (i / 255) ** g + 0.5); for (let i = 2; i < S * S * 4; i += 4) P0[i] = G[P0[i]]; }
    for (let s = S >> 1, k = 1; s >= 1; s >>= 1, k++) { const n = s * 2, A = C[k - 1], B = P[k - 1], D = C[k], E = P[k]; let to = 0;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++, to += 4) { const i = (y * 2 * n + x * 2) * 4, j = i + n * 4; for (let q = 0; q < 3; q++) D[to + q] = Math.sqrt((A[i + q] ** 2 + A[i + 4 + q] ** 2 + A[j + q] ** 2 + A[j + 4 + q] ** 2) / 4) + 0.5; D[to + 3] = A[i + 3] + A[i + 7] + A[j + 3] + A[j + 7] + 2 >> 2; for (let q = 0; q < 3; q++) E[to + q] = B[i + q] + B[i + 4 + q] + B[j + q] + B[j + 4 + q] + 2 >> 2; E[to + 3] = Math.sqrt((B[i + 3] ** 2 + B[i + 7] ** 2 + B[j + 3] ** 2 + B[j + 7] ** 2) / 4) + 0.5; } }
    put(texC, l, C); put(texP, l, P);
    // How much darker its own hollows and slopes make a scan on average (40 % sky, 60 % sun): the shader divides by it, so that near and far ground are equally bright
    if (own) even.push(1); else { let a = 0, b = 0; const D = P[1], n = (S >> 1) ** 2; for (let i = 0; i < n; i += 3) { const y = D[i * 4 + 3] ** 2, t = Math.min(Math.max((D[i * 4 + 2] / 255 - 0.05) / 0.57, 0), 1), k = 0.3 + 0.7 * t * t * (3 - 2 * t), u = (D[i * 4] / 255 * 4 - 2) * 0.9, v = (D[i * 4 + 1] / 255 * 4 - 2) * 0.9, c = 1 / Math.sqrt(1 + u * u + v * v); a += y; b += y * (0.4 * k + 0.6 * c * Math.min(1, 2 * k * k - 1 + 0.7 * c + 0.3)); } even.push(Math.min(a / b, 1.6)); }
    await new Promise(r => setTimeout(r, 0));
  }
  const full = a => LAYERS.map((_, i) => a[i] ?? 0); return { uDetailC: new THREE.ExternalTexture(texC), uDetailP: new THREE.ExternalTexture(texP), uEven: full(even), uDeep: full(names.map(n => by(n).deep ?? 0)) };
}
