// Layout of the height, shadow and cover maps, shared by the shaders and the loader.
// Core: the valley at 2 m. Three rings around it, packed into one layer: 8 m to 8 km, 64 m to 33 km, 256 m to 131 km. All sizes in metres are fixed, only the number of texels changes with the quality.
export const CORE_MIN = [-2560, -3072], CORE_SIZE = [5120, 6144];
export const RINGS = [{ name: 'ring1', half: 8192, at: [0, 0], size: 2048, res: 8 }, { name: 'ring2', half: 32768, at: [0, 2048], size: 1024, res: 64 }, { name: 'ring3', half: 131072, at: [1024, 2048], size: 1024, res: 256 }];
export const FULL = [2560, 3072];                        // texels of a layer at quality 1; halved and quartered below
const f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };

// Where a point lies in the maps. q.z = layer (0 core, 1 rings); returns the size of a texel in m at full quality
export const PLACE_GLSL = /* glsl */`
const vec2 LT_FULL = vec2(${f(FULL[0])}, ${f(FULL[1])});
bool ltInCore(vec2 p) { return all(greaterThan(p, vec2(${f(CORE_MIN[0] + 8)}, ${f(CORE_MIN[1] + 8)}))) && all(lessThan(p, vec2(${f(CORE_MIN[0] + CORE_SIZE[0] - 8)}, ${f(CORE_MIN[1] + CORE_SIZE[1] - 8)}))); }
vec2 ltCoreUv(vec2 p) { return (p - vec2(${f(CORE_MIN[0])}, ${f(CORE_MIN[1])})) / vec2(${f(CORE_SIZE[0])}, ${f(CORE_SIZE[1])}); }
vec2 ltRingUv(vec2 p, out float res) {
  float m = max(abs(p.x), abs(p.y)); vec2 at;
${RINGS.map((r, i) => `  ${i ? 'else ' : ''}${i < 2 ? `if (m < ${f(r.half - 2.5 * r.res)}) ` : ''}{ res = ${f(r.res)}; at = vec2(${f(r.at[0])}, ${f(r.at[1])}) + clamp((p + ${f(r.half)}) / res, 2.0, ${f(r.size - 2)}); }`).join('\n')}
  return at / LT_FULL;
}
`;
