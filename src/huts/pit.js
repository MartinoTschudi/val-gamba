// Earth behind the cut-outs: a lining from the edge of the hole in the ground down to a bottom. Where the ground is left out but the model has no stone,
// one sees dark soil and not the sky below the world. Nothing of it shows where a hut fills its cut-out.
import { ShapeUtils, Vector2 } from 'three';
export async function pit(h, heightNow) {
  const P = [], N = [], B = [], I = [], push = (x, y, z, n, light) => { P.push(x, y, z); N.push(n[0] * 32767, n[1] * 32767, n[2] * 32767, 0); B.push(Math.sqrt(light) * 65535, 65535, 65535, 65535); return P.length / 3 - 1; };
  const at = h.at, floors = h.plan.floors, floorAt = (x, z) => { let y = Infinity; for (const f of floors) if (inside(f.poly, x, z)) y = Math.min(y, f.h(x, z)); return y; }, cuts = h.cutouts.map(c => c.map(([x, z]) => [x - at.x, z - at.z]));
  const lined = await Promise.all(cuts.map(async c => {
    if (area(c) < 0) c.reverse(); const pts = []; c.forEach((a, i) => { const b = c[(i + 1) % c.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.max(Math.ceil(l / 0.5), 1), out = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, ...out]); });
    // Not higher than a floor that crosses the edge (doorway, terrace); between two cut-outs not higher than the floors on either side
    const shared = ([x, z, u, v]) => cuts.some(o => o !== c && inside(o, x + u * 0.15, z + v * 0.15)), ground = async (x, z) => (await heightNow(x + at.x, z + at.z)) - at.y;
    return Promise.all(pts.map(async q => { const [x, z, u, v] = q; let y = Math.min(await ground(x, z) - 0.005, floorAt(x, z) - 0.05); if (shared(q)) y = Math.min(y, floorAt(x + u * 0.5, z + v * 0.5) - 0.05, floorAt(x - u * 0.5, z - v * 0.5) - 0.05); return { q, y, lip: Math.min(y, await ground(x + u * 0.25, z + v * 0.25)) - 0.06 }; }));
  }));
  if (lined.some(l => l.some(p => !Number.isFinite(p.y + p.lip)))) return null;
  let low = Math.min(...lined.flat().map(p => p.y)); for (const c of cuts) for (const f of floors) for (const p of f.poly) if (inside(c, p[0], p[1])) low = Math.min(low, f.h(p[0], p[1])); low -= 0.3;      // one bottom for all: no step between two of them
  lined.forEach((L, k) => {
    L.forEach((a, i) => {
      const b = L[(i + 1) % L.length], [ax, az, u, v] = a.q, [bx, bz] = b.q, n = [-u, 0, -v], up = [0, 1, 0], lit = y => 0.3 + 0.2 * Math.min(Math.max(y - 0.6, 0), 1);      // higher up it is the inside of a rock beside the hut, in daylight
      const q = [push(ax, a.y, az, n, lit(a.y)), push(bx, b.y, bz, n, lit(b.y)), push(bx, low, bz, n, 0.04), push(ax, low, az, n, 0.04), push(ax, a.y, az, up, 0.3), push(bx, b.y, bz, up, 0.3), push(bx + u * 0.25, b.lip, bz + v * 0.25, up, 0.3), push(ax + u * 0.25, a.lip, az + v * 0.25, up, 0.3)]; I.push(q[0], q[1], q[2], q[0], q[2], q[3], q[4], q[6], q[5], q[4], q[7], q[6]);
    });
    const c = cuts[k], o = P.length / 3; for (const [x, z] of c) push(x, low, z, [0, 1, 0], 0.05); for (const t of ShapeUtils.triangulateShape(c.map(p => new Vector2(p[0], p[1])), [])) I.push(o + t[0], o + t[2], o + t[1]);
  });
  if (!I.length) return null; const position = new Float32Array(P), n = P.length / 3, box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (let i = 0; i < n * 3; i++) { box[i % 3] = Math.min(box[i % 3], P[i]); box[i % 3 + 3] = Math.max(box[i % 3 + 3], P[i]); }
  return { parts: [{ node: -1, material: 0, position, normal: new Int16Array(N), uv: new Float32Array(n * 2), bake: new Uint16Array(B), index: new Uint16Array(I), box, baked: true }], nodes: [], images: [], empties: [], tris: I.length / 3, box,
    materials: [{ name: 'soil and stone', base: [0.085, 0.076, 0.062, 1], metal: 0, rough: 1, mask: 0, blend: false, double: true, bump: 1, dark: 0, maps: { base: null, normal: null, orm: null, ao: null }, extras: null }] };
}
const area = c => { let s = 0; for (let i = 0, j = c.length - 1; i < c.length; j = i++) s += c[j][0] * c[i][1] - c[i][0] * c[j][1]; return s / 2; };
function inside(c, x, z) { let k = false; for (let i = 0, j = c.length - 1; i < c.length; j = i++) if ((c[i][1] > z) !== (c[j][1] > z) && x < (c[j][0] - c[i][0]) * (z - c[i][1]) / (c[j][1] - c[i][1]) + c[i][0]) k = !k; return k; }
