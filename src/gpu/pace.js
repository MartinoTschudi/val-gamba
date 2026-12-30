// Holds a steady rate on any machine and any screen: 60 pictures a second, evenly spaced, by drawing fewer pixels where the graphics chip is slow.
// Where even that is not enough it holds an even 30, which looks calmer than an uneven 40.
const SIXTY = 1000 / 60, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Time between two refreshes of this screen, measured while nothing is being drawn. Never more than a 60 Hz screen has: on a busy machine the browser runs at half speed while the page loads,
// and the model would stay at 30 for good. A screen or browser that really is slower shows itself later (drawn).
export function screenInterval(n = 24, limit = 900) {
  return new Promise(ok => { const g = []; let last, from = performance.now(); const end = () => { g.sort((a, b) => a - b); ok(g.length > 5 ? clamp(g[Math.floor(g.length * 0.3)], 3.5, 17) : SIXTY); }, tick = t => { if (last !== undefined && t > last) g.push(t - last); last = t; if (g.length >= n || performance.now() - from > limit) end(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); setTimeout(() => { if (g.length < 6) end(); }, limit + 300); });
}
export class Pace {
  // least: smallest share of the pixels per side; floor: a smaller one that is allowed only once 30 pictures a second are the aim, for those who chose the picture before the speed
  constructor({ least = 0.5, floor, screen = SIXTY, calm = true } = {}) { this.least = this.first = least; this.floor = floor; this.scale = 1; this.screen = screen; this.slow = false; this.fps = 60; this.wait = 5000; this.log = []; this.fails = 0; this.quick = 0; this.calm = calm; this.held = undefined; this.heldAt = performance.now(); this.tired = 0; this.reset(); }
  // Forget what was measured: after a pause, a hidden tab, a new sea.
  reset(hold = 700) { this.last = this.drawnAt = undefined; this.times = []; this.work = 0; this.holdFor = hold; this.until = undefined; if (this.trial?.up) this.trial = undefined; this.good = undefined; this.strike = false; }
  // A flight begins. With all pixels over the first woods and huts it jerked for five seconds before the resolution came down. So it starts with what last held where much was to be drawn, at first with a guess,
  // and takes its pixels back in steps once everything is there (before). An even 30 with all pixels, as after a slow start of the page, is worth another try at 60 with fewer
  wing(guess = 1, now = performance.now()) {
    if (!this.calm) return false; if (this.slow) { if (this.scale < 0.9 || now < this.tired) return false; this.slow = false; this.tired = now + 240000; }
    const s = Math.max(this.least, Math.min(this.scale, this.held ?? guess)); if (s >= this.scale - 0.01 && !this.trial?.up) return false; this.before = Math.max(this.before ?? 0, this.trial?.up ? this.trial.from : this.scale); this.trial = this.good = undefined; this.strike = false; return this.#set(s, now, 300);
  }
  // A rest (gpu/rest.js) has shown that this place runs at 60 with all pixels
  full() { this.scale = 1; this.before = this.trial = this.good = undefined; this.strike = false; }
  // Nobody sees this picture, because a still one lies over it: it keeps the beat and says nothing about the pace
  hidden(now) { this.drawnAt = now; this.times.length = this.work = 0; }
  // The rest does not count as time measured, but as time waited: with short stops and turns there would never be the five quiet seconds a try with more pixels needs, and the picture in motion would stay coarse for good.
  // A try that is under way goes on with the next movement
  pause(now) { this.paused = now; }
  resume(now, hold) { const t = this.trial, good = this.good; if (t?.up) t.at += now - (this.paused ?? now); this.trial = undefined; this.reset(hold); this.trial = t; this.good = good; this.paused = undefined; }
  get every() { return Math.max(1, Math.floor((this.slow ? 2 * SIXTY : SIXTY) / this.screen + 0.12)); }                      // how many screen refreshes one picture stays
  // Called at every screen refresh. True when a picture is due: a 120 Hz screen gets one at every second refresh, always evenly.
  due(now) {
    if (this.last !== undefined) { const g = now - this.last; if (g > 2 && g < this.screen * 0.9) { if (++this.quick > 20) { this.screen = Math.max(3.5, g); this.quick = 0; } } else if (g < 60) this.quick = Math.max(0, this.quick - 1); }   // moved to a faster screen
    this.last = now; return this.drawnAt === undefined || now - this.drawnAt > (this.every - 0.4) * this.screen;
  }
  // Called after each picture with the time the page was busy with it. Returns true when `scale` changed. That time alone says nothing about the
  // processor: an overloaded graphics chip makes the page wait inside its drawing calls. So the first answer is always fewer pixels, then a look whether it helped.
  // busy: the page is still loading what this place needs. Pixels taken away meanwhile come back in one step as soon as it is done.
  drawn(now, cpu, busy = false) {
    this.busy = busy;
    this.until ??= now + this.holdFor; const d = this.drawnAt === undefined ? 0 : now - this.drawnAt; this.drawnAt = now; if (!d || d > 250 || now < this.until) return false;
    this.times.push(d); this.work += cpu; const n = this.times.length, goal = this.every * this.screen; let sum = 0; for (const t of this.times) sum += t; const quick = this.trial?.up && !this.trial.back; if (sum < (quick ? 350 : 700) || n < 10) return false;
    const s = [...this.times].sort((a, b) => a - b), m = Math.max(1, Math.floor(n * 0.94)); let mean = 0; for (let i = 0; i < m; i++) mean += s[i]; mean /= m; const work = this.work / n; this.times.length = 0; this.work = 0; this.fps = 1000 / (sum / n);     // the worst few are hiccups, not the pace
    const late = mean / goal, even = s[m - 1] - s[0] < 0.2 * mean; this.log.push([Math.round(now), +mean.toFixed(1), +work.toFixed(1), +this.scale.toFixed(2), this.slow ? 30 : 60]); if (this.log.length > 60) this.log.shift();
    if (late < (quick ? 1.03 : 1.07)) return this.#fine(now);
    this.good = undefined; const t = this.trial; if (t?.back) { if (late < 1.25 && !this.strike) { this.strike = true; return false; } this.strike = false; this.trial = undefined; return this.#set(t.from, now); }
    if (t?.up) { this.short = true; this.trial = undefined; if (t.soon) this.before = undefined; else { this.wait = Math.min(this.wait * 4, 60000); this.fails++; } return this.#set(t.from, now); }   // the larger picture was too much: back, and wait longer before the next try
    if (late < 1.25 && !this.strike) { this.strike = true; return false; } this.strike = false;
    if (busy && !t && (this.peak = (this.peak ?? 0) + 1) < (late > 1.7 ? 2 : 4)) return false; this.peak = 0;      // a place that loads costs a few slow pictures: wait whether it lasts
    if (t && mean > t.mean * 0.93 && !t.deep && this.scale > this.least + 0.01) { t.deep = true; return this.#set(this.least, now); }      // a browser that waits for the screen goes from 33 ms to 17 in one step or not at all: look at the smallest picture before giving up
    if (t && mean > t.mean * 0.93) {                                                                                                  // fewer pixels did not help
      this.trial = undefined; if (even && work < 0.5 * goal && t.even) { this.screen = mean / this.every; this.lowAt = now; this.lowWait = Math.min((this.lowWait ?? 10000) * 2, 160000); return this.#set(t.from, now); }                          // the browser itself now runs at a lower, even rate, for example to save power
      if (!this.slow && mean > 1.3 * SIXTY) this.#halve(); return this.#set(t.from, now, this.slow ? 450 : 8000);
    }
    this.short = true; if (this.scale <= this.least + 0.01) { if (!this.slow && mean > 1.2 * SIXTY) { this.#halve(); return this.#set(this.scale, now); } return false; }
    const f = clamp((0.84 * goal - 0.25 * mean) / (0.75 * mean), 0.35, 0.86); this.trial = { from: this.scale, mean, even }; this.before = busy ? Math.max(this.before ?? 0, this.scale) : undefined; return this.#set(Math.max(this.least, this.scale * Math.sqrt(f)), now);
  }
  #halve() { this.slow = true; if (this.floor && this.least === this.first) this.least = this.floor; this.wait = 6000; this.trial = undefined; }
  #fine(now) {
    if (this.screen > 20 && this.lowAt && now - this.lowAt > this.lowWait) { this.screen = SIXTY; this.lowAt = this.trial = undefined; this.until = now + 300; return false; }      // perhaps only something else kept the machine busy: ask again now and then
    this.strike = false; this.peak = 0; const t = this.trial; const soon = this.calm && !this.busy && this.before > this.scale + 0.01;
    if (this.calm && !this.busy && !soon && !t?.up) { if (!this.slow && (this.before || this.scale < (this.held ?? 1) || now - this.heldAt > 120000)) { this.held = this.scale; this.heldAt = now; } this.before = undefined; }
    if (!this.calm && this.before && !this.busy && !t?.up) { const s = this.before; this.before = undefined; if (s > this.scale) { this.trial = { from: this.scale, up: true, back: true, at: now }; return this.#set(s, now, 1200); } }
    if (t?.up) { if (now - t.at < (t.soon ? 1000 : 2500)) return false; this.trial = undefined; } else if (t) this.trial = undefined;
    this.good ??= now; if (now - this.good < (soon ? 1000 : this.wait)) return false; this.good = undefined;
    if (this.scale < 0.995) { this.trial = { from: this.scale, up: true, at: now, soon }; return this.#set(Math.min(1, soon ? this.before : 1, this.scale * 1.12), now); }
    this.short = false; if (this.slow) { this.slow = false; if (this.least === this.floor) this.least = this.first; this.fails++; this.wait = Math.min(15000 * 2 ** this.fails, 120000); this.until = now + 600; } return false;      // whatever slowed the machine may be over: try again, less and less often
  }
  #set(scale, now, hold = 450) { this.until = now + hold; this.times.length = 0; this.work = 0; const old = this.scale; this.scale = scale > 0.97 ? 1 : scale; return this.scale !== old; }
}
