// What water needs from the light beyond the shared functions: what is seen in the mirror of its surface.
// With src/light: the real sky as a blurred picture, and a short march over the height map to find the slopes and the forest that stand in front of it.
export const mirrorGlsl = real => real ? /* glsl */`
// Light that comes from the ground or the forest at a point hit by a mirrored ray
vec3 mirrorLand(vec3 q, vec3 r, float tree) {
  vec3 alb = mix(vec3(0.075, 0.095, 0.040), vec3(0.022, 0.034, 0.016), clamp(tree * 1.6, 0.0, 1.0)); alb = mix(alb, vec3(0.10, 0.085, 0.045), uSeason.x * 0.6 * (1.0 - clamp(tree * 1.2, 0.0, 1.0)));
  vec3 n = normalize(vec3(-r.x, 0.9, -r.z)); float s = ltMountains(q + vec3(0.0, 2.0, 0.0), 4.0).x; return alb * 0.31831 * (ltSunAt(q.y) * max(dot(n, uSunDir), 0.0) * s + skyLight(q, n, 0.6));
}
vec3 waterMirror(vec3 w, vec3 r, float sigma, float F) {
  vec3 sky = skyRadiance(r, skyLod(max(sigma, 0.03))); if (F < 0.03 || !ltInCore(w.xz)) return sky * 0.7;           // looked at from above the mirror gives 2 to 3 %: no search then
  float t = 2.5, open = 1.0, soft = 0.04 + sigma * 0.5, hitT = 0.0, tree = 0.0, dist = distance(w, uCamera), grow = dist < 60.0 && F > 0.06 ? 1.75 : 3.0;               // looking steeply down the mirror is weak: a rough answer will do
  for (int i = 0; i < 9 && t < 700.0; i++) {
    vec3 q = w + r * t; if (!ltInCore(q.xz)) break; vec2 uv = ltCoreUv(q.xz); float lv = log2(max(t * 0.08, 1.0)); vec4 c = textureLod(uLtCover, uv, min(lv, 4.0)); float top = ltGround(vec3(uv, 0)) + c.r * 51.0 * smoothstep(0.05, 0.35, c.g);
    float o = smoothstep(-soft, soft, (q.y - top) / t); if (o < open) { open = o; hitT = t; tree = c.g; } if (open < 0.01) break; t *= grow;
  }
  if (open < 0.99) sky = mix(mirrorLand(w + r * max(hitT, 4.0), r, tree), sky, open); return sky * mix(0.7, 1.0, smoothstep(0.03, 0.05, F));
}` : /* glsl */`
vec3 waterMirror(vec3 w, vec3 r, float sigma, float F) { vec3 sky = skyLight(w, normalize(vec3(r.x, r.y + 0.25, r.z)), 1.0) / 3.14159265, slope = vec3(0.045, 0.065, 0.03) / 3.14159265 * (uSunColor * 0.35 + skyLight(w, vec3(0.0, 1.0, 0.0), 0.7)); return mix(slope, sky, smoothstep(0.42, 0.62, r.y)); }
#define ltSunAt(y) uSunColor
`;
