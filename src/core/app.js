// Puts the modules together: renderer, camera, light, time, one frame after another. Pages choose which modules they want.
import * as THREE from 'three';
import { Tiles } from './tiles.js'; import { seasonOf } from './season.js'; import { frameUniforms, CORE } from './frame.js'; import { Warm } from './warm.js'; import { FINER } from './small.js';

export const QUALITY = { high: { dpr: 2, samples: 4 }, medium: { dpr: 1.25, samples: 4 }, low: { dpr: FINER ? 2 : 1.5, samples: 0 } };
export class App {
  // modules: {name: Class}; Light: the class from light/index.js or the stub
  constructor(canvas, { Light, modules = {}, quality = 'high', tiles = './assets/tiles/', assets = './assets/' }) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }); r.autoClear = false; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false;
    // Metal takes a flat value from the first corner of a triangle, WebGL from the last: Safari wrote the forest's whole index list anew for every range it drew, up to 40 GB. No flat value here differs within a triangle
    { const e = r.getContext().getExtension('WEBGL_provoking_vertex'); e?.provokingVertexWEBGL(e.FIRST_VERTEX_CONVENTION_WEBGL); }
    this.quality = quality; this.waiting = new Set(); this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = true; this.camera = new THREE.PerspectiveCamera(45, 1, 1, 200000); this.tiles = new Tiles(tiles); this.light = new Light(); this.light.renderer = r; this.light.scene = this.scene;
    this.ctx = { renderer: r, scene: this.scene, camera: this.camera, tiles: this.tiles, light: this.light, quality, assets, app: this };
    this.modules = Object.fromEntries(Object.entries(modules).map(([k, C]) => [k, new C(this.ctx)])); this.frame = { time: 0, dt: 0, camera: this.camera, sun: this.light.sun, season: null, view: { w: 1, h: 1, dpr: 1 } };
    this.setDate(new Date(2026, 6, 15, 10, 30)); this.resize();
  }
  setDate(d) { this.date = d; this.frame.season = seasonOf(d); this.light.setTime(d); }                                    // d carries local (Swiss) clock time in its local fields
  // late: names of modules that may arrive after the first picture; until then they are neither drawn nor updated. Where the first picture is taken from high above (this.high) they are not even asked for before open() is called.
  // Shaders go to the compiler as soon as their module is there, while others still load. The ground waits for the huts, which add to its shader (join).
  async load(progress = () => {}, late = []) {
    const opened = this.high && new Promise(ok => { this.open = ok; }); this.tiles.first = this.high && this.quality; await this.tiles.load(); this.light.ctx = this.ctx; const w = this.warm = new Warm(this), slow = late.map(k => this.modules[k]).filter(Boolean), L = [this.light, ...Object.values(this.modules).filter(m => !slow.includes(m))], T = this.modules.terrain, compiling = []; let done = 0; for (const m of slow) this.waiting.add(m); this.missing = new Set(['light', ...Object.keys(this.modules).filter(k => !late.includes(k))]);      // names of what has not arrived yet, for the loading line
    await Promise.all(L.map(async m => { await m.load?.(() => {}); if (m !== T && m.object) compiling.push(w.compile(m.object)); this.missing.delete(m === this.light ? 'light' : Object.keys(this.modules).find(k => this.modules[k] === m)); progress(++done / L.length); })); for (const m of L) m.join?.(); if (T) compiling.push(w.compile(T.object)); for (const m of L) if (m !== this.light && m.object && !m.object.parent) this.scene.add(m.object);
    for (const o of this.light.shadowCasters ?? []) compiling.push(w.compile(o, true)); this.compiled = Promise.all(compiling).then(() => w.draw());
    this.later = Promise.all(slow.map(async m => { const q = this.quality; try { await opened; await m.load?.(() => {}); if (this.quality !== q) m.setQuality?.(this.quality); await Promise.all([w.compile(m.object), ...[...this.light.shadowCasters ?? []].map(o => w.compile(o, true))]); await this.compiled; await w.draw(); if (m.object && !m.object.parent) this.scene.add(m.object); this.waiting.delete(m); } catch (e) { console.warn(e); this.onlate?.(e); } }));
  }
  resize() {
    const c = this.renderer.domElement, w = c.clientWidth || innerWidth, h = c.clientHeight || innerHeight, q = QUALITY[this.quality], base = Math.min(devicePixelRatio, q.dpr), fine = base * (this.scale || 1), dpr = this.rest ? base : fine; this.frame.view.fine = fine; if (this.target && this.frame.view.w === w && this.frame.view.h === h && this.frame.view.dpr === dpr) return;
    const full = base, cw = Math.floor(w * full), ch = Math.floor(h * full); if (c.width !== cw || c.height !== ch) { this.renderer.setPixelRatio(full); this.renderer.setSize(w, h, false); }      // the canvas keeps its size when the automatic resolution changes (a new one costs 50 to 80 ms); the last pass stretches the picture to it
    this.camera.aspect = w / h; this.frame.view = { w, h, dpr, fine }; this.renderer.setRenderTarget(null); /* a pass that gives back "the target before" would otherwise bring the old one to life again, and nobody frees it a second time */ this.target?.dispose(); const W = Math.round(w * dpr), H = Math.round(h * dpr);
    this.target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: q.samples, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType), minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, colorSpace: THREE.NoColorSpace });
  }
  // view.sharp: pixels per point for everything that chooses its detail by the size on the screen. The automatic resolution may sink for a few seconds while a place loads;
  // leaves and ground must not turn coarse with it. Only where it stays low does the detail follow, slowly
  // view.fine: the same without that patience. At rest every pixel is drawn (gpu/rest.js), but both stay with what the pace had chosen: nothing changes its shape in a view that stands still
  steady(dt) { if (this.rest) return; const s = this.scale || 1, v = this.sharp ?? 1; this.lowFor = s < v ? (this.lowFor || 0) + dt : 0; this.sharp = s >= v ? s : this.lowFor > 8 ? Math.max(s, v - dt * 0.05) : v; this.frame.view.sharp = Math.min(devicePixelRatio, QUALITY[this.quality].dpr) * this.sharp; }
  setQuality(q) { this.quality = this.ctx.quality = q; for (const m of Object.values(this.modules)) if (!this.waiting.has(m)) m.setQuality?.(q); this.light.setQuality?.(q); this.frame.view.w = 0; this.resize(); }
  // The near plane follows the height above ground, so that both a flower at 0.5 m and a peak at 100 km have depth precision
  lens() { const c = this.camera, g = this.tiles.heightAt(c.position.x, c.position.z), up = Number.isFinite(g) ? Math.max(c.position.y - g, 0) : 500; this.above = up; c.near = Math.min(Math.max(up * 0.12, 0.25), 60); if (c.fov < 12) { const h = (globalThis.nav ?? this.nav)?.glass?.spot, free = h ? h.distanceTo(c.position) / 2 : this.modules.huts?.close < 12 ? c.near : Infinity; c.near = Math.max(Math.min(Math.max(c.near, Math.min(c.near * 12 / c.fov, up * 0.45)), free), 0.06); }      /* in the binocular what stands far away needs the depth; never as far as the ground at one's feet, nor a wall or a rock right before the eyes */ c.far = 220000; c.updateProjectionMatrix(); c.updateMatrixWorld(); frameUniforms.uCamera.value.copy(c.position); }
  render(time) {
    const f = this.frame; f.dt = Math.min(Math.max(time - (this.last ?? time), 0), 0.1); this.last = time; f.time += f.dt; this.renderer.info.reset(); this.resize(); this.steady(f.dt); this.lens(); this.light.update(f); for (const m of Object.values(this.modules)) if (!this.waiting.has(m)) m.update(f);
    this.light.render(this.scene, this.camera, this.target); if (this.light.present) this.light.present(this.target); else this.show();
  }
  show() { if (!this.blit) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); this.blit = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { t: { value: null } }, vertexShader: 'in vec3 position; out vec2 u; void main() { u = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'precision highp float; uniform sampler2D t; in vec2 u; out vec4 o; void main() { vec3 c = texture(t, u).rgb * 0.16; c = c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14); o = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0); }' })); this.blit.frustumCulled = false; }
    this.blit.material.uniforms.t.value = this.target.texture; this.renderer.setRenderTarget(null); this.renderer.render(this.blit, this.camera); }
  // For tests: place the camera; y may be given as height above ground with {above}
  async look([x, y, z], [tx, ty, tz], { above = false, fov = 45 } = {}) { if (above) { y += await this.tiles.heightNow(x, z); ty += await this.tiles.heightNow(tx, tz); } this.camera.position.set(x, y, z); this.camera.up.set(0, 1, 0); this.camera.lookAt(tx, ty, tz); this.camera.fov = fov; }
  // How much of the picture is still on its way: files and pictures of the ground
  get pending() { const T = this.modules.terrain; return this.tiles.busy + this.tiles.queue.length + (T?.lod?.wish.length ?? 0) + (T?.pictures?.length ?? 0) + (T?.jobs ?? 0); }
  get idle() { return !this.tiles.busy && !this.tiles.queue.length && Object.values(this.modules).every(m => this.waiting.has(m) || m.idle !== false); }
}
