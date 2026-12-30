// Sharp shadows close to the camera: four squares of a depth map around the viewer. They do not turn with the camera and move in whole texels, so nothing crawls;
// a square is drawn again only when the camera has moved by more than a quarter of its reach, the sun has moved or something in it has changed. Squares that reach no ground from up here are left out.
import * as THREE from 'three'; import { shadowDepth } from '../gpu/compare.js'; import { FINER } from '../core/small.js';
import { NEAR_RADII } from './glsl.js';

const SIZE = { high: 4096, medium: 2560, low: FINER ? 2048 : 1024 }, REACH = 1.28, TOWARDS = 420;     // REACH: square wider than needed, so that it lasts while the camera moves; TOWARDS: casters up to this far towards the sun (m)
export class NearShadow {
  constructor(renderer, quality) {
    this.renderer = renderer; this.size = SIZE[quality]; const n = this.size, d = new THREE.DepthTexture(n, n, THREE.FloatType); shadowDepth(d);
    this.target = new THREE.WebGLRenderTarget(n, n, { depthTexture: d, depthBuffer: true, stencilBuffer: false, generateMipmaps: false, format: THREE.RedFormat, type: THREE.UnsignedByteType }); this.texture = d;
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1000); this.squares = NEAR_RADII.map(r => ({ r, half: r * REACH, centre: new THREE.Vector3(1e9, 0, 0), sun: new THREE.Vector3(), dirty: true, age: 0, frame: 0 })); this.turn = 0; this.R = new THREE.Matrix3(); this.C = NEAR_RADII.map(() => new THREE.Vector4()); this.Z = NEAR_RADII.map(() => new THREE.Vector2()); this.right = new THREE.Vector3(); this.up = new THREE.Vector3(); this.sunNow = new THREE.Vector3(); this.p = new THREE.Vector3(); this.count = 0;
    const old = renderer.getRenderTarget(); renderer.setRenderTarget(this.target); renderer.clear(true, true, false); renderer.setRenderTarget(old);      // the texture must exist before the first material reads it
  }
  invalidate() { for (const s of this.squares) s.dirty = true; }
  // One thing moved: only the square that shows its shadow from here
  moved(at, camera) { const d = camera.position.distanceTo(at), i = NEAR_RADII.findIndex(r => d < r); if (i >= 0) this.squares[i].dirty = true; }
  // casters: Set of objects. Each mesh with a shadowMaterial is drawn with it; an object may bring onShadow({camera, index, radius, centre, sun}) to choose what it draws.
  // above: height of the camera over the ground (m)
  update(casters, camera, sun, all, above = 0) {
    this.now = (this.now ?? 0) + 1;
    if (!casters.size || sun.y < -0.02) { for (const c of this.C) c.w = 0; this.any = false; return; } this.any = above * 0.7 < NEAR_RADII[3] + 35;
    // The frame of all squares belongs to one sun direction. It follows the sun in steps, all squares at once.
    if (this.sunNow.angleTo(sun) > 0.0009) { this.sunNow.copy(sun); this.right.set(0, 1, 0).cross(sun).normalize(); this.up.crossVectors(sun, this.right); const a = this.right, b = this.up; this.R.set(a.x, a.y, a.z, b.x, b.y, b.z, sun.x, sun.y, sun.z); this.invalidate(); all = true; }
    let done = 0; const p = this.p.copy(camera.position).applyMatrix3(this.R);
    for (let k = 0; k < 4; k++) { const i = (this.turn + k) % 4, s = this.squares[i], gone = Math.max(Math.abs(p.x - s.centre.x), Math.abs(p.y - s.centre.y)), deep = Math.abs(p.z - s.centre.z);
      if (above * 0.7 > s.r + 35) { if (this.C[i].w) { this.C[i].w = 0; s.centre.x = 1e9; } continue; }      // even on a steep slope no tree top comes that close
      const stale = s.dirty && this.now - s.frame >= (i < 2 ? 8 : 30);      // things that arrive one after the other are drawn in together
      if (!all && !stale && gone < s.half - s.r && deep < 60) continue; if (!all && done >= 1 && gone < s.half) continue; this.#draw(i, s, p, casters); done++; }
    this.turn = (this.turn + 1) % 4;
  }
  #draw(i, s, p, casters) {
    const r = this.renderer, n = this.size / 2, texel = 2 * s.half / n, c = this.camera; s.centre.set(Math.round(p.x / texel) * texel, Math.round(p.y / texel) * texel, p.z); s.dirty = false; s.frame = this.now; this.count++;
    const front = TOWARDS, back = s.half * 1.5 + 60; this.C[i].set(s.centre.x, s.centre.y, s.centre.z, 0.5 / s.half); this.Z[i].set(s.centre.z + (front - back) / 2, 1 / (front + back));
    c.left = -s.half; c.right = s.half; c.top = s.half; c.bottom = -s.half; c.near = 0; c.far = front + back; c.updateProjectionMatrix(); const a = this.right, b = this.up, d = this.sunNow, z = s.centre.z + front;
    c.matrixAutoUpdate = false; c.matrixWorld.makeBasis(a, b, d).setPosition(a.x * s.centre.x + b.x * s.centre.y + d.x * z, a.y * s.centre.x + b.y * s.centre.y + d.y * z, a.z * s.centre.x + b.z * s.centre.y + d.z * z); c.matrix.copy(c.matrixWorld); c.matrixWorldInverse.copy(c.matrixWorld).invert(); c.matrixWorldAutoUpdate = false;
    const t = this.target, old = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false; t.viewport.set((i & 1) * n, (i >> 1) * n, n, n); t.scissor.copy(t.viewport); t.scissorTest = true; r.setRenderTarget(t); r.clear(true, true, false); const info = { camera: c, index: i, radius: s.half, centre: this.squares[i].centre, sun: d, viewer: this.viewer };
    for (const o of casters) {
      if (!o.visible) continue; o.onShadow?.(info); const swapped = []; o.traverseVisible(m => { const x = m.shadowMaterial ?? m.userData.shadowMaterial; if (m.isMesh || m.isLine || m.isPoints) { swapped.push(m, m.material, m.visible); if (x) m.material = x; else m.layers.disable(0); } });
      r.render(o, c); for (let k = 0; k < swapped.length; k += 3) { swapped[k].material = swapped[k + 1]; swapped[k].layers.enable(0); } o.afterShadow?.(info);
    }
    t.scissorTest = false; r.setRenderTarget(old); r.autoClear = auto;
  }
  dispose() { this.target.dispose(); this.texture.dispose(); }
}
