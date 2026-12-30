// Which nodes are drawn, and how far each one is morphed towards its parent.
//
// Every corner of the quadtree carries a level λ. A node of level L draws itself fully refined where λ = L and exactly as its
// parent where λ = L − 1, linearly in between. Two nodes that share an edge share its two corners, so they always agree on the
// edge: no cracks, no skirts. A node is split only while its corners stand at λ = L (its children then start as an exact copy
// of it) and merged only when all corners of its children are back at L, so nothing ever jumps.
// Neighbours, diagonal ones too, never differ by more than one level.
import { HALF, LEAF_LEVEL, ROOT_LEVEL } from '../core/frame.js';

class Corner { constructor(x, z) { this.x = x; this.z = z; this.level = ROOT_LEVEL; this.want = 0; this.lo = 0; this.hi = 0; this.stamp = -1; } }

export class Lod {
  constructor(tiles) {
    this.tiles = tiles; this.corners = new Map(); this.stamp = 0; this.drawn = []; this.wish = []; this.all = []; this.visible = null; this.unseen = 1.8; this.beside = null; this.extra = 0; this.goal = null; this.trip = 0;      // trip: number of the view; a node whose shape (refused) or picture (dull) found no room carries the number, and is not asked for again until the view changes
    const at = (x, z) => { const k = Math.round((x + HALF) / 128) * 4096 + Math.round((z + HALF) / 128); let c = this.corners.get(k); if (!c) this.corners.set(k, c = new Corner(x, z)); return c; };
    for (const n of tiles.nodes.values()) {
      const s = n.size, h = s / 2, t = n.t = { n, layer: -1, ready: false, loading: false, pic: -1, drawing: false, shown: -1, born: 0, failed: 0, retry: 0, split: false, used: -1, seen: true, force: -1, resident: 0, box: null, want: 0, priority: 0, cells: 4 ** (LEAF_LEVEL - n.l), minY: n.e.min, maxY: n.e.max, near: null, kids: null, up: null, blocked: false,
        corner: [at(n.x, n.z), at(n.x + s, n.z), at(n.x, n.z + s), at(n.x + s, n.z + s)], mid: null, data: null };
      if (n.l < LEAF_LEVEL) t.mid = [at(n.x + h, n.z), at(n.x, n.z + h), at(n.x + s, n.z + h), at(n.x + h, n.z + s), at(n.x + h, n.z + h)];   // N, W, E, S, centre
      this.all.push(t);
    }
    for (const n of tiles.nodes.values()) {
      const t = n.t, last = 2 ** (n.l - ROOT_LEVEL); t.up = n.parent?.t || null; t.kids = n.children ? n.children.map(c => c.t) : null; t.near = [];
      if (t.kids) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const x = n.ix + i, z = n.iz + j; if (!i && !j || x < 0 || z < 0 || x >= last || z >= last) continue; const m = tiles.nodes.get(n.l + '/' + x + '/' + z); if (m) t.near.push(m.t); else if (!i || !j) t.blocked = true; }      // a missing diagonal neighbour (far outside the valley only) is accepted: at most a hairline there
    }
    // A node beside one that can never be divided cannot be divided further either; coarse levels first
    for (const t of [...this.all].sort((a, b) => a.n.l - b.n.l)) if (t.kids && t.near.some(m => m.up && (m.up.blocked || !m.up.kids))) t.blocked = true;
    this.root = tiles.root.t;
  }
  // Level a place at distance d should have; `reach` = distance / node size up to which a level is shown in full
  desired(t, eye, ahead) {
    const n = t.n, dy = Math.max(t.minY - eye.y, eye.y - t.maxY, 0); let dx = Math.max(n.x - eye.x, eye.x - n.x - n.size, 0), dz = Math.max(n.z - eye.z, eye.z - n.z - n.size, 0), d = dx * dx + dy * dy + dz * dz;
    if (ahead) { const ay = Math.max(t.minY - ahead.y, ahead.y - t.maxY, 0); dx = Math.max(n.x - ahead.x, ahead.x - n.x - n.size, 0); dz = Math.max(n.z - ahead.z, ahead.z - n.z - n.size, 0); d = Math.min(d, dx * dx + ay * ay + dz * dz); }
    return LEAF_LEVEL - 0.5 * Math.log2(Math.max(d, 1) / this.reach2);
  }
  // The same for the end of a flight that is still on its way. goal: {x, y, z, r2}, r2 = square of the distance (m) up to which the finest level is shown in full
  toGoal(t, g = this.goal) { const n = t.n, dx = Math.max(n.x - g.x, g.x - n.x - n.size, 0), dy = Math.max(t.minY - g.y, g.y - t.maxY, 0), dz = Math.max(n.z - g.z, g.z - n.z - n.size, 0); return LEAF_LEVEL - 0.5 * Math.log2(Math.max(dx * dx + dy * dy + dz * dz, 1) / g.r2); }
  // What nobody sees (outside the view or behind a ridge) stays coarser, which leaves the memory to the visible part. Not next to the camera:
  // a coarse node there would pull the corners it shares with visible ground down to its level, and things standing on it would float
  // The binocular brings only what it points at closer (extra: by how many levels). Everything else stays as the bare eye sees it, otherwise the fine ground behind one's back takes the memory from the slope one looks at.
  // A node just beside the picture goes along (beside): it would pull the corners it shares with visible ground down to its level
  wanted(t) { let w = this.desired(t, this.eye, null); t.seen = this.visible ? this.visible(t) : true; if (this.extra && !t.seen && !this.beside?.(t)) w -= this.extra; const v = t.seen || w > LEAF_LEVEL - 0.7 ? w : w - this.unseen; return this.goal ? Math.max(v, this.toGoal(t)) : v; }
  // eye: camera; ahead: where it will be soon (only for loading); reach: see above; dt: s
  update(eye, ahead, reach, dt) {
    this.reach2 = (reach * 128) ** 2; this.eye = eye; this.ahead = ahead; const s = ++this.stamp; this.drawn.length = 0; this.wish.length = 0; this.settled = true;
    this.decide(this.root); this.collect(this.root);
    // Corners: the finest and coarsest node that touches them, and the finest level one of these nodes asks for
    for (const t of this.drawn) for (let i = 0; i < 4; i++) { const c = t.corner[i], l = t.n.l; if (c.stamp !== s) { c.stamp = s; c.lo = c.hi = l; c.want = t.want; } else { if (l < c.lo) c.lo = l; if (l > c.hi) c.hi = l; if (t.want > c.want) c.want = t.want; } }
    for (const t of this.drawn) if (t.mid) for (let i = 0; i < 4; i++) { const c = t.mid[i]; if (c.stamp === s && t.n.l < c.lo) c.lo = t.n.l; }
    const step = dt * 2.2;                                // levels per second: a node fades in within half a second
    const G = this.goal;        // around the goal of a flight, still far away, it need not fade: the change is smaller than a pixel
    for (const t of this.drawn) for (let i = 0; i < 4; i++) {
      const c = t.corner[i]; if (c.stamp !== s) continue; c.stamp = -s;       // each corner once
      const lo = c.hi - 1, hi = Math.max(c.lo, lo), w = Math.min(Math.max(c.want, lo), hi); let v = Math.min(Math.max(c.level, lo), hi); const d = w - v;
      if (Math.abs(d) > 0.02) this.settled = false; const quick = G && (c.x - G.x) ** 2 + (c.z - G.z) ** 2 < 9 * G.r2 * t.cells && (c.x - eye.x) ** 2 + (c.z - eye.z) ** 2 > 1.5 * G.r2 * t.cells ? step * 10 : step; v = Math.abs(d) <= quick ? w : v + Math.sign(d) * quick; c.level = v;
    }
    return this.drawn;
  }
  decide(t) {
    const s = this.stamp, l = t.n.l; t.used = s; const w = t.want = this.wanted(t); if (!t.kids) return;
    const forced = t.force >= s - 2, wants = w > l || forced; if (forced) t.want = Math.max(w, l + 0.05);
    if (t.split) {
      for (let i = 0; i < 4; i++) this.decide(t.kids[i]);
      if (w < l - 0.04 && t.force < s - 2 && this.canMerge(t)) t.split = false; return;
    }
    const soon = wants || (this.ahead && t.seen && this.desired(t, this.eye, this.ahead) > l - 0.12); if (!soon || t.blocked) return;
    let ready = true, full = false; for (let i = 0; i < 4; i++) { const k = t.kids[i]; k.used = s; if (!k.ready) { ready = false; if (k.refused === this.trip) { full = true; continue; } if (!k.loading && k.retry <= s) { k.priority = Math.min(w - l, 3) - l * 0.15; this.wish.push(k); } } }
    if (!wants) return; if (full) { t.refused = this.trip; return; } if (!ready) { this.settled = false; return; }
    let ok = true; for (const m of t.near) if (m.up && !m.up.split) { m.up.force = s; ok = false; full ||= m.up.refused === this.trip; }      // the coarser neighbour must split first
    for (let i = 0; i < 4 && ok; i++) if (t.corner[i].level < l - 1e-4 && t.corner[i].lo >= l) ok = false;
    if (full) { t.refused = this.trip; return; } if (!ok) { this.settled = false; return; }
    t.split = true; for (const c of t.mid) c.level = l; for (const c of t.corner) if (c.level < l) c.level = l; for (let i = 0; i < 4; i++) { t.kids[i].want = this.wanted(t.kids[i]); t.kids[i].split = false; }
  }
  canMerge(t) {
    const l = t.n.l; for (let i = 0; i < 4; i++) { if (t.kids[i].split || t.kids[i].force >= this.stamp - 2) return false; if (t.corner[i].level > l + 1e-4 || t.corner[i].hi > l + 1) return false; }
    for (const c of t.mid) if (c.level > l + 1e-4 || c.hi > l + 1) return false; return true;
  }
  collect(t) { if (t.split) for (let i = 0; i < 4; i++) this.collect(t.kids[i]); else this.drawn.push(t); }
}
