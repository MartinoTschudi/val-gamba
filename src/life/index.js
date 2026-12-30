// Animals of the valley, and the bent dead larch at the hunting spot of Lareson.
//   Red deer: a young stag and two hinds in the clearing above Lareson, a stag, a hind with her calf and a single hind on the slopes across from the Sit del sherpa. Four chamois on the ledges high above them.
//   Nothing is loaded before somebody comes within 1.7 km of one of them (prefetch(x, z) when a flight goes there). tools/life/wood.py and tools/life/deer.py make the files.
//   They graze, look up, rest and chew the cud; they do not walk. In snow they are not up here.
import * as THREE from 'three';
import { bytes } from '../core/bytes.js'; import { frameUniforms } from '../core/frame.js'; import { LIGHT_GLSL } from '../light/index.js';
import { woodVertex, woodFragment, deerVertex, deerFragment, darkVertex, darkFragment, lineVertex, lineFragment } from './material.js';
import { Moves, Body } from './body.js';

const SPOT = [-353.2, 363.8], REACH = 1700, WOOD = 280, SNOW = 1750;                   // the dead larch; metres; the lowest snow line with which they stay
const COAT = { reddeer: [1.02, 0.98, 0.94, 0.58], chamois: [0.50, 0.44, 0.42, 0.45] };      // winter coat: tint, and how much of the summer colour goes. Deer turn grey-brown, chamois nearly black
// Who, where (world x, z), looking where (angle from east towards south), and what they do, in seconds
export const HERD = [
  // above Lareson
  { shape: 'spiker', x: -409.0, z: 452.0, turn: 1.75, at: 3, acts: [['graze', 20], ['look', 6], ['graze', 15], ['stand', 7]] },
  { shape: 'hind', x: -403.3, z: 449.5, turn: -1.35, at: 17, acts: [['graze', 25], ['stand', 7], ['graze', 15], ['look', 5]] },
  { shape: 'hind', x: -394.5, z: 460.0, turn: -2.3, at: 0, acts: [['lie', 1e9]] },
  // across from the Sit del sherpa
  { shape: 'stag', x: -499.0, z: -203.0, turn: -1.45, at: 11, acts: [['stand', 12], ['graze', 20], ['look', 10], ['graze', 10]] },
  { shape: 'hind', x: -594.6, z: -362.2, turn: -1.6, at: 5, acts: [['graze', 20], ['look', 5], ['graze', 20], ['stand', 6]] },
  { shape: 'calf', x: -595.4, z: -359.4, turn: -1.25, at: 31, acts: [['look', 10], ['graze', 10], ['stand', 12]] },
  { shape: 'hind', x: -526.5, z: -858.5, turn: 1.07, at: 23, acts: [['graze', 25], ['look', 10], ['graze', 10], ['stand', 6]] },
  // chamois, on the grass ledges under the rock (the alder around hides them anywhere else)
  { shape: 'doe', x: -958.0, z: -180.5, turn: 1.2, at: 0, acts: [['lie', 1e9]] },
  { shape: 'doe', x: -966.5, z: -167.0, turn: 1.2, at: 14, acts: [['graze', 25], ['look', 5], ['graze', 10], ['stand', 6]] },
  { shape: 'kid', x: -964.2, z: -166.8, turn: 1.0, at: 8, acts: [['stand', 12], ['graze', 15], ['look', 5]] },
  { shape: 'buck', x: -970.5, z: -149.0, turn: -1.3, at: 2, acts: [['look', 15], ['stand', 6], ['graze', 15]] },
];
const away = (x, z) => HERD.reduce((m, h) => Math.min(m, Math.hypot(x - h.x, z - h.z)), Math.hypot(x - SPOT[0], z - SPOT[1]));
export class Life {
  constructor(ctx) { this.ctx = ctx; this.object = new THREE.Group(); this.object.name = 'life'; this.shadow = new THREE.Group(); this.shadow.matrixAutoUpdate = false; this.shadow.onShadow = i => this.#cast(i); this.state = 'none'; this.deer = []; this.glass = null; this.held = null; this.line = { value: new THREE.Vector4() }; this.from = new THREE.Vector3(); this.way = new THREE.Vector3(); this.setQuality(ctx.quality); }
  async load() { }                                                                        // the files wait until somebody comes near
  prefetch(x, z) { if (this.state === 'none' && away(x, z) < REACH) this.#fetch(); }
  get idle() { return this.state !== 'loading'; }
  setQuality(q) { this.quality = q; this.scale = { high: 1, medium: 0.8, low: 0.5 }[q] ?? 1; }
  async #fetch() {
    this.state = 'loading'; const base = this.ctx.assets + 'life/', json = f => fetch(base + f).then(r => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
    try {
      const [W, wb, D, db] = await Promise.all([json('wood.json'), bytes(base + 'wood.bin'), json('deer.json'), bytes(base + 'deer.bin')]); if (this.over) return;
      this.#wood(W, wb); this.#herd(D, db); this.group.forEach(g => this.object.add(g)); const w = this.ctx.app.warm; await Promise.race([Promise.all([w?.compile(this.object), w?.compile(this.shadow, true)]).then(() => w?.draw()), new Promise(ok => setTimeout(ok, 4000))]); if (this.over) return;
      this.ctx.light.shadowCasters?.add(this.shadow); this.state = 'ready'; this.ctx.light.casterChanged?.();
    } catch (e) { console.warn('left out: the animals', e.message); this.state = 'failed'; }
  }
  #material(vertex, fragment, uniforms, name) { const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms, vertexShader: vertex, fragmentShader: fragment }); m.name = name; return m; }
  #wood(J, b) {
    const n = J.vertices, S = J.stride, v = new DataView(b), p = new Int16Array(n * 4), m = new Int8Array(n * 4), u = new Int16Array(n * 2), c = new Uint8Array(n * 4);
    for (let i = 0, o = 0; i < n; i++, o += S) { for (let k = 0; k < 4; k++) { p[i * 4 + k] = v.getInt16(o + k * 2, true); m[i * 4 + k] = v.getInt8(o + 8 + k); c[i * 4 + k] = v.getUint8(o + 16 + k); } u[i * 2] = v.getInt16(o + 12, true); u[i * 2 + 1] = v.getInt16(o + 14, true); }
    const g = new THREE.BufferGeometry(), A = THREE.BufferAttribute; g.setAttribute('position', new A(p, 4)); g.setAttribute('normal', new A(m, 4, true)); g.setAttribute('along', new A(u, 2)); g.setAttribute('tint', new A(c, 4, true)); g.setIndex(new A(new Uint16Array(b.slice(n * S)), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), J.radius);
    this.woodAt = new THREE.Vector4(J.at[0], 0, J.at[1], 0); const at = { value: this.woodAt }, x = this.wood = new THREE.Mesh(g, this.#material(woodVertex(LIGHT_GLSL), woodFragment(LIGHT_GLSL), { ...this.ctx.light.uniforms, uAt: at }, 'wood')); x.shadowMaterial = this.#material(darkVertex(false), darkFragment, { uAt: at }, 'wood shadow'); x.frustumCulled = false;
    const d = this.woodDark = new THREE.Mesh(g, x.shadowMaterial); d.shadowMaterial = x.shadowMaterial; d.frustumCulled = false; this.shadow.add(d); this.group = [x]; x.visible = false; this.object.userData.wood = x;
  }
  #mesh(b, s) {
    const v = new DataView(b, s.v), n = s.n, p = new Int16Array(n * 4), m = new Int8Array(n * 4), c = new Uint8Array(n * 4), j = new Uint8Array(n * 4), w = new Uint8Array(n * 4);
    for (let i = 0, o = 0; i < n; i++, o += 24) for (let k = 0; k < 4; k++) { p[i * 4 + k] = v.getInt16(o + k * 2, true); m[i * 4 + k] = v.getInt8(o + 8 + k); c[i * 4 + k] = v.getUint8(o + 12 + k); j[i * 4 + k] = v.getUint8(o + 16 + k); w[i * 4 + k] = v.getUint8(o + 20 + k); }
    const g = new THREE.BufferGeometry(), A = THREE.BufferAttribute; g.setAttribute('position', new A(p, 4)); g.setAttribute('normal', new A(m, 4, true)); g.setAttribute('tint', new A(c, 4, true)); g.setAttribute('joints', new A(j, 4)); g.setAttribute('weights', new A(w, 4, true)); g.setIndex(new A(new Uint16Array(b.slice(s.i, s.i + s.m * 2)), 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3); return g;
  }
  #herd(D, b) {
    this.shapes = {}; this.files = D; this.coats = Object.fromEntries(Object.entries(COAT).map(([k, c]) => [k, { value: new THREE.Vector4(c[0], c[1], c[2], 0) }])); for (const [k, s] of Object.entries(D.shapes)) this.shapes[k] = { steps: [null, this.#mesh(b, s.steps[1]), this.#mesh(b, s.steps[2])], moves: new Moves(s, k, D.moves, b), tall: s.rest[s.joints.indexOf('pelvis')][1] };
    const vs = deerVertex(LIGHT_GLSL), fs = deerFragment(LIGHT_GLSL), dark = darkVertex(true), ls = lineVertex(LIGHT_GLSL);
    for (const h of HERD) {
      const S = this.shapes[h.shape], body = new Body(S.moves, h), own = { uJ: { value: body.out }, uAt: { value: body.at }, uTurn: { value: body.turn } }, x = new THREE.Mesh(S.steps[2], this.#material(vs, fs, { ...this.ctx.light.uniforms, ...own, uTrunk: { value: body.trunk }, uCoat: this.coats[D.shapes[h.shape].kind] }, 'deer')), sm = this.#material(dark, darkFragment, own, 'deer shadow'), d = new THREE.Mesh(S.steps[2], sm);
      x.frustumCulled = d.frustumCulled = false; x.visible = false; d.shadowMaterial = sm; this.shadow.add(d); this.group.push(x);
      const l = new THREE.Mesh(S.steps[2], this.#material(ls, lineFragment, { ...own, uCamera: this.ctx.light.uniforms.uCamera ?? frameUniforms.uCamera, uLine: this.line }, 'deer line')); l.material.side = THREE.BackSide; l.frustumCulled = false; l.visible = false; this.group.push(l); this.deer.push({ S, body, mesh: x, dark: d, line: l, step: 2 });
    }
  }
  // The finest shape: only on computers, and only for somebody who goes up to them
  async #near(k) { const S = this.shapes[k]; if (S.close) return; S.close = true; try { const b = await bytes(this.ctx.assets + `life/near_${k}.bin`); if (!this.over) S.steps[0] = this.#mesh(b, this.files.shapes[k].steps[0]); } catch (e) { console.warn('animals: ' + e.message); } }
  #cast({ radius }) { this.woodDark.visible = this.wood.visible && radius <= 70; for (const d of this.deer) d.dark.visible = d.mesh.visible; }
  // The animal held in the middle of the binocular gets a thin light line round what is seen of it, and its distance is what the glass shows (as in the hunting game: Course/Hunting.swift, look)
  #watch(frame, H) {
    const g = this.glass, c = frame.camera, p = c.position; if (!g?.seeing || g.raised < 1) { this.held = this.seen = null; this.strong = 0; } else {
      this.since = (this.since ?? 1) + frame.dt; if (this.since > 0.1) {
        const d = c.getWorldDirection(this.way), v = this.from, wide = c.fov * Math.PI / 180; let best = null, least = 1e9, far = 0; this.gone = (this.gone ?? 0) + this.since; this.since = 0;
        for (const a of this.deer) { if (!a.mesh.visible) continue; v.set(a.body.at.x, a.body.at.y + 0.75 * a.S.tall, a.body.at.z).sub(p); const l = v.length(), e = Math.acos(Math.min(v.dot(d) / l, 1)), body = 0.8 * a.S.tall / l; if (l < 1 || e > body + 0.06 * wide || e - body >= least) continue;
          let free = true; for (let i = 1; i < 40 && free; i++) { const t = i / 40 * (1 - 3 / l); free = !(H(p.x + v.x * t, p.z + v.z * t) > p.y + v.y * t); } if (free) { best = a; least = e - body; far = l; } }
        if (best) { if (best !== this.seen) this.strong = 0; this.seen = best; this.held = far; this.gone = 0; } else if (this.gone > 0.5) this.seen = this.held = null;
      }
      this.strong = Math.min((this.strong ?? 0) + frame.dt / 0.2, 1);
    }
    for (const a of this.deer) { const on = a === this.seen && this.strong > 0; if (on !== a.line.visible) a.line.visible = on; if (on) a.line.geometry = a.mesh.geometry; }
    if (this.seen) this.line.value.set(this.strong * Math.min(1.35 * 2 * Math.tan(c.fov * Math.PI / 360) / frame.view.h, Math.max(0.04 * this.seen.S.tall / Math.max(this.held, 1), 2 * Math.tan(c.fov * Math.PI / 360) / frame.view.h / (frame.view.fine ?? frame.view.dpr))), 0.5, 5.5 * 2 ** (this.ctx.light.post?.anchor ?? 0), 0);
  }
  update(frame) {
    const p = frame.camera.position; if (this.state === 'none' && away(p.x, p.z) < REACH) this.#fetch(); if (this.state !== 'ready') return;
    const T = this.ctx.tiles, H = this.ground ??= (x, z) => T.heightAt(x, z), zoom = 0.4142 / Math.tan(frame.camera.fov * Math.PI / 360) * this.scale * Math.max(frame.view.h * (frame.view.fine ?? frame.view.dpr) / 1964, 0.35); let changed = false;
    // The ground changes its height a little when finer tiles arrive: everything follows it
    const look = this.next === undefined || frame.time > this.next; if (look) this.next = frame.time + 0.5;
    if (look) { const y = H(this.woodAt.x, this.woodAt.z); if (y === y && Math.abs(y - this.woodAt.y) > 0.004) { this.woodAt.y = y; changed = true; } }
    { const d = Math.hypot(p.x - this.woodAt.x, p.y - this.woodAt.y, p.z - this.woodAt.z), on = d < WOOD * Math.max(zoom, 0.6) && this.woodAt.y > 0; if (on !== this.wood.visible) { this.wood.visible = on; changed = true; } }
    const s = frame.season, here = !s || s.snowLine > SNOW, coat = s ? Math.min(Math.max((s.day < 150 ? 160 - s.day : s.day - 262) / 40, 0), 1) : 0; for (const k in COAT) this.coats[k].value.w = COAT[k][3] * coat;      // winter coat from October to May
    for (const d of this.deer) {
      const b = d.body; if (look && b.stand(H)) changed = true; const r = Math.hypot(p.x - b.at.x, p.y - b.at.y, p.z - b.at.z) / zoom, on = here && r < 1050 * d.S.tall && b.at.y > 0; if (on !== d.mesh.visible) { d.mesh.visible = on; changed = true; } if (!on) continue;
      if (r < 40 && this.quality !== 'low') this.#near(b.who.shape); const step = r < (d.step === 0 ? 30 : 26) && d.S.steps[0] ? 0 : r < (d.step <= 1 ? 125 : 110) ? 1 : 2; if (step !== d.step) { d.step = step; d.mesh.geometry = d.S.steps[step]; } d.dark.geometry = d.S.steps[Math.max(step, 1)];
      if (r > 650 && b.act >= 0) continue; if (b.move(frame.time)) this.ctx.light.casterMoved?.(b.at);
    }
    this.#watch(frame, H); if (changed) this.ctx.light.casterChanged?.();
  }
  dispose() { this.over = true; this.ctx.light.shadowCasters?.delete(this.shadow); for (const m of [...this.object.children, ...this.shadow.children]) { m.geometry.dispose(); m.material.dispose(); } for (const S of Object.values(this.shapes ?? {})) for (const g of S.steps) g?.dispose(); }
}
