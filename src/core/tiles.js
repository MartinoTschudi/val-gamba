// The quadtree on disk: manifest, packs, decoding, a memory budget, and the height of the ground anywhere.
import * as THREE from 'three';
import { HALF, ROOT_LEVEL, LEAF_LEVEL, nodeSize } from './frame.js';
import { SMALL } from './small.js'; import './lasting.js';
export const key = (l, ix, iz) => l + '/' + ix + '/' + iz;
const PARTS = ['h', 'c', 'm', 'n', 'a'];

export class Tiles {
  constructor(base = './assets/tiles/') { this.base = base; this.nodes = new Map(); this.files = new Map(); this.queue = []; this.busy = 0; this.maxBusy = 6; this.fileBudget = SMALL ? 45e6 : 160e6; this.fileBytes = 0; this.clock = 0; this.bytesLoaded = 0; }
  async load() {
    const r = await fetch(this.base + 'manifest.json'); if (!r.ok) throw new Error('The list of terrain tiles did not load (' + r.status + ')');
    const m = await r.json(); this.fileNames = m.files;
    for (const [k, e] of Object.entries(m.nodes)) { const [l, ix, iz] = k.split('/').map(Number); this.nodes.set(k, { k, l, ix, iz, size: nodeSize(l), x: ix * nodeSize(l) - HALF, z: iz * nodeSize(l) - HALF, e, heights: null, waiting: null }); }
    for (const n of this.nodes.values()) { const c = [0, 1, 2, 3].map(i => this.nodes.get(key(n.l + 1, 2 * n.ix + (i & 1), 2 * n.iz + (i >> 1)))); n.children = c.every(Boolean) ? c : null; n.parent = this.nodes.get(key(n.l - 1, n.ix >> 1, n.iz >> 1)) || null; }
    this.root = this.nodes.get(key(ROOT_LEVEL, 0, 0)); for (const i of m.start?.[this.first] ?? []) this.file(i); return this;      // the packs of the start view travel at once (first: the quality, when the page opens there). Only the online edition has them sorted (tools/online.py)
  }
  // ---- Files: whole packs, newest wish first, dropped again when unused ----
  file(i, priority = 0) {
    let f = this.files.get(i);
    if (!f) { f = { i, data: null, used: 0, priority, promise: null }; f.promise = new Promise((ok, no) => { f.ok = ok; f.no = no; }); f.promise.catch(() => {}); this.files.set(i, f); this.queue.push(f); }
    f.priority = Math.max(f.priority, priority); f.used = ++this.clock; this.pump(); return f.promise;
  }
  pump() {
    while (this.busy < this.maxBusy && this.queue.length) {
      let b = 0; for (let i = 1; i < this.queue.length; i++) if (this.queue[i].priority > this.queue[b].priority) b = i;
      if (this.guest && !this.guest.dead && this.busy && this.queue[b].priority < 900) return;      // a hut is on its way (guest): only the heights where the camera lands share the line with it, the rest goes one pack at a time
      const f = this.queue.splice(b, 1)[0]; this.busy++;
      fetch(this.base + this.fileNames[f.i]).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
        .then(d => { f.data = d; this.fileBytes += d.byteLength; this.bytesLoaded += d.byteLength; f.ok(d); this.trim(); }, e => { this.files.delete(f.i); f.no(e); this.onerror?.(e); }).finally(() => { this.busy--; this.pump(); });
    }
  }
  trim() { if (this.fileBytes <= this.fileBudget) return; for (const f of [...this.files.values()].filter(f => f.data).sort((a, b) => a.used - b.used)) { if (this.fileBytes <= this.fileBudget * 0.8) break; this.fileBytes -= f.data.byteLength; this.files.delete(f.i); } }
  // ---- Parts of a node. Returns null where the node has no such part (use the parent's) ----
  async part(node, p, priority = 0) {
    const at = node.e[p]; if (!at) return null; const d = await this.file(p === 'h' ? node.e.hf ?? node.e.f : node.e.f, priority);
    if (p === 'h') return node.heights = node.heights ? metres(node) : await decodeHeights(new Uint8Array(d, at[0], at[1]), node.e, f => this.share(f));
    const b = new Uint8Array(d, at[0], at[1]); return this.share(() => createImageBitmap(new Blob([b], { type: b[4] === 102 && b[5] === 116 ? 'image/avif' : 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  }
  // Dozens of parts wait for the same pack. Unpacked all at once they held the page up for 60 ms; so a few at a time, and pictures are drawn in between
  share(job) { return new Promise((ok, no) => { (this.line ??= []).push(() => { try { ok(job()); } catch (e) { no(e); } }); if (!this.lining) { this.lining = true; this.#work(); } }); }
  #work() { const t = performance.now(), ms = this.calm ? 2.5 : 30; let i = 0; while (i < this.line.length && performance.now() - t < ms) this.line[i++](); this.line.splice(0, i); if (this.line.length) setTimeout(() => this.#work(), 0); else this.lining = false; }
  has(node) { return !!this.files.get(node.e.f)?.data; }
  // ---- Height of the ground (m above sea level) from the finest heights decoded so far, bilinear like the mesh ----
  nodeAt(x, z, ready = true) { let n = this.root, best = null; while (n) { if (!ready || n.heights) best = n; if (!n.children) break; const h = n.size / 2; n = n.children[(x >= n.x + h ? 1 : 0) + (z >= n.z + h ? 2 : 0)]; } return best; }
  heightAt(x, z) { const n = this.nodeAt(x, z); return n ? sample(n, x, z) : NaN; }
  // Loads the finest heights at this place; resolves to the height
  async heightNow(x, z) { const n = this.nodeAt(x, z, false); await this.part(n, 'h', 1e6); return sample(n, x, z); }
}
export const HN = 259;
// node.heights: metres (Float32Array, for those who ask for the part), or as the terrain has them for the graphics chip: whole numbers q with metres = (q + base) * step
export const lift = n => n.heights instanceof Uint16Array ? n.e : METRES; const METRES = { base: 0, step: 1 };
const metres = n => { const h = n.heights, { base, step } = lift(n); return h instanceof Uint16Array ? Float32Array.from(h, q => (q + base) * step) : h; };
export function sample(n, x, z) {
  const u = Math.min(Math.max((x - n.x) / n.size * 256, 0), 255.9999), v = Math.min(Math.max((z - n.z) / n.size * 256, 0), 255.9999), i = u | 0, j = v | 0, a = u - i, b = v - j, o = (j + 1) * HN + i + 1, h = n.heights, { base, step } = lift(n);
  return ((h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + HN] * (1 - a) + h[o + HN + 1] * a) * b + base) * step;
}
async function decodeHeights(bytes, e, share = f => f()) {
  const raw = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), N = HN * HN, out = new Float32Array(N), q = new Int32Array(N); return share(() => {
  for (let i = 0; i < N; i++) {
    const u = raw[i] | raw[N + i] << 8, d = u & 1 ? -(u + 1 >> 1) : u >> 1, x = i % HN, y = i >= HN;
    q[i] = d + (x && y ? q[i - 1] + q[i - HN] - q[i - HN - 1] : x ? q[i - 1] : y ? q[i - HN] : 0); out[i] = (q[i] + e.base) * e.step;
  }
  return out; });
}
