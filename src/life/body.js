// The moving skeleton of one deer: samples a movement, blends into the next one joint by joint, turns the neck a little, and sets the four feet on the slope.
import * as THREE from 'three';

const mul = (o, k, a, i, b, j) => { const ax = a[i], ay = a[i + 1], az = a[i + 2], aw = a[i + 3], bx = b[j], by = b[j + 1], bz = b[j + 2], bw = b[j + 3]; o[k] = aw * bx + ax * bw + ay * bz - az * by; o[k + 1] = aw * by - ax * bz + ay * bw + az * bx; o[k + 2] = aw * bz + ax * by - ay * bx + az * bw; o[k + 3] = aw * bw - ax * bx - ay * by - az * bz; };
const rot = (o, k, q, i, x, y, z) => { const a = q[i], b = q[i + 1], c = q[i + 2], w = q[i + 3], u = 2 * (b * z - c * y), v = 2 * (c * x - a * z), t = 2 * (a * y - b * x); o[k] = x + w * u + b * t - c * v; o[k + 1] = y + w * v + c * u - a * t; o[k + 2] = z + w * t + a * v - b * u; };
const smooth = t => t * t * (3 - 2 * t), TAU = Math.PI * 2, FADE = 1.5;

// The movements of one shape, each joint relative to the one it hangs on: place x y z, turn x y z w
export class Moves {
  constructor(s, name, all, b) {
    this.n = s.rest.length; this.rest = s.rest; this.parent = s.parent; this.id = Object.fromEntries(s.joints.map((k, i) => [k, i])); this.list = {}; const n = this.n, q = new Float32Array(4), v = new Float32Array(3);
    for (const [k, m] of Object.entries(all)) { if (!k.startsWith(name + '.')) continue; const a = new Int16Array(b, m.at, m.frames * n * 7), L = new Float32Array(m.frames * n * 7), w = new Float32Array(n * 7);
      for (let f = 0; f < m.frames; f++) { for (let i = 0; i < n * 7; i++) w[i] = a[f * n * 7 + i] / (i % 7 < 3 ? 12000 : 32767);
        for (let j = 0; j < n; j++) { const o = (f * n + j) * 7, c = j * 7, p = s.parent[j] * 7; if (p < 0) { for (let i = 0; i < 7; i++) L[o + i] = w[c + i]; continue; } q[0] = -w[p + 3]; q[1] = -w[p + 4]; q[2] = -w[p + 5]; q[3] = w[p + 6]; rot(v, 0, q, 0, w[c] - w[p], w[c + 1] - w[p + 1], w[c + 2] - w[p + 2]); L.set(v, o); mul(L, o + 3, q, 0, w, c + 3); } }
      this.list[k.slice(name.length + 1)] = { data: L, frames: m.frames, seconds: m.seconds }; }
  }
  // Pose at a time into o; share < 1 mixes it into what is there
  sample(name, time, o, share = 1) {
    const m = this.list[name], n = this.n, L = m.data, f = ((time / m.seconds) % 1 + 1) % 1 * m.frames, a = Math.floor(f) % m.frames, b = (a + 1) % m.frames, t = f - Math.floor(f);
    for (let j = 0; j < n; j++) { const A = (a * n + j) * 7, B = (b * n + j) * 7, c = j * 7; for (let i = 0; i < 3; i++) { const v = L[A + i] + (L[B + i] - L[A + i]) * t; o[c + i] += (v - o[c + i]) * share; }
      const s = L[A + 3] * L[B + 3] + L[A + 4] * L[B + 4] + L[A + 5] * L[B + 5] + L[A + 6] * L[B + 6] < 0 ? -1 : 1, x = L[A + 3] * (1 - t) + s * L[B + 3] * t, y = L[A + 4] * (1 - t) + s * L[B + 4] * t, z = L[A + 5] * (1 - t) + s * L[B + 5] * t, w = L[A + 6] * (1 - t) + s * L[B + 6] * t, k = (share < 1 && x * o[c + 3] + y * o[c + 4] + z * o[c + 5] + w * o[c + 6] < 0 ? -1 : 1) * share, r = 1 - share;
      const X = o[c + 3] * r + x * k, Y = o[c + 4] * r + y * k, Z = o[c + 5] * r + z * k, W = o[c + 6] * r + w * k, l = 1 / Math.hypot(X, Y, Z, W); o[c + 3] = X * l; o[c + 4] = Y * l; o[c + 5] = Z * l; o[c + 6] = W * l; }
  }
}
const LEG = [['upperarm', .12], ['forearm', .42], ['cannonF', .85], ['pasternF', 1], ['hoofF', 1]], HIND = [['thigh', .10], ['shin', .36], ['cannonH', .80], ['pasternH', 1], ['hoofH', 1]], NECK = [['neck1', .1], ['neck2', .3], ['neck3', .55], ['neck4', .8], ['head', 1], ['jaw', 1], ['earL', 1], ['earR', 1]];
export class Body {
  constructor(moves, who) {
    const n = moves.n, I = moves.id; this.m = moves; this.who = who; this.at = new THREE.Vector4(who.x, 0, who.z, 0); this.turn = new THREE.Quaternion(); this.out = new Float32Array(n * 8); this.trunk = [new THREE.Vector4(), new THREE.Vector4()]; this.L = new Float32Array(n * 7); this.W = new Float32Array(n * 7); this.low = new Float32Array(n); this.q = new Float32Array(8);
    this.legs = [['L', LEG], ['R', LEG], ['L', HIND], ['R', HIND]].map(([s, l]) => l.map(([k, v]) => [I[k + s], v])); this.neck = NECK.map(([k, v]) => [I[k], v]); this.bend = ['neck2', 'neck4', 'head'].map(k => I[k]); this.ends = [I.chest, I.pelvis]; this.slope = [0, 0]; this.total = who.acts.reduce((s, a) => s + a[1], 0); this.act = -1; this.lying = who.acts[0][0] === 'lie';
  }
  // Height and slope of the ground under the animal; true when it had to move
  stand(H) {
    const { x, z, turn } = this.who, c = Math.cos(turn), s = Math.sin(turn), a = 0.55, b = 0.4, f = H(x + c * a, z + s * a), k = H(x - c * a, z - s * a), r = H(x - s * b, z + c * b), l = H(x + s * b, z - c * b), y = (f + k + r + l) / 4; if (y !== y) return false;
    const F = (f - k) / (2 * a), R = (r - l) / (2 * b); if (Math.abs(y - this.y) < 0.004 && Math.abs(F - this.slope[0]) + Math.abs(R - this.slope[1]) < 0.01) return false; this.y = y; this.slope[0] = F; this.slope[1] = R;
    // Standing, the body leans only half as much as the ground along its length and a little across it; the legs do the rest. Lying, it follows the ground
    const p = this.lying ? 1 : 0.55, q = this.lying ? 0.9 : 0.15, X = new THREE.Vector3(c, F * p, s).normalize(), Z = new THREE.Vector3(-s, R * q, c), Y = new THREE.Vector3().crossVectors(Z, X).normalize(); Z.crossVectors(X, Y); this.turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); this.up = Y;
    this.along = F * (1 - p); this.across = R * (1 - q); this.at.y = y - (this.lying ? 0.02 : 0.02 + 0.12 * Math.abs(this.across) + 0.12 * Math.abs(this.along)); return true;
  }
  // Pose at this time; true when it moved so much that its shadow has to be drawn again
  move(time) {
    const m = this.m, A = this.who.acts, L = this.L, W = this.W, n = m.n; let t = (time + this.who.at) % this.total, i = 0; while (t > A[i][1]) { t -= A[i][1]; i++; } const now = time + this.who.at; let moved = false;
    if (t < FADE && A.length > 1) { m.sample(A[(i + A.length - 1) % A.length][0], now, L); m.sample(A[i][0], now, L, Math.max(smooth(t / FADE), 1e-4)); const k = Math.floor(t / FADE * 3); if (this.act !== i * 4 + k) { this.act = i * 4 + k; moved = true; } } else { m.sample(A[i][0], now, L); if (this.act !== i * 4 + 3) { this.act = i * 4 + 3; moved = true; } }
    // Now and then it turns its head to one side and back
    const graze = A[i][0] === 'graze', part = Math.floor(now / 7), hold = k => { const h = Math.sin(k * 127.1 + this.who.x * 31.7) * 43758.5453, v = (h - Math.floor(h)) * 2 - 1; return v * Math.abs(v); }, e = smooth(Math.min((now / 7 - part) * 5, 1)), yaw = (hold(part - 1) * (1 - e) + hold(part) * e) * (graze ? 0.10 : 0.34), q = this.q; q[1] = Math.sin(yaw / 2); q[3] = Math.cos(yaw / 2);
    for (const j of this.bend) { const c = j * 7 + 3; mul(q, 4, q, 0, L, c); L[c] = q[4]; L[c + 1] = q[5]; L[c + 2] = q[6]; L[c + 3] = q[7]; }
    for (let j = 0; j < n; j++) { const c = j * 7, p = m.parent[j] * 7; if (p < 0) { for (let k = 0; k < 7; k++) W[c + k] = L[c + k]; continue; } rot(W, c, W, p + 3, L[c], L[c + 1], L[c + 2]); W[c] += W[p]; W[c + 1] += W[p + 1]; W[c + 2] += W[p + 2]; mul(W, c + 3, W, p + 3, L, c + 3); }
    const low = this.low; low.fill(0); if (!this.lying) {
      const drop = 0.12 * (Math.abs(this.across) + Math.abs(this.along)); for (const l of this.legs) { const f = l[4][0] * 7, d = this.along * W[f] + this.across * W[f + 2] + drop; for (const [j, k] of l) low[j] = d * k; }
      const h = this.neck[4][0] * 7, d = this.along * W[h] * Math.min(Math.max(1.3 - W[h + 1] * 1.3, 0), 1); for (const [j, k] of this.neck) low[j] = d * k;      // a mouth in the grass follows the ground too
    }
    const o = this.out, R = m.rest; for (let j = 0; j < n; j++) { const c = j * 7, k = j * 8, r = R[j]; rot(o, k + 4, W, c + 3, r[0], r[1], r[2]); o[k + 4] = W[c] - o[k + 4]; o[k + 5] = W[c + 1] - o[k + 5] + low[j]; o[k + 6] = W[c + 2] - o[k + 6]; o[k + 7] = 0; o[k] = W[c + 3]; o[k + 1] = W[c + 4]; o[k + 2] = W[c + 5]; o[k + 3] = W[c + 6]; }
    for (let k = 0; k < 2; k++) { const c = this.ends[k] * 7; this.trunk[k].set(W[c], W[c + 1], W[c + 2], k ? 0.17 : 0.19); } return moved;
  }
}
