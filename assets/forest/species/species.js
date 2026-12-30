// Runtime side of the tree models: loads species.json, meshes and pictures, and holds the shader functions that go with them.
// Used by docs/dev/species/ and free to use by src/forest/. Conventions are explained in docs/sources/species.md.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const LOW = -30, SPAN = 120; // degrees: lowest elevation of an impostor frame, range up to the zenith
export function frameDir(ix, iy, n) {
  const qx = 2 * ix / (n - 1) - 1, qy = 2 * iy / (n - 1) - 1, x = (qx + qy) / 2, z = (qx - qy) / 2, y = 1 - Math.abs(x) - Math.abs(z), l = Math.hypot(x, y, z), h = Math.hypot(x, z) || 1e-9;
  const e = (LOW + Math.asin(Math.min(1, y / l)) * 57.29578 * SPAN / 90) / 57.29578; return new THREE.Vector3(x / h * Math.cos(e), Math.sin(e), z / h * Math.cos(e));
}

export class SpeciesSet {
  constructor(base, renderer) { this.base = base.endsWith('/') ? base : base + '/'; this.renderer = renderer; this.gltf = new GLTFLoader(); this.cache = new Map(); }
  async load() { this.info = await (await fetch(this.base + 'species.json')).json(); this.byId = Object.fromEntries(this.info.species.map(s => [s.id, s])); return this; }
  // kind: 'color' (sRGB + alpha) or 'data' (normals); repeat for bark. half = load at half size (medium and low quality)
  texture(file, kind, repeat = false, half = false) {
    const key = file + kind + half; if (!this.cache.has(key)) this.cache.set(key, (async () => {
      const blob = await (await fetch(this.base + file)).blob(), o = { premultiplyAlpha: 'none', colorSpaceConversion: 'none', imageOrientation: 'none' }; let img = await createImageBitmap(blob, o);
      if (half) img = await createImageBitmap(blob, { ...o, resizeWidth: img.width >> 1, resizeHeight: img.height >> 1, resizeQuality: 'high' });
      const t = new THREE.Texture(img); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = kind === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = repeat ? 4 : 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; })());
    return this.cache.get(key);
  }
  // L0 files are gzipped glTF (half the size); the browser unpacks them
  async glb(f) { if (!f.endsWith('.gz')) return this.gltf.loadAsync(this.base + f); const r = await fetch(this.base + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return this.gltf.parseAsync(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), this.base); }
  // {wood: BufferGeometry, foliage: BufferGeometry}; positions in units of variant.unit metres (see species.json)
  mesh(variant, lod) { const f = variant[lod].file; if (!this.cache.has(f)) this.cache.set(f, this.glb(f).then(g => { const out = {}; g.scene.traverse(o => { if (o.isMesh) out[o.material.name] = o.geometry; }); return out; })); return this.cache.get(f); }
}

// Shader functions. FOLIAGE_GLSL needs nothing else; IMPOSTOR_VERT/FRAG describe one tree picture made of three frames.
export const FOLIAGE_GLSL = /* glsl */`
// Alpha for MSAA alpha-to-coverage that keeps the covered area at every distance. Close up (picture enlarged or about 1:1) the edge is cut sharp;
// further away the filtered alpha already is the covered share, so it is used as it is, with a dither of a quarter step because MSAA has four steps only.
float mipLevel(vec2 uv, vec2 size) { vec2 x = dFdx(uv) * size, y = dFdy(uv) * size; return max(0.0, 0.5 * log2(max(dot(x, x), dot(y, y)))); }
// gain: neighbouring twigs cover the same MSAA samples instead of adding up, measured against a supersampled picture (docs/sources/species.md). id = random number per card
float cover(float a, float lod, vec2 px, float id, float gain) { float edge = clamp((a - 0.42) / max(fwidth(a), 1e-3) + 0.5, 0.0, 1.0), noise = fract(52.9829189 * fract(dot(px + id * 61.7, vec2(0.06711056, 0.00583715)))) - 0.5; return mix(edge, a <= 0.004 ? 0.0 : clamp(a * gain + noise * 0.35 * min(1.0, a * 4.0), 0.0, 1.0), smoothstep(0.6, 2.2, lod)); }
// normal from the picture, turned into the frame of the surface without stored tangents. t = texture xy in 0..1
vec3 cardNormal(vec3 n, vec3 p, vec2 uv, vec2 t) { vec2 m = t * 2.0 - 1.0; vec3 px = dFdx(p), py = dFdy(p); vec2 tx = dFdx(uv), ty = dFdy(uv); vec3 qy = cross(py, n), qx = cross(n, px), T = qy * tx.x + qx * ty.x, B = qy * tx.y + qx * ty.y; float s = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20)); return normalize(n * sqrt(max(0.05, 1.0 - dot(m, m))) + (T * m.x + B * m.y) * s); }
`;
export const IMPOSTOR_VERT = /* glsl */`
// d = direction from the tree to the camera in the tree's own frame (after undoing its turn around Y), n = frames per side
vec2 octFrame(vec3 d, float n) { float e = (asin(clamp(d.y, -1.0, 1.0)) * 57.29578 + 30.0) * 0.75 / 57.29578; e = max(e, 0.0); float h = max(length(d.xz), 1e-6); vec3 v = vec3(d.x / h * cos(e), sin(e), d.z / h * cos(e)); v /= abs(v.x) + abs(v.y) + abs(v.z); return clamp((vec2(v.x + v.z, v.x - v.z) * 0.5 + 0.5) * (n - 1.0), 0.0, n - 1.0); }
vec3 octDir(vec2 i, float n) { vec2 q = 2.0 * i / (n - 1.0) - 1.0; vec3 v = vec3(q.x + q.y, 0.0, q.x - q.y) * 0.5; v.y = 1.0 - abs(v.x) - abs(v.z); v = normalize(v); float e = (-30.0 + asin(clamp(v.y, 0.0, 1.0)) * 57.29578 * 4.0 / 3.0) / 57.29578, h = max(length(v.xz), 1e-6); return vec3(v.x / h * cos(e), sin(e), v.z / h * cos(e)); }
void octBlend(vec2 g, float n, out vec2 a, out vec2 b, out vec2 c, out vec3 w) { a = min(floor(g), vec2(n - 2.0)); vec2 f = g - a; b = a + (f.x > f.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)); c = a + 1.0; float hi = max(f.x, f.y), lo = min(f.x, f.y); w = vec3(1.0 - hi, hi - lo, lo); }
void octBasis(vec3 d, out vec3 r, out vec3 u) { r = normalize(cross(vec3(0.0, 1.0, 0.0), d)); u = cross(d, r); }
`;
export const IMPOSTOR_FRAG = /* glsl */`
// Position inside a frame, -1..1. p = point on the billboard relative to the tree's centre, v = direction to the camera (tree frame), half = halfWidth, halfHeight, halfDepth.
// The view ray is followed to the depth stored in the picture (one step), which keeps branches in place when frames change.
vec2 frameUV(sampler2D nor, vec3 p, vec3 v, vec3 d, vec3 r, vec3 u, vec2 cell, float n, vec3 h, out float depth) {
  float k = max(dot(v, d), 0.2); vec3 q = p - v * (dot(p, d) / k); vec2 t = vec2(dot(q, r), dot(q, u)) / h.xy; vec2 s = vec2(dot(v, r), dot(v, u)) / k;
  vec2 g = clamp(t * 0.5 + 0.5, 0.004, 0.996); float z = texture(nor, (cell + g) / n).z * 2.0 - 1.0; t += s * z * h.z / h.xy; depth = z * h.z; return t; }
`;
// Reference shading. Same constants as in the viewer, so that all four detail steps have the same brightness.
export const SHADE_GLSL = /* glsl */`
// near trees: a = albedo, leaf = 1 needle or leaf, 0 wood; sun = irradiance after shadows, sky = irradiance from the sky above n, ao = openness (vertex colour red)
vec3 foliage(vec3 a, float leaf, vec3 n, vec3 v, vec3 l, vec3 sun, vec3 sky, float ao) {
  float d = dot(n, l), front = max(0.0, (d + 0.18) / 1.18), back = leaf * (max(0.0, -d) * 0.22 + 0.16 * pow(max(0.0, dot(-v, l)), 4.0)); // light through and between the needles
  vec3 h = normalize(l + v); float s = pow(max(dot(n, h), 0.0), 18.0) * 0.16 * (0.05 + 0.5 * pow(1.0 - max(dot(v, h), 0.0), 5.0)); // wax on the needles
  return a / 3.14159 * (sun * (front + back) + sky * ao * 1.25) + (sun * s + sky * 0.006 * ao) * leaf; }
// far trees: the picture holds albedo x (mean light response over all directions / 0.30), with the tree's own shadows and the response of foliage() above.
// The light from direction l is that mean x (1 + ratio x n.l): n = main direction of the light a pixel receives (from the picture), ratio = lightRatio in species.json.
// Seen from the side of the sun a tree is brighter, because the eye then sees only lit twigs (hot spot); 0.45 is measured on the near trees. v = direction to the camera.
vec3 farTree(vec3 a, vec3 n, float ratio, vec3 v, vec3 l, vec3 sun, vec3 sky) { float hot = 1.0 + 0.45 * pow(max(0.0, dot(v, l)), 3.0); return a / 3.14159 * (sun * 0.30 * hot * max(0.0, 1.0 + ratio * dot(n, l)) + sky * 1.1) + sky * 0.0012; }
// far trees never cut the alpha: enlarged pictures stay soft instead of turning into blobs
float coverFar(float a, vec2 px, float id) { float noise = fract(52.9829189 * fract(dot(px + id * 61.7, vec2(0.06711056, 0.00583715)))) - 0.5; return a <= 0.004 ? 0.0 : clamp(a * 1.1 + noise * 0.2 * min(1.0, a * 4.0), 0.0, 1.0); }
`;
