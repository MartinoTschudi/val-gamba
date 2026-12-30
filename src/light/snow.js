// Snow as it lies in the mountains. Every place has its own snow line: the season's, lowered by hollows and shelter from wind (weights fitted to the snow left on 28 June 2024, tools/pipeline/light_snow.py),
// raised by the sun of the past weeks and under trees. Walls shed it; at its lower edge it breaks up along the fall line, first over ribs, last in the runnels.
export const SNOW_GLSL = /* glsl */`
uniform vec4 uLtMelt;      // mean sunlight of the last weeks (direction times strength), depth of snow gained per 1000 m above the snow line (m)
float ltHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ltNoise(vec2 p) { vec2 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t); return mix(mix(ltHash(i), ltHash(i + vec2(1, 0)), t.x), mix(ltHash(i + vec2(0, 1)), ltHash(i + vec2(1, 1)), t.x), t.y); }
// Metres by which the snow line lies lower here because of the shape of the ground: 2 m map in the valley, 16 m map to 8 km
float ltDrift(vec3 w, float gather) {
  if (ltInCore(w.xz)) return (gather * 255.0 - 128.0) * 5.0; float m = max(abs(w.x), abs(w.z)); if (m > 8100.0) return 0.0;
  vec2 q = (w.xz + 8192.0) / 16.0; float east = step(512.0, q.x); q.x = clamp(q.x - 512.0 * east, 1.0, 511.0); return ltGround(vec3(vec2(2048.0 + q.x, q.y + 1024.0 * east) / LT_FULL, 1)) * smoothstep(8100.0, 7000.0, m);
}
// Noise drawn out down the slope: ribs and runnels. Two of four fixed directions are blended, so nothing swims.
float ltRibs(vec2 p, vec3 n, float size, float seed) {
  float a = atan(n.z, n.x) * 1.27323954, k = floor(a), t = a - k; t = smoothstep(0.25, 0.75, t); float a0 = k * 0.78539816, a1 = a0 + 0.78539816; vec2 d0 = vec2(cos(a0), sin(a0)), d1 = vec2(cos(a1), sin(a1));
  return mix(ltNoise(vec2(dot(p, d0) * 0.22, dot(p, vec2(-d0.y, d0.x))) / size + seed), ltNoise(vec2(dot(p, d1) * 0.22, dot(p, vec2(-d1.y, d1.x))) / size + seed), t);
}
// Ledges on a wall: noise over height and the way along the wall, four times longer than high and dipping a little. -0.5..0.5
float ltLedges(vec3 w, vec3 n, float size, float seed) {
  float t = smoothstep(0.35, 0.65, abs(n.x) / max(abs(n.x) + abs(n.z), 1e-3)); vec2 a = vec2(w.x * 0.25, w.y + 0.22 * w.x), b = vec2(w.z * 0.25, w.y - 0.15 * w.z); return mix(ltNoise(a * 4.0 / size + seed), ltNoise(b * 4.0 / size + seed), t) - 0.5;
}
// Noise with its slope: value, d/dx, d/dy
vec3 ltNoiseD(vec2 p) {
  vec2 i = floor(p), t = p - i, w = t * t * (3.0 - 2.0 * t), d = 6.0 * t * (1.0 - t); float a = ltHash(i), b = ltHash(i + vec2(1, 0)), c = ltHash(i + vec2(0, 1)), e = ltHash(i + vec2(1, 1));
  return vec3(mix(mix(a, b, w.x), mix(c, e, w.x), w.y), d.x * mix(b - a, e - c, w.y), d.y * mix(c - a, e - b, w.x));
}
// The surface of the snow: drifts of 9 m, wind ripples of 1.4 m and 0.35 m drawn out across the west wind. shade() applies it by itself to everything as bright as snow.
vec3 ltSnowNormal(vec3 w, vec3 n, float pix) {
  if (pix > 1.8) return n; vec2 p = vec2(dot(w.xz, vec2(0.94, 0.34)), dot(w.xz, vec2(-0.34, 0.94))), g = vec2(0); vec3 a = ltNoiseD(p * vec2(0.11, 0.05) + 31.0), q; float bend = a.x * 2.6;
  g += a.yz * vec2(0.11, 0.05) * 0.62 * smoothstep(1.8, 0.6, pix);
  if (pix < 0.35) { q = ltNoiseD(p * vec2(0.72, 0.21) + vec2(bend, 7.0)); g += q.yz * vec2(0.72, 0.21) * 0.100 * (0.35 + a.x) * smoothstep(0.35, 0.12, pix); }
  if (pix < 0.09) { q = ltNoiseD(p * vec2(2.9, 0.75) + vec2(bend * 3.0, 3.0)); g += q.yz * vec2(2.9, 0.75) * 0.018 * smoothstep(0.35, 0.75, a.x + 0.25) * smoothstep(0.09, 0.03, pix); }
  if (pix < 0.012) { q = ltNoiseD(w.xz * 41.0); g += q.yz * 0.05 * smoothstep(0.012, 0.004, pix); }
  g = vec2(g.x * 0.94 - g.y * 0.34, g.x * 0.34 + g.y * 0.94); return normalize(n - vec3(g.x, 0.0, g.y) * smoothstep(0.3, 0.75, n.y));
}
// 0..1 cover for the season and, in depth, how thick it lies (m)
float snow(vec3 world, vec3 n, float skyVis, out float depth) {
  depth = 0.0; float above = world.y - uSnowLine; if (above < -900.0) return 0.0;
  vec4 c = ltCover(world); float pix = distance(world, uCamera) * uLtAirAt.w, slope = 1.0 - n.y, up = above + ltDrift(world, c.b);
  up -= 1100.0 * (max(dot(n, uLtMelt.xyz), 0.0) - 0.92 * uLtMelt.y) * (0.4 + 0.6 * skyVis) + 160.0 * c.g; if (up < -420.0) return 0.0;
  // Patches: broad ones by chance, then ribs down to what one pixel can hold
  float a = ltNoise(world.xz * 0.013) - 0.5, r = 0.0, w = smoothstep(0.03, 0.18, slope); r += (mix(ltNoise(world.xz * 0.045 + 7.0), ltRibs(world.xz, n, 14.0, 3.0), w) - 0.5) * smoothstep(9.0, 3.0, pix);
  if (pix < 6.0) r += 0.62 * (mix(ltNoise(world.xz * 0.19 + 3.0), ltRibs(world.xz, n, 4.1, 11.0), w) - 0.5) * smoothstep(6.0, 2.0, pix); if (pix < 1.6) r += 0.42 * (ltNoise(world.xz * 0.71) - 0.5) * smoothstep(1.6, 0.5, pix); if (pix < 0.4) r += 0.30 * (ltNoise(world.xz * 2.9) - 0.5) * smoothstep(0.4, 0.1, pix);
  up += 170.0 * a + 230.0 * r;
  // Walls: the more has fallen, the steeper it clings
  float hold = 0.5 * smoothstep(100.0, 1100.0, up), wall = smoothstep(0.82, 0.60, n.y) * smoothstep(0.0, 250.0, up), l = 0.0, blur = 0.0;
  // On rock it lies on the ledges and runs out in streaks between them. What is smaller than a pixel widens the change from white to rock instead.
  if (wall > 0.0) { float a1 = smoothstep(2.4, 0.8, pix), a2 = smoothstep(0.8, 0.25, pix), a3 = smoothstep(0.22, 0.07, pix); l = 0.40 * a1 * ltLedges(world, n, 7.0, 5.0); if (a2 > 0.0) l += 0.34 * a2 * ltLedges(world, n, 2.1, 19.0); if (a3 > 0.0) l += 0.22 * a3 * ltLedges(world, n, 0.6, 37.0); l *= wall; blur = wall * (0.10 * (1.0 - a1) + 0.07 * (1.0 - a2)); }
  float steep = smoothstep(0.50 - 0.10 * hold - blur, 0.76 - 0.18 * hold + blur, n.y + 0.20 * r + l); up = mix(-150.0, up, steep);
  depth = max(uLtMelt.w * up * 0.001, 0.0) * steep; float soft = clamp(pix * 9.0, 26.0, 90.0); return smoothstep(-soft, soft, up) * smoothstep(0.02, 0.4, steep);
}
`;
