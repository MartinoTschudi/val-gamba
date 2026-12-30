// With the binocular up the mouse moves the view by itself, without a button held down. The picture catches the pointer (Pointer Lock), so that one can turn on and on; B or Esc puts the glass down and gives the pointer back.
// Where the browser does not give the pointer away (straight after Esc, in some frames of other pages) the bare way of the mouse over the picture does the same, and at the edge of the window the view turns on slowly.
// A finger moves the view as ever: a glass that was raised with a tap never asks for the pointer. After a tap, and under a pencil, browsers send a made-up movement of the mouse, which does not count (`finger`).
const { exp, abs, min, max, hypot } = Math, SPEED = 1.5, SOFT = 0.016, EDGE = 0.06, AGAIN = 1400;      // pixels of the picture per pixel of the mouse; s; share of the window; ms after which a refused pointer is asked for once more (browsers wait a little over a second after Esc)
export class Mouse {
  constructor(nav, el) {
    Object.assign(this, { nav, el, on: false, x: 0, y: 0, at: null, free: false, finger: false, hand: 'mouse' }); const o = (t, n, f, c) => t.addEventListener(n, f, { signal: nav.abort.signal, capture: c });
    const who = e => { this.finger = e.pointerType !== 'mouse'; if (this.finger) this.at = null; }; o(window, 'pointerdown', e => { this.hand = e.pointerType; who(e); }, true); o(window, 'pointermove', who, true); o(window, 'keydown', () => { this.hand = 'key'; }, true);
    o(window, 'mousemove', e => this.move(e)); o(document, 'mouseleave', () => { this.at = null; }); o(window, 'blur', () => { this.at = null; this.x = this.y = 0; }); o(document, 'pointerlockchange', () => this.changed()); o(document, 'pointerlockerror', () => this.refused());
  }
  get locked() { return document.pointerLockElement === this.el; }
  get busy() { return this.on && (this.x !== 0 || this.y !== 0 || !!this.drift()); }
  // up: the glass goes to the eye or down
  set(up) { this.x = this.y = 0; this.at = null; this.free = false; this.tries = 0; clearTimeout(this.later); this.on = up && (this.hand === 'mouse' || this.hand === 'key'); if (this.on) this.ask(); else if (this.locked) document.exitPointerLock(); }
  ask() { if (this.locked || !this.el.requestPointerLock) return; this.tries++; try { this.el.requestPointerLock()?.catch?.(() => this.refused()); } catch { this.refused(); } }
  refused() { if (!this.on || this.locked || this.tries !== 1) return; this.tries = 2; this.later = setTimeout(() => { if (this.on) this.ask(); }, AGAIN); }
  // The pointer is back though the glass is up: that was Esc. When another program came to the front the glass stays, and a click takes the pointer again
  changed() { if (this.locked) { if (!this.on) document.exitPointerLock(); this.had = this.on; return; } const had = this.had; this.had = false; if (had && this.on && document.hasFocus()) this.nav.glass?.toggle(false); }
  // A press of the mouse with the glass up moves nothing; it only takes the pointer where that has not worked yet
  press(e) { if (!this.on || e.pointerType !== 'mouse') return false; if (!this.locked) { this.tries = 2; this.ask(); } return true; }
  move(e) {
    if (!this.on || this.finger) return; const w = innerWidth, h = innerHeight, m = max(w, h) / 2; if (!this.locked && e.target !== this.el) { this.at = null; return; }      // over a button the view stands still
    this.x += min(max(e.movementX, -m), m); this.y += min(max(e.movementY, -m), m); this.at = this.locked ? null : { x: e.clientX / w, y: e.clientY / h }; if (this.at && !this.drift(true)) this.free = true;      // whoever pressed the button at the edge first has to leave the edge
  }
  // How fast the view turns on at the edge of the window, -1..1 each way
  drift(any) { const a = this.at; if (!a || !any && !this.free) return null; const f = v => v < EDGE ? v / EDGE - 1 : v > 1 - EDGE ? (v - 1) / EDGE + 1 : 0, x = f(a.x), y = f(a.y); return x || y ? { x, y } : null; }
  step(dt) {
    if (!this.on) return; const d = this.drift(), h = this.el.clientHeight; if (d) this.nav.look(-d.x * h * 0.7 * dt, -d.y * h * 0.7 * dt, 1); if (!this.x && !this.y) return;
    const k = hypot(this.x, this.y) < 0.3 ? 1 : 1 - exp(-dt / SOFT), x = this.x * k, y = this.y * k; this.x -= x; this.y -= y; if (abs(this.x) + abs(this.y) < 1e-3) this.x = this.y = 0; this.nav.look(-x, -y, SPEED);
  }
}
