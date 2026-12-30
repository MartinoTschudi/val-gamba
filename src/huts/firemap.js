// The shadows a fire in the open hearth throws into the room: one wide picture of depths from the flames, drawn when the fire is lit and when a door moves.
import * as THREE from 'three'; import { shadowDepth } from '../gpu/compare.js';
const SIZE = { high: 1024, medium: 768, low: 512 }, FOV = 150;

export class FireMap {
  // uniforms: gets uFireMap, uFireM (local to clip space), uFireK (1 = there is a map, sway of the shadows x and y, texel)
  constructor(renderer, uniforms) { this.renderer = renderer; this.u = uniforms; this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.2, 14); this.camera.matrixAutoUpdate = false; this.bias = new THREE.Matrix4(); this.blank = this.make(1); const old = renderer.getRenderTarget(); renderer.setRenderTarget(this.blank); renderer.clear(true, true, false); renderer.setRenderTarget(old);      // a depth texture must exist on the chip before a shader may name it
    uniforms.uFireMap = { value: this.blank.depthTexture }; uniforms.uFireM = { value: new THREE.Matrix4() }; uniforms.uFireK = { value: new THREE.Vector4() }; this.at = new THREE.Vector3(1e9, 0, 0); this.dirty = true; }
  depth(n) { const d = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); shadowDepth(d); return d; }
  make(n) { return new THREE.WebGLRenderTarget(n, n, { depthTexture: this.depth(n), format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false }); }
  // at: the flames, to: middle of the room (both local); scene: the hut as SunMap draws it
  update(at, to, scene, quality) {
    const n = SIZE[quality]; if (this.target?.width !== n) { this.target?.dispose(); this.target = this.make(n); this.dirty = true; }
    this.u.uFireK.value.x = 1; this.u.uFireK.value.w = 1 / n; if (!this.dirty && this.at.distanceToSquared(at) < 1e-6) return; this.dirty = false; this.at.copy(at);
    const c = this.camera, r = this.renderer; c.position.copy(at); c.up.set(0, 1, 0); c.lookAt(to); c.updateMatrix(); c.matrixWorld.copy(c.matrix); c.matrixWorldInverse.copy(c.matrixWorld).invert(); this.u.uFireM.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); this.u.uFireMap.value = this.target.depthTexture;
    const old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; r.setRenderTarget(this.target); r.clear(true, true, false); r.render(scene, c); r.setRenderTarget(old); r.autoClear = auto;
  }
  off() { this.u.uFireK.value.x = 0; }
  dispose() { this.target?.dispose(); this.blank.dispose(); }
}
