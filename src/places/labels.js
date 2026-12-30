// Names in the view: peaks with their height, passes, alps, huts, streams. Plain text without boxes; hidden behind mountains, thinned by distance, importance and room on the screen.
import { CURVE_RADIUS } from '../core/frame.js';

const CSS = `
.vg-name { position: absolute; left: 0; top: 0; opacity: 0; visibility: hidden; transition: opacity 200ms, visibility 0s 200ms; color: #fff; font: 600 12px/1.15 "Avenir Next", Frutiger, "Segoe UI", system-ui, sans-serif; white-space: nowrap; text-align: center; pointer-events: none; text-shadow: 0 0 2px #10160fcc, 0 0 5px #10160fa6, 0 1px 9px #10160f80; }
.vg-name.on { opacity: 1; visibility: visible; transition: opacity 200ms; }
.vg-name span { display: block; }
.vg-name .h { font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums; opacity: .92; }
.vg-name i { display: block; width: 1px; margin: 3px auto 0; background: #fff; box-shadow: 0 0 2px #10160f; opacity: .85; }
/* The places of the menu are white and larger. All others are small, with a colour for each kind: summits, passes, alps, fields and woods, ridges and valleys, water, villages */
.vg-name.peak { color: #fff3dc; } .vg-name.pass { color: #ffdc7d; } .vg-name.alp, .vg-name.hut { color: #ffc9ad; } .vg-name.place, .vg-name.rock { color: #d6f2a6; } .vg-name.ridge { color: #ece0c8; } .vg-name.valley { color: #ece0c8; font-size: 14px; } .vg-name.stream, .vg-name.lake { color: #bfe6ff; font-style: italic; } .vg-name.village { color: #e6e9ea; }
.vg-name.main { color: #fff; font-size: 15px; font-weight: 600; font-style: normal; } .vg-name.main .h { font-size: 12px; } .vg-name.hunt { color: #ffb072; }
@media (max-width: 640px) { .vg-name { font-size: 11.5px; } .vg-name.valley { font-size: 13px; } .vg-name.main { font-size: 14px; } }
@media (prefers-reduced-motion: reduce) { .vg-name, .vg-name.on { transition: none; } }`;
// height of the text above the point (px, drawn as a line for things that stand at one spot), lift of the point above the ground (m), rank between kinds, distance below which the name goes away (m)
const KIND = { peak: [16, 3, 1.0, 60], pass: [14, 2, 0.75, 60], hut: [22, 6, 1.15, 45], alp: [22, 6, 1.2, 45], place: [0, 6, 0.5, 60], valley: [0, 40, 1.35, 350], ridge: [0, 8, 0.7, 150], stream: [0, 3, 0.7, 40], lake: [0, 2, 0.8, 40], village: [0, 12, 0.55, 400], rock: [10, 2, 0.5, 40], hunt: [22, 6, 1.25, 30] };
const POOL = { high: 60, medium: 48, low: 30 }, RAYS = 10, STEPS = 40;

export class Labels {
  constructor(ctx, { labels } = {}) {
    this.ctx = ctx; this.on = true; this.onMap = false; this.count = POOL[ctx.quality] || 28; this.tick = 0; this.next = 0;
    this.style = document.createElement('style'); this.style.textContent = CSS; document.head.append(this.style); this.box = labels || document.getElementById('labels'); if (!this.box) { this.box = document.createElement('div'); this.box.setAttribute('aria-hidden', 'true'); this.box.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none'; document.body.append(this.box); this.own = true; }
  }
  async load() {
    const r = await fetch(this.ctx.assets + 'places/names.json'); if (!r.ok) throw new Error('names.json ' + r.status); const N = (await r.json()).names;
    this.names = N.map(n => { const k = KIND[n.t] || KIND.place; return { n: n.n, t: n.t, x: n.x, z: n.z, ground: n.y, top: n.t === 'peak' && n.h ? Math.max(n.h, n.y) : n.y, h: n.h, reach: n.reach, k, main: !!n.m, wide: n.m ? 8.4 : 6.6, seen: 0, asked: -1e9, score: 0, sx: 0, sy: 0, d: 0, w: 0, hh: 0, slot: null, wanted: false, mark: 0 }; });
    this.free = []; for (let i = 0; i < 70; i++) this.free.push(this.#slot()); this.order = this.names.slice(); this.taken = new Float32Array(70 * 4);
  }
  #slot() { const e = document.createElement('div'), a = document.createElement('span'), b = document.createElement('span'), l = document.createElement('i'); e.className = 'vg-name'; b.className = 'h'; e.append(a, b, l); this.box.append(e); return { e, a, b, l, of: null, until: 0 }; }
  show(on) { this.on = on; if (!on && this.names) for (const n of this.names) if (n.slot) this.#drop(n); }
  setQuality(q) { this.count = POOL[q] || 28; }
  #give(n) {
    if (n.slot) return true; let s = null; for (const f of this.free) if (!f.of && f.until < this.tick) { s = f; break; } if (!s) return false;
    s.of = n; n.slot = s; s.a.textContent = n.n; s.b.textContent = n.h ? Math.round(n.h).toLocaleString('de-CH') : ''; s.b.hidden = !n.h; s.l.style.height = Math.max(n.k[0] - 4, 0) + 'px'; s.l.style.display = n.k[0] ? '' : 'none'; s.e.className = 'vg-name ' + n.t + (n.main ? ' main' : ''); n.w = s.e.offsetWidth; n.hh = s.e.offsetHeight; this.#place(n); void s.e.offsetWidth; s.e.classList.add('on'); return true;
  }
  #drop(n) { const s = n.slot; s.e.classList.remove('on'); s.until = this.tick + 20; s.of = null; n.slot = null; }
  #place(n) { n.slot.e.style.transform = `translate(${(n.sx - n.w / 2).toFixed(1)}px,${(n.sy - n.hh).toFixed(1)}px)`; }
  // Does the line of sight clear the terrain? The land sinks with the square of the distance (curve() in core/frame.js), so the line is compared in that bent space.
  #clear(n, c) {
    const T = this.ctx.tiles, dx = n.x - c.x, dz = n.z - c.z, D = Math.hypot(dx, dz), y1 = n.top + n.k[1] - D * D * 0.5 / CURVE_RADIUS, end = 1 - Math.min(Math.max(25, n.t === 'peak' ? D * 0.012 : 18) / D, 0.5);
    if (this.ctx.app?.modules.huts?.hides?.(c, n.x, y1, n.z)) return false;      // a hut in between, or the eye in a room
    // The steps below are wide near the eye: the slope or the rock one stands before needs its own, close ones
    for (let s = 4; s < 2500 && s < D * end; s *= 1.35) { const t = s / D, g = T.heightAt(c.x + dx * t, c.z + dz * t); if (g - s * s * 0.5 / CURVE_RADIUS > c.y + (y1 - c.y) * t + Math.min(0.3 + s * 0.005, 1.5)) return false; }
    for (let i = 1; i <= STEPS; i++) { const u = i / STEPS, t = end * (D > 3000 ? Math.pow(u, 1.6) : u), g = T.heightAt(c.x + dx * t, c.z + dz * t); if (Number.isFinite(g) && g - (D * t) * (D * t) * 0.5 / CURVE_RADIUS > c.y + (y1 - c.y) * t + 1.5) return false; }
    return true;
  }
  update(frame) {
    if (!this.names || !this.on) return; this.tick++; if (this.ctx.app?.modules.huts?.indoor > 0.5) { for (const s of this.free) if (s.of) this.#drop(s.of); return; } const cam = frame.camera, p = cam.position, m = this.m ??= cam.matrixWorldInverse.clone(), W = frame.view.w, H = frame.view.h; m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const e = m.elements;
    // Where every name lies on the screen
    for (const n of this.names) {
      const dx = n.x - p.x, dz = n.z - p.z, d2 = dx * dx + dz * dz, y = n.top + n.k[1] - d2 * 0.5 / CURVE_RADIUS, dy = y - p.y, d = n.d = Math.sqrt(d2 + dy * dy); n.score = 0; const far = n.reach * (n.slot ? 1.06 : 1); if (d > far || d < n.k[3]) continue;
      const w = e[3] * n.x + e[7] * y + e[11] * n.z + e[15]; if (w <= 1) continue; const sx = ((e[0] * n.x + e[4] * y + e[8] * n.z + e[12]) / w * 0.5 + 0.5) * W, sy = (0.5 - (e[1] * n.x + e[5] * y + e[9] * n.z + e[13]) / w * 0.5) * H; const hw = (n.slot ? n.w : n.n.length * n.wide + 8) / 2 + 6; if (sx < hw || sx > W - hw || sy < 46 || sy > H - 12) continue;
      if (this.onMap && Math.abs(n.x) < 2560 && Math.abs(n.z) < 3072) continue;                                                                                                             // the official map brings its own names
      n.sx = sx; n.sy = sy; n.score = (n.main ? 0.6 : 0) + n.k[2] * (0.35 + Math.min(Math.log2(n.reach / d) * 0.22, 1.0)) + (n.slot ? 0.12 : 0) + (d < 4000 ? 0.15 : 0);
    }
    if (this.tick % 9 === 1 || this.moved) { this.moved = false; this.#choose(p, W, H); }
    for (const s of this.free) if (s.of) { if (s.of.score <= 0) this.#drop(s.of); else this.#place(s.of); }
  }
  #choose(p, W, H) {
    this.order.sort((a, b) => b.score - a.score); let rays = this.first ? RAYS : 60, used = 0; this.first = true; const T = this.taken;
    // The round buttons of the page: no name under them. Their places are read again about once a second
    if (!this.walls || this.tick > this.read) { this.read = this.tick + 60; this.walls = 0; for (const b of this.knobs ??= document.querySelectorAll('#places, #tools button')) { if (b.hidden || this.walls > 7) continue; const r = b.getBoundingClientRect(); if (r.width) T.set([r.left, r.top, r.right, r.bottom], this.walls++ * 4); } } used = this.walls;
    for (const n of this.order) {
      n.wanted = false; if (n.score <= 0 || used - this.walls >= this.count) { if (n.slot) this.#drop(n); continue; }
      const w = (n.slot ? n.w : n.n.length * n.wide + 8) / 2 + 9, h = n.slot ? n.hh : (n.h ? 28 : 15) + n.k[0], x0 = n.sx - w, x1 = n.sx + w, y0 = n.sy - h - 5, y1 = n.sy + 5; let hit = false; for (let i = 0; i < used; i++) if (x0 < T[i * 4 + 2] && x1 > T[i * 4] && y0 < T[i * 4 + 3] && y1 > T[i * 4 + 1]) { hit = true; break; }
      if (hit) { if (n.slot) this.#drop(n); continue; }
      if (this.tick - n.asked > (n.slot ? 18 : 40) && (rays > 0 || n.slot)) { rays--; n.asked = this.tick; n.seen = this.#clear(n, p) ? 1 : 0; }
      if (!n.seen) { if (n.slot) this.#drop(n); continue; }
      if (this.#give(n)) { T.set([x0, y0, x1, y1], used * 4); used++; }
    }
  }
  dispose() { for (const s of this.free || []) s.e.remove(); this.style.remove(); if (this.own) this.box.remove(); }
}
