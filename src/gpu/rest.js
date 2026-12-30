// Near the huts the automatic resolution draws with half of the pixels to hold 60 pictures a second. Where nothing moves but grass, water and clouds, 30 are enough:
// every pixel is drawn then, and at the first movement it is back at once at what the pace held before. Which detail trees, bushes and ground show stays as it was in motion (app.steady):
// shapes that change while one looks at them would disturb more than they give, and new pictures for the ground would count as loading.
// Whatever the pace is just trying does not matter here: on a computer busy with other things it never comes to an end, and the picture stayed soft for good. Only the rest itself shows whether the chip holds 30 with all pixels.
// A pace that has come down to an even 30, or wants to come down while nobody moves, rests as well: its next try would make a sharp picture soft before one's eyes.
const AFTER = 600, LOADED = 300, PATIENCE = 1400, BLEND = 350, EVEN = 2000 / 60;      // ms: from the last movement, from the last thing that loaded, from the last movement at the latest (the fine pictures of a hut take ten seconds), from the one picture to the other, between two pictures
export class Rest {
  constructor(app, nav, pace) {
    const c = app.camera; Object.assign(this, { app, nav, pace, on: false, hand: false, moved: 0, loading: 0, drawn: 0, at: c.position.clone(), turn: c.quaternion.clone(), fov: c.fov, date: app.date, gaps: [], late: 0, wait: 30000, not: 0, scale: 1 });
    addEventListener('pointerdown', e => { this.hand = e.target?.type === 'range'; }, true); for (const n of ['pointerup', 'pointercancel', 'blur']) addEventListener(n, () => { this.hand = false; }, true);      // an open hand on a slider: the light is about to change
  }
  // At every refresh of the screen while at rest: is a picture due? Whoever moves gets one at once
  due(now) { return this.nav.busy || this.app.date !== this.date || (this.quick && this.app.idle ? this.pace.due(now) : now - this.drawn > EVEN - 0.4 * this.pace.screen); }
  // Before every picture, after the camera has its place
  step(now, held) {
    const { app, pace } = this, c = app.camera, gap = now - this.drawn; this.drawn = now;
    // measured from where it last counted as moved, so that the slow end of a movement neither delays the rest nor breaks it
    if (this.nav.busy || this.hand || held || app.date !== this.date || this.at.distanceToSquared(c.position) > 1e-6 || Math.abs(this.turn.dot(c.quaternion)) < 1 - 1e-9 * Math.min(c.fov / 45, 1) ** 2 /* the glass makes a small turn large */ || Math.abs(this.fov - c.fov) > 1e-3) { this.at.copy(c.position); this.turn.copy(c.quaternion); this.fov = c.fov; this.date = app.date; this.moved = now; if (this.on) this.#set(false, now); }
    else if (this.on) this.#even(gap, now); else { if (!app.idle) this.loading = now; if ((pace.scale < 0.97 || pace.slow) && now - this.moved > AFTER && (now - this.loading > LOADED || now - this.moved > PATIENCE) && now > this.not) this.#set(true, now); }
    const f = this.on ? Math.max(0, 1 - (now - this.since) / BLEND) : 0; app.fade = f * f * (3 - 2 * f); if (!this.on) this.scale = app.scale;
  }
  stop() { if (this.on) this.#set(false, 0); }
  // before: time between two pictures with the pixels the pace gave. quick: the pace had taken pixels away on a guess only, so perhaps the chip holds 60 with all of them
  #set(on, now) {
    const { app, pace } = this; this.on = app.rest = on; this.since = now; this.gaps.length = this.late = 0; this.proven = false;
    if (on) { this.before = 1000 / pace.fps; this.quick = !pace.slow && !pace.short; pace.pause(now); } else if (now) pace.resume(now, 250); else pace.reset(250);
    app.scale = on ? this.scale : pace.scale;      // the pace may have come down since the last picture: the detail in view stays with that one
  }
  // A chip that cannot hold 30 with all pixels goes back to its pace and does not try again for a while. Where fewer pixels were as slow, other programs are the cause and coming back would help nobody;
  // where it has held 30 already, a few slow seconds are no reason. While something loads only a real standstill counts
  #even(gap, now) {
    const g = this.gaps, { pace } = this, loads = !this.app.idle; if (this.loads && !loads && this.quick) g.length = 0; this.loads = loads; if (now - this.since > 200) g.push(gap); if (g.length < 24) return; g.sort((a, b) => a - b); let mean = 0; for (let i = 0; i < 22; i++) mean += g[i] / 22; g.length = 0;
    if (this.quick && !loads) { this.quick = false; if (mean < 1.05 * pace.every * pace.screen) { pace.full(); this.#set(false, now); } return; }
    if (mean < EVEN * 1.12) { this.late = 0; if (!loads) { this.proven = true; this.wait = 30000; } }
    else if (mean > (loads ? 2 * EVEN : 1.25 * this.before) && ++this.late > (this.proven ? 4 : 1)) { this.#set(false, 0); this.moved = now; this.not = now + (loads ? 5000 : this.wait); if (!loads) this.wait = Math.min(this.wait * 2, 240000); }
  }
}
