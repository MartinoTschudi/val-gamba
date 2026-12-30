// The ground: streams the quadtree of assets/tiles, draws it in one call with geomorphing, and colours it (material.js).
//   const terrain = new Terrain(ctx); await terrain.load(progress); terrain.update(frame);
//   terrain.setSurface('photo' | 'map' | 'geology' | 'slope', texture)   texture: drape over the core raster, north up, sRGB
//   terrain.heightAt(x, z)      height of the drawn mesh at full detail (tiles.heightAt is bilinear, this one follows the two triangles of a cell)
//   terrain.ready / terrain.idle   everything visible has arrived / and has finished fading in
import * as THREE from 'three';
import { Pool, STEPS } from './pool.js'; import { Lod } from './lod.js'; import { terrainMaterial, loadGround, placeMaterial, groundDefines } from './material.js'; import { Horizon } from './horizon.js';
import { LEAF_LEVEL, ROOT_LEVEL, CURVE_RADIUS, nodeSize } from '../core/frame.js'; import { HN, key, lift } from '../core/tiles.js'; import { FINER } from '../core/small.js';

// near: patches in one square of the near shadows
// texel: a picture pixel may cover this many screen pixels where its level is fully shown; layers: pictures in GPU memory; shapes: height fields there, spare: how many of them are kept for the binocular (the bare eye would only draw more ground with them, not better); glass: how many times its own size a node may stand away in the binocular and still be shown in full (6 for the bare eye); fine: radius (m) of the mesh with all heights of 0.5 m, beyond it takes every second one
const QUALITY = {
  high:   { texel: 1.7, size: 1024, layers: 150, shapes: 660, spare: 140, fine: 120, upload: 3.0e6, jobs: 8, workers: 4, detail: 2, near: 420, glass: 12 },
  medium: { texel: 1.8, size: 1024, layers: 110, shapes: 500, spare: 100, fine: 90, upload: 1.6e6, jobs: 5, workers: 3, detail: 1, near: 300, glass: 12 },
  low:    { texel: 2.0, size: 512,  layers: 110, shapes: 500, spare: 60, fine: 60, upload: 0.8e6, jobs: 3, workers: 2, detail: 0, near: 200, glass: 8 },
}; if (FINER) Object.assign(QUALITY.low, { shapes: 600, near: 300 });
const BARE = 55;                                            // lens (degrees) of somebody on foot: the binocular is measured against it
const PATIENCE = 150;                                       // pictures a shape or picture waits for a free place while nothing at all becomes free
const GOAL = 100;                                           // m around the end of a flight that are made as fine as possible before the camera is there
const PATCH = 64, FLOATS = 28, FINE = 150;                 // cells per side of a patch (a node has 4 x 4); floats per instance; patches of the fine mesh at most
const PARTS = [['iPlace', 0], ['iMap', 4], ['iMorph', 8], ['iRise', 24], ['iOwn', 12], ['iUp', 16], ['iMore', 20]];      // with their place among the floats; the shadows need the first four

const unit = v => v < 0 ? 0 : v > 1 ? 1 : v;

export class Terrain {
  constructor(ctx, opts = {}) {
    this.ctx = ctx; this.q = { ...(QUALITY[ctx.quality] || QUALITY.high), ...opts }; this.object = new THREE.Group(); this.object.name = 'terrain'; this.object.matrixAutoUpdate = false; this.last = new THREE.Vector3(NaN); this.speed = new THREE.Vector3(); this.ahead = new THREE.Vector3();
    this.done = []; this.shapes = []; this.now = 0; this.generation = 0; this.pictures = []; this.pending = new Map(); this.jobs = 0; this.nextId = 1; this.spare = 0; this.planes = new Float64Array(24); this.m = new THREE.Matrix4(); this.surface = 'photo'; this.stats = { nodes: 0, patches: 0, triangles: 0, resident: 0, uploads: 0, cpu: 0 }; this.squeeze = 1; this.level = ctx.quality; this.seat = { p: new THREE.Vector3(NaN), q: new THREE.Quaternion(), pixel: 0 }; this.waited = this.peaks = 0; this.raised = false; this.idle = false; this.ready = false; this.culling = true;
  }

  async load(progress = () => {}) {
    const { tiles, renderer } = this.ctx; if (!tiles.root) await tiles.load(); this.tiles = tiles; this.lod = new Lod(tiles); this.lod.visible = t => this.sees(t); this.lod.beside = t => this.sees(t, 128, 20); this.pool = new Pool(renderer, this.q.size, this.q.layers, this.q.shapes); this.horizon = new Horizon(this);
    this.scans = this.q.detail; const ground = loadGround(this.ctx, this.q).catch(e => { console.warn('terrain: ' + e.message); this.groundLost = 1; return {}; }); /* the picture without the fine scans is better than none */ this.reliefIndex = await fetch(this.ctx.assets + 'ground/relief.json').then(r => r.ok ? r.json() : null).catch(() => null); this.reliefFiles = new Map(); for (const i of this.reliefIndex?.start?.[tiles.first] ?? []) this.reliefFile(i).catch(() => {}); this.lost = new Map(); this.stuck = 0;
    this.few = !this.q.detail; this.startWorkers(); this.material = await terrainMaterial(this); this.makeMesh();
    // The first picture needs the coarse levels; the rest arrives while flying
    const first = this.lod.all.filter(t => t.n.l <= -3).sort((a, b) => a.n.l - b.n.l); let n = 0; this.filling = true;
    const all = first.flatMap(t => [this.request(t, 1e5 - t.n.l * 1e3), this.picture(t, 1e4)]).map(p => p.then(() => progress(0.8 * ++n / first.length / 2))); while (n < 2 * first.length) { this.takeUploads(1e9); await Promise.race([Promise.allSettled(all), new Promise(r => setTimeout(r, 8))]); }
    this.filling = false; const scans = ground.then(g => { if (this.ground) return this.giveBack(g); this.ground = g; for (const [k, t] of Object.entries(g)) if (this.material.uniforms[k]) this.material.uniforms[k].value = t; });
    await (this.few ? Promise.race([scans, new Promise(r => setTimeout(r, 6000))]) : scans); progress(1);      // phones: a request that hangs must not hold the first picture; the scans go in when they arrive
  }

  // One patch: a grid of cells, `s` heights wide each. `fine` marks the mesh near the camera for the shader
  grid(s, fine) {
    const w = PATCH / s, v = w + 1, p = new Float32Array(v * v * 3), ix = []; for (let j = 0, k = 0; j < v; j++) for (let i = 0; i < v; i++) { p[k++] = i * s; p[k++] = fine; p[k++] = j * s; }
    for (let b = 0; b < w; b += 16) for (let j = 0; j < w; j++) for (let i = b; i < Math.min(b + 16, w); i++) { const a = j * v + i; ix.push(a, a + v, a + 1, a + 1, a + v, a + v + 1); }      // strips of 16 columns keep the vertex cache full
    return { position: new THREE.BufferAttribute(p, 3), index: new THREE.BufferAttribute(new Uint16Array(ix), 1), tris: ix.length / 3 };
  }
  // A mesh drawn `max` times at most, with the instance data `data`
  batch(grid, max, parts, material, name) {
    const g = new THREE.InstancedBufferGeometry(), data = new Float32Array(max * FLOATS), b = new THREE.InstancedInterleavedBuffer(data, FLOATS, 1); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', grid.position); g.setIndex(grid.index); PARTS.slice(0, parts).forEach(([n, at]) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(b, 4, at))); g.instanceCount = 0;
    const mesh = new THREE.Mesh(g, material); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.name = name; mesh.renderOrder = 5;      // after everything that may hide it: its pixels are the dearest
    return { mesh, geometry: g, data, buffer: b, max, tris: grid.tris, count: 0 };
  }
  makeMesh() {
    this.dropMesh(); const all = this.grid(1, 1), half = this.grid(2, 0), S = this.material.userData.shadow; this.head = new Float32Array(FLOATS);
    this.near = this.batch(all, FINE, 7, this.material, 'ground near'); this.far = this.batch(half, this.q.shapes * 16, 7, this.material, 'ground'); this.object.add(this.near.mesh, this.far.mesh);
    // Boulders and banks throw sharp shadows near the camera: the same patches once more, chosen for each square of the light's shadow atlas
    this.shadowNear = this.batch(all, FINE, 4, S, 'shadow near'); this.shadowFar = this.batch(half, this.q.near, 4, S, 'shadow'); this.shadow ??= Object.assign(new THREE.Group(), { onShadow: i => this.fillShadow(i) }); for (const b of [this.shadowNear, this.shadowFar]) { b.mesh.shadowMaterial = S; this.shadow.add(b.mesh); } this.ctx.light.shadowCasters?.add(this.shadow);
  }
  dropMesh() { for (const k of ['near', 'far', 'shadowNear', 'shadowFar']) if (this[k]) { this[k].mesh.removeFromParent(); this[k].geometry.dispose(); this[k] = null; } }
  // Writes `head` for patch q into a batch
  put(b, q) { if (b.count >= b.max) return; const o = b.count++ * FLOATS; b.data.set(this.head, o); b.data[o + 3] = q; }
  flush(b) { b.buffer.clearUpdateRanges(); if (b.count) { b.buffer.addUpdateRange(0, b.count * FLOATS); b.buffer.needsUpdate = true; } b.geometry.instanceCount = b.count; b.mesh.visible = b.count > 0; }
  // Does the square reach into the circle of the fine mesh? Only the finest level has one: a coarser node could not meet its finer neighbour along the edge
  isNear(l, x, z, s, F = this.material.uniforms.uFine.value) { if (l < LEAF_LEVEL) return false; const dx = Math.max(x - F.x, F.x - x - s, 0), dz = Math.max(z - F.y, F.y - z - s, 0); return dx * dx + dz * dz < F.z * F.z; }
  headOf(t) {
    const H = this.head, n = t.n, solo = !t.up?.ready; H[0] = n.x; H[1] = n.z; H[2] = n.size / 256; H[4] = t.layer; H[5] = solo ? t.layer : t.up.layer; H[6] = n.ix & 1; H[7] = n.iz & 1; for (let c = 0; c < 4; c++) H[8 + c] = solo ? 0 : unit(n.l - t.corner[c].level); const e = n.e, u = solo ? e : t.up.n.e; H[24] = e.base; H[25] = e.step; H[26] = u.base; H[27] = u.step; return H;
  }
  fillShadow({ camera, radius, sun }) {
    const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], N = this.shadowNear, W = this.shadowFar; N.count = W.count = 0;
    this.material.userData.shadow.uniforms.uPush.value.copy(sun).multiplyScalar(radius / 1024 * 2.5);      // away from the sun by 2.5 texels, or the ground shades itself in stripes
    const hit = (x, z, s, lo, hi) => { const h = s / 2, dx = x + h - cx, dz = z + h - cz, dy = (lo + hi) / 2 - cy, v = (hi - lo) / 2; for (let k = 0; k < 8; k += 4) if (Math.abs(dx * e[k] + dy * e[k + 1] + dz * e[k + 2]) > radius + h * (Math.abs(e[k]) + Math.abs(e[k + 2])) + v * Math.abs(e[k + 1])) return false; return true; };
    if (radius <= 250) for (const t of this.lod.drawn) {      // further out the mountain shadows of the light are as fine
      const n = t.n; if (!t.box || !hit(n.x, n.z, n.size, t.minY, t.maxY)) continue; const s = n.size / 4, B = t.box; this.headOf(t);
      for (let q = 0; q < 16; q++) { const i = q & 3, j = q >> 2, k = (j * 16 + i * 2) * 2, x = n.x + i * s, z = n.z + j * s; if (hit(x, z, s, Math.min(B[k], B[k + 2], B[k + 16], B[k + 18]), Math.max(B[k + 1], B[k + 3], B[k + 17], B[k + 19]))) this.put(this.isNear(n.l, x, z, s, this.material.userData.shadow.uniforms.uFine.value) ? N : W, q); }
    }
    this.flush(N); this.flush(W);
  }

  // ---- Loading ------------------------------------------------------------------------------------------------------
  startWorkers() {
    this.workers = []; let more = 6; const url = new URL('./worker.js', import.meta.url), start = () => add(new Worker(url, { type: 'module' }));      // more: how often one whose script got lost is started again
    const add = w => { w.load = 0; w.onmessage = e => { w.load -= this.pending.get(e.data.id)?.weight ?? 0; this.arrived(e.data); }; w.onerror = e => { e.preventDefault?.(); this.workers = this.workers.filter(x => x !== w); for (const [id, p] of this.pending) if (p.worker === w) { p.worker = null; this.local(p.job); } if (more-- > 0) setTimeout(start, 2000); }; this.workers.push(w); };
    // Decoding also works without workers (a strict sandbox may forbid them), only slower
    try { const n = Math.min(this.q.workers, Math.max(1, (navigator.hardwareConcurrency || 4) >> 1)); for (let i = 0; i < n; i++) start(); } catch { this.workers = []; }
  }
  local(job) { const get = () => import('./decode.js'); this.chain = (this.chain || Promise.resolve()).then(async () => { const { decodeNode } = await get().catch(() => new Promise(ok => setTimeout(ok, 1000)).then(get)); this.arrived(await decodeNode(job)); }).catch(e => this.arrived({ id: job.id, error: String(e) })); }
  // Bytes of a part, from the node itself or the nearest ancestor that has it, with the square it covers there
  async bytes(n, p, prio) {
    let x = 0, y = 0, s = 1; while (n && !n.e[p]) { x = (x + (n.ix & 1)) / 2; y = (y + (n.iz & 1)) / 2; s /= 2; n = n.parent; } if (!n) return null;
    // A pack that is missing or broken must not hold up the others: whoever needs it is told so at once for a while, and shows what it has
    const i = p === 'h' ? n.e.hf ?? n.e.f : n.e.f; if (this.lost.get(i) > performance.now()) throw new Error('pack ' + i + ' is missing'); let d; try { d = await this.tiles.file(i, prio); this.lost.delete(i); } catch (e) { this.lost.set(i, performance.now() + 20000); throw e; }
    const [o, l] = n.e[p]; if (o + l > d.byteLength) throw new Error('pack ' + i + ' is too short'); return { bytes: new Uint8Array(d, o, l).slice(), x, y, s, step: n.e.step, base: n.e.base };
  }
  reliefFile(i) { let f = this.reliefFiles.get(i); if (!f) this.reliefFiles.set(i, f = fetch(this.ctx.assets + 'ground/' + this.reliefIndex.files[i]).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })); return f; }
  async reliefBytes(n, prio) {                             // baked slopes for coarse nodes, see docs/dev/terrain-render/bake_relief.py
    const e = this.reliefIndex?.nodes[n.k]; if (!e) return null; try { return { bytes: new Uint8Array(await this.reliefFile(e[0]), e[1], e[2]).slice(), x: 0, y: 0, s: 1 }; } catch { this.reliefFiles.delete(e[0]); return null; }
  }
  // Hands a job to the least busy worker; resolves to its result
  work(job) { return new Promise((ok, no) => { job.id = this.nextId++; const p = { ok, no, job, worker: null, weight: job.kind === 'shape' ? 1 : 6 }; this.pending.set(job.id, p); const w = this.workers.reduce((b, x) => !b || x.load < b.load ? x : b, null); if (w) { p.worker = w; w.load += p.weight; w.postMessage(job); } else this.local(job); }); }
  arrived(d) { const p = this.pending.get(d.id); if (!p) return; this.pending.delete(d.id); if (d.error) p.no(new Error(d.error)); else p.ok(d); }
  // By how many levels the ground in view is still coarser than it should be, shape or picture (about 1 or less when all is there)
  get rough() { let m = 0; for (const t of this.lod.drawn) if (t.seen) { let p = t, k = 0; while (p && p.pic < 0) { p = p.up; k++; } m = Math.max(m, k + (t.kids ? t.want - t.n.l : 0)); } return this.lod.drawn.length ? m : 9; }
  failed(t, e) { t.failed = (t.failed || 0) + 1; t.retry = this.lod.stamp + 120 * t.failed; if (t.failed === 1) console.warn('terrain: ' + t.n.k + ' did not load, its coarser neighbourhood stays: ' + e.message); }
  // A job that waits for more than 4 s (a pack that does not come) lets others pass. Call the result when it is over
  patience(G) { let on = false; const h = setTimeout(() => { on = true; this.stuck++; }, 4000); return () => { clearTimeout(h); if (on && G === this.generation) this.stuck--; }; }
  // Shape of a node: heights only. Resolves when it is on the GPU
  async request(t, prio) {
    t.loading = true; this.jobs++; const G = this.generation, late = this.patience(G); try { const d = await this.work({ kind: 'shape', h: await this.bytes(t.n, 'h', prio) }); if (G !== this.generation) return; t.n.heights ||= d.h; await new Promise(ok => { this.shapes.push({ t, d, ok }); }); } catch (e) { this.failed(t, e); } finally { late(); if (G === this.generation) { t.loading = false; this.jobs--; } }
  }
  // Picture of a node: colour, relief, masks
  async picture(t, prio) {
    const n = t.n; t.drawing = true; this.jobs++; const G = this.generation, late = this.patience(G);
    try {
      const kids = []; if (n.l >= 4) { const add = (m, x, y, s) => { if (m.children && m.l < n.l + 2) m.children.forEach((c, i) => add(c, x + (i & 1) * s / 2, y + (i >> 1) * s / 2, s / 2)); else if (m !== n) kids.push([m, x, y, s]); }; add(n, 0, 0, 1); }
      const [h, c, m, k, a, relief, ...K] = await Promise.all([this.bytes(n, 'h', prio), this.bytes(n, 'c', prio), this.bytes(n, 'm', prio), this.bytes(n, 'n', prio), this.bytes(n, 'a', prio), n.l < 4 ? this.reliefBytes(n, prio) : null, ...kids.map(q => this.bytes(q[0], 'h', prio).catch(() => null))]);
      const d = await this.work({ kind: 'picture', size: this.q.size, bc: this.pool.bc, h, cell: n.size / 256, c, m, n: k, a, relief, kids: K.includes(null) ? [] : K.map((b, i) => ({ ...b, cell: kids[i][0].size / 256, x: kids[i][1], y: kids[i][2], s: kids[i][3] })) });      // without the finer heights of all four parts the slopes come from its own
      if (G !== this.generation) return; await new Promise(ok => { this.done.push({ t, d, step: 0, ok, layer: -1 }); });
    } catch (e) { this.failed(t, e); } finally { late(); if (G === this.generation) { t.drawing = false; this.jobs--; } }
  }
  // old: only one that is no longer needed
  shapeLayer(old = false) {
    if (!old && this.pool.freeShapes.length > this.spare) return this.pool.freeShapes.pop(); let b = null; const s = this.lod.stamp; for (const t of this.lod.all) if (t.ready && !t.resident && !t.split && t.used < s - 8 && t.n.l > ROOT_LEVEL + 1 && (!b || t.used < b.used)) b = t; if (!b) return -1;
    b.ready = false; const l = b.layer; b.layer = -1; if (b.up) b.up.resident--; if (b.n.l > 2) b.n.heights = null; return l;             // heights of coarse nodes stay for heightAt
  }
  // The oldest picture makes room, a coarse one (level 2 and below) half a minute later than a fine one: without it a whole mountainside is one flat colour until something arrives
  pictureLayer() {
    if (this.pool.free.length) return this.pool.free.pop(); let b = null; const s = this.lod.stamp, age = t => t.shown + (t.n.l < 3 ? 1800 : 0); for (const t of this.lod.all) if (t.pic >= 0 && t.shown < s - 8 && t.n.l > ROOT_LEVEL && (!b || age(t) < age(b))) b = t; if (!b) return -1; const l = b.pic; b.pic = -1; return l;
  }
  takeUploads(budget) {
    let left = budget; const t0 = performance.now(), calm = this.hurry || !(this.pace > 3); if (budget < 1e8 && !calm) left = Math.min(left, 1.1e6); if (!this.tiles.calm) left = Math.max(left, 6e6); this.patienceMs = !this.tiles.calm ? 25 : calm ? 2.5 : 1.2;      // while the camera moves, a long picture is seen as a jerk
    while (this.shapes.length && left > 0) {
      const u = this.shapes[0], t = u.t, l = this.shapeLayer(); if (l < 0) { const none = ++this.waited > PATIENCE; if (none || this.lod.stamp - t.used > 30) { if (none) t.refused = this.lod.trip; this.shapes.shift(); u.ok(); continue; } this.full = true; break; } this.waited = 0;
      left -= this.pool.uploadShape(l, u.d.h); this.shapes.shift(); t.layer = l; t.box = u.d.box; t.ready = true; t.failed = 0; if (t.up) t.up.resident++; u.ok(); this.horizon.dirty = true;
    }
    while (left > 0 && this.done.length) {
      const u = this.done[0]; if (u.layer < 0) { u.layer = this.pictureLayer(); if (u.layer < 0) { const none = ++this.waited > PATIENCE; if (none || this.lod.stamp - u.t.shown > 30) { if (none) u.t.dull = this.lod.trip; this.done.shift(); u.ok(); continue; } this.full = true; break; } this.waited = 0; }
      left -= this.pool.upload(u.layer, u.step++, u.d); this.stats.uploads++; if (u.step >= STEPS) { this.done.shift(); const t = u.t; t.pic = u.layer; t.born = this.now; t.shown = this.lod.stamp; t.failed = 0; u.d = null; u.ok(); }
      if (performance.now() - t0 > this.patienceMs && budget < 1e8) break;
    }
    this.ctx.renderer.state.unbindTexture();
  }

  // ---- Every frame ----------------------------------------------------------------------------------------------------
  update(frame) {
    if (!this.lod || this.filling) return; const t0 = performance.now(), cam = this.ctx.camera, p = cam.position, q = this.q, dt = frame.dt || 1 / 60;
    if (Number.isNaN(this.last.x)) this.last.copy(p); const jump = this.last.distanceTo(p), leap = jump > 400 && jump / Math.max(dt, 1e-3) > 3 * (this.pace || 0); this.speed.subVectors(p, this.last).multiplyScalar(1 / Math.max(dt, 1e-3)); this.last.copy(p); if (leap) this.speed.set(0, 0, 0); this.pace = this.speed.length(); this.ahead.copy(p).addScaledVector(this.speed, 0.8);
    const pixel = 2 * Math.tan(cam.fov * Math.PI / 360) / (frame.view.h * (frame.view.sharp ?? frame.view.dpr)), bare = 2 * Math.tan(BARE * Math.PI / 360), glass = Math.max(bare / (2 * Math.tan(cam.fov * Math.PI / 360)), 1), want = 1 / (q.size * pixel * q.texel), of = (v, most) => Math.min(Math.max(v, 0.9), most) * this.squeeze, reach = of(want, glass > 2 ? q.glass : 6); this.reach = reach; this.spare = glass > 2 ? 0 : q.spare; this.lod.extra = glass > 2 ? Math.max(Math.log2(reach / of(want / glass, 6)), 0) : 0;
    { const s = this.seat, r = cam.quaternion; s.pixel = Math.max(s.pixel, pixel); if (!(s.p.distanceToSquared(p) < 1 && 1 - Math.abs(s.q.dot(r)) < 3e-4 * Math.max(Math.min(cam.fov / 45, 1) ** 2, 0.01) && s.pixel < pixel * 1.03)) { s.p.copy(p); s.q.copy(r); s.pixel = pixel; this.lod.trip++; this.waited = this.peaks = 0; this.raised = false; } }      // another view, or finer pixels
    this.now += dt; this.takeUploads(q.upload); this.frustum(cam);
    // Nothing at all to draw yet (the coarsest tile failed): ask again instead of stopping
    const R = this.lod.root; if (!R.ready || !R.box) { this.lod.stamp++; if (!R.loading && !(R.retry > this.lod.stamp)) this.request(R, 1e6); this.ready = this.idle = false; return; }
    // After a leap the picture settles at once: nobody has seen the old one from here. A quick swipe gathers speed instead and is not one. The same under the still picture at the start and after a change of quality (tiles.calm):
    // every level waits for the one before it, and fading each of them in took eight seconds that nobody saw
    if (leap || !this.tiles.calm) this.catchUp = 40; this.hurry = this.catchUp > 0; const fast = this.hurry ? (this.catchUp--, 10) : dt;
    this.horizon.update(p, cam); const drawn = this.lod.update(p, this.ahead, reach, fast), up = p.y - (this.heightAt(p.x, p.z) || 0); for (const [u, r] of [[this.material.uniforms.uFine, q.fine * Math.min(Math.max(glass / 2, 1), 7)], [this.material.userData.shadow.uniforms.uFine, q.fine]]) u.value.set(p.x, p.z, Math.sqrt(Math.max(r * r - up * up, 1)));      /* in the glass the finest mesh reaches further out, but not that of the shadows */ this.fill(drawn); this.ask();
    this.ready = !this.lod.wish.length && !this.pictures.length && !this.done.length && !this.shapes.length && this.jobs === 0; this.lod.settled &&= this.crisp; this.idle = this.ready && this.lod.settled; 
    // The near shadows are kept from frame to frame: while the ground still refines they must be drawn again, after a jump soon, otherwise now and then
    if (this.idle ? !this.wasIdle : this.lod.stamp % (this.hurry ? 4 : 16) === 0) this.ctx.light.casterChanged?.(); this.wasIdle = this.idle;
    // Too little memory for this view: show it a little coarser instead of thrashing. What finds no room even so gives up until the view changes, and three tries to go finer again are enough: the page must come to rest
    for (let i = 0; i < 4 && this.pool.freeShapes.length < this.spare; i++) { const l = this.shapeLayer(true); if (l < 0) break; this.pool.freeShapes.push(l); }      // the glass is down
    if (this.full) { if (this.raised) { this.raised = false; this.peaks++; } this.squeeze = Math.max(this.squeeze * 0.97, 0.45); this.full = false; } else if (this.squeeze < 1 && this.ready && this.peaks < 3 && this.lod.stamp % 30 === 0) { const s = this.lod.stamp - 8; let a = this.pool.free.length, b = this.pool.freeShapes.length; for (const t of this.lod.all) { if (t.pic >= 0 && t.shown < s) a++; if (t.ready && !t.resident && !t.split && t.used < s) b++; } if (a > 12 && b - this.spare > 20) { this.squeeze = Math.min(1, this.squeeze * 1.06); this.raised = true; this.waited = 0; this.lod.trip++; } }
    this.material.uniforms.uPixel.value = pixel; placeMaterial(this.material, p); this.stats.cpu = performance.now() - t0;
  }
  ask() {
    const s = this.lod.stamp, q = this.tiles.calm ? this.q : { ...this.q, jobs: this.q.jobs + 5 }, best = L => { let b = -1; for (let i = L.length - 1; i >= 0; i--) if (L[i].retry > s) { L[i] = L[L.length - 1]; L.pop(); } for (let i = 0; i < L.length; i++) if (b < 0 || L[i].priority > L[b].priority) b = i; if (b < 0) return null; const t = L[b]; L[b] = L[L.length - 1]; L.pop(); return t; };
    // Shapes first: they are small, and the tree cannot grow without them
    const W = this.lod.wish, G = this.goal; for (const t of W) if (t.seen) t.priority += 3; let t;
    if (G) for (const k of G.list) { k.used = s; if (!k.ready && !k.loading && !(k.retry > s) && this.jobs - this.stuck < q.jobs + 14 && this.shapes.length < 20) this.request(k, 1000 - k.n.l); } while (this.jobs - this.stuck < q.jobs + 6 && this.shapes.length < 12 && (t = best(W))) if (!t.loading && !t.ready) this.request(t, 200 + t.priority);
    while (this.jobs - this.stuck < q.jobs && this.done.length < 4 && (t = best(this.pictures))) this.picture(t, 100 + t.priority);
  }
  frustum(cam) {
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = this.m.elements, P = this.planes;
    for (let i = 0; i < 6; i++) { const r = i >> 1, s = i & 1 ? -1 : 1, o = i * 4; for (let k = 0; k < 4; k++) P[o + k] = e[k * 4 + 3] + s * e[k * 4 + r]; }      // left, right, bottom, top, near, far
  }
  // Is a box (heights lo..hi) in view? Heights are lowered by the earth's curvature like in the shader. Returns 0 no, 1 partly, 2 fully
  inView(x0, z0, x1, z1, lo, hi) {
    const p = this.ctx.camera.position, k = 0.5 / CURVE_RADIUS, nx = Math.max(x0 - p.x, p.x - x1, 0), nz = Math.max(z0 - p.z, p.z - z1, 0), fx = Math.max(Math.abs(x0 - p.x), Math.abs(x1 - p.x)), fz = Math.max(Math.abs(z0 - p.z), Math.abs(z1 - p.z)); hi -= (nx * nx + nz * nz) * k; lo -= (fx * fx + fz * fz) * k; let r = 2; const P = this.planes;
    for (let i = 0; i < 20; i += 4) { const a = P[i], b = P[i + 1], c = P[i + 2], d = P[i + 3]; if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? hi : lo) + c * (c > 0 ? z1 : z0) + d < 0) return 0; if (a * (a > 0 ? x0 : x1) + b * (b > 0 ? lo : hi) + c * (c > 0 ? z0 : z1) + d < 0) r = 1; }
    return r;
  }
  // side, up: the node counts as wider and higher by this much (m)
  sees(t, side = 0, up = 0) { const n = t.n, x0 = n.x - side, z0 = n.z - side, x1 = n.x + n.size + side, z1 = n.z + n.size + side; return this.inView(x0, z0, x1, z1, t.minY - 5 - up, t.maxY + 5 + up) > 0 && !(this.culling && this.horizon.hides(x0, z0, x1, z1, t.maxY + up)); }
  // The nearest ancestor of `t` (or itself) whose picture is on the GPU; writes layer, scale and offset of the node inside it
  source(t, o) {
    const D = this.head; let x = 0, y = 0, k = 1, a = t; while (a.pic < 0 && a.up) { x = (x + (a.n.ix & 1)) * 0.5; y = (y + (a.n.iz & 1)) * 0.5; k *= 0.5; a = a.up; }
    a.shown = this.lod.stamp; D[o] = Math.max(a.pic, 0); D[o + 1] = k; D[o + 2] = x; D[o + 3] = y; return a;
  }
  // The end of a flight is known seconds before: the finest shapes and pictures around it are fetched first, all levels at once, and kept until the flight is over (goal = null)
  prefetch(x, z, y = this.heightAt(x, z)) {
    if (!this.lod || !Number.isFinite(y)) return; const g = this.goal = { x, y, z, r2: GOAL * GOAL, list: [] }, cut = new Set(), split = t => { if (cut.has(t) || !t.kids || t.blocked) return; cut.add(t); g.list.push(...t.kids); if (t.up) split(t.up); for (const m of t.near) if (m.up) split(m.up); }, walk = t => { if (!t.kids || t.blocked || this.lod.toGoal(t, g) <= t.n.l) return; split(t); for (const k of t.kids) walk(k); }; walk(this.lod.root);      // a node can only be divided when its neighbours are not much coarser g.list.sort((a, b) => a.n.l - b.n.l || this.lod.toGoal(b, g) - this.lod.toGoal(a, g));
    for (const k of g.list) if (!k.ready) this.tiles.file(k.n.e.hf ?? k.n.e.f, 1000 - k.n.l).catch(() => {});      // the heights first, or pictures take all six places and a hut stands on coarse ground, with the sky below it
    for (const k of g.list) if (k.pic < 0 && k.n.l > 4) this.tiles.file(k.n.e.f, 300).catch(() => {});
  }
  get goal() { return this.lod?.goal ?? null; } set goal(g) { if (this.lod) this.lod.goal = g; }
  // Picture of a node around the goal that is not in view yet
  early(t) { const w = this.lod.toGoal(t), l = t.n.l; if (w <= l - 1 || t.kids && w > l) return; t.shown = this.lod.stamp; if (t.pic < 0 && !t.drawing) { t.priority = 7 + Math.min(w - l, 1); this.pictures.push(t); } }
  fill(drawn) {
    const H = this.head, cull = this.culling, P = this.pictures, N = this.near, W = this.far, trip = this.lod.trip; let nodes = 0, blur = 0; N.count = W.count = 0; P.length = 0; this.crisp = true; drawn.sort((a, b) => b.want - a.want);
    for (const t of drawn) {
      if (!t.ready || !t.box) continue; const n = t.n, pad = 2 + n.size * 0.002, v = cull ? this.inView(n.x, n.z, n.x + n.size, n.z + n.size, t.minY - pad, t.maxY + pad) : 2; if (!v || cull && this.horizon.hides(n.x, n.z, n.x + n.size, n.z + n.size, t.maxY + pad)) { if (this.goal) this.early(t); continue; } nodes++;
      const s = n.size / 4, L = n.l, B = t.box; let any = false;
      for (let q = 0; q < 16; q++) {
        const i = q & 3, j = q >> 2, x = n.x + i * s, z = n.z + j * s; if (cull) { const k = (j * 16 + i * 2) * 2, lo = Math.min(B[k], B[k + 2], B[k + 16], B[k + 18]) - pad, hi = Math.max(B[k + 1], B[k + 3], B[k + 17], B[k + 19]) + pad; if (v < 2 && !this.inView(x, z, x + s, z + s, lo, hi) || this.horizon.hides(x, z, x + s, z + s, hi)) continue; }
        if (!any) {
          any = true; this.headOf(t); this.source(t, 12); const e = t.up ? this.source(t.up, 16) : t, k = H[17]; if (t.up) { H[17] = k * 0.5; H[18] += (n.ix & 1) * k * 0.5; H[19] += (n.iz & 1) * k * 0.5; } else for (let m = 0; m < 4; m++) H[16 + m] = H[12 + m];
          const age = t.pic < 0 ? 0 : this.hurry ? 9 : this.now - t.born; { const f = Math.max(0, 1 - age * 1.25); H[20] = f * f * (3 - 2 * f); } if (H[20] > 0 && t.dull !== trip) this.crisp = false; if (t.pic < 0) blur++; H[21] = L; H[22] = n.size / H[13] / this.q.size; H[23] = 0;
          // Only a picture more than three levels up is there: a coarse one first, it covers the whole neighbourhood
          if (t.pic < 0 && H[13] < 0.1) { let a = t; for (let i = 0; i < 3 && a.up && a.up.pic < 0; i++) a = a.up; if (a !== t && !a.drawing && a.dull !== trip && !P.includes(a)) { a.priority = 9; P.push(a); } }
          if (t.pic < 0 && !t.drawing && t.dull !== trip) { t.priority = 2 + 0.45 * t.want - L * 0.2 + Math.min(Math.log2(1 / H[13]), 4) * 1.1; if (this.goal && this.lod.toGoal(t) > L - 1) t.priority += 5; P.push(t); } if (t.up && t.up.pic < 0 && !t.up.drawing && t.up.dull !== trip && Math.max(H[8], H[9], H[10], H[11]) > 0.4 && e.shown) { t.up.priority = 1 + t.want - L * 0.2; if (!P.includes(t.up)) P.push(t.up); }
        }
        this.put(N.count < N.max && this.isNear(n.l, x, z, s) ? N : W, q);
      }
    }
    this.flush(N); this.flush(W); const S = this.stats; S.nodes = nodes; S.blur = nodes ? blur / nodes : 0; S.drawn = drawn.length; S.patches = N.count + W.count; S.near = N.count; S.triangles = N.count * N.tris + W.count * W.tris; S.shapes = this.q.shapes - this.pool.freeShapes.length; S.pictures = this.pool.layers - this.pool.free.length;
  }

  // ---- For others -------------------------------------------------------------------------------------------------------
  // Height of the mesh at the finest level: cells are cut from the south-west to the north-east corner
  heightAt(x, z) {
    const n = this.tiles.nodeAt(x, z); if (!n) return NaN; const u = Math.min(Math.max((x - n.x) / n.size * 256, 0), 255.9999), v = Math.min(Math.max((z - n.z) / n.size * 256, 0), 255.9999), i = u | 0, j = v | 0, a = u - i, b = v - j, o = (j + 1) * HN + i + 1, h = n.heights, { base, step } = lift(n);
    return ((a + b <= 1 ? h[o] + (h[o + 1] - h[o]) * a + (h[o + HN] - h[o]) * b : h[o + HN + 1] + (h[o + HN] - h[o + HN + 1]) * (1 - a) + (h[o + 1] - h[o + HN + 1]) * (1 - b)) + base) * step;
  }
  // 'photo' is the ground itself. 'slope' needs no texture; the others take a drape over the core raster (THREE.Texture, first row north)
  setSurface(name, texture = null, mix = 1) { const u = this.material.uniforms; this.surface = name; u.uSurface.value = name === 'photo' ? 0 : name === 'slope' && !texture ? 2 : 1; if (texture) this.drape = texture; u.uDrapeMix.value = name === 'photo' ? 0 : name !== 'slope' && !this.drape ? 0 : mix; this.plan(); }
  // The ground map of the cover (shade between stems, foot of stones) shares its place with the map: both are never needed at once
  coverGround(texture, from, to, end, on) { this.under = texture; this.underOn = on && !!texture; this.material.uniforms.uCvReach.value.set(from, to, end, 0); this.plan(); }
  plan() { const u = this.material.uniforms, map = u.uDrapeMix.value > 0; u.uDrape.value = map ? this.drape ?? null : this.under ?? null; u.uCvReach.value.w = this.underOn && !map ? 1 : 0; }
  setQuality(q) {
    const N = QUALITY[q]; if (!N || !this.pool || q === this.level) return; const old = this.q, was = this.pool; this.q = { ...N }; this.level = q;
    this.generation++; this.stuck = 0; this.idle = this.ready = this.wasIdle = false; this.squeeze = 1; was.dispose(); this.pool = new Pool(this.ctx.renderer, N.size, N.layers, N.shapes); this.done.length = this.shapes.length = this.jobs = 0; for (const t of this.lod.all) { t.ready = t.loading = t.drawing = t.split = false; t.resident = 0; t.layer = t.pic = -1; }
    for (const [u, k] of Object.entries({ uColor: 'color', uRelief: 'relief', uMasks: 'masks', uWet: 'wet', uHeights: 'heights' })) this.material.uniforms[u].value = this.pool.textures[k]; this.reload();
    this.makeMesh(); const show = () => { Object.assign(this.material.defines, groundDefines(this.q.detail, this.few)); this.material.needsUpdate = true; }; show();
    // Whoever began with coarser scans needs finer ones now. Until they are there the ground stays as it is; if another choice overtakes them they are given back
    const had = this.scans; if (N.detail > had) loadGround(this.ctx, N, this.scans = N.detail).then(g => { if (this.scans !== N.detail) return this.giveBack(g); const old = {}; for (const [k, t] of Object.entries(g)) { const u = this.material.uniforms[k]; old[k] = u.value; u.value = t; } this.giveBack(old); this.few = false; this.ground = g; show(); }).catch(e => { if (this.scans === N.detail) this.scans = this.few ? 0 : had; console.warn('terrain: ' + e.message); });
  }
  giveBack(scans) { for (const t of Object.values(scans)) if (t?.isExternalTexture) this.ctx.renderer.getContext().deleteTexture(t.sourceTexture); }
  async reload() { this.filling = true; const all = this.lod.all.filter(t => t.n.l <= -3).flatMap(t => [this.request(t, 1e5), this.picture(t, 1e4)]); let open = true; Promise.allSettled(all).then(() => { open = false; }); while (open) { this.takeUploads(1e9); await new Promise(r => setTimeout(r, 8)); } this.filling = false; }
  dispose() { this.ctx.light.shadowCasters?.delete(this.shadow); this.dropMesh(); for (const w of this.workers || []) w.terminate(); this.pool?.dispose(); this.material?.dispose(); this.object.removeFromParent(); }
}
