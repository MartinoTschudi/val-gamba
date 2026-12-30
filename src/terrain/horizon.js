// What ridges hide. Rays run outwards from the camera over the ground and remember the steepest line of sight met so far;
// a box behind them whose top stays below that line cannot be seen. In a valley this removes more than half of the world.
import { CURVE_RADIUS } from '../core/frame.js';

const RAYS = 384, RINGS = 78, FIRST = 24, RATIO = 1.105, K = 0.5 / CURVE_RADIUS, TAU = Math.PI * 2;
const RING = Float64Array.from({ length: RINGS }, (_, i) => FIRST * RATIO ** i), DROP = RING.map(r => r * r * K), LOG = 1 / Math.log(RATIO);
const DX = Float64Array.from({ length: RAYS }, (_, i) => Math.cos(i / RAYS * TAU)), DZ = Float64Array.from({ length: RAYS }, (_, i) => Math.sin(i / RAYS * TAU));

export class Horizon {
  constructor(terrain) { this.tiles = terrain.tiles; this.h = new Float32Array(RAYS * RINGS); this.valid = new Uint8Array(RAYS); this.x = NaN; this.y = 0; this.z = 0; this.on = true; this.dirty = true; this.age = 0; }
  update(p, cam) {
    if (!this.on) return; const moved = Math.abs(p.x - this.x) + Math.abs(p.y - this.y) + Math.abs(p.z - this.z); if (!(moved < 0.02) || this.dirty && this.age > 10) { this.valid.fill(0); this.x = p.x; this.y = p.y; this.z = p.z; this.dirty = false; this.age = 0; } this.age++;
    // Only the rays in view, plus a margin
    const e = cam.matrixWorld.elements, fx = -e[8], fz = -e[10], flat = Math.hypot(fx, fz), up = Math.abs(e[9]), t = Math.tan(cam.fov * Math.PI / 360), half = Math.atan(t * cam.aspect), tilt = Math.atan2(up, flat) + Math.atan(t);
    const span = tilt > 1.35 ? Math.PI : Math.min(Math.PI, Math.atan2(Math.tan(half), Math.max(Math.cos(tilt), 0.02)) + 0.06), mid = Math.atan2(fz, fx), n = Math.min(Math.ceil(span / TAU * RAYS) + 1, RAYS >> 1);
    const c = Math.round(mid / TAU * RAYS); for (let i = -n; i < n; i++) { const r = ((c + i) % RAYS + RAYS) % RAYS; if (!this.valid[r]) this.ray(r); }
  }
  ray(r) {
    const H = this.h, o = r * RINGS, dx = DX[r], dz = DZ[r], X = this.x, Y = this.y, Z = this.z, T = this.tiles; let top = -9;
    for (let k = 0; k < RINGS; k++) { const d = RING[k], y = T.heightAt(X + dx * d, Z + dz * d); if (y === y) { const s = (y - DROP[k] - Y) / d - 0.012; if (s > top) top = s; } H[o + k] = top; }      // 0.012: a notch between two rays must not be missed
    this.valid[r] = 1;
  }
  hides(x0, z0, x1, z1, hi) {
    if (!this.on) return false; const X = this.x, Z = this.z, nx = Math.max(x0 - X, X - x1, 0), nz = Math.max(z0 - Z, Z - z1, 0), d2 = nx * nx + nz * nz; if (d2 < 900) return false;
    const near = Math.sqrt(d2), k = Math.min(Math.log(near / FIRST) * LOG | 0, RINGS - 1); if (near < FIRST) return false;
    const y = hi - d2 * K - this.y, fx = Math.max(Math.abs(x0 - X), Math.abs(x1 - X)), fz = Math.max(Math.abs(z0 - Z), Math.abs(z1 - Z)), s = y > 0 ? y / near : y / Math.sqrt(fx * fx + fz * fz);
    const mx = (x0 + x1) / 2 - X, mz = (z0 + z1) / 2 - Z, m = Math.atan2(mz, mx); let a = 0, b = 0;
    for (let i = 0; i < 4; i++) { const cx = (i & 1 ? x1 : x0) - X, cz = (i >> 1 ? z1 : z0) - Z, g = Math.atan2(mx * cz - mz * cx, mx * cx + mz * cz); if (g < a) a = g; if (g > b) b = g; }
    const f = RAYS / TAU, i0 = Math.floor((m + a) * f), i1 = Math.ceil((m + b) * f); if (i1 - i0 > RAYS / 2) return false;
    for (let i = i0; i <= i1; i++) { const r = (i % RAYS + RAYS) % RAYS; if (!this.valid[r] || this.h[r * RINGS + k] <= s) return false; }
    return true;
  }
}
