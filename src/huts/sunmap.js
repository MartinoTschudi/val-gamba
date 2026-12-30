// A shadow map for one hut alone: a few millimetres per texel, so that every stone, rafter and window bar throws its own sharp shadow.
// Drawn again only when the sun or a door has moved. It holds metres towards the sun (to measure how far away the edge is) and depth (for filtered comparison).
import * as THREE from 'three'; import { shadowDepth } from '../gpu/compare.js'; import { PLAIN } from '../gpu/phoneblocks.js';
import { depthVertex, depthFragment, seenFragment } from './shaders.js';
const SIZE = { high: 3072, medium: 2048, low: 1024 };

export class SunMap {
  constructor(renderer, quality, uniforms) {
    this.renderer = renderer; this.u = uniforms; this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.camera.matrixAutoUpdate = false; this.camera.matrixWorldAutoUpdate = false; this.scene = new THREE.Scene(); this.scene.matrixWorldAutoUpdate = false; this.sun = new THREE.Vector3(); this.a = new THREE.Vector3(); this.b = new THREE.Vector3(); this.c = new THREE.Vector3(); this.draws = 0; this.setQuality(quality);
  }
  setQuality(q) {
    this.target?.dispose(); const n = this.size = SIZE[q], d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); shadowDepth(d);
    this.target = new THREE.WebGLRenderTarget(n, n, { count: 2, depthTexture: d, format: THREE.RedFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, colorSpace: THREE.NoColorSpace }); const c = this.target.textures[1]; c.format = THREE.RGBAFormat; c.type = THREE.UnsignedByteType; this.u.uHsHue && (this.u.uHsHue.value = c); this.u.uHsFar.value = this.target.textures[0];      // the second picture holds the colour of what the sun meets, for the light it throws back
    this.u.uHsNear.value = d; this.dirty = true; this.clear();
  }
  clear() { const r = this.renderer, old = r.getRenderTarget(), c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setRenderTarget(this.target); r.setClearColor(0x000000, 1); r.clear(true, true, false); r.setRenderTarget(old); r.setClearColor(c, a); }
  // hut: { box (local, everything that throws shadows), core (local box to cover sharply), anchor }, meshes: [{geometry, pose, cut?}] without glass
  set(hut, meshes) {
    this.hut = hut; this.scene.clear(); for (const m of this.made || []) m.dispose(); this.made = []; if (!hut) { this.u.uHsC.value.w = 0; return; }
    for (const m of meshes) { const mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: depthVertex, fragmentShader: seenFragment, defines: { ...PLAIN, ...(m.cut ? { CUT: 1 } : {}) }, uniforms: { uBase: m.base || { value: new THREE.Vector4(1, 1, 1, 1) }, uAnchor: { value: new THREE.Vector3() }, uPose: { value: m.pose }, uSunAt: { value: this.sun }, tColour: m.colour || { value: null }, uCut: { value: m.cut || 0 } }, side: THREE.DoubleSide }), q = new THREE.Mesh(m.geometry, mat); q.frustumCulled = false; q.matrixAutoUpdate = false; this.made.push(mat); this.scene.add(q); }
    this.dirty = true;
  }
  update(sun) {
    const h = this.hut, u = this.u; if (!h) return false; if (sun.y < -0.03) { u.uHsC.value.w = 0; return false; } if (!this.dirty && this.sun.angleTo(sun) < 0.0006) return false; this.dirty = false; this.sun.copy(sun);
    const a = this.a.set(0, 1, 0).cross(sun).normalize(), b = this.b.crossVectors(sun, a), R = u.uHsR.value.set(a.x, a.y, a.z, b.x, b.y, b.z, sun.x, sun.y, sun.z), k = h.core, c = this.c, n = this.size; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    const each = (q, f) => { for (let i = 0; i < 8; i++) { c.set(q[i & 1 ? 3 : 0], q[i & 2 ? 4 : 1], q[i & 4 ? 5 : 2]).applyMatrix3(R); f(c); } }; each(k, p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); }); each(h.box, p => { z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
    const w = Math.max(x1 - x0, y1 - y0) * 1.03 + 0.2, t = w / n, cx = Math.round((x0 + x1) / 2 / t) * t, cy = Math.round((y0 + y1) / 2 / t) * t; z0 -= 0.5; z1 += 0.5; u.uHsC.value.set(cx, cy, 0, 1 / w); u.uHsZ.value.set((z0 + z1) / 2, 1 / (z1 - z0), t, 0);
    const C = this.camera; C.left = -w / 2; C.right = w / 2; C.top = w / 2; C.bottom = -w / 2; C.near = 0; C.far = z1 - z0; C.updateProjectionMatrix(); C.matrixWorld.makeBasis(a, b, sun).setPosition(a.x * cx + b.x * cy + sun.x * z1, a.y * cx + b.y * cy + sun.y * z1, a.z * cx + b.z * cy + sun.z * z1); C.matrixWorldInverse.copy(C.matrixWorld).invert();
    const r = this.renderer, old = r.getRenderTarget(), auto = r.autoClear, cc = this.cc ??= new THREE.Color(), ca = r.getClearAlpha(); r.getClearColor(cc); r.autoClear = false; r.setRenderTarget(this.target); r.setClearColor(new THREE.Color(-1000, -1000, -1000), 1); r.clear(true, true, false); r.render(this.scene, C); r.setRenderTarget(old); r.setClearColor(cc, ca); r.autoClear = auto; this.draws++; return true;
  }
  dispose() { this.target.dispose(); for (const m of this.made || []) m.dispose(); }
}
