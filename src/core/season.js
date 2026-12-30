// What the date means for the valley: snow line, larch gold, leaves, and the colour of the turf. Smooth curves through typical dates for the southern slope of the Alps.
// Snow line from the climate normals of nearby stations (mean snow depth over altitude); see docs/SOURCES.md.
const curve = (pts) => d => {                              // periodic, monotone between points
  d = ((d % 365) + 365) % 365; let i = pts.findIndex(p => p[0] > d); const b = i < 0 ? pts[0] : pts[i], a = i <= 0 ? pts[pts.length - 1] : pts[i - 1];
  const span = (b[0] - a[0] + 365) % 365 || 365, t = ((d - a[0] + 365) % 365) / span, s = t * t * (3 - 2 * t); return a[1] + (b[1] - a[1]) * s;
};
const snow = curve([[15, 950], [60, 1050], [95, 1500], [125, 1950], [150, 2350], [180, 2850], [215, 3400], [255, 3200], [285, 2600], [310, 2050], [335, 1450], [355, 1100]]);
const green = curve([[60, 0], [120, 0.15], [155, 0.8], [180, 1], [235, 1], [270, 0.55], [300, 0.1], [330, 0]]);      // meadows
const gold = curve([[250, 0], [270, 0.15], [288, 0.85], [300, 1], [315, 0.8], [330, 0.2], [340, 0]]);                // larch needles turn, then fall
const larch = curve([[96, 0], [112, 0.5], [124, 1], [300, 1], [318, 0.6], [335, 0.05], [345, 0]]);                  // share of needles on the larch
const leaves = curve([[110, 0], [140, 0.6], [155, 1], [275, 1], [295, 0.6], [315, 0.08], [325, 0]]);                 // birch, beech, alder

// ---- Turf: ground and blades ask the same function, so that they always agree ----
// uTurf: the day as the year grows (x), as it fades (y), how far the snow has pressed the dead grass down (z)
export const seasonUniforms = { uTurf: { value: { x: 196, y: 196, z: 0 } } };
export function seasonOf(date) {
  const d = (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 864e5 + 1, T = seasonUniforms.uTurf.value; T.x = d < 225 ? d : 365; T.y = d < 225 ? 0 : d; T.z = d < 60 ? 1 : d < 225 ? 1 : Math.min(Math.max((d - 312) / 40, 0), 1);
  return { day: d, snowLine: snow(d), green: green(d), autumn: d < 200 ? 1 - Math.min(Math.max((d - 60) / 60, 0), 1) : 1 - green(d),      // autumn colours of leaves and heath: gone when the snow melts, not the opposite of green in spring
    larchGold: gold(d), larchNeedles: larch(d), leaves: leaves(d) };
}
// Spring climbs 24 m a day, autumn comes down 38 m a day. At 2200 m the turf is straw until mid June, green in July, shows the first yellow in the last days of August and is straw by mid October.
// The survey was flown in June and July: it holds the full green of summer already. Measured at 18 places against photographs of July to September, living green came out half as strong again as it is.
// Trees, shrubs, herbs and turf are toned down together, each kind by its own factor, only as far as the season is green (w): gold, straw and winter keep their colours
export const GREEN_GLSL = /* glsl */`
#ifndef GREEN_GLSL
#define GREEN_GLSL
vec3 calmGreen(vec3 c, vec3 by, float colour, float w) { return mix(c, max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, colour), 0.0) * by, w); }
#endif
`;
export const SEASON_GLSL = GREEN_GLSL + /* glsl */`
#ifndef SEASON_GLSL
#define SEASON_GLSL
uniform vec3 uTurf;
// x: 1 = green, 0 = last year's straw; y: 0 = summer, 1 = faded; z: pressed flat by the snow
vec3 turfState(float y) { float up = clamp((y - 1300.0) / 900.0, -0.5, 1.6), g = smoothstep(112.0, 150.0, uTurf.x - 38.0 * up), f = smoothstep(248.0, 316.0, uTurf.y + 23.0 * up); return vec3(min(g * (1.0 - f), 0.998), f, uTurf.z * (1.0 - g * (1.0 - f)) * (uTurf.y > 0.0 ? f : 1.0)); }
// Growing turf differs from patch to patch. Grey ground keeps its colour
vec3 turfLush(vec3 c, vec3 s, float pick) { return c * mix(vec3(1.0), mix(vec3(0.86, 0.89, 0.92), vec3(1.14, 1.11, 1.08), pick), 0.88 * s.x * smoothstep(0.25, 0.17, c.b / (c.r + c.g + c.b + 1e-4))); }
// Living grass is never pure green: photographs of the valley have about half as much blue as green (0.25 of the light), whatever the season makes of it. In summer (green: turfState.x) it is olive; bare earth stays earth
vec3 turfCalm(vec3 c, float green) {
  c.b += 0.8 * max(0.25 * c.g - c.b, 0.0); vec3 q = c * vec3(0.92, 0.88, 0.86); q.rb += vec2(0.4, 0.2) * max(vec2(0.80, 0.28) * q.g - q.rb, 0.0); return mix(c, q, green * smoothstep(1.4, 1.15, c.r / max(c.g, 1e-4)));
}
// Colour of turf on this day. c: summer (survey 2022); turn: 15 to 20 September / summer (surveys 2019 and 2025); s: turfState; pick: 0..1 by chance or by the tuft, who fades first; rust: share of deergrass, bilberry and dock here
vec3 turfColor(vec3 c, vec3 turn, float y, vec3 s, float pick, float rust) {
  float up = clamp((y - 1300.0) / 900.0, -0.5, 1.6), sept = max(smoothstep(248.0, 316.0, 261.0 + 23.0 * up), 0.05), lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = turfLush(c, s, pick);
  float dead = max(1.0 - s.x - s.y, 0.0), late = clamp((s.y - sept) / (1.0 - sept), 0.0, 1.0); vec3 a = c * mix(vec3(1.0), turn, min(s.y / sept, 1.0)), la = vec3(dot(a, vec3(0.2126, 0.7152, 0.0722)));
  float k = 0.55 + 0.45 * smoothstep(0.02, 0.16, lum), t = smoothstep(pick - 0.25, pick + 0.25, late * 1.35);                              // hollows and heath stay darker
  vec3 straw = mix(vec3(0.204, 0.160, 0.072), vec3(0.148, 0.108, 0.043), pick) * k * mix(1.0, la.x / 0.13, 0.45), red = vec3(0.128, 0.072, 0.036) * k * mix(1.0, la.x / 0.13, 0.35), olive = vec3(la.x) * vec3(1.02, 1.03, 0.42);
  a = mix(a, mix(olive, straw, 0.25 + 0.75 * t), late); a = mix(a, red, late * rust * smoothstep(0.25, 0.75, pick + rust * 0.5));
  // Under the snow the straw has lost its gold: flat, grey-brown, the first green shows from below
  vec3 flat_ = mix(vec3(0.168, 0.143, 0.098), vec3(0.108, 0.088, 0.058), pick) * k * mix(1.0, lum / 0.12, 0.35); float d2 = smoothstep(pick * 0.6, pick * 0.6 + 0.4, dead * 1.0); a = mix(a, flat_, uTurf.y > 0.0 ? s.z * 0.65 : d2);
  return a;
}
#endif
`;
