// Everything that grows or lies on the ground close to the camera: turf, herbs, dwarf shrubs, stones.
//   const cover = new Cover(ctx); await cover.load(); cover.update(frame);   cover.idle: everything in range stands
// The land is cut into blocks of 16 m. A worker fills each one from the ground tiles (grow.js); the graphics chip keeps them in one texture and builds the blades itself.
import * as THREE from 'three';
import { Grower, BLOCK, PATCH, SIDE, WIDTH, PLANTS, GROUND } from './grow.js';
import { Plants } from './plants.js';
import { STEPS, vertsOf, grassVertex, grassFragment, setHutGround } from './shaders.js';
import { seasonUniforms } from '../core/season.js'; import { fetched } from '../core/early.js'; import { FINER } from '../core/small.js'; import { trailData } from '../core/trails.js'; import { records, outlines } from '../water/stones.js';

// far: distances (m) at which the turf changes its step of detail, and where it ends; slots: blocks in memory; spot: largest radius (m) of the second meadow, in the binocular
const QUALITY = {
  high:   { far: [6, 15, 36, 84], spot: 60, line: 70, slots: 220, jobs: 6 },
  medium: { far: [4, 11, 26, 60], spot: 48, line: 50, slots: 136, jobs: 4 },
  low:    { far: [1.5, 7, 18, 40], spot: 26, line: 30, slots: 64, jobs: 3 },
}; if (FINER) QUALITY.low = QUALITY.medium;
const BARE = 55, FIELD = 1.1, FINEST = { high: 160, medium: 110, low: 240 };      // lens (degrees) of somebody on foot, against which the binocular is measured; radius of the meadow in the glass, in metres per metre of distance as it seems; how many patches of the finest step there the graphics chip gets at most (steep ground nearby would bring three times as many as round one's feet)
const NO_WAY = new Uint8Array(GROUND * GROUND * 4), PLAIN = new Uint8Array(GROUND * GROUND * 4).map((_, i) => i % 4 < 3 ? 127 : 0);      // ground without a path, and without any shade
const CAP = [96, 384, 1024, 3072], CLASSES = ['fine', 'broad', 'rust', 'meadow', 'lawn', 'culm', 'thatch', 'sedge'], LOOK = { fine: [0.16, 0, 0.55], broad: [0.21, 0, 0.75], rust: [0.17, 1, 0.45], meadow: [0.23, 0, 0.80], lawn: [0.075, 0, 0.85], culm: [0.22, 2, 0.35], thatch: [0.07, 0, 0.25], sedge: [0.22, 0, 0.65] };

export class Cover {
  constructor(ctx, opts = {}) {
    this.ctx = ctx; this.opts = opts; this.quality = ctx.quality; this.q = QUALITY[ctx.quality] || QUALITY.high; this.object = new THREE.Group(); this.object.name = 'cover'; this.object.matrixAutoUpdate = false; this.blocks = new Map(); this.nodes = new Map(); this.free = []; this.ready = []; this.jobs = 0; this.open = new Map(); this.nextId = 1; this.stamp = 0; this.loaded = false; this.idle = false;
    this.pv = new THREE.Matrix4(); this.planes = new Float32Array(24); this.stats = { blocks: 0, patches: [0, 0, 0, 0], triangles: 0, cpu: 0 }; this.gain = 1;
    this.goal = { x: 0, z: 0, until: 0 }; this.last = new THREE.Vector3(); this.held = 0; this.owner = new Array(256).fill(null); this.cold = []; this.lastX = this.lastZ = 0;
  }
  async load(progress = () => {}) {
    const { ctx } = this, base = ctx.assets + 'cover/', get = async (n, how) => { const r = await fetched(base + n); if (!r.ok) throw new Error('The ground cover did not load: ' + n + ' (' + r.status + ')'); return r[how](); };
    const [info, bin, zones, { LIGHT_GLSL }] = await Promise.all([get('grass.json', 'json'), get('grass.bin', 'arrayBuffer'), get('zones.json', 'json').catch(() => null), this.opts.light || import('../light/index.js')]); this.zones = zones; this.trails = await trailData(ctx.assets); progress(0.5);
    const st = this.shapes = new THREE.DataTexture(new Uint32Array(bin), info.blades * info.rows, info.tufts, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); Object.assign(st, { internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, unpackAlignment: 4, needsUpdate: true });
    this.classes = info.classes; this.uniforms = { ...ctx.light.uniforms, ...seasonUniforms, uNoise: { value: null }, uTufts: { value: null }, uShapes: { value: st }, uCvView: { value: new THREE.Vector4(1e-3, 0, 0, 1) }, uCvFar: { value: new THREE.Vector4() }, uCvLeast: { value: 6 }, uCvLine: { value: new THREE.Vector2() }, uCvCorner: { value: new THREE.Vector2() }, uCvSpot: { value: new THREE.Vector4() }, uCvMorph: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, uHutGround: { value: null }, uHutAt: { value: [0, 1, 2].map(() => new THREE.Vector4()) }, uCvClass: { value: CLASSES.map(c => new THREE.Vector4(info.classes[c].first, ...LOOK[c])) } };
    const none = this.none = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1); none.needsUpdate = true; this.uniforms.uHutGround.value = none; setHutGround(await import('../huts/ground.js').then(m => m.GROUND_GLSL).catch(() => null));
    this.light = LIGHT_GLSL; this.plants = await new Plants().load(this, get); this.memory(); this.startWorker(); await this.ask({ setup: await this.settings() }); this.build(); this.object.add(this.plants.group); ctx.light.shadowCasters?.add(this.plants.casters); this.loaded = true; if (this.stale) await this.refresh(); progress(1);
  }
  memory() {
    this.tufts?.dispose(); this.places?.dispose(); const n = this.q.slots, t = this.tufts = new THREE.DataTexture(null, WIDTH, n * SIDE, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); Object.assign(t, { internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, unpackAlignment: 4, needsUpdate: true }); t.source.dataReady = false;      // filled block by block in take(); uploading null raises GL error 1281
    const p = this.places = new THREE.DataTexture(null, PLANTS * 2, n, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); Object.assign(p, { internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, unpackAlignment: 4, needsUpdate: true }); p.source.dataReady = false; this.ctx.renderer.initTexture(p); this.plants.uniforms.uPlants.value = p;
    if (!this.ground) { const g = this.ground = new THREE.DataTexture(new Uint8Array(16 * 16 * GROUND * GROUND * 8).fill(127, 0, 16 * 16 * GROUND * GROUND * 4), 16 * GROUND, 32 * GROUND); for (let i = 3; i < g.image.data.length / 2; i += 4) g.image.data[i] = 0;      /* upper half: the footpaths (bare() in grow.js) */ Object.assign(g, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: false, unpackAlignment: 1, needsUpdate: true }); this.ctx.renderer.initTexture(g); g.image.data = null; }      // wraps round every 256 m
    this.uniforms.uTufts.value = t; this.uniforms.uCvFar.value.set(...this.q.far); this.ctx.renderer.initTexture(t); this.blocks.clear(); this.ready.length = 0; this.owner.fill(null); this.free = Array.from({ length: n }, (_, i) => n - 1 - i);
  }
  build() {
    const U = this.uniforms; this.draws = STEPS.map((s, i) => {
      const V = vertsOf(s), n = s.tufts * s.blades, ix = new Uint32Array(n * ((s.rows.length - 2) * 6 + 3)); let o = 0; for (let b = 0; b < n; b++) { const a = b * V; for (let r = 0; r < s.rows.length - 2; r++) { const q = a + r * 2; ix[o++] = q; ix[o++] = q + 1; ix[o++] = q + 2; ix[o++] = q + 2; ix[o++] = q + 1; ix[o++] = q + 3; } ix[o++] = a + V - 3; ix[o++] = a + V - 2; ix[o++] = a + V - 1; }
      const d = this.list(CAP[i], ix), m = new THREE.Mesh(d.geometry, new THREE.ShaderMaterial({ name: 'turf ' + i, glslVersion: THREE.GLSL3, uniforms: U, vertexShader: grassVertex(this.light, i), fragmentShader: grassFragment(i), side: THREE.DoubleSide })); this.add(m, 'turf ' + i); d.mesh = m; d.tris = ix.length / 3; return d; });
  }
  add(m, name) { m.name = 'cover ' + name; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; this.object.add(m); }
  // Shade between the stems and at the foot of stones and bushes: the terrain works it into its own colour (material.js, uCvGround)
  shadeOn(T, on = true) { if (!T?.coverGround || !T.material) return; const F = this.q.far; T.coverGround(this.ground, F[1] * 0.6, F[2], F[3], on); T.material.uniforms.uCvSpot.value.copy(this.uniforms.uCvSpot.value); T.material.uniforms.uCvLine.value.copy(this.uniforms.uCvLine.value); this.uniforms.uNoise.value = T.material.uniforms.uNoise.value; }
  // A geometry without vertices of its own, drawn once per patch in a list that is written anew every frame
  list(cap, index) {
    const g = new THREE.InstancedBufferGeometry(), data = new Float32Array(cap * 8), b = new THREE.InstancedInterleavedBuffer(data, 8, 1); b.setUsage(THREE.DynamicDrawUsage); g.setIndex(new THREE.BufferAttribute(index, 1)); g.setAttribute('iPatch', new THREE.InterleavedBufferAttribute(b, 4, 0)); g.setAttribute('iMore', new THREE.InterleavedBufferAttribute(b, 4, 4)); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7); return { geometry: g, data, buffer: b, cap, n: 0, range: { start: 0, count: 0 } };
  }

  // ---- Work beside the main thread ----------------------------------------------------------------------------------------
  startWorker() {
    const local = () => { this.worker = null; const G = this.grower = new Grower(); let chain = Promise.resolve(); this.post = d => { chain = chain.then(async () => { try { if (d.setup) G.setup(d.setup); if (d.node) await G.node(d.node); if (d.drop) G.drop(d.drop); this.arrived({ id: d.id, r: d.block ? G.block(...d.block) : undefined }); } catch (e) { this.arrived({ id: d.id, error: String(e) }); } }); }; for (const [, p] of this.open) this.post(p.d); };
    try { const w = this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.onmessage = e => this.arrived(e.data); w.onerror = e => { e.preventDefault?.(); w.terminate(); if (this.heard || (this.lost = (this.lost ?? 0) + 1) > 3) return local(); setTimeout(() => { this.startWorker(); for (const [, p] of this.open) this.post(p.d); }, 2000); };      /* never heard of: perhaps only its script got lost */ this.post = (d, t) => w.postMessage(d, t || []); } catch { local(); }
  }
  ask(d, transfer) { return new Promise((ok, no) => { d.id = this.nextId++; this.open.set(d.id, { ok, no, d: this.worker && transfer?.length ? { id: d.id } : d }); this.post(d, transfer); }); }
  arrived(m) { this.heard = true; const p = this.open.get(m.id); if (!p) return; this.open.delete(m.id); if (m.error) { console.warn('cover: ' + m.error); p.no(new Error(m.error)); } else p.ok(m.r); }
  // Polygons near which something else than the wild ground lies: own zones, and the cut-outs and pads of the huts
  polygons() {
    const out = []; const put = (poly, kind, edge, share) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } const m = (edge || 0) + 0.5; out.push({ poly, kind, edge, share, x0: x0 - m, x1: x1 + m, z0: z0 - m, z1: z1 + m }); };
    for (const z of this.zones?.zones ?? []) put(z.poly, z.kind, z.edge, z.share); for (const p of this.ctx.app?.cutouts ?? []) put(p, 'cut'); for (const p of this.ctx.app?.pads ?? []) put(p, 'bare', 0.6, 0.6); for (const p of this.solids ?? []) put(p, 'cut', -0.08); return out;
  }
  async settings() {
    const json = n => fetch(this.ctx.assets + 'huts/' + n).then(r => r.ok ? r.json() : null).catch(() => null), H = this.huts ??= await json('huts.json') ?? [];
    // Nothing grows through the modelled boulders and wood piles beside the huts
    this.solids ??= (await Promise.all(H.map(async h => ((h.collision && await json(h.collision))?.solids ?? []).filter(s => /boulder|wood|log|block|grate/.test(s.name)).map(s => s.poly.map(([x, z]) => [x + h.anchor[0] - 2740800, z + 1129300 - h.anchor[1]]))))).flat();
    this.stream ??= await records(async n => { const r = await fetch(this.ctx.assets + 'water/' + n); if (!r.ok) throw new Error(n); return r; }).then(outlines).catch(() => null);
    return { classes: this.classes, laid: this.zones?.stones, stream: this.stream, trails: this.trails, zones: this.polygons(), meshes: this.plants?.names, huts: H.map(h => ({ id: h.id, x: h.anchor[0] - 2740800, z: 1129300 - h.anchor[1] })) };
  }
  // Call when cut-outs or pads have changed. The huts may be ready before the plants are: then it is done at the end of load()
  async refresh() { this.stale = !this.loaded; if (this.stale) return; await this.ask({ setup: await this.settings() }); for (const b of this.blocks.values()) if (b.slot >= 0) this.free.push(b.slot); this.blocks.clear(); this.owner.fill(null); }

  // The ground tile that holds a point, with pictures from ancestors where it has none of its own
  node(x, z) {
    const n = this.ctx.tiles.nodeAt(x, z, false); let e = this.nodes.get(n.k); if (e) { e.used = this.stamp; return e; } this.nodes.set(n.k, e = { key: n.k, ready: false, used: this.stamp }); const T = this.ctx.tiles;
    const pic = async p => { let m = n, x = 0, y = 0, s = 1; while (m && !m.e[p]) { x = (x + (m.ix & 1)) / 2; y = (y + (m.iz & 1)) / 2; s /= 2; m = m.parent; } return m ? { bmp: await T.part(m, p, 50), x, y, s } : null; };
    const up = n.parent; e.wait = (async () => { const [h, ph, c, m, k, a] = await Promise.all([T.part(n, 'h', 60), up ? T.part(up, 'h', 60) : null, pic('c'), pic('m'), pic('n'), pic('a')]); await this.ask({ node: { key: n.k, x: n.x, z: n.z, size: n.size, stride: 1, h: h.slice(), up: up && { x: up.x, z: up.z, size: up.size, stride: 1, h: ph.slice() }, c, m, n: k, a, stones: this.plants.stonesOf(n.x, n.z, n.size) } }, this.worker ? [c, m, k, a].filter(Boolean).map(p => p.bmp) : []); e.ready = true; })().catch(() => { this.nodes.delete(n.k); }); return e;
  }

  // ---- Every frame ----------------------------------------------------------------------------------------------------------
  update(frame) {
    if (!this.loaded) return; const t0 = performance.now(), cam = frame.camera, P = cam.position, q = this.q, far = q.far, R = far[3], U = this.uniforms, s = ++this.stamp; U.uCvView.value.set(2 * Math.tan(cam.fov * Math.PI / 360) / (frame.view.h * frame.view.dpr), frame.time, 0, this.gain);
    const g = this.ctx.tiles.heightAt(P.x, P.z), up = Number.isFinite(g) ? P.y - g : 0, low = up < R; const spot = this.spot = low ? this.aimed(cam, P, R) : null; this.object.visible = low; this.shadeOn(this.ctx.app?.modules.terrain, low); this.held = 0; this.sown = 0; if (spot) this.claim(spot);
    // Where the camera is going: the end of a running flight, or the ground below when it hovers just above the reach of the turf
    const flight = globalThis.nav?.flight ?? this.ctx.app?.nav?.flight, G = this.goal, pace = Math.hypot(P.x - this.lastX, P.z - this.lastZ) / (frame.dt || 0.016); this.lastX = P.x; this.lastZ = P.z; if (flight?.b) this.prefetch(flight.b.x, flight.b.z); else if (!low && up < R * 3 && pace < 40) this.prefetch(P.x, P.z);
    const now = performance.now(), ahead = now < G.until, away = ahead && Math.hypot(P.x - G.x, P.z - G.z) > R * 0.5; this.take(P, low ? R : 0);
    if (!low) { if (ahead) this.want(G.x, G.z, R, true, true); this.idle = true; return; }
    this.follow(spot && spot.d > 100 ? this.last.set(spot.x + spot.ax / 2, 0, spot.z + spot.az / 2) : P); this.idle = !this.want(P.x, P.z, R, !away || !this.coming, true); if (spot && this.want(spot.x + spot.ax / 2, spot.z + spot.az / 2, spot.r + Math.hypot(spot.ax, spot.az) / 2, true, true, spot)) this.idle = false; this.coming = away ? this.want(G.x, G.z, R, true, false) : 0; if (this.news && (this.idle || s % 30 === 0)) { this.news = false; this.ctx.light.casterChanged?.(); }
    const e = this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).elements, F = this.planes; for (let k = 0; k < 3; k++) for (let h = 0; h < 2; h++) { const o = (k * 2 + h) * 4, z = h ? -1 : 1; for (let c = 0; c < 4; c++) F[o + c] = e[c * 4 + 3] + z * e[c * 4 + k]; const l = 1 / Math.hypot(F[o], F[o + 1], F[o + 2]); for (let c = 0; c < 4; c++) F[o + c] *= l; }
    const D = this.draws; for (const d of D) d.n = 0; const H = this.plants; H.begin(frame); let tris = 0, blocks = 0; const twice = this.quality === 'high', e0 = this.quality === 'low' ? 1 : 0, crowd = Math.min(Math.max((this.fine || 0) / FINEST[this.quality] * 2.3 - 1.15, 0), 1), least = U.uCvLeast.value = (far[e0] + (far[e0 + 1] - far[e0]) * crowd) * 1.01; let fine = 0;
    for (const b of this.blocks.values()) {
      if (b.slot < 0 || !b.info) continue; b.near = 1e9; const dx = Math.max(b.x - P.x, P.x - b.x - BLOCK, 0), dz = Math.max(b.z - P.z, P.z - b.z - BLOCK, 0); const dy = Math.max(b.lo - P.y, P.y - b.hi, 0); b.near = Math.sqrt(dx * dx + dy * dy + dz * dz); const there = spot && this.within(spot, b.x, b.z, BLOCK); if (there && spot.fresh && b.near > R) b.age = 0; if (b.near > R && !there || !this.sees(b.x + BLOCK / 2, (b.lo + b.hi) / 2, b.z + BLOCK / 2, BLOCK * 0.71 + (b.hi - b.lo) / 2 + 0.6)) { b.age = 1; continue; }      // what comes up out of sight need not be seen growing
      b.age = Math.min(b.age + (frame.dt || 0.016) * 2.5, 1); blocks++; const I = b.info; if (b.count) H.block(b, P, R, spot);
      for (let p = 0; p < SIDE * SIDE; p++) {
        const o = p * 4, some = I[o + 3] | 0; if (!some) continue; const x = b.x + (p & 7) * PATCH, z = b.z + (p >> 3) * PATCH, lo = I[o], hi = I[o + 1], ax = Math.max(x - P.x, P.x - x - PATCH, 0), az = Math.max(z - P.z, P.z - z - PATCH, 0), ay = Math.max(lo - P.y, P.y - hi, 0), real = Math.sqrt(ax * ax + ay * ay + az * az), d = spot ? Math.max(real * spot.s, least) : real; if (d > R || real > R && !(there && this.within(spot, x, z, PATCH)) || !this.sees(x + 1, (lo + hi) / 2, z + 1, 1.6 + (hi - lo) / 2)) continue; if (spot && real * spot.s < far[e0 + 1]) fine++;
        let k = d < far[0] ? 0 : d < far[1] ? 1 : d < far[2] ? 2 : 3; while (spot && k < 3 && D[k].n >= D[k].cap) k++; const L = D[k]; if (L.n < L.cap) { this.put(L, x, I[o + 2], z, b.slot * 64 + p, I[o + 3] - some, b.age); tris += L.tris; if (k === 0 && twice && D[1].n < D[1].cap) { this.put(D[1], x, I[o + 2], z, b.slot * 64 + p, I[o + 3] - some, b.age, 1); tris += D[1].tris; } }
      }
    }
    this.fine = fine; for (let i = 0; i < 4; i++) { this.stats.patches[i] = D[i].n; this.send(D[i]); } H.end(); this.stats.plants = H.stats.plants; this.stats.herbs = H.stats.triangles; this.stats.blocks = blocks; this.stats.triangles = tris; this.stats.cpu += (performance.now() - t0 - this.stats.cpu) * 0.1;
  }
  // The binocular: a second meadow grows around the place it points at, as fine as the one that lies just as near for the bare eye. Phones leave out the finest blades there. Only where single tufts can be told apart and the ground has its full shape
  aimed(cam, P, R) {
    const N = globalThis.nav ?? this.ctx.app?.nav, G = N?.glass, h = G?.seeing ? G.spot : null, V = this.uniforms.uCvSpot.value, was = this.spot; let o = null;
    const place = h => { const s = Math.min(Math.tan(cam.fov * Math.PI / 360) / Math.tan(BARE * Math.PI / 360), 1), d = h.distanceTo(P), n = d * s < R ? this.ctx.tiles.nodeAt(h.x, h.z, false) : null; if (n?.t && n.size === 128 && n.t.corner.every(c => c.level > n.l - 1.02)) { const r = Math.min(Math.max(FIELD * d * s + 10, 20), this.q.spot), t = Math.min(this.q.line, Math.max(d - R * 0.7, 0)) / d; o = { x: h.x, y: h.y, z: h.z, ax: (P.x - h.x) * t, az: (P.z - h.z) * t, d, s: this.thinned(d * s, R) / d, r, k: R / r, fresh: !was }; } };
    if (h) place(h); if (!o && was && G?.seeing && this.sees(was.x, was.y, was.z, was.r / 2)) place(this.last.set(was.x, was.y, was.z)); if (!o && G?.seeing) { const b = N.below?.(R * Math.tan(BARE * Math.PI / 360) / Math.tan(cam.fov * Math.PI / 360)); if (b) place(b); }      // the middle of the glass went over the skyline: what grew just below it stays, or grows
    if (o) { V.set(o.x, o.z, o.s, o.k); this.uniforms.uCvLine.value.set(o.ax, o.az); } else V.w = 0; return o;
  }
  // The map of the ground still holds another place there (it repeats every 256 m): bare until the blocks of this one have grown
  claim(o) { const n = Math.ceil((o.r + Math.hypot(o.ax, o.az) / 2) / BLOCK), X = Math.floor((o.x + o.ax / 2) / BLOCK), Z = Math.floor((o.z + o.az / 2) / BLOCK); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const x = (X + i) * BLOCK, z = (Z + j) * BLOCK; if (!this.within(o, x, z, BLOCK)) continue; const h = this.owner[this.cell({ x, z })]; if (!h || h.x !== x || h.z !== z) this.earth({ x, z, ground: PLAIN, way: null }); } }
  // Single blades only where they can be told apart: seen as from more than some 20 m the meadow in the glass is drawn as from twice as far (a tenth of the triangles, hardly a difference to be seen), and it still ends where it did
  thinned(d, R) { const [a, b] = this.q.far, t = Math.min(Math.max((d - a) / (b * 1.4 - a), 0), 1); return d + Math.min(d, (R - d) / 2) * t * t * (3 - 2 * t); }
  // The map of the ground repeats every 256 m: is the place of this block needed by one that the glass points at? The ground round one's feet waits until the glass is down
  taken(b) { const o = this.spot, h = o && this.owner[this.cell(b)]; return !!h && this.within(o, h.x, h.z, BLOCK) && !this.within(o, b.x, b.z, BLOCK); }
  // The meadow in the glass is a strip from the place aimed at some way towards the eye (ax, az): a rise in front of that place is in the picture too. off: how far a point lies from its middle line
  off(o, x, z) { const u = x - o.x, v = z - o.z, t = Math.min(Math.max((u * o.ax + v * o.az) / Math.max(o.ax * o.ax + o.az * o.az, 1e-3), 0), 1); return Math.hypot(u - o.ax * t, v - o.az * t); }
  within(o, x, z, size) { return this.off(o, x + size / 2, z + size / 2) < o.r + size * 0.6; }
  // How far the terrain has slid towards its coarser level at the corners of the nine tiles around the camera
  follow(P) {
    const U = this.uniforms, T = this.ctx.app?.modules.terrain, x0 = (Math.floor(P.x / 128) - 1) * 128, z0 = (Math.floor(P.z / 128) - 1) * 128, M = U.uCvMorph.value, lod = T?.lod; U.uCvCorner.value.set(x0, z0); for (const m of M) m.setScalar(lod ? 1 : 0);
    const g = T?.material?.uniforms; if (g?.uHutGround && g.uHutAt && g.uHutGround.value) { U.uHutGround.value = g.uHutGround.value; U.uHutAt.value = g.uHutAt.value; }
    if (lod) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) { const n = this.ctx.tiles.nodeAt(x0 + i * 128 + 64, z0 + j * 128 + 64, false), t = n?.t; if (!t?.up?.split || n.size !== 128) continue; for (let c = 0; c < 4; c++) M[j + (c >> 1)].setComponent(i + (c & 1), Math.min(Math.max(n.l - t.corner[c].level, 0), 1)); }
  }
  sees(x, y, z, r) { const F = this.planes; for (let i = 0; i < 20; i += 4) if (F[i] * x + F[i + 1] * y + F[i + 2] * z + F[i + 3] < -r) return false; return true; }
  put(L, x, y, z, id, sky, age, again = 0) { const o = L.n++ * 8, D = L.data; D[o] = x; D[o + 1] = y; D[o + 2] = z; D[o + 3] = id; D[o + 4] = sky; D[o + 5] = age; D[o + 6] = again; }
  send(L) { L.mesh.visible = L.n > 0; L.geometry.instanceCount = L.n; if (!L.n) return; L.range.count = L.n * 8; L.buffer.updateRanges.length = 0; L.buffer.updateRanges.push(L.range); L.buffer.needsUpdate = true; }
  // Grows the surroundings of a place that one is about to reach (world x, z), so that everything stands when the camera arrives. Flights do this by themselves
  prefetch(x, z) { if (!Number.isFinite(x + z)) return; const g = this.goal; g.x = x; g.z = z; g.until = performance.now() + 9000; }
  // Blocks around a place, nearest first; returns how many are not there yet. ask: order what is missing, sow: put their shade on the ground
  want(px, pz, R, ask, sow, strip) {
    const bx = Math.floor(px / BLOCK), bz = Math.floor(pz / BLOCK), n = Math.ceil(R / BLOCK), s = this.stamp, room = this.q.slots - 2; let missing = 0;
    for (let ring = 0; ring <= n; ring++) for (let j = -ring; j <= ring; j++) for (let i = -ring; i <= ring; i += Math.abs(j) === ring ? 1 : 2 * ring || 1) {
      const X = (bx + i) * BLOCK, Z = (bz + j) * BLOCK, dx = Math.max(X - px, px - X - BLOCK, 0), dz = Math.max(Z - pz, pz - Z - BLOCK, 0); if (dx * dx + dz * dz > R * R || strip && !this.within(strip, X, Z, BLOCK)) continue; const k = (bx + i + 32768) * 65536 + bz + j + 32768, b = this.blocks.get(k); if (b?.used === s) continue; if (++this.held > room) return missing; if (b) { b.used = s; if (!b.info) missing++; else if (sow && this.owner[this.cell(b)] !== b && !this.taken(b)) { missing++; if (this.sown++ < 6) this.earth(b); } continue; }
      missing++; if (!ask || this.jobs >= this.q.jobs) continue; const N = this.node(X + BLOCK / 2, Z + BLOCK / 2); if (!N.ready) continue; this.request(k, bx + i, bz + j, N);
    }
    if (this.nodes.size > 14 && s % 60 === 0) for (const [k, e] of this.nodes) if (e.ready && e.used < s - 600) { this.nodes.delete(k); this.ask({ drop: k }); }
    return missing;
  }
  async request(k, x, z, N) { const b = { key: k, x: x * BLOCK, z: z * BLOCK, slot: -1, info: null, used: this.stamp, age: 0, near: 1e9, lo: 0, hi: 0, data: null }; this.blocks.set(k, b); this.jobs++; try { b.data = await this.ask({ block: [N.key, x, z] }); this.ready.push(b); } catch { this.blocks.delete(k); } finally { this.jobs--; } }
  // Hands finished blocks to the graphics chip, two per frame
  take(P, R) {
    for (let i = 0; i < 2 && this.ready.length; i++) {
      const b = this.ready.shift(), afar = Math.hypot(b.x + BLOCK / 2 - P.x, b.z + BLOCK / 2 - P.z) > R; if (this.blocks.get(b.key) !== b) continue; let s = this.free.pop(); if (s === undefined) { let old = null; for (const c of this.blocks.values()) if (c.slot >= 0 && c.used < this.stamp - 2 && (!old || c.used < old.used)) old = c; if (!old) { this.blocks.delete(b.key); continue; } s = old.slot; this.blocks.delete(old.key); }
      const r = this.ctx.renderer, gl = r.getContext(); r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, r.properties.get(this.tufts).__webglTexture); r.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); r.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); r.state.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, s * SIDE, WIDTH, SIDE, gl.RGBA_INTEGER, gl.UNSIGNED_INT, b.data.tufts); b.count = b.data.count; if (b.count) { r.state.bindTexture(gl.TEXTURE_2D, r.properties.get(this.places).__webglTexture); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, s, b.count * 2, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, b.data.plants); b.pw = b.data.plants; b.pf = new Float32Array(b.pw.buffer, b.pw.byteOffset, b.pw.length); if (!(afar && this.spot)) this.news = true; } r.state.unbindTexture(); b.ground = b.data.ground; b.way = b.data.way;
      b.slot = s; b.info = b.data.info; b.data = null; b.lo = 1e9; b.hi = -1e9; for (let p = 0; p < 256; p += 4) { b.lo = Math.min(b.lo, b.info[p]); b.hi = Math.max(b.hi, b.info[p + 1]); } if (afar && !this.spot || this.ctx.app?.warp) b.age = 1;
    }
  }
  // The map of the ground repeats every 256 m: a block writes its part when the camera comes to it
  cell(b) { return (b.z / BLOCK & 15) * 16 + (b.x / BLOCK & 15); }
  earth(b) { const r = this.ctx.renderer, gl = r.getContext(); r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, r.properties.get(this.ground).__webglTexture); r.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); r.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); r.state.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, (b.x / BLOCK & 15) * GROUND, (b.z / BLOCK & 15) * GROUND, GROUND, GROUND, gl.RGBA, gl.UNSIGNED_BYTE, b.ground); const c = this.cell(b); if (b.way || this.owner[c]?.way) gl.texSubImage2D(gl.TEXTURE_2D, 0, (b.x / BLOCK & 15) * GROUND, ((b.z / BLOCK & 15) + 16) * GROUND, GROUND, GROUND, gl.RGBA, gl.UNSIGNED_BYTE, b.way ?? NO_WAY); r.state.unbindTexture(); this.owner[c] = b; }
  setQuality(q) { this.quality = q; const n = QUALITY[q]; if (!n || n === this.q) return; this.q = n; if (!this.loaded) return; if (q !== 'low' && this.plants?.small) this.plants.full(); this.memory(); this.nodes.clear(); }
  dispose() { this.worker?.terminate(); this.ctx.light.shadowCasters?.delete(this.plants?.casters); this.plants?.dispose(); this.places?.dispose(); this.none?.dispose(); this.tufts?.dispose(); this.shapes?.dispose(); this.shadeOn(this.ctx.app?.modules.terrain, false); this.ground?.dispose(); for (const d of this.draws || []) { d.geometry.dispose(); d.mesh.material.dispose(); } this.object.removeFromParent(); this.loaded = false; }
}
