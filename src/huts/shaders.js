// The look of the huts. One shader for stone, wood, metal and plaster, inside and outside; one for window glass; one for depth.
// Light of a point = sun (sharp map of the hut itself, everything else from light/), sky by the baked share, slopes around, and the sun patches that wander through the rooms (rooms.js).
import { INKED_GLSL } from '../gpu/phoneblocks.js';
export const ROOMS = 4, HOLES = 6;                                      // rooms and porches with moving bounced light, per hut
const HEAD = 'precision highp float; precision highp int; precision highp sampler2D; precision mediump sampler3D;\n';

// Everything that stands on the anchor: local coordinates keep their millimetres, world coordinates would lose them
const PLACE = /* glsl */`
uniform vec3 uAnchor, uRel;                                  // anchor of the hut in the world; the same seen from the camera (subtracted in double precision)
uniform mat4 uPose;                                          // moving part to local (doors, shutters)
`;
export const vertex = LIGHT => HEAD + LIGHT + PLACE + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix; in vec3 position, normal; in vec2 uv; in vec4 bake; out vec3 vL; centroid out vec3 vN; out vec2 vUv; centroid out vec4 vBake; out vec3 vThrough, vGlow; out vec4 vLand;
void main() { vec4 p = uPose * vec4(position, 1.0); vL = p.xyz; vN = mat3(uPose) * normal; vUv = uv; vBake = bake; vec3 d = p.xyz + uRel; d.y -= dot(d.xz, d.xz) * 6.757e-8; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * d, 1.0);
  // Air, light of the slopes and shade of the trees change over metres, not over pixels
  vec3 w = p.xyz + uAnchor; vGlow = air(vec3(0), w); vThrough = air(vec3(1), w) - vGlow; vLand = vec4(ltBounce(w, vec3(0)), 1.0 - canopyShade(w)); }`;

export const depthVertex = HEAD + PLACE + /* glsl */`
uniform mat4 viewMatrix, projectionMatrix; in vec3 position; in vec2 uv; out vec3 vL; out vec2 vUv; void main() { vec4 p = uPose * vec4(position, 1.0); vL = p.xyz; vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(p.xyz + uAnchor, 1.0); }`;
export const depthFragment = HEAD + /* glsl */`
uniform vec3 uSunAt; uniform sampler2D tColour; uniform float uCut; in vec3 vL; in vec2 vUv; out vec4 o;
void main() {
#ifdef CUT
  if (texture(tColour, vUv).a < uCut) discard;
#endif
  o = vec4(dot(vL, uSunAt), 0.0, 0.0, 1.0); }`;

// The same for the hut's own sun map, which also keeps the colour of what the sun meets
export const seenFragment = HEAD + INKED_GLSL + /* glsl */`
uniform vec3 uSunAt; uniform sampler2D tColour; uniform vec4 uBase; uniform float uCut; in vec3 vL; in vec2 vUv; layout(location = 0) out vec4 o; layout(location = 1) out vec4 oHue;
void main() { vec4 c = inked(texture(tColour, vUv));
#ifdef CUT
  if (c.a < uCut) discard;
#endif
  o = vec4(dot(vL, uSunAt), 0.0, 0.0, 1.0); oHue = vec4(sqrt(clamp(c.rgb * uBase.rgb, 0.0, 1.0)), 1.0); }`;

// ---- Sun: a sharp shadow map of the hut alone ----
const SUN = /* glsl */`
uniform sampler2D uHsFar; uniform highp SHADOWMAP uHsNear;       // height towards the sun (m) of the nearest thing; the same as depth for comparison
uniform mat3 uHsR; uniform vec4 uHsC, uHsZ;                  // local to light space; centre and 1 / width (0 = no map); middle of the depth range, 1 / its length, metres per texel
uniform vec3 uBoxC, uBoxH;                                   // box around everything in that map (local)
const vec2 HS_DISC[12] = vec2[](vec2(-0.326, -0.406), vec2(-0.840, -0.074), vec2(-0.696, 0.457), vec2(-0.203, 0.621), vec2(0.962, -0.195), vec2(0.473, -0.480), vec2(0.519, 0.767), vec2(0.185, -0.893), vec2(0.507, 0.064), vec2(0.896, 0.412), vec2(-0.322, -0.933), vec2(-0.792, -0.598));
// Where the ray towards the sun leaves the box: there the maps of light/ know only what is around the hut, not the hut itself
vec3 hsLeave(vec3 L) { vec3 d = uSunDir; d += vec3(1e-5) * vec3(lessThan(abs(d), vec3(1e-5))); vec3 a = (uBoxC + sign(d) * uBoxH - L) / d; return L + uSunDir * clamp(min(a.x, min(a.y, a.z)), 0.0, 60.0); }
float hsWide = 1.0;                                          // rooms: old panes scatter the beam a little, so its edge is softer than the sun alone makes it
// x: share of the sun that the hut lets through, y: 1 = the map covers this point
vec2 hsSun(vec3 L, vec3 n, float foot) {
  if (uHsC.w <= 0.0) return vec2(1.0, 0.0); float t = uHsZ.z, slope = 1.0 - max(dot(n, uSunDir), 0.0); vec3 q = uHsR * (L + n * t * (0.8 + 2.2 * slope)) - vec3(uHsC.xy, 0.0); vec2 uv = q.xy * uHsC.w + 0.5; vec2 e = abs(uv - 0.5); float cover = 1.0 - smoothstep(0.485, 0.497, max(e.x, e.y)); if (cover <= 0.0) return vec2(1.0, 0.0);
  vec3 m = uHsR * n; vec2 tilt = -m.xy / max(m.z, 0.2);                       // the lit surface itself rises and falls below the wide filter
  float far = 0.0, hits = 0.0, reach = 0.035 * hsWide, look = reach * uHsC.w; for (int i = 0; i < 8; i++) { float h = textureLod(uHsFar, uv + HS_DISC[i] * look, 0.0).r - q.z - max(dot(tilt, HS_DISC[i]), 0.0) * reach; if (h > 0.008) { far += h; hits += 1.0; } }
  if (hits < 0.5) return vec2(1.0, cover); if (hits > 7.5 && far < 40.0) return vec2(0.0, cover);        // most points are plainly in the sun or in the shade
  float r = max(clamp(hits > 0.0 ? far / hits * 0.0058 * hsWide : 0.0, 0.9 * t, 0.045 * hsWide), foot * 0.6) * uHsC.w, z = (uHsZ.x - q.z) * uHsZ.y + 0.5 - t * 0.6 * uHsZ.y, s = 0.0;
  if (hsWide > 1.2) {      // a wide edge needs more looks; evenly spread they lie closer than a texel across any edge, so there are no steps and no grain
    for (int i = 0; i < 32; i++) { float b = 2.3999632 * float(i); vec2 p = vec2(cos(b), sin(b)) * sqrt((float(i) + 0.5) / 32.0); s += shadowTap(uHsNear, vec3(uv + p * r, z - dot(tilt, p) * r / uHsC.w * uHsZ.y)); } return vec2(s / 32.0, cover); }
  for (int i = 0; i < 12; i++) s += shadowTap(uHsNear, vec3(uv + HS_DISC[i] * r, z - dot(tilt, HS_DISC[i]) * r / uHsC.w * uHsZ.y)); return vec2(s / 12.0, cover);
}
// Sun that reaches a point of the hut, 0..1
float hutSun(vec3 L, vec3 n, float foot) {
  vec2 h = hsSun(L, n, foot); if (h.y >= 1.0 && h.x <= 0.0) return 0.0; float a = h.y > 0.0 ? h.x * sunVisible(hsLeave(L) + uAnchor, n, 0.0) : 0.0; return h.y < 1.0 ? mix(sunVisible(L + uAnchor, n, 0.0), a, h.y) : a;
}
`;
// ---- Rooms ----
const ROOM = /* glsl */`
uniform vec4 uRoomC[${ROOMS}], uRoomH[${ROOMS}], uRoomK[${ROOMS}];          // centre + floor height .. (x, y0, z, height); half sizes and rotation (hx, hz, cos, sin); sky share with the doors as they are, 1 = indoors, -, -
uniform sampler2D uRoomTex; uniform float uRoomN; uniform vec4 uHole[${HOLES}]; uniform vec3 uHoleN[${HOLES}]; uniform vec3 uHoleS[${HOLES}];      // windows and doors: middle, area; into the room; half width, half height, depth of the wall
vec3 roomAt(int i, vec3 L) { vec4 c = uRoomC[i], h = uRoomH[i]; vec2 d = L.xz - c.xz; return vec3((d.x * h.z + d.y * h.w) / h.x, (L.y - c.y) / c.w * 2.0 - 1.0, (d.y * h.z - d.x * h.w) / h.y); }      // -1..1 inside
float roomIn(int i, vec3 q) { vec2 e = 1.0 + 0.30 / uRoomH[i].xy; vec2 a = 1.0 - smoothstep(1.0 + 0.4 * (e - 1.0), e, abs(q.xz)); return a.x * a.y * smoothstep(-1.35, -1.12, q.y) * (1.0 - smoothstep(1.2, 1.9, q.y)); }
vec4 roomTap(int i, vec3 q, float kind) { vec2 a = clamp(q.xz * 0.5 + 0.5, 0.0, 1.0) * 7.0 + 0.5; float y = clamp(q.y * 0.5 + 0.5, 0.0, 1.0) * 3.0, k = min(floor(y), 2.0); vec2 at = vec2(a.x + kind * 32.0, a.y + float(i) * 8.0), s = 1.0 / vec2(64.0, ${ROOMS * 8 + 1}.0); return mix(textureLod(uRoomTex, (at + vec2(k * 8.0, 0)) * s, 0.0), textureLod(uRoomTex, (at + vec2(k * 8.0 + 8.0, 0)) * s, 0.0), y - k); }
// For models without a bake: a dark room, a porch in half shade
float roomGuess(vec3 L, vec3 n) { float g = 1.0; for (int i = 0; i < int(uRoomN); i++) { vec3 q = roomAt(i, L); g *= mix(1.0, uRoomK[i].y > 0.5 ? 0.045 : 0.6, roomIn(i, vec3(q.x, n.y < 0.25 && q.y < 4.0 ? min(q.y, 1.0) : q.y, q.z)) * (1.0 - smoothstep(0.2, 0.4, n.y) * step(0.95, q.y))); } return g; }
// Bounced sunlight of the room (irradiance on n); dim: how far closed doors take away sky light here
vec3 roomLight(vec3 L, vec3 n, float open, out float dim) {
  vec3 sum = vec3(0); dim = 1.0; for (int i = 0; i < int(uRoomN); i++) { vec3 q = roomAt(i, L); float k = roomIn(i, q); if (k <= 0.0) continue; float in_ = uRoomK[i].y; k *= mix(1.0, 1.0 - smoothstep(0.35, 0.6, open), in_); dim *= mix(1.0, uRoomK[i].x, k * in_);
    vec4 f = roomTap(i, q, 0.0); vec3 d = roomTap(i, q, 1.0).xyz / max(dot(f.rgb, vec3(0.3333)), 1e-6); float r = clamp(length(d), 1e-3, 0.95), c = 0.5 + 0.5 * dot(n, d) / r, m = (1.0 - r) / (1.0 + r); sum += k * f.rgb * 0.25 * (m + (1.0 - m) * (2.0 + 2.0 * r) * pow(max(c, 0.0), 1.0 + 2.0 * r)); }
  return sum;
}
`;
// ---- What a mirror sees: sky above the skyline, slopes below it ----
const AROUND = /* glsl */`
uniform float uLine[65], uSkyShare;                          // sine of the skyline's elevation, north by east; share of the sky above the mountains
float skyline(vec3 d) { float a = atan(d.x, -d.z) * 10.185916; a = a < 0.0 ? a + 64.0 : a; int i = int(min(a, 63.99)); return mix(uLine[i], uLine[i + 1], a - float(i)); }
vec3 landLight(vec3 w, vec3 d) { return ltBounce(w, d) * 0.31830989 * mix(1.0, 2.0, smoothstep(-0.7, 0.1, d.y)); }
vec3 around(vec3 w, vec3 d, float sigma) { float h = skyline(d); vec3 a = normalize(vec3(d.x, max(d.y, 0.02), d.z)); return mix(landLight(w, d), mirrorSky(a, sigma), smoothstep(h - 0.006 - sigma, h + 0.006 + sigma, d.y)); }
`;
const NOISE = /* glsl */`
float hh(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec4 vng(vec3 p) { vec3 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f), d = 6.0 * f * (1.0 - f); float a = hh(i), b = hh(i + vec3(1, 0, 0)), c = hh(i + vec3(0, 1, 0)), e = hh(i + vec3(1, 1, 0)), g = hh(i + vec3(0, 0, 1)), h = hh(i + vec3(1, 0, 1)), k = hh(i + vec3(0, 1, 1)), l = hh(i + vec3(1, 1, 1));
  float x = mix(mix(mix(a, b, u.x), mix(c, e, u.x), u.y), mix(mix(g, h, u.x), mix(k, l, u.x), u.y), u.z); return vec4(x, d * vec3(mix(mix(b - a, e - c, u.y), mix(h - g, l - k, u.y), u.z), mix(mix(c - a, e - b, u.x), mix(k - g, l - h, u.x), u.z), mix(mix(g - a, h - b, u.x), mix(k - c, l - e, u.x), u.y))); }
float vn(vec3 p) { vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(hh(i), hh(i + vec3(1, 0, 0)), f.x), mix(hh(i + vec3(0, 1, 0)), hh(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hh(i + vec3(0, 0, 1)), hh(i + vec3(1, 0, 1)), f.x), mix(hh(i + vec3(0, 1, 1)), hh(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
`;
const FADE = /* glsl */`
#ifdef FADE
uniform float uFade; void fade() { float g = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715)))); if (uFade >= 0.0 ? g > uFade : g < 1.0 + uFade) discard; }       // two halves that fit together: f and f - 1
#else
void fade() {}
#endif
`;
const VOX = /* glsl */`
// ---- What stands in the room, as a coarse 3D picture (rooms.js) ----
uniform sampler3D uVox; uniform vec4 uVoxC, uVoxS;      // corner and on; scale and cell (m)
vec3 voxAt(vec3 L) { vec2 d = L.xz - uVoxC.xz; vec4 h = uRoomH[0]; return vec3((d.x * h.z + d.y * h.w) * uVoxS.x + 0.5, (L.y - uVoxC.y) * uVoxS.y, (d.y * h.z - d.x * h.w) * uVoxS.z + 0.5); }
float filled(vec3 L, float lod) { return min(textureLod(uVox, voxAt(L), lod).r * exp2(lod) * 0.9, 1.0); }`;
// How the light finds its way, for the pass that fills uVis
export const VIS = { x: 40, y: 20, z: 40 };
export const SIGHT = 'precision mediump sampler3D; uniform vec4 uRoomH[' + ROOMS + '];\n' + VOX + /* glsl */`
// Share of a light (its size in m) that gets past the furniture
float through(vec3 L, vec3 to, float size, float stop) {
  vec3 d = to - L; float r = length(d), far = r - min(stop, 0.55 * r), free = 1.0; if (uVoxC.w < 0.5 || far < 0.02) return 1.0; d /= r; float from = min(0.15, 0.3 * far), gap = (far - from) / 14.0;      // points of the table that lie in a wall look out of it
 
  for (int i = 0; i < 14; i++) { float t = from + (float(i) + 0.5) * gap; free *= 1.0 - 0.80 * filled(L + d * t, clamp(log2(max(size * t / r, 0.9 * gap) / uVoxS.w), 0.0, 2.5)); } return free;
}`;
export const LIGHTS = (LIGHT, SKY) => HEAD + LIGHT + SKY + PLACE + SUN + ROOM + AROUND + NOISE;

export const fragment = (LIGHT, SKY) => LIGHTS(LIGHT, SKY) + FADE + INKED_GLSL + /* glsl */`
uniform sampler2D tColour, tBump, tOrm; uniform vec4 uBase, uPbr; uniform vec4 uKind;         // uPbr: metal, roughness, bump, occlusion; uKind: mineral grain, wood grain, lets light through, cut
uniform vec4 uFire[2]; uniform float uClock; uniform highp SHADOWMAP uFireMap; uniform mat4 uFireM; uniform vec4 uFireK;
// Share of the open fire that a point sees; flames are half a metre wide, so the edges are soft
float fireSeen(vec3 L, vec3 n, vec3 d) {
  if (uFireK.x < 0.5) return 1.0; vec4 c = uFireM * vec4(L + n * 0.025 + d * 0.03, 1.0); if (c.w < 0.05) return 0.0; vec3 q = c.xyz / c.w * 0.5 + 0.5; if (abs(q.x - 0.5) > 0.5 || abs(q.y - 0.5) > 0.5) return 0.0; float s = 0.0;
  for (int i = 0; i < 24; i++) { float b = 2.3999632 * float(i); s += shadowTap(uFireMap, vec3(q.xy + vec2(cos(b), sin(b)) * sqrt((float(i) + 0.5) / 24.0) * 0.013 + uFireK.yz, q.z)); } return s / 24.0;
}
${VOX}
uniform vec4 uLamp, uLampK, uSoot;      // lamp and its strength; shade above it, windows and doors in use, 1 = the sun can come in through one of them, -; open hearth and how sooty
// Corners, the dark under tables, benches and beds, the line where wall and roof meet
float nook(vec3 L, vec3 n) { return uVoxC.w < 0.5 ? 1.0 : (1.0 - 0.48 * filled(L + n * 0.19, 0.0)) * (1.0 - 0.62 * filled(L + n * 0.72, 2.0)); }
// Which windows a point sees past the furniture, and whether it sees lamp and stove: worked out once per hut (rooms.js), here only looked up
uniform sampler2D uVis; vec4 sight(vec3 L, float kind) { vec3 q = clamp(voxAt(L), 0.0, 1.0) * vec3(${VIS.x - 1}.0, ${VIS.y - 1}.0, ${VIS.z - 1}.0); float k = min(floor(q.y), ${VIS.y - 2}.0), y = q.y - k; vec2 s = 1.0 / vec2(${VIS.x * 10}.0, ${VIS.z * 4}.0), a = q.xz + 0.5; vec2 A = vec2(mod(k, 5.0) + 5.0 * kind, floor(k / 5.0)), B = vec2(mod(k + 1.0, 5.0) + 5.0 * kind, floor((k + 1.0) / 5.0)); return uVoxC.w < 0.5 ? vec4(1) : mix(textureLod(uVis, (A * ${VIS.x}.0 + a) * s, 0.0), textureLod(uVis, (B * ${VIS.x}.0 + a) * s, 0.0), y); }
// Windows and door: light from them on n, the sun patch of each on what lies right beside it, and their gleam on smooth surfaces
float holes(vec3 L, vec3 n, vec3 g, vec3 v, float a2, out vec3 near_, out float shine) {
  float soft = 0.0; near_ = vec3(0); shine = 0.0; vec3 m = reflect(-v, n); vec4 S = sight(L + g * 0.17, 0.0);
  int N = int(uLampK.y); for (int i = 0; i < N; i++) {
    float A = uHole[i].w; if (A <= 0.0) continue; vec3 d = uHole[i].xyz - L; float r2 = dot(d, d); d /= sqrt(r2) + 1e-3; float face = max(-dot(uHoleN[i], d), 0.0), see = A * face / (3.1416 * r2 + A);
    if (see > 0.0015) { float t = i < 4 ? S[i] : 1.0, w2 = see + 1e-4; soft += see * t * max(0.12 + 0.88 * dot(n, d), 0.0); shine += t * w2 / (w2 + a2) * exp(-(2.0 - 2.0 * dot(m, d)) / (w2 + a2)); }
    if (uLampK.z < 0.5) continue; vec3 F = texelFetch(uRoomTex, ivec2(i * 2 + 1, ${ROOMS * 8}), 0).rgb; if (F.g > 1e-5) { F = mix(F, vec3(dot(F, vec3(0.2126, 0.7152, 0.0722))), 0.35); vec4 q = texelFetch(uRoomTex, ivec2(i * 2, ${ROOMS * 8}), 0); vec3 e = q.xyz - L; float s2 = dot(e, e), R = q.w * q.w + 0.02; near_ += F * (0.06 + 0.94 * max(dot(n, e) / sqrt(s2 + 0.01), 0.0)) * 0.3183 * (1.0 / (s2 + R) - 1.0 / (s2 + R + 1.1)); }
  } return soft;
}
in vec3 vL; centroid in vec3 vN; in vec2 vUv; centroid in vec4 vBake; in vec3 vThrough, vGlow; in vec4 vLand; out vec4 o;
vec3 bump(vec3 n, vec2 t, float k) {
  vec3 a = dFdx(vL), b = dFdy(vL); vec2 s = dFdx(vUv), u = dFdy(vUv); vec3 c = cross(b, n), d = cross(n, a), T = c * s.x + d * u.x, B = c * s.y + d * u.y; float m = max(dot(T, T), dot(B, B)); if (m <= 1e-20) return n; m = 1.0 / sqrt(m);
  float z = sqrt(max(1.0 - dot(t, t), 0.0)); return normalize(T * m * t.x * k - B * m * t.y * k + n * z);
}
// Where lamp and fire can shine: inside the walls and under the roof, and in the depth of windows and doors. Only on faces that look into the room: a gap in the wall outside or the roof from above must not glow
float fireRoom(vec3 L, vec3 g, float sky) {
  float s = 0.0; for (int i = 0; i < int(uRoomN); i++) if (uRoomK[i].y > 0.5) {
    vec3 q = roomAt(i, L); vec4 h = uRoomH[i]; vec2 a = (abs(q.xz) - 1.0) * h.xy, n = vec2(g.x * h.z + g.z * h.w, g.z * h.z - g.x * h.w) * -sign(q.xz); float m = max(a.x, a.y);
    if (uBase.a < 0.75 && q.y > 0.2) continue;      // slabs of the roof: their joints are dark like a room
    s = max(s, (1.0 - smoothstep(0.04, 0.12, m)) * step(-1.3, q.y) * step(q.y, 3.5) * (m > -0.04 ? smoothstep(-0.5, -0.2, a.x > a.y ? n.x : n.y) : 1.0) * (q.y > 0.95 ? (1.0 - smoothstep(0.2, 0.4, g.y)) * (1.0 - smoothstep(0.04, 0.16, sky)) : q.y > 0.1 ? (1.0 - smoothstep(0.2, 0.4, g.y) * smoothstep(0.04, 0.12, sky)) * (1.0 - smoothstep(0.10, 0.25, sky)) : 1.0)); }
  for (int i = 0; i < int(uLampK.y) && s < 1.0; i++) { vec3 N = uHoleN[i], d = L - uHole[i].xyz, z = uHoleS[i]; float deep = -dot(d, N); vec2 e = abs(vec2(d.x * N.z - d.z * N.x, d.y)) - z.xy; s = max(s, step(-0.05, deep) * (1.0 - smoothstep(z.z - 0.08, z.z, deep)) * (1.0 - smoothstep(0.02, 0.08, max(e.x, e.y))) * smoothstep(-0.5, -0.2, dot(g, N)) * (1.0 - smoothstep(0.2, 0.4, g.y) * smoothstep(0.45, 0.75, sky))); }
  return s;
}
void main() {
  fade(); vec3 w = vL + uAnchor, toEye = -(vL + uRel); float d = length(toEye); vec3 v = toEye / d; float foot = max(length(dFdx(vL)), length(dFdy(vL)));
  vec4 tex = inked(texture(tColour, vUv)) * uBase;
#ifdef CUT
  if (tex.a < uKind.w) discard;
#endif
  // The normal belongs to the side we look at, however the triangle is wound
  vec3 g = normalize(vN), flat_ = cross(dFdx(vL), dFdy(vL)); flat_ *= sign(dot(flat_, v)); float side = dot(g, flat_) < 0.0 ? -1.0 : 1.0; g *= side;
  vec3 orm = texture(tOrm, vUv).rgb; vec2 t = texture(tBump, vUv).rg * 2.0 - 1.0; vec3 n = bump(g, t * uPbr.z, 1.0), base = tex.rgb; float rough = clamp(orm.g * uPbr.y, 0.05, 1.0), metal = orm.b * uPbr.x, ao = mix(1.0, orm.r, uPbr.w);
  // Finer than any picture: grains of the stone, fibres of the wood, only right in front of the eye
  float near = 1.0 - smoothstep(0.0006, 0.0016, foot);
  if (near > 0.0 && uKind.x + uKind.y > 0.0) { if (uKind.x > 0.0) { vec4 q = vng(vL * 420.0); base *= 1.0 + near * uKind.x * (0.45 * (q.x - 0.5) + 0.35 * smoothstep(0.72, 0.92, q.x) - 0.06); vec3 e = q.yzw * 0.5; n = normalize(n - (e - n * dot(e, n)) * 0.5 * near * uKind.x); }
    else { vec2 p = vUv * vec2(textureSize(tColour, 0)) * vec2(0.9, 0.9); base *= 1.0 + near * uKind.y * 0.22 * (vn(vec3(p, 1.0)) - 0.5); } }
  // What the bake knows: share of the sky that lights this point, and whether we stand under the open sky or in a room
  vec3 k = vBake.rgb * vBake.rgb; float up = 0.5 + 0.5 * g.y, G = roomGuess(vL, g), room_ = 1.0 - smoothstep(0.06, 0.5, G); if (vBake.a < 0.5) k.r *= G;
  // Rooms: an 8 bit bake is only noise near zero, and light that has bounced more often than the bake follows it is added
  if (vBake.a < 0.5) k.r = mix(k.r, 0.0, room_); else if (vBake.a < 0.9) k.r *= mix(1.0, smoothstep(0.006, 0.030, k.r), room_);
  vec3 near_ = vec3(0); float shine = 0.0, dark_ = 1.0;
  if (room_ > 0.0) {
    float id = vBake.g, y = dot(base, vec3(0.2126, 0.7152, 0.0722)), wear = uKind.y > 0.0 || uSoot.w > 0.0 ? vn(vL * vec3(2.6, 3.4, 2.6) + id * 9.0) : 0.5; vec3 was = base;
    if (uKind.y > 0.0) {
      if (base.b > base.r * 1.6 || base.g > base.r * 1.9) { base = mix(vec3(y), base, 0.70) * (1.20 + 0.30 * wear) + 0.012; base = mix(base, vec3(0.30, 0.27, 0.22), 0.16 * smoothstep(0.60, 0.95, wear)); rough = clamp(rough * (0.62 + 0.25 * wear), 0.22, 1.0); }      // brushed enamel paint, thin and rubbed in places
      else { base = mix(vec3(y), base, 0.74 + 0.10 * id) * (1.0 + 0.42 * (id - 0.5)) * mix(vec3(1.05, 1.0, 0.92), vec3(0.96, 1.0, 1.07), fract(id * 7.31)); base *= 0.84 + 0.30 * wear; base *= 1.0 - 0.30 * smoothstep(0.55, 0.95, wear);      // no two boards alike; hands and pots leave dark places
        rough = clamp(rough * mix(1.0, 0.60, smoothstep(0.35, 0.75, wear) * smoothstep(0.3, 0.9, g.y)), g.y > 0.5 ? 0.34 : 0.46, 1.0); } }      // tops of tables and benches are worn smooth
    if (uSoot.w > 0.0) { vec3 e = vL - uSoot.xyz; float up2 = max(e.y, 0.0), s = uSoot.w * exp(-dot(e.xz, e.xz) / (0.42 + 0.35 * up2)) * smoothstep(-0.2, 0.55, e.y) * (0.45 + 0.75 * wear) * exp(-0.35 * up2); base *= 1.0 - 0.75 * clamp(s, 0.0, 1.0) * vec3(0.92, 0.97, 1.0); }
    base = mix(was, base, room_); dark_ = mix(1.0, nook(vL, g), room_);
    float a = rough * rough; k.r = k.r * mix(1.0, 0.62 * dark_, room_) + room_ * (0.0035 * k.b * dark_ + 0.55 * holes(vL, normalize(mix(g, n, 0.7)), g, v, max(a * a, 0.002), near_, shine)); }
  float open = k.r / max(up, 0.15), out_ = smoothstep(0.10, 0.5, open), dim, free = clamp(open, 0.0, 1.0); vec3 room = roomLight(vL, n, open, dim) * mix(1.0, dark_, 0.8) + near_ * room_;
  float share = uSkyShare * vLand.w; vec3 E0 = ltSkyOnly(vec3(0, 1, 0)), land0 = vLand.rgb;
  // Snow lies where the sky is open; first in the joints, thick it hides everything
  // Stones lower than the snow is deep lie under it, sides and all: models marked with uBase.a = 0.5 carry the height above their ground in the bake's g (1 = 2 m)
  float deep, snowy = 0.0, lid = 0.0; if (uBase.a < 0.75 && k.g < 0.40 && k.r > 0.06) { float c1 = snow(w, vec3(0, 1, 0), share, deep), top = min(deep, 0.55) * (0.62 + 0.55 * vn(vL * 2.3) + 0.25 * vn(vL * 9.0)) * mix(0.45, 1.0, smoothstep(0.05, 0.55, g.y)); lid = c1 * smoothstep(top, top * 0.55, k.g * 2.0) * smoothstep(0.03, 0.12, deep); }
  if (lid > 0.0 || (k.r > 0.22 && g.y > 0.15)) {
    // its edge is as ragged as the terrain's, and thick snow no longer shows what lies under it
    vec3 rag = vec3(vn(vL * 7.0), vn(vL * 7.0 + 31.0), vn(vL * 23.0 + 7.0)) - 0.5; vec3 lie = normalize(g + vec3(0.40 * rag.x, 0.16 + 0.30 * rag.z, 0.40 * rag.y)); snowy = snow(w, lie, share, deep) * smoothstep(0.22, 0.60, k.r + 0.25 * rag.z) * smoothstep(0.22, 0.50, g.y + 0.2 * rag.x);
    if (lid > 0.0) { snowy = max(snowy, lid); g = normalize(mix(g, vec3(0, 1, 0), 0.86 * lid)); }
    if (snowy > 0.0) { float thick = smoothstep(0.02, 0.22, deep), low = clamp((1.0 - ao) * 1.2 + (1.0 - n.y) * 0.4, 0.0, 1.0); snowy = max(smoothstep(0.35 - 0.35 * low, 0.75 - 0.35 * low, snowy), lid); base = mix(base, vec3(0.83, 0.855, 0.88), snowy); n = normalize(mix(n, ltSnowNormal(w, normalize(g + vec3(0, 1.6 * thick, 0)), d * uLtAirAt.w), mix(0.9, 1.0, thick) * snowy)); rough = mix(rough, 0.85, snowy); metal *= 1.0 - snowy; ao = mix(ao, 1.0, snowy); } }
  vec3 sky = k.r * dim * share * (out_ > 0.0 ? mix(E0, ltSkyOnly(n) / max(0.5 + 0.5 * n.y, 0.25), out_) : E0), meadow = out_ > 0.0 ? ltBounce(w, n) : vec3(0), land = out_ <= 0.0 ? k.r * dim * 2.8 * land0 : mix(k.r * dim * 2.8 * land0, mix(meadow, vec3(dot(meadow, vec3(0.2126, 0.7152, 0.0722))), 0.35) * (0.35 + 0.65 * free) * mix(k.b, 1.0, 0.4), out_), E = (sky + land) * ao;
  // Indoors the eye soon takes blue window light for white; otherwise every board would look green
  E = mix(E, dot(E, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.015, 1.0, 0.965), 0.65 * (1.0 - out_)); vec3 pane = E / max(k.r * ao, 1e-4) * (0.55 * 0.3183 * shine * room_); E += room * mix(k.b, 1.0, 0.3 * room_) * ao;
  // Sun
  float nl = dot(n, uSunDir), gl = dot(g, uSunDir), s = 0.0; vec3 beam = ltSunAt(w.y); hsWide = 1.0 + 0.9 * room_; if (gl > 0.0 && nl > 0.0 && (room_ < 0.99 || uLampK.z > 0.5)) s = hutSun(vL, g, foot) * mix(1.0, clamp(nl * 1.6 + 2.0 * ao * ao - 1.0, 0.0, 1.0), 0.75) * smoothstep(0.0, 0.06, gl);
  vec3 diffuse = base * (1.0 - metal), c = diffuse * 0.31830989 * (beam * max(nl, 0.0) * s + E);
  if (uKind.z > 0.0 && gl < 0.0) c += diffuse * diffuse * 0.31830989 * uKind.z * beam * -gl * hutSun(vL, -g, foot);                          // cloth against the light
  float sky_ = vBake.a < 0.5 ? 0.0 : vBake.r * vBake.r;
  // Fire, if somebody lit it
  if (uFire[0].w + uFire[1].w > 0.0) { float in_ = fireRoom(vL, g, sky_); vec4 P = sight(vL + g * 0.17, 1.0); for (int i = 0; i < 2; i++) if (uFire[i].w > 0.0) { vec3 q = uFire[i].xyz - vL; float r2 = dot(q, q) + 0.04, r = sqrt(r2), direct = max(dot(n, q) / r, 0.0); if (r2 > 200.0) continue; direct *= direct <= 0.0 ? 0.0 : i == 0 && uFireK.x > 0.5 ? fireSeen(vL, g, q / r) : in_ * P[i + 1]; c += diffuse * 0.31830989 * vec3(1.0, 0.50, 0.18) * uFire[i].w * ((0.95 * direct + 0.04 * in_) / r2 + 0.018 * k.b * in_) * mix(ao, 1.0, 0.4) * mix(1.0, dark_, 0.6); } }
  // A lamp in the evening: bright below its shade, the rest of the room lives on what comes back from table and walls
  if (uLamp.w > 0.0) { float in_ = fireRoom(vL, g, sky_); vec3 q = uLamp.xyz - vL; float r2 = dot(q, q), r = sqrt(r2) + 1e-3, cut = 1.0 - uLampK.x * smoothstep(0.10, 0.34, -q.y / r); q /= r; float free = in_ > 0.0 && cut > 0.0 ? cut * in_ * sight(vL + g * 0.17, 1.0).x : 0.0, direct = max(dot(n, q), 0.0) * free; vec3 L = vec3(1.0, 0.61, 0.29) * uLamp.w; c += diffuse * 0.31830989 * L * (direct / (r2 + 0.01) + in_ * k.b * dark_ * (0.030 / (0.35 + r2) + 0.012)) * mix(ao, 1.0, 0.4);
    float a4 = max(rough * rough, 0.02); vec3 m = reflect(-v, n); c += (1.0 - metal) * L * (free * (0.03 + 0.4 * pow(1.0 - max(dot(n, v), 0.0), 5.0)) * 0.06 * exp(-(2.0 - 2.0 * dot(m, q)) / (a4 * a4 + 0.004)) / ((a4 * a4 + 0.004) * (r2 + 0.05))) * step(0.0, dot(g, q)); }
  // Shine: the sun's highlight and a mirror image of sky and slopes, dull where the surface is rough, dark where the hut is in the way
  vec3 F0 = mix(vec3(0.04), base, metal); float nv = clamp(dot(n, v), 0.02, 1.0), a = max(rough * rough, 0.003), a2 = a * a;
  if (shine > 0.0) c += pane * (F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - nv, 5.0)) * ao;      // the windows on worn wood, enamel and paint
  if (s > 0.0) { vec3 h = normalize(uSunDir + v); float nh = max(dot(n, h), 0.0), q = nh * nh * (a2 - 1.0) + 1.0, kk = (rough + 1.0) * (rough + 1.0) * 0.125; vec3 F = F0 + (1.0 - F0) * pow(1.0 - clamp(dot(h, v), 0.0, 1.0), 5.0); c += beam * s * max(nl, 0.0) * F * min(a2 / (3.14159265 * q * q), 60.0) / (4.0 * mix(max(nl, 0.02), 1.0, kk) * mix(nv, 1.0, kk)); }
  float matt = metal > 0.05 ? 0.0 : smoothstep(0.50, 0.66, rough), gone = metal > 0.05 ? 0.0 : smoothstep(0.80, 0.94, rough);
  if (gone < 1.0) {
    vec3 r = reflect(-v, n); float up2 = clamp(free * 1.3 - 0.15, 0.0, 1.0) * out_; vec3 here = E * 0.10; vec3 L = here; up2 *= smoothstep(-0.35, 0.05, dot(r, g)); if (up2 > 0.0) L = mix(here, mix(matt < 1.0 ? around(w, r, a * 0.75) : vec3(0), (ltSkyOnly(r) * share + 2.0 * land0) * 0.31830989, matt), up2);      // dull surfaces blur the picture beyond recognition
    vec4 q = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04); float e = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; vec2 ab = vec2(-1.04, 1.04) * e + q.zw; c += L * (F0 * ab.x + ab.y) * mix(1.0, ao, 0.7) * (1.0 - snowy * 0.8) * (1.0 - gone);
  }
  // One bad number would spread over the whole picture through glow and exposure
  if (!(dot(c, vec3(1)) < 1e6)) c = vec3(0); o = vec4(c * vThrough + vGlow, 1.0);
}`;

export const glass = (LIGHT, SKY) => LIGHTS(LIGHT, SKY) + FADE + /* glsl */`
uniform vec4 uBase; uniform float uIndoor, uWave; in vec3 vL; centroid in vec3 vN; in vec2 vUv; centroid in vec4 vBake; out vec4 o;
void main() {
  fade(); vec3 w = vL + uAnchor, v = normalize(-(vL + uRel)), n = normalize(vN); if (dot(n, v) < 0.0) n = -n;
  // Panes are never quite flat: the mirror image swims a little, more in old glass
  vec3 p = vL * 7.0; vec3 e = vec3(vn(p + vec3(0.2, 0, 0)), vn(p + vec3(0, 0.2, 0)), vn(p + vec3(0, 0, 0.2))) - vn(p); vec3 m = normalize(n + (e - n * dot(e, n)) * uWave);
  float c = clamp(dot(m, v), 0.02, 1.0), F = 0.04 + 0.96 * pow(1.0 - c, 5.0); F = 2.0 * F / (1.0 + F); vec3 r = reflect(-v, m); vec3 k = vBake.rgb * vBake.rgb; k.r = min(k.r, max(roomGuess(vL, n), 0.02)); float lit = smoothstep(0.03, 0.22, k.r), in_ = max(uIndoor, 1.0 - lit);
  // The slopes in the mirror: woods and meadows as broad patches, no real picture
  float az = atan(r.x, -r.z), wood = vn(vec3(az * 9.0, r.y * 22.0, 3.0)) * 0.6 + vn(vec3(az * 34.0, r.y * 40.0, 8.0)) * 0.4, below = 1.0 - smoothstep(-0.01, 0.01, r.y - skyline(r));
  float dim; vec3 room = roomLight(vL, n, 0.0, dim), seen = around(w, r, 0.0); seen = mix(seen, mix(vec3(dot(seen, vec3(0.2126, 0.7152, 0.0722))), seen, 0.45) * (0.45 + 1.1 * smoothstep(0.3, 0.75, wood)) + 0.03 * ltSkyOnly(vec3(0, 1, 0)), below); vec3 mirror = mix(seen, room * 0.08 + k.r * 0.02 * ltSkyOnly(vec3(0, 1, 0)), in_);
  float s = hutSun(vL + n * 0.02, uSunDir, 0.0); vec3 beam = ltSunAt(w.y); float g = max(dot(r, uSunDir), 0.0); mirror += beam * s * (1.0 - in_) * 900.0 * smoothstep(0.99990, 0.99999, g);
  float dust = 0.010 + 0.05 * vn(vL * 3.0) * vn(vL * 11.0); vec3 film = vec3(0.35, 0.34, 0.31) * 0.31830989 * dust * (beam * s * abs(dot(n, uSunDir)) + ltSkyOnly(n) * 0.5 * lit + room * 0.3);
  float cover = F + dust + 0.05; o = vec4(air((mirror * F + film) / cover, w) * cover, cover);
}`;
