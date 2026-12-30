// The three huts: Alp de Setag, Alp de Setaggié, Gamba in Dent.
//   const huts = new Huts(ctx); await huts.load(); huts.update(frame);  huts.attach(nav): walking in and out, doors by click (docs/dev/huts/NAV.md)
//   Far models are always there. The full model of the nearest hut loads within about 500 m, piece by piece, and fades in; it goes again beyond 900 m.
//   huts.at(x, z), huts.pick(origin, direction, far) -> { id, name, facts, part, door, point, distance }; huts.door(id, name, open); huts.fire(id, on); huts.views(id); huts.viewOf(view)
//   huts.indoor 0..1: the camera stands in a room; also written to light.exposureHint as { indoor, stops }.
import * as THREE from 'three'; import { PLAIN } from '../gpu/phoneblocks.js'; import { FINER } from '../core/small.js';
import { fromLV95 } from '../core/frame.js';
import { Store } from './store.js'; import { SunMap } from './sunmap.js'; import { Rooms, inPoly, roomBox } from './rooms.js'; import { Plan, attach } from './walk.js'; import { pit } from './pit.js';
import { standin } from './standin.js'; import { Dust, Flames } from './extras.js'; import { HutGround } from './ground.js'; import { FireMap } from './firemap.js'; import * as S from './shaders.js';

const NEAR = { high: { load: 520, drop: 900, show: 260 }, medium: { load: 420, drop: 700, show: 170 }, low: { load: 260, drop: 420, show: 110 } };    // m at a lens of 45 degrees
const IDENT = new THREE.Matrix4(), smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x), U = v => ({ value: v });
const FACTS = { setag: ['Rebuilt in 2025; the year is carved into a stone beside the door'], setaggie: ['Self-catering hut with five beds and a wood stove', 'Cabin annex between the hut and the great boulder'], dent: ['Stone hut with a fireplace, a wood stove and a woodshed'] };

class Hut {
  constructor(huts, def) {
    this.huts = huts; this.def = def; this.id = def.id; this.name = def.name; const [x, z] = fromLV95(def.anchor[0], def.anchor[1]); this.at = new THREE.Vector3(x, def.anchor[2], z); this.group = new THREE.Group(); this.group.name = def.id; this.fade = 0; this.state = 'far'; this.parts = []; this.farParts = []; this.moving = new Map(); this.rel = U(new THREE.Vector3()); this.anchor = U(this.at); this.seen = false; this.fire = 0;
  }
  // Openness of a door by name, 0..1; doors that nobody knows count as open
  openness(n) { const m = this.moving.get(n) || [...this.moving.values()].find(m => m.is(n)); return m ? m.now : (this.shut?.has(n) ? 0 : 1); }
  view(id) { return this.def.views?.find(v => v.id === id || v.id.endsWith('_' + id)); }
  // Top of the hut above a place, from the far model
  top(x, z) { x -= this.at.x; z -= this.at.z; const t = this.tops; if (!t) return NaN; const i = Math.floor((x - t.x0) / t.s), j = Math.floor((z - t.z0) / t.s); return i < 0 || j < 0 || i >= t.w || j >= t.h ? NaN : t.y[j * t.w + i] > -1e8 ? t.y[j * t.w + i] + this.at.y : NaN; }
  makeTops(h) {
    const s = 0.2, b = h.box, w = Math.ceil((b[3] - b[0]) / s) + 1, H = Math.ceil((b[5] - b[2]) / s) + 1, y = new Float32Array(w * H).fill(-1e9); this.tops = { x0: b[0], z0: b[2], s, w, h: H, y }; this.tri = [];
    for (const p of h.parts) { const P = p.position, I = p.index, v = p.node >= 0 ? h.nodes[p.node].pivot : [0, 0, 0]; const T = new Float32Array(I.length * 3); for (let i = 0; i < I.length; i++) for (let c = 0; c < 3; c++) T[i * 3 + c] = P[I[i] * 3 + c] + v[c]; this.tri.push(T);
      for (let i = 0; i < T.length; i += 9) { const x0 = Math.min(T[i], T[i + 3], T[i + 6]), x1 = Math.max(T[i], T[i + 3], T[i + 6]), z0 = Math.min(T[i + 2], T[i + 5], T[i + 8]), z1 = Math.max(T[i + 2], T[i + 5], T[i + 8]), d = (T[i + 5] - T[i + 8]) * (T[i] - T[i + 6]) + (T[i + 6] - T[i + 3]) * (T[i + 2] - T[i + 8]); if (Math.abs(d) < 1e-7) continue;
        for (let q = Math.max(0, Math.floor((z0 - b[2]) / s)); q <= Math.min(H - 1, (z1 - b[2]) / s); q++) for (let k = Math.max(0, Math.floor((x0 - b[0]) / s)); k <= Math.min(w - 1, (x1 - b[0]) / s); k++) { const x = b[0] + (k + 0.5) * s, z = b[2] + (q + 0.5) * s, u = ((T[i + 5] - T[i + 8]) * (x - T[i + 6]) + (T[i + 6] - T[i + 3]) * (z - T[i + 8])) / d, e = ((T[i + 8] - T[i + 2]) * (x - T[i + 6]) + (T[i] - T[i + 6]) * (z - T[i + 8])) / d; if (u < -0.05 || e < -0.05 || u + e > 1.05) continue; const v = u * T[i + 1] + e * T[i + 4] + (1 - u - e) * T[i + 7]; if (v > y[q * w + k]) y[q * w + k] = v; } } }
  }
  // Nearest triangle of the far model along a ray (local, unit direction)
  hit(o, d, far) {
    const b = this.box; let lo = 0, hi = far; for (let c = 0; c < 3; c++) { const p = [o.x, o.y, o.z][c], q = [d.x, d.y, d.z][c] || 1e-9, a = (b[c] - 0.5 - p) / q, e = (b[c + 3] + 0.5 - p) / q; lo = Math.max(lo, Math.min(a, e)); hi = Math.min(hi, Math.max(a, e)); } if (lo > hi) return null; let best = far;
    for (const T of this.tri || []) for (let i = 0; i < T.length; i += 9) { const ax = T[i], ay = T[i + 1], az = T[i + 2], e1x = T[i + 3] - ax, e1y = T[i + 4] - ay, e1z = T[i + 5] - az, e2x = T[i + 6] - ax, e2y = T[i + 7] - ay, e2z = T[i + 8] - az, px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-9) continue; const f = 1 / det, tx = o.x - ax, ty = o.y - ay, tz = o.z - az, u = (tx * px + ty * py + tz * pz) * f; if (u < 0 || u > 1) continue; const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d.x * qx + d.y * qy + d.z * qz) * f; if (v < 0 || u + v > 1) continue; const t = (e2x * qx + e2y * qy + e2z * qz) * f; if (t > 1e-3 && t < best) best = t; }
    return best < far ? best : null;
  }
}

const EMPTY = () => { const t = new THREE.Data3DTexture(new Uint8Array(1), 1, 1, 1); t.format = THREE.RedFormat; t.unpackAlignment = 1; t.needsUpdate = true; return t; };      // no furniture
const DRY = new THREE.Vector4(0.23, 0.15, 0.06, 1);
// How far the eyes open in each room by day, in stops, set against photographs from inside
const ROOM = { dent: 1.1, setaggie: 2.2, setag: 1.45 };
export class Huts {
  static lightModule = null;                                 // for tests
  constructor(ctx, opts = {}) { this.ctx = ctx; this.quality = ctx.quality; this.object = new THREE.Group(); this.object.name = 'huts'; this.object.matrixAutoUpdate = false; this.object.renderOrder = -5; this.list = []; this.indoor = 0; this.close = 1e9; this.loaded = false; this.v = new THREE.Vector3(); this.w = new THREE.Vector3(); this.stats = { bytes: 0, tris: 0 }; }
  get idle() { return this.loaded && !this.loading && !this.store.busy && !(this.active && this.active.fade < 1 && this.active.want); }

  async load(progress = () => {}) {
    const { ctx } = this, base = this.base = (ctx.assets || './assets/') + 'huts/', L = await (Huts.lightModule || import('../light/index.js')), r = await fetch(base + 'huts.json'); if (!r.ok) throw new Error('The list of huts did not load (' + r.status + ')'); const defs = await r.json(), lines = await this.json('skyline.json') || {}; for (const d of defs) Object.assign(d, lines[d.id]);
    const sky = L.SKY_GLSL && ctx.light.uniforms.uLtSky; this.GLSL = [L.LIGHT_GLSL + (L.LIGHT_GLSL.includes('vec3 ltSkyOnly(') ? '' : `\nvec3 ltSkyOnly(vec3 n) { return skyLight(vec3(0), n, 1.0); } vec3 ltSunAt(float y) { return uSunColor; } vec3 ltBounce(vec3 w, vec3 n) { return vec3(0.9, 0.95, 0.6) * (0.6 - 0.4 * n.y); }\n`), sky ? L.SKY_GLSL + 'vec3 mirrorSky(vec3 d, float s) { return skyRadiance(d, skyLod(s)); }\n' : 'vec3 mirrorSky(vec3 d, float s) { return ltSkyOnly(d) * 0.318; }\n'];
    const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());
    this.common = { ...ctx.light.uniforms, uSkyMap: U(null), uSkyTop: U(0), uHsFar: U(null), uHsHue: U(null), uHsNear: U(null), uVox: U(EMPTY()), uVis: U(null), uVoxC: U(new THREE.Vector4()), uVoxS: U(new THREE.Vector4(1, 1, 1, 0.11)), uLamp: U(new THREE.Vector4()), uLampK: U(new THREE.Vector4()), uSoot: U(new THREE.Vector4()), uHsR: U(new THREE.Matrix3()), uHsC: U(new THREE.Vector4(0, 0, 0, 0)), uHsZ: U(new THREE.Vector4(0, 1, 0.01, 0)), uBoxC: U(new THREE.Vector3()), uBoxH: U(new THREE.Vector3()), uRoomC: U(v4(S.ROOMS)), uRoomH: U(v4(S.ROOMS)), uRoomK: U(v4(S.ROOMS)), uRoomTex: U(null), uRoomN: U(0), uHole: U(v4(S.HOLES)), uHoleN: U(Array.from({ length: S.HOLES }, () => new THREE.Vector3())), uHoleS: U(Array.from({ length: S.HOLES }, () => new THREE.Vector3())), uFire: U(v4(2).map(v => v.set(0, 0, 0, 0))), uClock: U(0), uIndoor: U(0) };
    this.none = { uHsC: U(new THREE.Vector4(0, 0, 0, 0)), uRoomN: U(0), uFire: U(v4(2).map(v => v.set(0, 0, 0, 0))), uLamp: U(new THREE.Vector4()) };                                 // huts that are not the near one: no sharp map, no rooms
    this.store = new Store(ctx.renderer, this.quality); this.sun = new SunMap(ctx.renderer, this.quality, this.common); this.fireMap = new FireMap(ctx.renderer, this.common); this.list = defs.map(d => new Hut(this, d)); this.roomU = { ...this.common, uAnchor: U(new THREE.Vector3()), uRel: U(new THREE.Vector3()), uPose: U(IDENT), uLine: U(new Array(65).fill(0.35)), uSkyShare: U(0.8) }; this.rooms = new Rooms(ctx.renderer, this.roomU, ...this.GLSL);
    this.ground = new HutGround(ctx.renderer); let done = 0; const beat = setInterval(() => this.store.pump(true), 16);      // nobody calls update() yet
    try { await Promise.all(this.list.map(async (h, i) => { await this.far(h); await this.ground.add(i, h, base, h.ownGround); progress(++done / this.list.length); })); } finally { clearInterval(beat); } this.store.pump(true); if (ctx.tiles?.part) this.ground.serve(ctx.tiles); if (ctx.app) { ctx.app.cutouts ??= []; ctx.app.pads ??= []; for (const h of this.list) { ctx.app.cutouts.push(...h.cutouts); if (!h.ownGround) ctx.app.pads.push(...h.pads); } }      // a ground of our own already shows where it is trodden
    ctx.light.shadowCasters?.add(this.casters = this.object); this.object.onShadow = i => this.cast(i); this.object.afterShadow = () => this.uncast(); this.dust = new Dust(this); this.flames = new Flames(this); await this.prepare(); this.loaded = true; ctx.light.casterChanged?.();
  }
  json(path) { return fetch(this.base + path).then(r => r.ok ? r.json() : null).catch(() => null); }
  async far(h) {
    const d = h.def, [model, plan, own] = await Promise.all([this.store.workers.run({ cmd: 'glb', url: new URL(this.base + d.far, location.href).href }).catch(() => null), d.collision ? this.json(d.collision) : null, d.ground ? this.json(d.ground) : null]); h.ownGround = own; const m = model || standin(h.id); h.isStandin = !model; h.box = m.box; h.far = { buffers: [], textures: [] };
    h.plan = new Plan(plan, h.at); h.data = plan; const world = p => [p[0] + h.at.x, p[1] + h.at.z]; h.cutouts = (d.cutouts?.length ? d.cutouts : (plan?.floors || []).filter(f => f.inside || !f.plane).map(f => f.poly.map(world))); h.pads = d.pad?.length ? [d.pad] : []; h.line = U(d.line?.length ? [...d.line, d.line[0]] : new Array(65).fill(0.35)); h.share = U(d.sky ?? 0.8);
    h.makeTops(m); h.matrix = new THREE.Matrix4().makeTranslation(h.at); h.farParts = this.meshes(h, m, h.far, false); if (m.images.length) await this.store.pictures(m, h.far, (k, t) => this.dress(h.farParts, k, t)); for (const p of h.farParts) h.group.add(p.mesh); this.object.add(h.group);
  }
  // One mesh per material and moving part
  meshes(h, m, owner, full) {
    const near = full ? this.common : { ...this.common, ...this.none }, out = [];
    for (const p of m.parts) {
      const M = m.materials[p.material] || { name: '', base: [0.6, 0.6, 0.6, 1], metal: 0, rough: 0.9, mask: 0, double: true, bump: 1, dark: 0, maps: {} }, name = M.name.toLowerCase(), glass = /glass/.test(name) && full && !/fibre|fiber/.test(name), mineral = /stone|rock|slab|mortar|plaster|piode|gravel|concrete/.test(name) ? 1 : 0, wood = /wood|timber|board|log|beam|plank|larch|spruce/.test(name) ? 1 : 0, cloth = /tarp|cloth|canvas/.test(name) ? 0.6 : 0, mapped = M.maps && (M.maps.orm != null || M.maps.normal != null || M.maps.ao != null);
      const pose = p.node >= 0 ? this.mover(h, m.nodes[p.node], full).pose : U(IDENT), u = { ...near, uAnchor: h.anchor, uRel: h.rel, uPose: pose, uLine: h.line, uSkyShare: h.share, uFade: U(1), tColour: U(this.store.plain.colour), tBump: U(this.store.plain.bump), tOrm: U(this.store.plain.orm), uBase: U(new THREE.Vector4(...M.base)), uPbr: U(new THREE.Vector4(M.metal, mapped ? 1 : M.rough, M.bump, M.dark)), uKind: U(new THREE.Vector4(mineral, wood, cloth, M.mask || 0)), uWave: U(/old/.test(name) ? 0.05 : 0.012) };
      const make = fade => this.look(u, glass, fade, M.mask);
      const g = this.store.geometry(p, owner), mesh = new THREE.Mesh(g, null); mesh.name = h.id + ' ' + (M.name || 'part'); mesh.matrixAutoUpdate = false; mesh.renderOrder = glass ? 20 : -5; if (p.node >= 0) { g.boundingSphere.center.sub(new THREE.Vector3(...m.nodes[p.node].pivot)); g.boundingSphere.radius *= 1.6; }
      const q = { leaf: /leaf|leaves|fern|plant|grass|herb/.test(name) ? u.uBase.value.clone() : null, mesh, u, solid: make(false), fading: make(true), glass, index: p.material, pose, node: p.node, cut: M.mask || 0, tris: p.index.length / 3, box: p.box }; mesh.material = q.solid; if (!glass) { q.shadow = depthMaterial({ uAnchor: h.anchor, uPose: pose, uSunAt: U(new THREE.Vector3()), tColour: u.tColour, uCut: U(M.mask || 0) }, M.mask); mesh.shadowMaterial = q.shadow; } this.poseMesh(h, q); out.push(q);
    }
    return out;
  }
  look(u, glass, fade, cut) { return new THREE.RawShaderMaterial({ name: 'hut ' + (glass ? 'glass' : 'solid'), glslVersion: THREE.GLSL3, uniforms: u, vertexShader: S.vertex(this.GLSL[0]), fragmentShader: (glass ? S.glass : S.fragment)(...this.GLSL), defines: { ...PLAIN, ...(fade ? { FADE: 1 } : {}), ...(cut ? { CUT: 1 } : {}) }, side: THREE.DoubleSide, ...(glass ? { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation } : {}) }); }
  // Every shader a hut needs is compiled while the page still loads; one of each stays, so that nothing has to be compiled again when somebody walks up to a hut
  async prepare() {
    const u = { ...this.common, uAnchor: U(new THREE.Vector3()), uRel: U(new THREE.Vector3()), uPose: U(IDENT), uLine: this.roomU.uLine, uSkyShare: this.roomU.uSkyShare, uFade: U(1), tColour: U(null), tBump: U(null), tOrm: U(null), uBase: U(new THREE.Vector4()), uPbr: U(new THREE.Vector4()), uKind: U(new THREE.Vector4()), uWave: U(0) }, kept = this.kept = [0, 1].flatMap(f => [this.look(u, false, f, 0), this.look(u, false, f, 1), this.look(u, true, f, 0)]); kept.push(depthMaterial(u, 0), depthMaterial(u, 1), depthMaterial(u, 0, S.seenFragment), depthMaterial(u, 1, S.seenFragment));
    const r = this.ctx.renderer, A = (T, n, one) => new THREE.BufferAttribute(new T(n * 3), n, one), g = new THREE.BufferGeometry(), scene = list => { const s = new THREE.Scene(); for (const m of list) { const q = new THREE.Mesh(g, m); q.frustumCulled = false; s.add(q); } return s; }; for (const [k, a] of Object.entries({ position: A(Float32Array, 3), normal: A(Int16Array, 4, true), uv: A(Float32Array, 2), bake: A(Uint16Array, 4, true) })) g.setAttribute(k, a); g.setIndex([0, 1, 2]);
    const seen = scene([...kept.slice(0, 6), this.flames.sheet.material, this.flames.bulb.material]), depth = scene(kept.slice(6)), pass = scene([this.rooms.rays.material, this.rooms.fill.material, this.rooms.look.material]), cam = this.ctx.camera || new THREE.PerspectiveCamera(); seen.add(new THREE.Points(g, this.dust.object.material)); const late = new Promise(ok => setTimeout(ok, 15000)); await Promise.race([Promise.all([seen, depth, pass].map(s => r.compileAsync(s, cam))), late]).catch(() => {});
    // The first draw with a shader costs time as well: a triangle without area into targets of the same kind
    const old = r.getRenderTarget(), auto = r.autoClear, t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.ctx.app?.target?.samples ?? 4 }); r.autoClear = false; for (const [s, to] of [[seen, t], [depth, this.sun.target]]) { r.setRenderTarget(to); r.render(s, cam); } r.setRenderTarget(old); r.autoClear = auto; t.dispose(); this.rooms.rays.render(r, this.rooms.hits); this.rooms.fill.render(r, this.rooms.grid); this.rooms.look.render(r, this.rooms.vis);
  }
  poseMesh(h, q) { q.mesh.matrix.multiplyMatrices(h.matrix, q.pose.value); q.mesh.matrixWorldNeedsUpdate = true; }
  dress(parts, k, t) { for (const p of parts) if (p.index === k) { if (t.colour) p.u.tColour.value = t.colour; if (t.bump) p.u.tBump.value = t.bump; if (t.orm) p.u.tOrm.value = t.orm; } }

  // ---- Doors and shutters ----
  mover(h, node, full) {
    const old = h.moving.get(node.name); if (old) { if (full) Object.assign(old, { pivot: new THREE.Vector3(...node.pivot), axis: new THREE.Vector3(...node.axis) }); this.turn(old); return old; }
    const e = node.extras || {}, d = (h.data?.doors || []).find(d => d.node === node.name), closed = e.closed ?? 0, open = e.open ?? d?.swing ?? 100, m = { name: node.name, pivot: new THREE.Vector3(...node.pivot), axis: new THREE.Vector3(...node.axis), closed, open, plan: d, pose: U(new THREE.Matrix4()), is: n => n === node.name }; const start = e.start ?? 0; m.now = m.goal = open === closed ? 1 : Math.min(Math.max((start - closed) / (open - closed), 0), 1); h.moving.set(node.name, m); this.turn(m); return m;
  }
  turn(m) { const a = (m.closed + (m.open - m.closed) * smooth(m.now)) * Math.PI / 180, q = this.quat ??= new THREE.Quaternion(); m.pose.value.compose(m.pivot, q.setFromAxisAngle(m.axis, a), this.one ??= new THREE.Vector3(1, 1, 1)); }
  door(id, name, open) { const h = this.list.find(h => h.id === id), m = h && (name ? h.moving.get(name) : [...h.moving.values()][0]); if (!m) return false; m.goal = open === undefined ? (m.goal > 0.5 ? 0 : 1) : +open; return true; }
  // Fire in stove or hearth, only when asked for
  fire(id, on = true) { const h = this.list.find(h => h.id === id); if (h) h.fireGoal = on ? 1 : 0; return this.canFire(id); }
  canFire(id) { return !!this.list.find(h => h.id === id)?.empties?.some(e => /^fire_/i.test(e.name)); }
  burning(id) { return !!this.list.find(h => h.id === id)?.fireGoal; }

  // ---- Ahead of the camera ----
  // Somebody has set out for (x, z), seconds away: a hut there is fetched at once and stands when the camera arrives
  ahead(x, z, seconds = 8) {
    const h = this.list.find(h => Math.hypot(h.at.x - x, h.at.z - z) < 60); this.goal = h && h.state !== 'full' ? h : null; if (!this.goal) return; this.goalEnd = performance.now() + seconds * 1000 + 4000; const L = this.loading; if (L && L !== h) { L.owner.dead = true; L.state = 'far'; this.loading = null; } if (h.state === 'far') this.full(h);
  }
  // When nothing else is to be done: the files of the huts travel into the browser's store, nearest first, so that they are at hand when somebody sets out
  async stock() {
    if (this.stocked || !this.loaded || this.quality === 'low' || navigator.connection?.saveData) return; this.stocked = true;
    for (const h of [...this.list].sort((a, b) => a.d - b.d)) for (const f of Object.values(this.files(h))) if (f && h.state === 'far') { while (this.loading || this.ctx.app?.idle === false) await new Promise(ok => setTimeout(ok, 1000)); try { const r = (await fetch(this.base + f, { priority: 'low' })).body.getReader(); while (!(await r.read()).done); } catch { return; } }
  }

  // ---- The full model ----
  // The online edition has a second set with pictures of at most 1024 for the lowest level, which shrinks all others to that (store.js). Where huts.json does not name it, there is only the large one
  files({ def: d }) { return this.quality === 'low' && !FINER && d.small || { file: d.file, rocks: d.rocks }; }
  async full(h) {
    h.state = 'loading'; this.loading = h; const t0 = performance.now(), clock = this.stats.took = {}, d = this.files(h), owner = h.owner = { buffers: [], textures: [], dead: false }, url = f => new URL(this.base + f, location.href).href;
    const T = this.ctx.tiles, free = () => { if (T?.guest === owner) { T.guest = null; T.pump(); } }; if (T?.file) T.guest = owner;
    try {
      const [m, rocks] = await Promise.all([this.store.workers.run({ cmd: 'glb', url: url(d.file), room: h.solidBox = roomBox(h.data) }), d.rocks ? this.store.workers.run({ cmd: 'glb', url: url(d.rocks) }).catch(() => null) : null]); free(); if (owner.dead) return; clock.file = performance.now() - t0;
      h.empties = [...m.empties, ...(rocks?.empties || [])]; h.glassAt = glassHoles(m); h.solid = m.filled; const parts = this.meshes(h, m, owner, true); let more = []; if (rocks) more = this.meshes(h, rocks, owner, true); const soil = T?.heightNow ? await pit(h, (x, z) => T.heightNow(x, z)).catch(() => null) : null; if (owner.dead) return; clock.meshes = performance.now() - t0; if (soil) parts.push(...this.meshes(h, soil, owner, true).map(p => Object.assign(p, { index: -1 })));
      await this.store.pictures(m, owner, (k, t) => this.dress(parts, k, t)); if (rocks && !owner.dead) await this.store.pictures(rocks, owner, (k, t) => this.dress(more, k, t)); if (owner.dead) return;
      h.parts = [...parts, ...more]; h.core = m.box; h.whole = rocks ? m.box.map((v, i) => i < 3 ? Math.min(v, rocks.box[i]) : Math.max(v, rocks.box[i])) : m.box; for (const p of h.parts) { p.mesh.visible = false; this.poseMesh(h, p); h.group.add(p.mesh); } h.state = 'full'; h.fade = 0; clock.pictures = performance.now() - t0; h.tris = m.tris + (rocks?.tris || 0);
    } catch (e) { h.state = 'missing'; h.retry = performance.now() + 30000; this.store.free(owner); } finally { free(); if (this.loading === h) this.loading = null; }
  }
  drop(h) { h.owner && this.store.free(h.owner); for (const p of h.parts) { h.group.remove(p.mesh); p.mesh.geometry.dispose(); p.solid.dispose(); p.fading.dispose(); p.shadow?.dispose(); } h.parts = []; h.state = 'far'; h.fade = 0; if (this.active === h) { this.active = null; this.sun.set(null); this.rooms.set(null); } for (const p of h.farParts) { p.mesh.visible = true; p.mesh.material = p.solid; } this.ctx.light.casterChanged?.(); }
  // The near hut gets the sharp shadow map and the rooms
  activate(h) {
    this.active = h; const b = h.whole, c = this.common; c.uBoxC.value.set((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); c.uBoxH.value.set((b[3] - b[0]) / 2 + 0.05, (b[4] - b[1]) / 2 + 0.05, (b[5] - b[2]) / 2 + 0.05); const R = this.roomU; R.uAnchor.value.copy(h.at); R.uLine.value = h.line.value; R.uSkyShare.value = h.share.value;
    h.sunBox = b; this.sunSet(h); this.rooms.set(h.data, h.glassAt, h.solid, h.solidBox); this.rooms.doors(n => h.openness(n)); this.dust.set(h); this.flames.set(h); this.rooms.sight(this.flames.lamp?.p, (this.flames.places || []).map(p => [p.p[0], p.p[1] + (/hearth/i.test(p.name) ? 0.22 : 0), p.p[2]])); this.fireMap.dirty = true;
  }

  // Once all modules are there, before the terrain is drawn for the first time: the ground learns about the huts, and so do the plants
  join() { if (this.dug || !this.loaded) return; this.dug = true; const A = this.ctx.app?.modules, T = A?.terrain?.material; if (T) this.groundIn = this.ground.install(T); A?.cover?.refresh?.(); }

  update(frame) {
    if (!this.loaded) return; const { ctx } = this; this.join();
    const P = frame.camera.position, L = ctx.light, C = this.common, q = NEAR[this.quality], lens = Math.tan(frame.camera.fov * Math.PI / 360) / 0.4142; C.uClock.value = frame.time; const su = L.sky?.uniforms; if (su) { C.uSkyMap.value = su.uSkyMap.value; C.uSkyTop.value = su.uSkyTop.value; }
    const green = frame.season?.green ?? 1; if (Math.abs(green - (this.green ?? 9)) > 0.02) { const was = this.bare; this.green = green; this.bare = green < 0.12; if (was !== this.bare && this.active?.sunBox) this.sunSet(this.active); for (const h of this.list) h.dressed = false; }      // herbs beside the hut dry in autumn and are gone in winter
    let near = null, best = 1e9; for (const h of this.list) { h.rel.value.copy(h.at).sub(P); h.d = h.rel.value.length(); if (h.d < best) { best = h.d; near = h; } h.group.visible = true; } this.close = best;
    if (this.goal && (this.goal.d < q.load || performance.now() > this.goalEnd)) this.goal = null; const G = this.goal;
    for (const h of this.list) { if (h.state === 'missing' && performance.now() > h.retry) h.state = 'far'; if (h.state === 'far' && (G ? h === G : h === near && h.d * Math.min(lens, 1) < q.load) && !this.loading) this.full(h); else if ((h.state === 'full' || h.state === 'loading') && h !== G && h.d * Math.min(lens, 1) > q.drop) { if (h.state === 'loading') { h.owner.dead = true; h.state = 'far'; } else this.drop(h); } }
    this.store.pump(this.instant, ctx.app?.modules.terrain?.pace > 3); let moved = false;
    for (const h of this.list) {
      if (h.state === 'full') {
        h.want = h === near && h.d * lens < q.show * (h.fade > 0.5 ? 1.08 : 1); if (h.want && this.active !== h && !this.store.busyFirst) { this.activate(h); moved = true; } const f = h.want ? 1 : 0, was = h.fade; h.fade = this.instant ? f : Math.min(Math.max(h.fade + Math.sign(f - h.fade) * frame.dt / (this.quality === 'low' ? 0.2 : 0.7), 0), 1); const k = smooth(h.fade);
        if (was !== h.fade || h.dressed !== true) { h.dressed = true; for (const p of h.parts) { p.mesh.visible = k > 0 && !(p.leaf && this.bare); if (p.leaf) p.u.uBase.value.lerpVectors(DRY, p.leaf, Math.min(green * 1.3, 1)); p.mesh.material = k > 0 && k < 1 ? p.fading : p.solid; p.u.uFade.value = k; } for (const p of h.farParts) { p.mesh.visible = k < 1; p.mesh.material = k > 0 ? p.fading : p.solid; p.u.uFade.value = k - 1; } if ((was > 0.5) !== (h.fade > 0.5)) L.casterChanged?.(); }
      } else h.dressed = false;
      for (const m of h.moving.values()) if (m.now !== m.goal) { m.now = this.instant ? m.goal : m.now + Math.sign(m.goal - m.now) * Math.min(frame.dt / 0.9, Math.abs(m.goal - m.now)); this.turn(m); for (const p of [...h.parts, ...h.farParts]) if (p.pose === m.pose) this.poseMesh(h, p); if (h === this.active) { this.sun.dirty = this.fireMap.dirty = true; this.rooms.doors(n => h.openness(n)); } moved = true; if (m.now === m.goal) L.casterChanged?.(); }
    }
    for (let i = 0; i < this.list.length; i++) { const h = this.list[i], n = h.fade > 0.5 && ctx.tiles?.nodeAt?.(h.at.x, h.at.z), fine = n && !n.children; if (this.ground.open(i, h.fade > 0.5 && (fine || !ctx.tiles?.nodeAt))) L.casterChanged?.(); }
    const a = this.active; if (a && a.fade > 0) { this.roomU.uRel.value.copy(a.rel.value); if (this.sun.update(L.sun.dir)) moved = true; this.rooms.update(moved, L.sun.dir); }
    // Inside, the eyes open: tell the light how far to go
    const h = near, k = h ? h.plan.indoor(P.x, P.y, P.z) : 0; this.indoor = k; C.uIndoor.value = k > 0.35 ? 1 : 0; const hint = L.exposureHint ??= { indoor: 0, stops: 0, white: new THREE.Vector3(1, 1, 1) }, high = Math.min(Math.max((L.sun?.dir?.y ?? 1) * 6, 0), 1), glow = Math.max(h?.fire || 0, 0.8 * (h?.lamp || 0)); if (k > (this.was ?? k) + 1e-4 || k > 0.02 && k < 0.98) this.eyes = 1.4; this.was = k; this.eyes = Math.max((this.eyes || 0) - frame.dt, 0); hint.quick = this.eyes > 0 ? 1 : 0; hint.indoor = k; hint.stops = k * ((ROOM[h?.id] ?? 1.2) * (0.35 + 0.65 * high) * (1 - 0.35 * glow) - 1.2 * glow * (1 - high)); hint.white.set(1, 1, 1 + 0.27 * k * high * (1 - 0.6 * glow));      // by firelight in the evening the room stays dim
    this.dust.update(frame, a, k); this.flames.update(frame, a);
  }
  // ---- Shadows for everything else: the full model close to the camera, the far one in the wide squares ----
  sunSet(h) { this.sun.set({ box: h.sunBox, core: h.def.core || h.core, anchor: h.at }, h.parts.filter(p => !p.glass && !(p.leaf && this.bare)).map(p => ({ geometry: p.mesh.geometry, pose: p.pose.value, cut: p.cut, colour: p.u.tColour, base: p.u.uBase }))); }
  cast(info) { const wide = info.index > 1; this.hidden = []; for (const h of this.list) { const full = h.state === 'full' && h.fade > 0.5 && !wide; for (const p of h.parts) this.show(p.mesh, full && !p.glass && !(p.leaf && this.bare)); for (const p of h.farParts) this.show(p.mesh, !full); } if (this.dust) { this.show(this.dust.object, false); this.show(this.flames.object, false); } }
  show(m, v) { this.hidden.push(m, m.visible, m.frustumCulled); m.visible = v; m.frustumCulled = false; }
  uncast() { for (let i = 0; i < this.hidden.length; i += 3) { this.hidden[i].visible = this.hidden[i + 1]; this.hidden[i].frustumCulled = this.hidden[i + 2]; } }

  // ---- Questions ----
  over(x, z, margin = 0) { for (const h of this.list) if (Math.hypot(x - h.at.x, z - h.at.z) < Math.max(h.plan.reach, 9) + margin) return h; return null; }
  info(h) { return { id: h.id, name: h.name, facts: FACTS[h.id] || [], y: h.at.y, x: h.at.x, z: h.at.z }; }
  at(x, z) { for (const h of this.list) if (Number.isFinite(h.top(x, z)) || h.plan.floors.some(f => inPoly(f.poly, x - h.at.x, z - h.at.z))) return this.info(h); return null; }
  pick(o, d, far = 60000) {
    let best = null; for (const h of this.list) {
      const l = this.v.copy(o).sub(h.at), along = -l.dot(d); if (along < -20 || along > far + 20 || l.lengthSq() - along * along > 900) continue; const t = h.hit(l, d, best ? best.distance : far), b = this.doorAt(h, l, d, (t ?? far) + 0.8); if (t !== null || b) { const dist = b ? b.t : t; best = { ...this.info(h), part: b ? 'door' : 'hut', door: b?.name || null, distance: dist, point: o.clone().addScaledVector(d, dist) }; }
    } return best;
  }
  // Does a hut stand between the eye and a point (names in the view)? In a room all are hidden. Ends 15 m before the point, so that a hut does not hide its own name
  hides(p, x, y, z) { if (this.indoor > 0.5) return true; const d = (this.hv ??= new THREE.Vector3()).set(x, y, z).sub(p), D = d.length(); if (this.close > 400 || D < 20) return false; return !!this.pick(p, d.multiplyScalar(1 / D), D - 15); }
  // Ray against the leaves of doors and shutters as they hang now
  doorAt(h, o, d, far) {
    let best = null; for (const m of h.moving.values()) { if (!m.size) { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; let any = false; for (const p of h.parts.length ? h.parts : h.farParts) if (p.pose === m.pose) { any = true; for (let c = 0; c < 3; c++) { b[c] = Math.min(b[c], p.box[c] - m.pivot.getComponent(c)); b[c + 3] = Math.max(b[c + 3], p.box[c + 3] - m.pivot.getComponent(c)); } } if (!any) continue; m.size = b; }
      const M = (this.im ??= new THREE.Matrix4()).copy(m.pose.value).invert(), a = this.w.copy(o).applyMatrix4(M), e = (this.dd ??= new THREE.Vector3()).copy(d).transformDirection(M); let lo = 0, hi = far; for (let c = 0; c < 3; c++) { const q = e.getComponent(c) || 1e-9, s = (m.size[c] - 0.03 - a.getComponent(c)) / q, t = (m.size[c + 3] + 0.03 - a.getComponent(c)) / q; lo = Math.max(lo, Math.min(s, t)); hi = Math.min(hi, Math.max(s, t)); } if (lo <= hi && lo > 0.01 && (!best || lo < best.t)) best = { t: lo, name: m.name }; }
    return best;
  }
  // A click: opens or closes a door within reach of 40 m. True if it was one
  click(o, d) { const p = this.pick(o, d, 40); return !!(p?.door && this.door(p.id, p.door)); }
  attach(nav) { return attach(this, nav); }
  views(id) { return this.list.filter(h => !id || h.id === id).flatMap(h => (h.def.views || []).map(v => ({ ...v, hut: h.id }))); }
  // The same for a place in national coordinates (within 15 m of a hut)
  viewsAt(E, N) { const [x, z] = fromLV95(E, N), h = this.list.find(h => Math.hypot(h.at.x - x, h.at.z - z) < 15); return h ? this.views(h.id) : []; }
  // View of huts.json {p, look, fov, mode} as the navigator wants it
  viewOf(v) { const dx = v.look[0] - v.p[0], dy = v.look[1] - v.p[1], dz = v.look[2] - v.p[2]; return { p: v.p, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), fov: v.fov ?? 55, mode: v.mode ?? 'walk' }; }
  // For tests: everything at once, no fading
  async ready(id) { const h = this.list.find(h => h.id === id); this.instant = true; while (this.loading && this.loading !== h) await new Promise(r => setTimeout(r, 30)); if (h.state === 'far') this.full(h); while (this.loading || this.store.busy) { this.store.pump(true); await new Promise(r => setTimeout(r, 20)); } await h.owner?.fine; while (this.store.busy) { this.store.pump(true); await new Promise(r => setTimeout(r, 20)); } return h.state; }

  setQuality(q) { if (q === this.quality) return; this.quality = q; if (!this.loaded) return; for (const h of this.list) { if (h.state === 'loading') { h.owner.dead = true; h.state = 'far'; this.loading = null; } if (h.state === 'full') this.drop(h); } this.store.setQuality(q); this.sun.setQuality(q); }
  dispose() { this.ctx.light.shadowCasters?.delete(this.object); for (const m of this.kept || []) m.dispose(); for (const h of this.list) { if (h.state === 'full') this.drop(h); this.store.free(h.far); for (const p of h.farParts) { p.mesh.geometry.dispose(); p.solid.dispose(); p.fading.dispose(); p.shadow?.dispose(); } } this.sun.dispose(); this.fireMap.dispose(); this.rooms.dispose(); this.store.dispose(); this.ground.dispose(); this.dust.dispose(); this.flames.dispose(); }
}

const depthMaterial = (uniforms, cut, fragmentShader = S.depthFragment) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: S.depthVertex, fragmentShader, uniforms, defines: { ...PLAIN, ...(cut ? { CUT: 1 } : {}) }, side: THREE.DoubleSide });

// Windows of a model without a list of openings: clusters of its glass, each as a line on the plan with its height
function glassHoles(m) {
  const out = []; for (const p of m.parts) { if (!/glass/i.test(m.materials[p.material]?.name || '') || p.node >= 0) continue; const I = p.index, P = p.position; for (let i = 0; i < I.length; i += 3) { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { x += P[I[i + k] * 3] / 3; y += P[I[i + k] * 3 + 1] / 3; z += P[I[i + k] * 3 + 2] / 3; } let c = out.find(c => Math.hypot(c.x - x, c.y - y, c.z - z) < 0.75); if (!c) out.push(c = { x, y, z, n: 0, b: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9] }); for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) { const v = P[I[i + k] * 3 + a]; c.b[a] = Math.min(c.b[a], v); c.b[a + 3] = Math.max(c.b[a + 3], v); } } }
  return out.map(({ b }) => { const dx = b[3] - b[0], dz = b[5] - b[2]; return { name: 'window', a: [b[0], b[2]], b: [b[3], b[5]], y0: b[1], y1: b[4], t: 0.3, wide: Math.hypot(dx, dz) }; }).filter(o => o.wide > 0.15 && o.y1 - o.y0 > 0.15);
}
