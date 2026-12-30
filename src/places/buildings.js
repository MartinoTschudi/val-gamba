// Houses, ruins, dry-stone walls, fences and footbridges, drawn from single pieces (tools/pipeline/places_buildings.py).
// Near: every stone and slab is a rounded, slightly crooked block. Middle distance: plain blocks. Far: walls and roof planes with the same colours.
import { bytes } from '../core/bytes.js';
import * as THREE from 'three';
import { pieceVertex, pieceFragment, shadowFragment } from './material.js';

const TAU = Math.PI * 2;
// Codes instead of coordinates: 2 = outer face, 1 = where the rounding begins, so that every size gets the same edge radius
function roundedBox() {
  const v = [], ids = new Map(), idx = [], C = [-2, -1, 1, 2]; const at = (x, y, z) => { const k = x + ',' + y + ',' + z; let i = ids.get(k); if (i === undefined) { i = v.length / 3; ids.set(k, i); v.push(x, y, z); } return i; };
  const faces = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
  for (const [a, b, c] of faces) for (const s of [-1, 1]) for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
    const p = (u, w) => { const q = [0, 0, 0]; q[a] = C[u]; q[b] = C[w]; q[c] = 2 * s; return at(...q); }, A = p(i, j), B = p(i + 1, j), D = p(i, j + 1), E = p(i + 1, j + 1);
    if (s > 0) idx.push(A, B, E, A, E, D); else idx.push(A, E, B, A, D, E);
  }
  return { v, idx };
}
function plainBox() {                                       // 24 corners: flat faces need their own normals; the face axis is stored as 3 instead of 2
  const v = [], idx = [], faces = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
  for (const [a, b, c] of faces) for (const s of [-1, 1]) { const o = v.length / 3; for (const [i, j] of [[-2, -2], [2, -2], [2, 2], [-2, 2]]) { const q = [0, 0, 0]; q[a] = i; q[b] = j; q[c] = 3 * s; v.push(...q); } if (s > 0) idx.push(o, o + 1, o + 2, o, o + 2, o + 3); else idx.push(o, o + 2, o + 1, o, o + 3, o + 2); }
  return { v, idx };
}
function sheet(nx, nz) { const v = [], idx = []; for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) v.push(i / nx * 2 - 1, 0, j / nz * 2 - 1); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i; idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2); } return { v, idx }; }
function cylinder(n) {                                      // x, z on the circle, y = -1..1; caps are marked with y = +-2
  const v = [], idx = []; for (const y of [-1, 1]) for (let i = 0; i < n; i++) v.push(Math.cos(i / n * TAU), y, Math.sin(i / n * TAU)); for (let i = 0; i < n; i++) { const a = i, b = (i + 1) % n; idx.push(a, a + n, b, b, a + n, b + n); }
  for (const y of [-2, 2]) { const o = v.length / 3; v.push(0, y, 0); for (let i = 0; i < n; i++) v.push(Math.cos(i / n * TAU), y, Math.sin(i / n * TAU)); for (let i = 0; i < n; i++) { const a = o + 1 + i, b = o + 1 + (i + 1) % n; if (y > 0) idx.push(o, b, a); else idx.push(o, a, b); } }
  return { v, idx };
}
function noiseTexture() {                                   // tiling noise with its slope, 8 waves across 64 cells: value, d/dx, d/dy, d/dz
  const N = 64, W = 8, S = N / W; let seed = 7; const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 | 0) >>> 0) / 4294967296, g = new Float32Array(W * W * W).map(rnd), f = new Float32Array(N ** 3);
  const G = (x, y, z) => g[((z & 7) * 8 + (y & 7)) * 8 + (x & 7)], q = t => t * t * t * (t * (t * 6 - 15) + 10);
  for (let z = 0, k = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, k++) { const X = Math.floor(x / S), Y = Math.floor(y / S), Z = Math.floor(z / S), a = q(x / S - X), b = q(y / S - Y), c = q(z / S - Z); let s = 0; for (let i = 0; i < 8; i++) s += G(X + (i & 1), Y + (i >> 1 & 1), Z + (i >> 2)) * (i & 1 ? a : 1 - a) * (i & 2 ? b : 1 - b) * (i & 4 ? c : 1 - c); f[k] = s; }
  const at = (x, y, z) => f[(((z + N) % N) * N + (y + N) % N) * N + (x + N) % N], d = new Uint8Array(N ** 3 * 4), b = v => Math.max(0, Math.min(255, Math.round(v)));
  for (let z = 0, k = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, k += 4) { d[k] = b(at(x, y, z) * 255); d[k + 1] = b(127.5 + (at(x + 1, y, z) - at(x - 1, y, z)) * S / 2 * 60); d[k + 2] = b(127.5 + (at(x, y + 1, z) - at(x, y - 1, z)) * S / 2 * 60); d[k + 3] = b(127.5 + (at(x, y, z + 1) - at(x, y, z - 1)) * S / 2 * 60); }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

const NEAR = { high: 1, medium: 0.7, low: 0.45 };
export class Buildings {
  constructor(ctx, light) {
    this.ctx = ctx; this.object = new THREE.Group(); this.object.name = 'buildings'; this.shadow = new THREE.Group(); this.houses = []; this.stats = { near: 0, middle: 0, far: 0 }; this.noise = noiseTexture(); this.setQuality(ctx.quality);
    const mk = (defs, side) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...ctx.light.uniforms, uNoise: { value: this.noise }, uShift: { value: 0 } }, defines: defs, vertexShader: pieceVertex(light), fragmentShader: pieceFragment(light), side });
    const sh = defs => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: {}, defines: { ...defs, SHADOW: 1 }, vertexShader: pieceVertex(''), fragmentShader: shadowFragment, side: THREE.DoubleSide });
    this.mat = { box: mk({ BOX: 1 }, THREE.FrontSide), sheet: mk({ SHEET: 1 }, THREE.DoubleSide), pole: mk({ POLE: 1 }, THREE.DoubleSide) }; this.dark = { box: sh({ BOX: 1 }), sheet: sh({ SHEET: 1 }), pole: sh({ POLE: 1 }) };
    const geo = ({ v, idx }) => ({ pos: new THREE.BufferAttribute(new Float32Array(v), 3), idx: new THREE.BufferAttribute(new Uint16Array(idx), 1) }); this.shape = { box: geo(roundedBox()), plain: geo(plainBox()), wave: geo(sheet(96, 2)), flat: geo(sheet(1, 1)), pole: geo(cylinder(10)), pole5: geo(cylinder(5)) };
    this.shadow.onShadow = info => this.#cast(info); this.shadow.matrixAutoUpdate = false;
  }
  async load() {
    const base = this.ctx.assets + 'places/buildings', [J, B] = await Promise.all([fetch(base + '.json').then(r => { if (!r.ok) throw new Error('buildings.json ' + r.status); return r.json(); }), bytes(this.ctx.assets + 'places/' + 'buildings.bin')]);
    for (const h of J.houses) {
      const H = { id: h.id, name: h.name, foot: h.foot, at: new THREE.Vector3(...h.at), box: new THREE.Box3(new THREE.Vector3(...h.min), new THREE.Vector3(...h.max)), near: [], middle: [], far: [], cast: [], castFar: [], state: 'none' }; H.box.translate(H.at); H.sphere = H.box.getBoundingSphere(new THREE.Sphere()); const local = new THREE.Sphere(H.sphere.center.clone().sub(H.at), H.sphere.radius);
      const parts = {}; for (const [k, [o, n]] of Object.entries(h.parts)) parts[k] = { n, pos: this.#attr(new Int16Array(B, o, n * 4)), quat: this.#attr(new Int16Array(B, o + 8 * n, n * 4), true), size: this.#attr(new Uint16Array(B, o + 16 * n, n * 4)), col: this.#attr(new Uint8Array(B, o + 24 * n, n * 4), true), ext: this.#attr(new Uint8Array(B, o + 28 * n, n * 4), true) };
      const mesh = (part, shape, mat, list, group) => { const p = parts[part]; if (!p) return; const g = new THREE.InstancedBufferGeometry(), s = this.shape[shape]; g.instanceCount = p.n; g.setIndex(s.idx); g.setAttribute('position', s.pos); g.setAttribute('iPos', p.pos); g.setAttribute('iQuat', p.quat); g.setAttribute('iSize', p.size); g.setAttribute('iCol', p.col); g.setAttribute('iExt', p.ext); g.boundingSphere = local; const m = new THREE.Mesh(g, mat); m.position.copy(H.at); m.updateMatrix(); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.visible = false; list.push(m); group.add(m); return m; };
      mesh('box', 'box', this.mat.box, H.near, this.object); mesh('sheet', 'wave', this.mat.sheet, H.near, this.object); mesh('pole', 'pole', this.mat.pole, H.near, this.object);
      mesh('box', 'plain', this.mat.box, H.middle, this.object); mesh('sheet', 'flat', this.mat.sheet, H.middle, this.object); mesh('pole', 'pole5', this.mat.pole, H.middle, this.object);
      mesh('far', 'plain', this.mat.box, H.far, this.object); mesh('farsheet', 'flat', this.mat.sheet, H.far, this.object);
      for (const [p, s, k] of [['box', 'plain', 'box'], ['sheet', 'flat', 'sheet'], ['pole', 'pole5', 'pole']]) { const m = mesh(p, s, this.dark[k], H.cast, this.shadow); if (m) m.shadowMaterial = this.dark[k]; }
      for (const [p, s, k] of [['far', 'plain', 'box'], ['farsheet', 'flat', 'sheet']]) { const m = mesh(p, s, this.dark[k], H.castFar, this.shadow); if (m) m.shadowMaterial = this.dark[k]; }
      this.houses.push(H);
    }
    this.ctx.light.shadowCasters?.add(this.shadow);
  }
  #attr(a, normalized = false) { return new THREE.InstancedBufferAttribute(a, 4, normalized); }
  // Sun shadows: single stones in the two sharp squares, simple walls and roofs in the wide ones
  #cast({ radius, centre, camera }) { const fine = radius <= 60; for (const H of this.houses) { for (const m of H.cast) m.visible = fine; for (const m of H.castFar) m.visible = !fine; } }
  setQuality(q) { this.reach = NEAR[q] ?? 1; }
  update(frame) {
    const cam = frame.camera, p = cam.position, k = this.reach * Math.tan(22.5 * Math.PI / 180) / Math.tan(cam.fov * Math.PI / 360) * Math.max(frame.view.h * (frame.view.fine ?? frame.view.dpr) / 1964, 0.35); let a = 0, b = 0, c = 0;
    for (const H of this.houses) {
      const d = H.box.distanceToPoint(p), s = d < (H.state === 'near' ? 40 : 36) * k ? 'near' : d < (H.state === 'middle' ? 190 : 175) * k ? 'middle' : d < 9000 * k ? 'far' : 'none';
      if (s !== H.state) { H.state = s; for (const m of H.near) m.visible = s === 'near'; for (const m of H.middle) m.visible = s === 'middle'; for (const m of H.far) m.visible = s === 'far'; }
      if (s === 'near') a++; else if (s === 'middle') b++; else if (s === 'far') c++;
    }
    this.stats.near = a; this.stats.middle = b; this.stats.far = c;
  }
  dispose() { this.ctx.light.shadowCasters?.delete(this.shadow); for (const g of [this.object, this.shadow]) for (const m of g.children) m.geometry.dispose(); for (const m of [...Object.values(this.mat), ...Object.values(this.dark)]) m.dispose(); this.noise.dispose(); }
}
