// Sunlight that wanders through a room: 64 rays per room enter through windows and door, their patches on floor and walls light everything else.
// Two tiny passes: the patches, then a coarse grid of light (8 x 4 x 8 points per room) that every surface reads. Porches do the same with the sunlit part of their floor.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { ROOMS, HOLES, LIGHTS, SIGHT, VIS } from './shaders.js';
const N = 64, T = 32 * 2, CELL = 0.11;      // m: cell of the coarse 3D picture of a room
// Box around the first room of a hut for that picture, in the axes of the room (glb.js fills it)
export function roomBox(plan) { const f = (plan?.floors || []).find(f => f.inside); if (!f) return null; const r = fit(f.poly), hx = r.hx + 0.35, hz = r.hz + 0.35, h = 4.4; return { x: r.x, z: r.z, c: r.c, s: r.s, hx, hz, y0: (f.y ?? 0) - 0.22, h, n: [Math.round(2 * hx / CELL), Math.round(h / CELL), Math.round(2 * hz / CELL)] }; }

// Smallest upright box around a polygon, turned like its longest edge
function fit(poly) {
  let best = null, long = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > long) { long = l; best = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; } }
  const [c, s] = best; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of poly) { const u = x * c + z * s, v = z * c - x * s; x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); }
  const u = (x0 + x1) / 2, v = (z0 + z1) / 2; return { x: u * c - v * s, z: u * s + v * c, hx: Math.max((x1 - x0) / 2, 0.3), hz: Math.max((z1 - z0) / 2, 0.3), c, s };
}
export const inPoly = (poly, x, z) => { let k = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) k = !k; } return k; };

export class Rooms {
  constructor(renderer, uniforms, LIGHT, SKY) {
    this.renderer = renderer; this.u = uniforms; this.seeds = new THREE.DataTexture(new Float32Array(N * ROOMS * 2 * 4), N, ROOMS * 2, THREE.RGBAFormat, THREE.FloatType); this.seeds.needsUpdate = true; this.rooms = [];
    this.hits = target(N, ROOMS, { count: 2 }); this.grid = target(T, ROOMS * 8 + 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const strip = s => s.replace(/^precision [^\n]*\n/, '');
    this.rays = new Pass(strip(LIGHTS(LIGHT, SKY)) + /* glsl */`uniform sampler2D uSeeds, uHsHue; layout(location = 0) out vec4 oAt; layout(location = 1) out vec4 oFlux;
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec4 a = texelFetch(uSeeds, ivec2(p.x, p.y * 2), 0); vec3 L0 = a.xyz; vec4 b = texelFetch(uSeeds, ivec2(p.x, p.y * 2 + 1), 0); oAt = vec4(0); oFlux = vec4(0); if (a.w <= 0.0) return;
        bool enters = b.w > 0.5; vec3 n = b.xyz, d = uSunDir, L = a.xyz; float c = enters ? -dot(d, n) : dot(d, n); if (c <= 0.0) return; float s = hutSun(L, d, 0.0); vec3 flux = ltSunAt(L.y + uAnchor.y) * (s * c * a.w); vec3 N = n, rho = vec3(0.18);
        if (enters) { flux *= 0.80; vec3 o = roomAt(p.y, L), e = vec3(uRoomH[p.y].x, uRoomC[p.y].w * 0.5, uRoomH[p.y].y), r = -d; r = vec3(r.x * uRoomH[p.y].z + r.z * uRoomH[p.y].w, r.y, r.z * uRoomH[p.y].z - r.x * uRoomH[p.y].w); r += vec3(1e-5) * vec3(lessThan(abs(r), vec3(1e-5)));
          vec3 t = (sign(r) - o) * e / r; t = mix(t, vec3(1e3), lessThan(t, vec3(1e-3))); float m = min(t.x, min(t.y, t.z)); L -= d * m; vec3 q = m == t.x ? vec3(-sign(r.x), 0, 0) : m == t.y ? vec3(0, -sign(r.y), 0) : vec3(0, 0, -sign(r.z)); rho = m == t.y ? vec3(0.20) : vec3(0.33); N = vec3(q.x * uRoomH[p.y].z - q.z * uRoomH[p.y].w, q.y, q.x * uRoomH[p.y].w + q.z * uRoomH[p.y].z); }
        // Where the beam really ends is in the map of the sun: cupboard, table or floor, with its slope and its colour
        if (enters && uHsC.w > 0.0) { vec3 l = uHsR * L0 - vec3(uHsC.xy, 0.0); vec2 uv = l.xy * uHsC.w + 0.5, e = vec2(4.0 * uHsZ.z * uHsC.w, 0.0); float h = textureLod(uHsFar, uv, 0.0).r, far = l.z - h; if (abs(uv.x - 0.5) < 0.48 && abs(uv.y - 0.5) < 0.48 && far > 0.05 && far < 12.0) {
          vec4 a4 = vec4(textureLod(uHsFar, uv + e.xy, 0.0).r, textureLod(uHsFar, uv - e.xy, 0.0).r, textureLod(uHsFar, uv + e.yx, 0.0).r, textureLod(uHsFar, uv - e.yx, 0.0).r) - h; float dx = abs(a4.x) < abs(a4.y) ? a4.x : -a4.y, dy = abs(a4.z) < abs(a4.w) ? a4.z : -a4.w, q = 4.0 * uHsZ.z; vec3 m = normalize(vec3(-dx / q, -dy / q, 1.0)); N = transpose(uHsR) * m; L = L0 - d * far;
          rho = vec3(0); for (int i = 0; i < 9; i++) { vec3 hue = textureLod(uHsHue, uv + (vec2(i % 3, i / 3) - 1.0) * 0.05 * uHsC.w, 0.0).rgb; rho += hue * hue; } rho = min(rho / 9.0, vec3(0.75)); } }
        oAt = vec4(L + N * 0.02, floor((atan(N.z, N.x) + 3.1415927) * 10.0 + 0.5) + (N.y > 0.5 ? 1000.0 : N.y < -0.5 ? 2000.0 : 0.0)); oFlux = vec4(flux * rho, 1.0); }`, { ...uniforms, uRoomTex: { value: null }, uSeeds: { value: this.seeds } });
    this.fill = new Pass(/* glsl */`uniform sampler2D tAt, tFlux; uniform vec4 uSpan[${HOLES}]; uniform vec4 uRoomC[${ROOMS}], uRoomH[${ROOMS}], uRoomK[${ROOMS}]; uniform float uRoomN; out vec4 o;
      void main() { ivec2 p = ivec2(gl_FragCoord.xy); int i = p.y / 8, kind = p.x / 32; o = vec4(0);
        // Last row: the sun patch of each window by itself (middle and size, light it throws back), for what lies right beside it
        if (i >= ${ROOMS}) { int h = p.x / 2; if (h >= ${HOLES}) return; vec4 s = uSpan[h]; vec3 at = vec3(0), sum = vec3(0); float w = 0.0, rr = 0.0; for (int k = int(s.y); k < int(s.y + s.z); k++) { vec4 F = texelFetch(tFlux, ivec2(k, int(s.x)), 0); if (F.w <= 0.0) continue; vec3 a = texelFetch(tAt, ivec2(k, int(s.x)), 0).xyz; float l = dot(F.rgb, vec3(1)); at += a * l; rr += dot(a, a) * l; w += l; sum += F.rgb; } if (w > 0.0) { at /= w; o = (p.x & 1) == 0 ? vec4(at, sqrt(max(rr / w - dot(at, at), 0.0))) : vec4(sum, 1.0); } return; } if (i >= int(uRoomN)) return; vec3 q = vec3(float(p.x % 8) / 3.5 - 1.0, float((p.x % 32) / 8) / 1.5 - 1.0, float(p.y % 8) / 3.5 - 1.0) * 0.97; vec4 c = uRoomC[i], h = uRoomH[i]; vec2 d = q.xz * h.xy; vec3 L = vec3(c.x + d.x * h.z - d.y * h.w, c.y + (q.y * 0.5 + 0.5) * c.w, c.z + d.x * h.w + d.y * h.z);
        vec3 f = vec3(0), g = vec3(0), all = vec3(0); for (int k = 0; k < ${N}; k++) { vec4 F = texelFetch(tFlux, ivec2(k, i), 0); if (F.w <= 0.0) continue; vec4 a = texelFetch(tAt, ivec2(k, i), 0); float n = a.w; vec3 N = n > 1500.0 ? vec3(0, -1, 0) : n > 500.0 ? vec3(0, 1, 0) : vec3(cos(n * 0.1 - 3.1415927), 0, sin(n * 0.1 - 3.1415927));
          vec3 r = L - a.xyz; float r2 = dot(r, r) + 0.12, l = sqrt(r2), e = max(dot(r / l, N) * 0.9 + 0.1, 0.0) / (3.1415927 * r2); f += F.rgb * e; g -= r / l * dot(F.rgb, vec3(0.3333)) * e; all += F.rgb; }
        // what is thrown back and forth afterwards fills the room evenly
        float area = 8.0 * h.x * h.y + 4.0 * (h.x + h.y) * c.w; if (uRoomK[i].y > 0.5) f += all * 4.0 * 0.30 / (0.70 * area); o = kind == 0 ? vec4(f, 1.0) : vec4(g, 1.0); }`, { uSpan: { value: this.span = Array.from({ length: HOLES }, () => new THREE.Vector4()) }, tAt: { value: this.hits.textures[0] }, tFlux: { value: this.hits.textures[1] }, uRoomC: uniforms.uRoomC, uRoomH: uniforms.uRoomH, uRoomK: uniforms.uRoomK, uRoomN: uniforms.uRoomN });
    uniforms.uRoomTex.value = this.grid.texture;
    // Which light a point sees past the furniture: 40 x 20 x 40 points, once per hut. Left half: the first four windows and doors, right half: lamp, fires, nothing
    this.vis = target(VIS.x * 10, VIS.z * 4, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); uniforms.uVis.value = this.vis.texture;
    this.look = new Pass(SIGHT + /* glsl */`uniform vec4 uHole[${HOLES}], uLampP, uFireP[2]; out vec4 o;
      void main() { ivec2 p = ivec2(gl_FragCoord.xy), c = p / ${VIS.x}; bool right = c.x >= 5; vec3 q = vec3(p.x % ${VIS.x}, float(c.y * 5 + c.x % 5), p.y % ${VIS.z}) / vec3(${VIS.x - 1}.0, ${VIS.y - 1}.0, ${VIS.z - 1}.0); vec2 d = (q.xz - 0.5) / uVoxS.xz; vec4 h = uRoomH[0]; vec3 L = vec3(uVoxC.x + d.x * h.z - d.y * h.w, uVoxC.y + q.y / uVoxS.y, uVoxC.z + d.x * h.w + d.y * h.z);
        vec4 R = right ? vec4(through(L, uLampP.xyz, 0.10, 0.20), through(L, uFireP[0].xyz, 0.30, 0.42), through(L, uFireP[1].xyz, 0.30, 0.42), 1.0) : vec4(1); if (!right) for (int i = 0; i < 4; i++) if (uHole[i].w > 0.0 || dot(uHole[i].xyz, uHole[i].xyz) > 0.0) R[i] = through(L, uHole[i].xyz, 0.75, 0.35); o = R; }`, { uVox: uniforms.uVox, uVoxC: uniforms.uVoxC, uVoxS: uniforms.uVoxS, uRoomH: uniforms.uRoomH, uHole: uniforms.uHole, uLampP: { value: new THREE.Vector4() }, uFireP: { value: [new THREE.Vector4(), new THREE.Vector4()] } });
  }
  // plan: collision.json; glass: openings found in the glass of the model
  set(plan, glass, filled, box) {
    const u = this.u; u.uVoxC.value.w = 0; this.solid?.dispose(); this.solid = null;
    if (filled && box) { const t = this.solid = new THREE.Data3DTexture(filled, ...box.n); t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapNearestFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; u.uVox.value = t; u.uVoxC.value.set(box.x, box.y0, box.z, 1); u.uVoxS.value.set(0.5 / box.hx, 1 / box.h, 0.5 / box.hz, box.h / box.n[1]); }
    const d = this.seeds.image.data.fill(0); this.rooms = []; if (plan) for (const f of [...(plan.floors || [])].sort((a, b) => !!b.inside - !!a.inside)) if ((f.inside || f.roof) && this.rooms.length < ROOMS) this.rooms.push({ ...fit(f.poly), poly: f.poly, y: f.y ?? 0, inside: !!f.inside, name: f.name, holes: [] });
    for (const [i, r] of this.rooms.entries()) { const c = (plan.ceilings || []).find(c => inPoly(c.poly, r.x, r.z)); r.h = Math.max((c?.y ?? r.y + 2.3) - r.y, 1.2); u.uRoomC.value[i].set(r.x, r.y, r.z, r.h); u.uRoomH.value[i].set(r.hx, r.hz, r.c, r.s); u.uRoomK.value[i].set(1, r.inside ? 1 : 0, 0, 0); } u.uRoomN.value = this.rooms.length; if (!this.rooms.length) return;
    const holes = [...((plan.openings || []).length ? plan.openings : glass || []).map(o => ({ ...o, door: null })), ...(plan.doors || []).map(o => ({ ...o, door: o.node, t: o.wall ?? 0.5 }))];
    for (const o of holes) { const mx = (o.a[0] + o.b[0]) / 2, mz = (o.a[1] + o.b[1]) / 2, w = Math.hypot(o.b[0] - o.a[0], o.b[1] - o.a[1]) || 1e-3, nx = -(o.b[1] - o.a[1]) / w, nz = (o.b[0] - o.a[0]) / w; let hit = null;
      for (const r of this.rooms) if (r.inside) { const e = Math.max(Math.abs((mx - r.x) * r.c + (mz - r.z) * r.s) - r.hx, Math.abs((mz - r.z) * r.c - (mx - r.x) * r.s) - r.hz, 0); if (e < 0.9 && (!hit || e < hit.e)) hit = { r, e }; } if (!hit) continue;
      const r = hit.r, s = Math.sign((r.x - mx) * nx + (r.z - mz) * nz) || 1; r.holes.push({ a: o.a, b: o.b, y0: o.y0, y1: o.y1, w, n: [nx * s, nz * s], in: (o.t ?? 0.5) / 2 + 0.03, area: w * (o.y1 - o.y0), door: o.door }); }
    for (const [i, r] of this.rooms.entries()) {
      let k = 0; r.row = i; const put = (x, y, z, area, nx, ny, nz, mode) => { if (k >= N) return; d.set([x, y, z, area], (i * 2 * N + k) * 4); d.set([nx, ny, nz, mode], ((i * 2 + 1) * N + k) * 4); k++; };
      if (r.inside) { const sum = r.holes.reduce((s, h) => s + h.area, 0); for (const h of r.holes) { const n = Math.max(6, Math.floor(N * h.area / sum)), nx = Math.max(2, Math.round(Math.sqrt(n * h.w / (h.y1 - h.y0)))), ny = Math.max(2, Math.floor(n / nx)); h.first = k; h.rays = Math.min(nx * ny, N - k); for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) { const t = (a + 0.5) / nx, v = (b + 0.5) / ny; put(h.a[0] + (h.b[0] - h.a[0]) * t + h.n[0] * h.in, h.y0 + (h.y1 - h.y0) * v, h.a[1] + (h.b[1] - h.a[1]) * t + h.n[1] * h.in, h.area / nx / ny, h.n[0], 0, h.n[1], 1); } } }
      else { const area = 4 * r.hx * r.hz * 1.6; for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) { const p = ((a + 0.5) / 4 - 1) * r.hx * 1.25, q = ((b + 0.5) / 4 - 1) * r.hz * 1.25; put(r.x + p * r.c - q * r.s, r.y + 0.03, r.z + p * r.s + q * r.c, area / 64, 0, 1, 0, 0); } }
    }
    this.seeds.needsUpdate = true; this.dirty = true;
  }
  // open: name of a door -> 0..1. Closed doors take their share of the sky light away
  doors(open) { let m = 0; const H = this.u.uHole.value, HN = this.u.uHoleN.value, HS = this.u.uHoleS.value; for (const v of H) v.w = 0; for (const v of this.span) v.z = 0; for (const [i, r] of this.rooms.entries()) if (r.inside) { let all = 0, now = 0; for (const h of r.holes) { const a = h.area * (h.door ? 1 : 0.75); all += a; now += h.door ? a * (0.02 + 0.98 * (open(h.door) ?? 1)) : a; } const share = this.u.uRoomK.value[i].x = all > 0 ? now / all : 1;
    for (const h of r.holes) if (m < H.length) { H[m].set((h.a[0] + h.b[0]) / 2 + h.n[0] * h.in, (h.y0 + h.y1) / 2, (h.a[1] + h.b[1]) / 2 + h.n[1] * h.in, h.area * (h.door ? open(h.door) ?? 1 : 0.75) / Math.max(share, 0.05)); this.span[m].set(r.row, h.first ?? 0, h.rays ?? 0, 0); HS[m].set(h.w / 2, (h.y1 - h.y0) / 2, h.in * 2 - 0.06); HN[m++].set(h.n[0], 0, h.n[1]); } } this.u.uLampK.value.y = m; this.dirty = true; }      // divided by the share, because the shader dims the whole room by it once more
  // lamp, fires: places in the room (local), once the windows are known
  sight(lamp, fires) { const u = this.look.uniforms; if (lamp) u.uLampP.value.set(...lamp, 1); fires.slice(0, 2).forEach((f, i) => u.uFireP.value[i].set(...f, 1)); if (this.solid) this.look.render(this.renderer, this.vis); }
  // now = something moved; otherwise it follows clouds and slow changes a few times per second
  update(now, sun) { if (sun) { let z = 0; const q = this.u.uLampK.value, HN = this.u.uHoleN.value; for (let i = 0; i < q.y; i++) if (HN[i].x * sun.x + HN[i].z * sun.z < 0) z = 1; q.z = sun.y > -0.02 ? z : 0; } if (!this.rooms.length || (!now && !this.dirty && (this.wait = (this.wait || 0) + 1) < 12)) return; this.wait = 0; this.dirty = false; this.rays.render(this.renderer, this.hits); this.fill.render(this.renderer, this.grid); }
  dispose() { this.solid?.dispose(); this.hits.dispose(); this.grid.dispose(); this.seeds.dispose(); this.rays.dispose(); this.fill.dispose(); this.look.dispose(); this.vis.dispose(); }
}
