// Moving through the valley. Above ground it behaves like a map: the point you grab stays under the finger, the wheel goes to where you point,
// right or Ctrl-drag turns around the point in the middle. On foot you look around and walk at eye height.
import * as THREE from 'three';
import { Mouse } from './mouse.js';
const { PI, min, max, sin, cos, exp, hypot, abs, sign } = Math, clamp = (v, a, b) => min(max(v, a), b), EYE = 1.7;
const DOWN = -89 * PI / 180, UP = 60 * PI / 180, ease = t => t * t * t * (t * (6 * t - 15) + 10);
const smoothEnd = e => clamp((e - 0.97) / 0.03, 0, 1);
// Steeper than STEEP the ground stays exactly under the finger. Flatter the true way grows without end towards the horizon; there it goes on with the same slope instead
const STEEP = 0.35, SLOPE = 1 / (sin(STEEP) * cos(STEEP)), GLIDE = 0.28, SOFT = 0.02, calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export class Navigator {
  constructor(app, el, opts = {}) {
    Object.assign(this, { app, el, mode: 'fly', yaw: 0, pitch: -0.4, fov: 45, keys: new Set(), pointers: new Map(), vel: new THREE.Vector3(), zoomLeft: 0, spin: { x: 0, y: 0 }, flight: null, onmove: opts.onmove, onmode: opts.onmode, onpick: opts.onpick, ontwice: opts.ontwice, ongo: opts.ongo, roof: null, limit: 14000, eye: EYE /* on foot: height of the eyes; lower for whoever sits, until the first step */, glass: null /* the binocular, ui/glass.js */ });
    this.p = app.camera.position; this.ray = new THREE.Vector3(); this.tmp = new THREE.Vector3(); this.anchor = new THREE.Vector3(); this.hitPoint = new THREE.Vector3(); this.euler = new THREE.Euler(0, 0, 0, 'YXZ'); this.bob = 0;
    this.abort = new AbortController(); this.mouse = new Mouse(this, el) /* the mouse while the glass is up */; const on = (t, n, f, o = {}) => t.addEventListener(n, f, { signal: this.abort.signal, ...o });
    on(el, 'pointerdown', e => this.down(e)); on(el, 'pointermove', e => this.move(e)); for (const n of ['pointerup', 'pointercancel']) on(el, n, e => this.up(e)); on(el, 'wheel', e => this.wheel(e), { passive: false }); on(el, 'contextmenu', e => e.preventDefault());
    on(el, 'dblclick', e => { if (e.timeStamp - (this.tapped ?? -1e4) > 700) this.twice(e); });
    on(window, 'keydown', e => { if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return; if (e.target.type === 'range' && e.code.startsWith('Arrow')) return; if (/^(Key[WASDQE]|Arrow.*|PageUp|PageDown|ShiftLeft|ShiftRight|Equal|Minus)$/.test(e.code)) { this.keys.add(e.code); this.flight = this.glide = null; if (e.code.startsWith('Arrow') || e.code.startsWith('Page')) e.preventDefault(); } });
    on(window, 'keyup', e => this.keys.delete(e.code)); on(window, 'blur', () => this.keys.clear()); on(window, 'resize', () => { this.pointers.clear(); this.glide = null; });      // a phone that is turned: the finger is somewhere else on the picture now
  }
  // Does somebody move the view right now, or does it fly, swing or walk by itself?
  get busy() { if (this.flight || this.swing || this.glass?.busy || this.mouse.busy || this.glide || this.stroll || abs(this.zoomLeft) > 1e-3 || this.pointers.size && this.moved >= 4) return true; for (const k of this.keys) if (!k.startsWith('Shift')) return true; return false; }
  ground(x, z) { const h = this.app.tiles.heightAt(x, z); return Number.isFinite(h) ? h : 1500; }
  // Direction of the look through a point of the screen. Worked out from yaw and pitch and not from the matrices of the camera: those belong to the last picture, the position is newer
  direction(cx, cy, out) { const r = this.el.getBoundingClientRect(), c = this.app.camera, t = Math.tan((this.glass?.seeing ? c.fov : this.fov ?? c.fov) * PI / 360); return out.set(((cx - r.left) / r.width * 2 - 1) * t * c.aspect, (1 - (cy - r.top) / r.height * 2) * t, -1).applyEuler(this.euler.set(this.pitch, this.yaw, 0)).normalize(); }
  // First point of the ground along a ray: steps as long as the free height allows, then bisection
  cast(o, d, out, far = 60000) {
    let t = 0, last = 0; const H = s => o.y + d.y * s - this.ground(o.x + d.x * s, o.z + d.z * s);
    for (let i = 0; i < 700 && t < far; i++) { const h = H(t); if (h < 0) { let a = last, b = t; for (let k = 0; k < 18; k++) { const m = (a + b) / 2; H(m) < 0 ? b = m : a = m; } return out.copy(d).multiplyScalar(b).add(o); } last = t; t += max(h * 0.35, 0.3 + t * 0.002); if (d.y > 0.2 && o.y + d.y * t > 5000) return null; }
    return null;
  }
  pick(cx, cy) { return this.cast(this.p, this.direction(cx, cy, this.ray), this.hitPoint); }
  // ---- Pointers ----
  // Events only note where the fingers are (x, y). steer() moves the camera, once per picture: a phone reports the finger more often than it draws.
  // Now one report comes between two pictures, now three; so the view follows a point (a, b) that runs after the finger by 20 ms and makes even steps
  down(e) {
    if (this.mouse.press(e)) return;
    this.el.setPointerCapture?.(e.pointerId); this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, a: e.clientX, b: e.clientY }); this.halted = !!this.glide && hypot(this.glide.x, this.glide.z) > this.reach * 0.1; this.flight = this.glide = null; this.vel.set(0, 0, 0); this.zoomLeft = 0; this.spin.x = this.spin.y = 0; this.moved = this.pointers.size > 1 ? 99 : 0; this.start = { x: e.clientX, y: e.clientY };
    this.turning = e.button === 2 || e.button === 1 || e.ctrlKey || e.shiftKey;
    this.hold(e.clientX, e.clientY); if (this.pointers.size === 2) this.beginPair();
  }
  beginPair() { const [a, b] = [...this.pointers.values()], x = (a.a + b.a) / 2, y = (a.b + b.b) / 2; this.pair = { d: hypot(a.a - b.a, a.b - b.b), a: Math.atan2(b.b - a.b, b.a - a.a), x, y }; const h = this.pick(x, y); this.grab = !!h; if (h) { this.anchor.copy(h); this.reach = h.distanceTo(this.p); } }
  // What this gesture does is decided here, once (ground level with the eyes or higher, like a slope opposite, turns the view as the sky does): a drag that began on the ground never turns into something else on its way over the horizon
  hold(x, y) {
    const r = this.el.getBoundingClientRect(), h = this.turning ? this.pick(r.left + r.width / 2, r.top + r.height / 2) : this.pick(x, y); this.at = { x, y }; this.speed = { x: 0, z: 0 }; this.pan = null; this.grab = !!h; if (!h) return; this.anchor.copy(h); this.reach = h.distanceTo(this.p);
    if (!this.turning && this.mode === 'fly') { const flat = max(hypot(h.x - this.p.x, h.z - this.p.z), 0.5), D = this.p.y - h.y, e = Math.atan2(D, flat); if (e < 0.06) { this.grab = false; return; } this.pan = { flat, e, D, lift: 0, clear: clamp(this.p.y - this.ground(this.p.x, this.p.z), 1.6, 45) };
      const far = max(3000, 2.5 * D); if (flat > far) { this.pan.D *= far / flat; this.pan.flat = far; this.reach = min(this.reach, far); } }      // ground far beyond the ridge moves more slowly than the finger: one swipe would lead out of the valley
  }
  move(e) { const q = this.pointers.get(e.pointerId); if (!q) return; const w = abs(e.clientX - q.x) + abs(e.clientY - q.y); q.x = e.clientX; q.y = e.clientY; this.moved += w; if (this.moved < 4) { q.a = q.x; q.b = q.y; if (this.at) { this.at.x = q.x; this.at.y = q.y; } } }
  steer(dt) {
    const n = this.pointers.size; if (!n || n > 2 || this.moved < 4) return; const f = dt > 0 ? 1 - exp(-dt / SOFT) : 1; for (const q of this.pointers.values()) { const x = q.x - q.a, y = q.y - q.b, k = abs(x) + abs(y) < 0.2 ? 1 : f; q.a += x * k; q.b += y * k; }
    if (n === 2) return this.movePair(); const [q] = this.pointers.values(), o = this.at, dx = q.a - o.x, dy = q.b - o.y; let mx = 0, mz = 0;
    if (dx || dy) {
      if (this.mode === 'walk' || !this.grab && !this.turning) this.look(dx, dy, 1); else if (this.turning) this.orbit(dx * 0.005, dy * 0.004);
      else if (this.pan) { const [ax, az] = this.spot(o.x, o.y), [bx, bz] = this.spot(q.a, q.b); mx = ax - bx; mz = az - bz; this.p.x += mx; this.p.z += mz; this.keep(); } else this.look(dx, dy, 1);
      o.x = q.a; o.y = q.b;
    }
    if (dt > 0) { const k = 1 - exp(-dt / 0.05); this.speed.x += (mx / dt - this.speed.x) * k; this.speed.z += (mz / dt - this.speed.z) * k; }
  }
  // Where the look through a point of the screen meets the level of the held ground, seen from the camera (east, south; m)
  spot(x, y) { const d = this.direction(x, y, this.ray), l = hypot(d.x, d.z) || 1e-6, s = this.span(Math.atan2(-d.y, l)) / l; return [d.x * s, d.z * s]; }
  // The height over the held ground (D) is that of the beginning of the drag: with the present one a drag that lifts the camera would run away, and never come back to where it began
  span(e) { const q = this.pan, at = q.D / Math.tan(STEEP); if (e >= STEEP) return q.D / Math.tan(e); if (q.e >= STEEP) return at * (1 + SLOPE * (STEEP - e)); return e < q.e ? q.flat * (1 + SLOPE * (q.e - e)) : at * (q.flat / at) ** ((STEEP - e) / (STEEP - q.e)); }
  // A drag or its last swing over rising ground: the camera climbs in time instead of scraping along the slope, and behind the crest it gives back what it climbed (lift)
  climb(dt, vx, vz) { const q = this.pan; let g = -1e9; for (let i = 0; i <= 12; i++) { const t = GLIDE * i / 12; g = max(g, this.ground(this.p.x + vx * t, this.p.z + vz * t)); } g += q.clear; const a = (g > this.p.y ? g - this.p.y : -min(q.lift, this.p.y - g)) * (1 - exp(-dt * 7)); this.p.y += a; q.lift += a; }
  movePair() {
    const [a, b] = [...this.pointers.values()], o = this.pair, d = hypot(a.a - b.a, a.b - b.b), an = Math.atan2(b.b - a.b, b.a - a.a), x = (a.a + b.a) / 2, y = (a.b + b.b) / 2; if (d === o.d && an === o.a && x === o.x && y === o.y) return;
    if (this.mode === 'walk') { if (this.glass?.up && o.d > 10) this.glass.zoom(d / o.d); this.look(x - o.x, y - o.y, 1); } else if (this.grab) { this.tmp.copy(this.p).sub(this.anchor); const l = this.tmp.length() || 1; this.p.copy(this.anchor).addScaledVector(this.tmp, clamp(l * clamp(o.d / max(d, 10), 0.6, 1.6), min(3, l), 60000) / l); let t = an - o.a; if (t > PI) t -= 2 * PI; if (t < -PI) t += 2 * PI; this.orbit(-t + (x - o.x) * 0.002, (y - o.y) * 0.005); this.keep(); }
    Object.assign(o, { d, a: an, x, y });
  }
  // Double click or double tap. Not every phone reports a double tap as dblclick, so up() recognises it by itself, and a dblclick that still follows is left out
  twice(e) { if (this.glass?.up) return; const h = this.pick(e.clientX, e.clientY); if (h) this.mode === 'walk' ? this.walkTo(h) : this.approach(h); }
  up(e) { if (!this.pointers.has(e.pointerId)) return; const swing = this.swings(e); if (!swing) this.steer(0); this.pointers.delete(e.pointerId); const finger = e.pointerType === 'touch', tap = this.moved < (finger ? 12 : 6) && this.pointers.size === 0 && e.type === 'pointerup', last = this.oneTap; this.oneTap = finger && tap ? { t: e.timeStamp, x: e.clientX, y: e.clientY } : null;
    if (tap && last && this.oneTap && e.timeStamp - last.t < 380 && hypot(e.clientX - last.x, e.clientY - last.y) < 36) { this.oneTap = null; this.tapped = e.timeStamp; this.ontwice?.(); return this.twice(e); }
    if (tap && !this.halted && !this.glass?.up) { const h = this.pick(e.clientX, e.clientY); this.onpick?.(h && h.clone(), this.ray.clone(), e); } if (this.pointers.size === 2) { for (const q of this.pointers.values()) { q.a = q.x; q.b = q.y; } this.beginPair(); } else if (this.pointers.size === 1) { const q = [...this.pointers.values()][0]; this.turning = false; this.split = e.timeStamp; this.hold(q.a, q.b); }
    else if (swing) { const v = this.speed, k = min(1, this.reach * 2.5 / hypot(v.x, v.z)); this.glide = { x: v.x * k, z: v.z * k }; } }
  // Does the view swing on when this finger lets go? Not the second finger of a pinch, which leaves a moment after the first
  swings(e) { return e.type === 'pointerup' && !(e.timeStamp - this.split < 150) && this.pointers.size === 1 && this.moved >= 12 && !!this.pan && !calm() && hypot(this.speed.x, this.speed.z) > this.reach * 0.04; }
  look(dx, dy, k) { const s = this.app.camera.fov * PI / 180 / this.el.clientHeight * k; this.yaw += dx * s; this.pitch = clamp(this.pitch + dy * s, DOWN, UP); }
  orbit(a, b) {                                              // a: around the vertical through the anchor, b: tilt
    if (!this.grab) { this.yaw -= a; this.pitch = clamp(this.pitch - b, DOWN, UP); return; }
    const v = this.tmp.copy(this.p).sub(this.anchor), c = cos(-a), s = sin(-a); const x = v.x * c + v.z * s, z = -v.x * s + v.z * c; v.x = x; v.z = z; this.yaw -= a;
    const np = clamp(this.pitch - b, DOWN, 0.35), t = np - this.pitch, h = hypot(v.x, v.z) || 1e-6, ux = v.x / h, uz = v.z / h, ch = h * cos(t) + v.y * sin(t), cy = v.y * cos(t) - h * sin(t); const y = this.anchor.y + cy;
    if (ch > 0.5 && y > this.ground(this.anchor.x + ux * ch, this.anchor.z + uz * ch) + 1.5) { v.set(ux * ch, cy, uz * ch); this.pitch = np; } this.p.copy(this.anchor).add(v); this.keep();
  }
  wheel(e) { e.preventDefault(); this.flight = this.glide = null; const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY; if (this.glass?.up) { this.wheeled = e.timeStamp; if (abs(px) > abs(e.deltaX)) this.glass.zoom(exp(-clamp(px, -240, 240) * (e.ctrlKey ? 0.012 : 0.002))); return; } if (this.mode === 'walk') { if (e.timeStamp - this.wheeled < 200) { this.wheeled = e.timeStamp; return; }      /* the swipe that turned the glass runs out */ this.app.camera.fov = this.fov = clamp(this.fov * exp(px * 0.0012), 12, 65); return; } const h = this.pick(e.clientX, e.clientY); if (h) this.zoomAt = h.clone(); else if (!this.zoomAt || this.zoomLeft === 0) this.zoomAt = this.p.clone().addScaledVector(this.ray, 2000); this.zoomLeft = clamp(this.zoomLeft + px * (e.ctrlKey ? 0.008 : 0.0016), -2.5, 2.5); }
  // ---- Every frame ----
  update(dt) {
    const k = this.keys, c = this.app.camera; if (this.swing) { if (this.flight || this.pointers.size) this.swing = 0; else { const s = abs(this.swing) < 1e-3 ? this.swing : this.swing * (1 - exp(-dt * 6)); this.yaw += s; this.swing -= s; } } if (this.flight) this.fly(dt); this.steer(dt); this.mouse.step(dt);
    if (this.glide) { const g = this.glide; this.p.x += g.x * dt; this.p.z += g.z * dt; const q = exp(-dt / GLIDE); g.x *= q; g.z *= q; this.climb(dt, g.x, g.z); this.keep(); if (hypot(g.x, g.z) < this.reach * 0.01) this.glide = null; } else if (this.pan && this.pointers.size === 1 && this.moved >= 4) { this.climb(dt, this.speed.x, this.speed.z); this.keep(); }
    if (abs(this.zoomLeft) > 1e-4) { const s = this.zoomLeft * (1 - exp(-dt * 11)); this.zoomLeft -= s; this.tmp.copy(this.p).sub(this.zoomAt); const l = this.tmp.length(), n = clamp(l * exp(s), min(2.5, l), 60000); this.p.copy(this.zoomAt).addScaledVector(this.tmp, n / l); this.keep(); } else this.zoomLeft = 0;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0), u = (k.has('KeyE') || k.has('PageUp') ? 1 : 0) - (k.has('KeyQ') || k.has('PageDown') ? 1 : 0), turn = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0), fast = k.has('ShiftLeft') || k.has('ShiftRight');
    if (turn) this.swing = 0, this.yaw += turn * dt * 0.9 * (this.glass?.seeing ? c.fov / 55 : 1);
    const above = this.p.y - this.ground(this.p.x, this.p.z), v = this.mode === 'walk' ? (fast ? 6 : 1.9) : clamp(above * 0.7, 6, 900) * (fast ? 3 : 1), a = 1 - exp(-dt * (this.mode === 'walk' ? 9 : 5)), sy = sin(this.yaw), cy = cos(this.yaw), dive = this.mode === 'fly' ? sin(this.pitch) : 0, lv = cos(this.pitch * (this.mode === 'fly' ? 1 : 0));
    this.vel.x += ((-sy * f * lv + cy * r) * v - this.vel.x) * a; this.vel.z += ((-cy * f * lv - sy * r) * v - this.vel.z) * a; this.vel.y += ((dive * f + u) * v - this.vel.y) * a;
    if (this.stroll) { const s = this.stroll, d = hypot(s.x - this.p.x, s.z - this.p.z); if (f || r || d < 0.4) this.stroll = null; else { const w = min(max(1.9, d * 0.5), 30); this.vel.x = (s.x - this.p.x) / d * w; this.vel.z = (s.z - this.p.z) / d * w; } }
    if (this.vel.lengthSq() > 1e-6) { this.p.addScaledVector(this.vel, dt); this.keep(); }
    if (this.mode === 'walk' && !this.flight) { const s = hypot(this.vel.x, this.vel.z); if (this.eye !== EYE && (s > 0.3 || this.rising)) { this.rising = true;      /* one short step is enough to get up */ this.eye += (EYE - this.eye) * (1 - exp(-dt * 4)); if (abs(this.eye - EYE) < 0.005) { this.eye = EYE; this.rising = false; } } const y = this.ground(this.p.x, this.p.z) + this.eye; this.bob += s * dt; const step = min(s / 2, 1) * 0.025 * sin(this.bob * 4.2); this.p.y += (y + step - this.p.y) * (1 - exp(-dt * 12)); if (this.p.y < y - this.eye + 0.4) this.p.y = y; }
    c.quaternion.setFromEuler(this.euler.set(this.pitch, this.yaw, 0)); this.glass?.update(dt, c, this.el.clientWidth, this.el.clientHeight); c.fov = this.glass?.seeing ? this.glass.lens(this.fov, this.el.clientWidth, this.el.clientHeight) : this.fov; if (this.glass) this.glass.spot = this.glass.seeing ? this.cast(this.p, this.ray.set(0, 0, -1).applyEuler(this.euler), this.aimed ??= new THREE.Vector3(), 4000) : null;      /* spot: the ground the glass points at */ this.onmove?.(this);
  }
  keep() {                                                   // stay above the ground and within reach of the valley
    if (this.mode === 'walk') return; const g = this.ground(this.p.x, this.p.z) + 1.6; if (this.p.y < g) { if (this.pan) this.pan.lift += g - this.p.y; this.p.y = g; } const d = hypot(this.p.x, this.p.z); if (d > this.limit) { this.p.x *= this.limit / d; this.p.z *= this.limit / d; } this.p.y = min(this.p.y, 12000);
  }
  // ---- Going somewhere ----
  // The ground a little below the middle of the glass, at most `far` metres away (a meadow in front of the sky or of a distant slope)
  below(far) { const c = this.app?.camera ?? globalThis.app.camera; return this.cast(this.p, this.ray.set(0, 0, -1).applyEuler(this.euler.set(this.pitch - c.fov * Math.PI / 720, this.yaw, 0)), this.under ??= new THREE.Vector3(), far); }
  // On foot: turn on the spot, with the eyes, the glass and the mode as they are
  face(yaw) { let d = (yaw - this.yaw) % (2 * PI); if (d > PI) d -= 2 * PI; if (d < -PI) d += 2 * PI; if (calm()) this.yaw += d; else this.swing = d; }
  set(v) { this.swing = 0; this.rising = false; this.flight = this.glide = this.stroll = null; this.vel.set(0, 0, 0); this.zoomLeft = 0; this.glass?.toggle(false); this.eye = v.eye ?? EYE; this.p.set(...v.p); this.yaw = v.yaw; this.pitch = v.pitch; this.fov = v.fov ?? 45; this.setMode(v.mode ?? 'fly', true); }
  aim(from, to) { const d = this.tmp.copy(to).sub(from); return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, hypot(d.x, d.z)) }; }
  get view() { return { p: this.p.toArray().map(v => +v.toFixed(2)), yaw: +this.yaw.toFixed(4), pitch: +this.pitch.toFixed(4), fov: +this.fov.toFixed(1), mode: this.mode, ...(this.eye !== EYE && { eye: +this.eye.toFixed(2) }) }; }
  // Flight to a view {p, yaw, pitch, fov, mode}: a raised arc that clears the ridges in between. The last stretch comes in along the view, from behind and a little above,
  // like somebody who walks up and stops: no drop at the end, and what one has come to see is in the picture all the way
  go(v, seconds, way = null) {
    const a = this.p.clone(), b = new THREE.Vector3(...v.p), d = a.distanceTo(b), flat = hypot(a.x - b.x, a.z - b.z); let dy = (v.yaw - this.yaw) % (2 * PI); if (dy > PI) dy -= 2 * PI; if (dy < -PI) dy += 2 * PI; this.ongo?.(b); this.glass?.toggle(false);
    this.glide = null; if (calm()) return Promise.resolve(this.set(v)); this.stroll = null; this.vel.set(0, 0, 0); this.zoomLeft = 0; if (this.mode === 'walk') this.setMode('fly', true);
    const T = seconds ?? clamp(1.6 + Math.sqrt(d) * 0.055, 1.8, 7), f = { t: 0, T, a, b, lift: 0, in: null, y0: this.yaw, dy, way, p0: this.pitch, p1: v.pitch, f0: this.fov, f1: v.fov ?? 45, end: v.mode ?? 'fly', eye: v.eye ?? EYE, c0: clamp(a.y - this.ground(a.x, a.z), 0.4, 1.6), c1: clamp(b.y - this.ground(b.x, b.z), 0.4, 1.6) };      // c: whoever sits low at one end is not lifted at once
    if (way) return new Promise(ok => { f.ok = ok; this.flight = f; });
    if (flat > 60 && b.y - this.ground(b.x, b.z) < 60) {      // in: from where the last stretch comes, as if it were flown at full speed
      const L = clamp(flat * 0.35, 25, 420), sx = sin(v.yaw), sz = cos(v.yaw); let k = clamp(-Math.tan(v.pitch), 0.13, 0.6); for (let t = 2; t < L * 0.45; t *= 1.35) k = max(k, (this.ground(b.x + sx * t, b.z + sz * t) + min(1.7 + t * 0.08, 8) - b.y) / t); f.in = new THREE.Vector3(sx * L, min(k, 1.1) * L, sz * L); f.look = v.far ?? 8;
    }
    // How high the arc must be: over the ground everywhere, over roofs where the way crosses one
    // (whoever stands under a porch leaves it, or enters it, under its edge and not through its roof)
    const P = this.tmp, under = q => this.roof?.(q.x, q.z) > q.y, porch = new Set(); for (const [i0, step, end] of [[1, 1, a], [47, -1, b]]) if (under(end)) for (let i = i0; i > 0 && i < 48; i += step) { this.path(f, ease(i / 48), P); if (!under(P) || hypot(P.x - end.x, P.z - end.z) > 3.5) break; porch.add(i); }
    for (let i = 1; i < 48; i++) { if (porch.has(i)) continue; const e = ease(i / 48), w = this.last(f, e); if (w > 0.8) break; this.path(f, e, P); const near = min(hypot(P.x - a.x, P.z - a.z), hypot(P.x - b.x, P.z - b.z)), g = this.ground(P.x, P.z) + min(d * 0.05, 80) * (1 - w), top = near > 1.5 ? this.roof?.(P.x, P.z) : NaN, need = max(g, Number.isFinite(top) ? top + 1.2 : -1e9) - P.y; if (need > 0) f.lift = min(f.lift + need / (sin(PI * e) * (1 - w)), 2500); }
    return new Promise(ok => { f.ok = ok; this.flight = f; });
  }
  last(f, e) { return f.in ? clamp((e - 0.42) / 0.46, 0, 1) ** 2 * (3 - 2 * clamp((e - 0.42) / 0.46, 0, 1)) : 0; }      // share of the last stretch in the way
  // f.way: a course of its own (through a door)
  path(f, e, out) { if (f.way) return f.way(e, out); out.lerpVectors(f.a, f.b, e); out.y += f.lift * sin(PI * e); const w = this.last(f, e); if (w > 0) { const r = 1 - e; out.x += (f.b.x + f.in.x * r - out.x) * w; out.y += (f.b.y + f.in.y * r - out.y) * w; out.z += (f.b.z + f.in.z * r - out.z) * w; } return out; }
  fly(dt) {
    const f = this.flight; f.t += dt / f.T; const t = min(f.t, 1), e = ease(t), w = this.last(f, e), turn = f.in ? ease(min(t / 0.86, 1)) : e; this.path(f, e, this.p); this.yaw = f.y0 + f.dy * turn; this.pitch = f.p0 + (f.p1 - f.p0) * e - (f.lift > 0 ? min(f.lift / 3000, 0.25) * sin(PI * e) : 0) * (1 - w);
    if (w > 0) { const c = cos(f.p1), dx = f.in.x * (1 - e) + sin(f.y0 + f.dy) * c * f.look, dz = f.in.z * (1 - e) + cos(f.y0 + f.dy) * c * f.look, y = f.b.y + sin(f.p1) * f.look - this.p.y; this.pitch += (Math.atan2(y, max(hypot(dx, dz), 0.5)) - this.pitch) * w; }      // the eyes stay on the goal
    this.fov = f.f0 + (f.f1 - f.f0) * e; const g = f.way ? -1e9 : this.ground(this.p.x, this.p.z) + (d => max(f.c0 + (f.c1 - f.c0) * e, min(d * 0.25, 1.6)))(min(hypot(this.p.x - f.a.x, this.p.z - f.a.z), hypot(this.p.x - f.b.x, this.p.z - f.b.z))); if (t < 1 && this.p.y < g) this.p.y += (g - this.p.y) * (1 - w * smoothEnd(e)); if (t >= 1) { this.flight = null; this.rising = false; this.eye = f.eye; this.setMode(f.end, true); f.ok(); }
  }
  approach(h) { const d = this.p.distanceTo(h), to = h.clone().addScaledVector(this.tmp.copy(this.p).sub(h).normalize(), d * 0.35); to.y = max(to.y, this.ground(to.x, to.z) + 3); this.go({ p: to.toArray(), ...this.aim(to, h), fov: 45 }, 1.4); }
  walkTo(h) { this.stroll = h.clone(); }
  // Stand on the ground at a place, looking the same way as now
  stand(h) { const p = new THREE.Vector3(h.x, this.ground(h.x, h.z) + EYE, h.z); return this.go({ p: p.toArray(), yaw: this.yaw, pitch: clamp(this.pitch, -0.15, 0.1), fov: 55, mode: 'walk' }); }
  rise() { const p = this.p.clone(); p.x += sin(this.yaw) * 220; p.z += cos(this.yaw) * 220; p.y = max(this.ground(p.x, p.z), p.y) + 130; return this.go({ p: p.toArray(), yaw: this.yaw, pitch: -0.42, fov: 45, mode: 'fly' }); }
  setMode(m, quiet) { if (this.mode === m) return; this.mode = m; this.stroll = null; if (m !== 'walk') { this.eye = EYE; this.glass?.toggle(false); } this.onmode?.(m, quiet); }
  dispose() { this.abort.abort(); }
}
