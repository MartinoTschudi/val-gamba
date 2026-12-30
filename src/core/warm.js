// Every shader ready before anybody flies: compiling one blocks a frame for up to an eighth of a second, and most of them are first needed at the end of the first flight.
//   const w = new Warm(app); w.compile(root)   sends the shaders of everything below root to the compiler, shown or not, and returns a promise;   await w.draw()   draws each kind once, out of sight
import * as THREE from 'three'; import { shadowDepth } from '../gpu/compare.js';

const still = () => new Promise(ok => { let done = false; const go = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(go); setTimeout(go, 60); });      // a hidden page gets no animation frames
export class Warm {
  constructor(app) { this.app = app; this.ids = new Map(); this.seen = new Set(); this.list = []; this.count = 0; this.ms = 0; }
  id(s) { let i = this.ids.get(s); if (i === undefined) this.ids.set(s, i = this.ids.size); return i; }
  // What the graphics chip builds a pipeline from: both shaders, how colours are mixed, and how the vertices lie in memory
  key(o, m, dark) { const g = o.geometry; let a = ''; for (const n in g.attributes) { const q = g.attributes[n]; a += n + q.itemSize + (q.normalized ? 'n' : '') + (q.array ?? q.data?.array)?.constructor?.name + (q.type ?? '') + (q.isInterleavedBufferAttribute ? q.data.stride : ''); } return [this.id(m.vertexShader), this.id(m.fragmentShader), JSON.stringify(m.defines ?? 0), m.alphaToCoverage, m.colorWrite, m.transparent, m.blending, dark, a].join(); }
  add(o, m, dark) { if (!m?.vertexShader) return null; const k = this.key(o, m, dark); if (this.seen.has(k)) return null; this.seen.add(k); const j = { o, m, dark, soft: m.alphaToCoverage }; this.list.push(j); if (!dark && /^(heath|alder)/.test(m.name)) this.list.push({ ...j, soft: !m.alphaToCoverage }); return j; }      // the shrubs switch the soft edge by distance and season
  // spare: materials an object changes to now and then (o.userData.spare)
  compile(root, dark = false) {
    const fresh = []; root?.traverse(o => { if (!(o.isMesh || o.isPoints || o.isLine) || !o.geometry) return; const x = o.shadowMaterial ?? o.userData.shadowMaterial; for (const m of dark ? [x] : [o.material, ...(o.userData.spare ?? [])]) { const j = this.add(o, m, dark); if (j) fresh.push(j); } });
    if (!fresh.length) return Promise.resolve(); const s = new THREE.Scene(); for (const j of fresh) s.add(this.twin(j)); return Promise.race([this.app.renderer.compileAsync(s, this.app.camera), new Promise(ok => setTimeout(ok, 15000))]).catch(() => {});
  }
  twin({ o, m }) { const q = new (o.isPoints ? THREE.Points : THREE.Mesh)(o.geometry, m); q.frustumCulled = false; q.matrixAutoUpdate = false; if (o.isBatchedMesh) Object.assign(q, { isBatchedMesh: true, _multiDrawInstances: null, _colorsTexture: null, _matricesTexture: null, _indirectTexture: null, _multiDrawStarts: new Int32Array(1), _multiDrawCounts: new Int32Array([3]), _multiDrawCount: 1 }); return q; }
  // A picture that is still to be drawn has no memory yet, and drawing with an integer one of these is an error (1282): nothing would be prepared
  ready({ uniforms }) { for (const k in uniforms) { const t = uniforms[k]?.value; if (t?.isRenderTargetTexture && t.renderTarget) this.app.renderer.initRenderTarget(t.renderTarget); } }
  // One triangle of each kind into small targets like the real ones. budget: ms per frame
  async draw(budget = 12) {
    const { app } = this, r = app.renderer, jobs = this.list.splice(0); if (!jobs.length) return; const real = app.target, N = 4;
    const seen = new THREE.WebGLRenderTarget(N, N, { type: THREE.HalfFloatType, samples: real?.samples ?? 0, depthTexture: new THREE.DepthTexture(N, N, THREE.UnsignedIntType), colorSpace: THREE.NoColorSpace }), d = new THREE.DepthTexture(N, N, THREE.FloatType); shadowDepth(d); const dark = new THREE.WebGLRenderTarget(N, N, { depthTexture: d, format: THREE.RedFormat, type: THREE.UnsignedByteType }), scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = false;
    let t = performance.now(); for (const j of jobs) {
      const q = this.twin(j), g = j.o.geometry, was = g.instanceCount, { start, count } = g.drawRange, old = r.getRenderTarget(), auto = r.autoClear, soft = j.m.alphaToCoverage; j.m.alphaToCoverage = j.soft; scene.add(q); if (was !== undefined) g.instanceCount = 1; g.setDrawRange(0, 3); r.autoClear = false; r.setRenderTarget(j.dark ? dark : seen);
      try { this.ready(j.m); r.render(scene, app.camera); } catch (e) { console.warn('warm: ' + (j.m.name || j.o.name), e.message); } r.setRenderTarget(old); r.autoClear = auto; j.m.alphaToCoverage = soft; g.setDrawRange(start, count); if (was !== undefined) g.instanceCount = was; scene.remove(q); this.count++;
      if (performance.now() - t > budget) { this.ms += performance.now() - t; await still(); t = performance.now(); }
    }
    this.ms += performance.now() - t; seen.depthTexture.dispose(); seen.dispose(); d.dispose(); dark.dispose();
  }
}
