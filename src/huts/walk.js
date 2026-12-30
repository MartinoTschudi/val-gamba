// Feet and shoulders around the huts: floors, steps, terrace, walls, low lintels, and the hooks for the navigator (attach). Written so that camera.js needs no change;
// docs/dev/huts/NAV.md has the same thing as a patch, if the hooks should live there.
import * as THREE from 'three';
import { inPoly } from './rooms.js';
const { max, min, hypot, abs, PI } = Math, BODY = 0.27, STEP = 0.48, EYE = 1.7, LOW = 0.95;      // m: radius of a person, highest step, eyes, smallest height one can creep through (eyes)

export class Plan {
  // plan: collision.json (local metres), at: anchor in the world
  constructor(plan, at) {
    this.at = at; const p = plan || {}; this.floors = [...(p.floors || []), ...(p.steps || [])].map(f => ({ ...f, h: f.plane ? (x, z) => f.plane[0] * x + f.plane[1] * z + f.plane[2] : () => f.y ?? 0 })); this.walls = (p.walls || []).map(w => ({ y0: -1, y1: 3, t: 0.4, ...w })); this.solids = p.solids || []; this.doors = p.doors || []; this.ceilings = p.ceilings || []; this.rooms = this.floors.filter(f => f.inside);
    let r = 0; for (const f of this.floors) for (const q of f.poly) r = max(r, hypot(q[0], q[1])); for (const w of this.walls) r = max(r, hypot(...w.a), hypot(...w.b)); this.reach = r + 2;
    // Walls of a house: from outside they hold at any height, or one would step from the slope behind the hut over the wall and fall into the room
    for (const w of this.walls) { const x = (w.a[0] + w.b[0]) / 2, z = (w.a[1] + w.b[1]) / 2; w.house = this.rooms.some(f => { for (let i = 0, j = f.poly.length - 1; i < f.poly.length; j = i++) if (toSegment(x, z, f.poly[j], f.poly[i])[0] < 0.7) return true; return false; }); }
  }
  near(x, z) { return hypot(x - this.at.x, z - this.at.z) < this.reach; }
  // Height to stand on at a place, for feet at height y: the highest floor one can step on; NaN where only the terrain is
  floor(x, z, y) { x -= this.at.x; z -= this.at.z; y -= this.at.y; let best = -1e9; for (const f of this.floors) if (inPoly(f.poly, x, z)) { const h = f.h(x, z); if (h <= y + STEP && h > best) best = h; } if (best > -1e8) return best + this.at.y; for (const f of this.floors) if (inPoly(f.poly, x, z)) best = max(best, f.h(x, z)); return best > -1e8 && y > best - 1.0 ? best + this.at.y : NaN; }
  // 0 outside, 1 well inside a room
  indoor(x, y, z) { x -= this.at.x; z -= this.at.z; y -= this.at.y; let k = 0; for (const f of this.rooms) { const h = f.h(x, z); if (y < h - 0.3 || y > h + 4) continue; let d = 1e9; for (let i = 0, j = f.poly.length - 1; i < f.poly.length; j = i++) d = min(d, toSegment(x, z, f.poly[j], f.poly[i])[0]); if (!inPoly(f.poly, x, z)) d = -d; k = max(k, min(max(d / 0.9 + 0.35, 0), 1)); } return k; }
  // How high the eyes may be above feet at y, because of ceilings and lintels
  head(x, z, y) { x -= this.at.x; z -= this.at.z; y -= this.at.y; let top = 9; for (const c of this.ceilings) if (c.y > y + 0.8 && inPoly(c.poly, x, z)) top = min(top, c.y - y); for (const w of this.walls) if (w.y0 > y + 0.9 && w.y0 < y + 2.2) { const d = toSegment(x, z, w.a, w.b)[0] - w.t / 2; if (d < 0.35) top = min(top, w.y0 - y + max(d, 0) * 1.2); } return max(top - 0.11, LOW); }
  // Pushes a point out of walls, furniture and closed doors. p: Vector3 (eyes), feet: height of the feet, closed: name -> true
  push(p, feet, closed, r = BODY) {
    let x = p.x - this.at.x, z = p.z - this.at.z; const y = feet - this.at.y, out = !this.rooms.some(f => inPoly(f.poly, x, z)); let touched = false; // Walls are boxes with square ends, so that a door is as wide for shoulders as it is in the wall
    const line = (a, b, t) => { const l = hypot(b[0] - a[0], b[1] - a[1]) || 1e-3, ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, s = (x - a[0]) * ux + (z - a[1]) * uz, n = (z - a[1]) * ux - (x - a[0]) * uz, cs = min(max(s, 0), l), cn = min(max(n, -t / 2), t / 2); let ds = s - cs, dn = n - cn, d = hypot(ds, dn); if (d >= r) return; let S, N;
      if (d > 1e-5) { S = cs + ds / d * r; N = cn + dn / d * r; } else { S = s; N = (n < 0 ? -1 : 1) * (t / 2 + r); if (l < t * 1.5 && min(s, l - s) < t / 2 - abs(n)) { N = n; S = s < l / 2 ? -r : l + r; } } x = a[0] + ux * S - uz * N; z = a[1] + uz * S + ux * N; touched = true; };
    for (let k = 0; k < 3; k++) {
      for (const w of this.walls) if ((w.y1 > y + 0.4 || out && w.house) && w.y0 < y + LOW + 0.15) line(w.a, w.b, w.t); for (const d of this.doors) if (closed?.(d.node)) line(d.a, d.b, d.t ?? 0.06);
      for (const s of this.solids) if (s.y1 > y + 0.3 && s.y0 < y + LOW) { if (inPoly(s.poly, x, z)) { let best = null; for (let i = 0, j = s.poly.length - 1; i < s.poly.length; j = i++) { const q = toSegment(x, z, s.poly[j], s.poly[i]); if (!best || q[0] < best[0]) best = q; } const l = best[0] || 1e-4, e = (l + r * 0.7) / l; x += (best[1] - x) * e; z += (best[2] - z) * e; touched = true; } else for (let i = 0, j = s.poly.length - 1; i < s.poly.length; j = i++) { const [d, qx, qz] = toSegment(x, z, s.poly[j], s.poly[i]), m = r * 0.7; if (d < m && d > 1e-5) { x = qx + (x - qx) / d * m; z = qz + (z - qz) / d * m; touched = true; } } }
    }
    p.x = x + this.at.x; p.z = z + this.at.z; return touched;
  }
}
function toSegment(x, z, a, b) { const ux = b[0] - a[0], uz = b[1] - a[1], t = min(max(((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz || 1), 0), 1), qx = a[0] + ux * t, qz = a[1] + uz * t; return [hypot(x - qx, z - qz), qx, qz]; }

// Connects the huts with a Navigator: huts.attach(nav). Returns a function that takes everything back.
export function attach(huts, nav) {
  const app = nav.app, own = { ground: nav.ground, cast: nav.cast, update: nav.update, stand: nav.stand, go: nav.go, roof: nav.roof, onpick: nav.onpick, lens: app.lens }, last = new THREE.Vector3(), P = new THREE.Vector3(); let terrain = false, duck = 0;
  const feet = () => nav.p.y - EYE + duck;
  nav.ground = (x, z) => { const g = huts.ground.height(x, z, own.ground.call(nav, x, z)); if (terrain) return g; const h = huts.over(x, z); if (!h) return g; if (nav.mode === 'walk' && !nav.flight) { const f = h.plan.floor(x, z, feet()); return (Number.isFinite(f) ? f : g) - duck; } const top = h.top(x, z); if (Number.isFinite(top) && nav.p.y > top - 0.4) return max(top, g); const f = h.plan.floor(x, z, nav.p.y - 1.5); return Number.isFinite(f) ? f : g; };
  nav.cast = (o, d, out, far = 60000) => { terrain = true; let g; try { g = own.cast.call(nav, o, d, out, far); } finally { terrain = false; } const h = huts.pick(o, d, g ? g.distanceTo(o) : far); return h ? out.copy(h.point) : g; };
  nav.update = dt => {
    last.copy(nav.p); own.update.call(nav, dt); if (nav.flight) { duck = 0; return; } const h = huts.over(nav.p.x, nav.p.z, 3); if (!h || nav.mode !== 'walk' && min(last.y, nav.p.y) > h.at.y + h.box[4]) { duck = 0; return; }
    if (nav.mode === 'fly' && nav.p.y < h.top(nav.p.x, nav.p.z) - 0.4 && h.plan.indoor(nav.p.x, nav.p.y, nav.p.z) > 0.5) { nav.pan = nav.glide = null; nav.setMode('walk', true); }      // whoever stops a flight in a room stands in it
    const walk = nav.mode === 'walk', f = walk ? feet() : nav.p.y - 1.0, closed = n => h.openness(n) < 0.4, d = hypot(nav.p.x - last.x, nav.p.z - last.z), n = max(1, Math.ceil(d / 0.12)); let hit = false; P.copy(last);
    if (d > 1e-5) { const sx = (nav.p.x - last.x) / n, sz = (nav.p.z - last.z) / n; for (let i = 0; i < n; i++) { P.x += sx; P.z += sz; hit = h.plan.push(P, f, closed, walk ? BODY : 0.22) || hit; } nav.p.x = P.x; nav.p.z = P.z; if (hit) { const k = 1 / max(dt, 1e-3); if (hypot(P.x - last.x, P.z - last.z) < d * 0.3) { nav.vel.x = (P.x - last.x) * k; nav.vel.z = (P.z - last.z) * k; if (nav.stroll) nav.stroll = null; } } }
    if (walk) { const want = max(EYE - h.plan.head(nav.p.x, nav.p.z, f), 0); const k = 1 - Math.exp(-dt * (want > duck ? 14 : 6)), was = duck; duck += (want - duck) * k; nav.p.y -= duck - was; } else duck = 0;
  };
  nav.stand = h => { const t = huts.over(h.x, h.z); if (t) { const f = t.plan.floor(h.x, h.z, h.y + 0.1), top = t.top(h.x, h.z), v = t.view('terrace') || t.view('outside'); if (Number.isFinite(f) && abs(f - h.y) < 0.4) return nav.go({ p: [h.x, f + EYE, h.z], yaw: nav.yaw, pitch: min(max(nav.pitch, -0.15), 0.1), fov: 55, mode: 'walk' }); if (v && Number.isFinite(top) && h.y > t.at.y + 0.6) return nav.go(huts.viewOf(v)); } return own.stand.call(nav, h); };
  nav.onpick = (h, ray, e) => { if (huts.click(nav.p, ray)) return; own.onpick?.(h, ray, e); };
  // Flights keep clear of roofs, and into a room or out of it one goes through the door, which opens
  nav.roof = (x, z) => { const h = huts.over(x, z); return h ? h.top(x, z) : NaN; }; let turn = 0;
  const inside = p => { const h = huts.over(p[0], p[2]); return h && h.plan.indoor(p[0], p[1], p[2]) > 0.3 ? h : null; };
  // The door between a room and the open air: a place before it, one behind it, both on its axis (world, eyes)
  const doorway = (h, to) => { let best = null; for (const D of h.plan.doors) { const x = (D.a[0] + D.b[0]) / 2 + h.at.x, z = (D.a[1] + D.b[1]) / 2 + h.at.z, w = hypot(D.b[0] - D.a[0], D.b[1] - D.a[1]) || 1, nx = -(D.b[1] - D.a[1]) / w, nz = (D.b[0] - D.a[0]) / w, y = h.at.y + (D.y0 ?? 0), room = s => h.plan.indoor(x + nx * s, y + EYE, z + nz * s) > 0.5, s = room(1.1) ? 1 : room(-1.1) ? -1 : 0; if (!s) continue; const far = hypot(x - to[0], z - to[2]); if (best && best.far <= far) continue;
    const f = (k, step) => { const X = x + nx * s * k, Z = z + nz * s * k, q = h.plan.floor(X, Z, y + 0.3); return new THREE.Vector3(X, (Number.isFinite(q) ? q : max(own.ground.call(nav, X, Z), huts.ground.height(X, Z, own.ground.call(nav, X, Z)))) + EYE, Z); }; best = { far, name: D.node, out: f(-1.7), front: f(-5), x, z, nx: nx * s, nz: nz * s, yaw: Math.atan2(-nx * s, -nz * s) }; } return best; };
  // Through the door D between a and b (one of them in the room): straight through the frame, round the open leaf, and with the head down under the lintel
  const through = (h, D, a, b, into) => {
    const r = into ? b : a, along = (r.x - D.x) * D.nx + (r.z - D.z) * D.nz, side = (r.z - D.z) * D.nx - (r.x - D.x) * D.nz, at = (k, t) => ({ x: D.x + D.nx * k - D.nz * t, z: D.z + D.nz * k + D.nx * t }), axis = at(2.8, 0), round = at(max(along, 2.4), side * 0.6), [c, d] = into ? [axis, round] : [round, axis];
    return (e, o) => { const r = 1 - e, k = [r * r * r, 3 * r * r * e, 3 * r * e * e, e * e * e]; o.set(a.x * k[0] + c.x * k[1] + d.x * k[2] + b.x * k[3], a.y * r + b.y * e, a.z * k[0] + c.z * k[1] + d.z * k[2] + b.z * k[3]); const g = h.plan.floor(o.x, o.z, o.y - 1.3); if (Number.isFinite(g)) o.y = min(o.y, g + h.plan.head(o.x, o.z, g)); return o; };
  };
  nav.go = async (v, seconds) => {
    const me = ++turn, from = inside(nav.p.toArray()), to = inside(v.p); if (from === to) return own.go.call(nav, v, seconds); const still = matchMedia('(prefers-reduced-motion: reduce)').matches; if (still) return own.go.call(nav, v, seconds);
    if (from) { const D = doorway(from, v.p); if (D) { huts.door(from.id, D.name, 1); await own.go.call(nav, { p: D.out.toArray(), yaw: D.yaw + PI, pitch: 0, fov: 58, mode: 'walk' }, 2.6, through(from, D, nav.p.clone(), D.out, false)); if (me !== turn) return; } }
    const D = to && doorway(to, nav.p.toArray()); if (!D) return own.go.call(nav, v, seconds);
    // Whoever comes from behind the hut lands a few steps before the door and turns to it
    let behind = false; for (let i = 1; i < 20; i++) { const x = nav.p.x + (D.out.x - nav.p.x) * i / 20, z = nav.p.z + (D.out.z - nav.p.z) * i / 20; if (hypot(x - D.out.x, z - D.out.z) > 2.5 && to.plan.indoor(x, D.out.y, z) > 0.3) { behind = true; break; } }
    if (behind) { await own.go.call(nav, { p: D.front.toArray(), yaw: D.yaw, pitch: -0.02, fov: 58, mode: 'walk' }, seconds); if (me !== turn) return; seconds = 1.8; }
    if (nav.p.distanceTo(D.out) > 1) { await own.go.call(nav, { p: D.out.toArray(), yaw: D.yaw, pitch: -0.05, fov: 58, mode: 'walk' }, seconds); if (me !== turn) return; } const pause = ms => new Promise(ok => setTimeout(ok, ms)), shut = to.openness(D.name) < 0.9; huts.door(to.id, D.name, 1); if (shut) await pause(350); for (let i = 0; i < 40 && !(to.state === 'full' && to.fade >= 1); i++) await pause(100);      // the simple model for the distance has no room inside
    if (me !== turn || nav.flight) return; return own.go.call(nav, v, 3.0, through(to, D, nav.p.clone(), new THREE.Vector3(...v.p), true));
  };
  // In a room the picture must begin right in front of the eyes
  app.lens = () => { own.lens.call(app); if (huts.indoor > 0.02 || huts.close < 1.2) { const c = app.camera; c.near = min(c.near, 0.06); c.updateProjectionMatrix(); c.updateMatrixWorld(); } };
  return () => { Object.assign(nav, { ground: own.ground, cast: own.cast, update: own.update, stand: own.stand, go: own.go, roof: own.roof, onpick: own.onpick }); app.lens = own.lens; };
}
