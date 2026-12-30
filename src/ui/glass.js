// The binocular of the hunting game (val-gamba-hunt, Optics/Twin.swift), on foot only: one round picture as both eyes see it, 8 to 40 times, true field 9.1 degrees at 8 times. The metres of the middle are lit in red, as in a binocular with a laser; while the power changes, the power.
// The round picture is a black sheet with a hole over the view; the magnification is the lens of the camera. In an upright window the hole takes the width, and the lens is chosen so that the field stays true.
const { min, max, tan, atan, exp, log, PI } = Math, FIELD = tan(4.55 * PI / 180), RIM = 0.61, FAR = 0.42, UP = 0.2, TURN = 0.4, LOW = 8, HIGH = 40, TOLD = 0.9;      // half field at 8 times; radius of the round picture, full and when it opens, in picture heights; seconds up or down; share of that time until the glass is at the eye; lowest and highest power; seconds the power stays lit after it has changed
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches, smooth = t => t * t * (3 - 2 * t);
// Strokes of the figures: top, upper right, lower right, bottom, lower left, upper left, middle
const FIGURES = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f], STROKES = [[-1, -1, 1, -1], [1, -1, 1, 0], [1, 0, 1, 1], [-1, 1, 1, 1], [-1, 0, -1, 1], [-1, -1, -1, 0], [-1, 0, 1, 0]];
export class Glass {
  // metres(camera): how far what stands in the middle is, or null; onchange(up)
  constructor(sheet, { metres, onchange } = {}) { Object.assign(this, { sheet, metres, onchange, up: false, raised: 0, power: LOW, wanted: LOW, shown: null, age: 0, told: 0 }); this.lit = sheet.appendChild(document.createElement('canvas')); }
  get busy() { return this.up ? this.raised < 1 || Math.abs(this.power - this.wanted) > 0.01 : this.raised > 0; }
  get seeing() { return this.raised > TURN; }
  toggle(up = !this.up) { if (up === this.up) return; this.up = up; if (up) { this.power = this.wanted = LOW; this.age = 1; this.told = 0; } if (calm()) this.raised = up ? 1 : 0; this.onchange?.(up); }
  // k: how many times closer. Any power between the lowest and the highest, as the wheel or two fingers want it
  zoom(k) { const w = min(max(this.wanted * k, LOW), HIGH); if (w !== this.wanted) this.told = TOLD; this.wanted = w; }
  // Lens of the camera (degrees, upright) for a window of w x h, from the lens of the bare eye
  lens(bare, w, h) { if (!this.seeing) return bare; return 2 * atan(FIELD * 8 / this.power * h / 2 / this.#radius(w, h)) * 180 / PI; }
  #radius(w, h) { return min(RIM * h, 0.485 * w); }
  update(dt, camera, w, h) {
    this.raised = this.up ? min(this.raised + dt / UP, 1) : max(this.raised - dt / UP, 0); this.power *= exp(log(this.wanted / this.power) * (1 - exp(-dt / 0.04))); if (Math.abs(this.power - this.wanted) < 0.01) this.power = this.wanted;
    const on = this.raised > 0, s = this.sheet; if (s.hidden === on) s.hidden = !on; if (!on) { this.shown = null; this.drawn = undefined; return; }
    // The dark rim closes in on the bare view, then the round picture opens
    const full = this.#radius(w, h), t = this.raised, r = t < TURN ? full * FAR / RIM + (Math.hypot(w, h) / 2 - full * FAR / RIM) * (1 - smooth(t / TURN)) : full * (FAR + (RIM - FAR) * smooth((t - TURN) / (1 - TURN))) / RIM; if (r !== this.r) { this.r = r; s.style.setProperty('--hole', r.toFixed(1) + 'px'); }
    this.age += dt; if (t === 1 && this.age > 0.35) { this.age = 0; const m = this.metres?.(camera); this.shown = m > 0 && m < 9999 ? Math.round(m) : null; } if (t < 1) this.shown = null; this.told = max(this.told - dt, 0); if (t === 1 && this.told > 0) this.shown = Math.round(this.power) + 'x'; else if (typeof this.shown === 'string') { this.shown = null; this.age = 1; } const key = this.shown + ' ' + h; if (key !== this.drawn) { this.drawn = key; this.#figures(h); }
  }
  #figures(h) {
    const c = this.lit, n = this.shown; c.hidden = n === null; if (n === null) return; const k = min(devicePixelRatio || 1, 3), a = max(0.031 * h, 17), times = typeof n === 'string', text = times ? n.slice(0, -1) : String(n), W = (text.length * 0.74 + 1.5) * a, H = 1.9 * a, g = c.getContext('2d'); c.width = Math.round(W * k); c.height = Math.round(H * k); c.style.width = W + 'px'; c.style.height = H + 'px'; c.style.marginTop = 0.215 * h - H / 2 + 'px';
    g.scale(k, k); g.lineCap = 'round'; g.strokeStyle = '#ff2a1c'; g.shadowColor = '#5a0000'; g.shadowBlur = 3 * k; const line = (x0, y0, x1, y1, w) => { g.lineWidth = w * a; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }, left = W / 2 - (text.length * 0.74 + 0.62) / 2 * a, y = H / 2;
    [...text].forEach((d, i) => { const x = left + (i + (d === '1' ? 0.2 : 0.5)) * 0.74 * a, m = FIGURES[+d]; STROKES.forEach(([p, q, u, v], b) => { if (m >> b & 1) { const e = p === u ? [0, 0.05] : [0.05, 0]; line(x + (p * 0.22 + (p === u ? 0 : e[0])) * a, y + (q * 0.445 + e[1]) * a, x + (u * 0.22 - (p === u ? 0 : e[0])) * a, y + (v * 0.445 - e[1]) * a, 0.11); } }); });
    const x = left + (text.length * 0.74 + 0.38) * a, z = y + 0.445 * a; g.lineWidth = 0.075 * a; g.beginPath(); if (times) { g.moveTo(x - 0.17 * a, z - 0.36 * a); g.lineTo(x + 0.17 * a, z); g.moveTo(x + 0.17 * a, z - 0.36 * a); g.lineTo(x - 0.17 * a, z); g.stroke(); return; } for (const d of [-0.2, 0, 0.2]) { g.moveTo(x + d * a, z); g.lineTo(x + d * a, z - 0.34 * a); } g.moveTo(x - 0.2 * a, z - 0.36 * a); g.lineTo(x + 0.2 * a, z - 0.36 * a); g.stroke();
  }
}
