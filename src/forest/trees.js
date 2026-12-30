// The tree list: reads trees.bin, keeps what the frame loop needs on the CPU, and packs two texels per tree for the GPU.
import * as THREE from 'three';
import { HALF } from '../core/frame.js';
import { horizons } from './horizon.js';
import { withYoung } from './young.js'; import { roomForPaths } from './room.js'; import { Trails, trailData } from '../core/trails.js'; import { fetched } from '../core/early.js';

export const ROW = 1024;                                     // trees per texture row, two texels each
export const UNIT = 128, OFFSET = 4096;                      // positions in the texture: 1/128 m, shifted by 4096 m
export const HBINS = 52;                                     // height classes of 1 m for counting how many trees of a cell exceed a height

// Size that decides on the detail of a tree (m): the larger of its height and three crown radii, and small trees count for more, because their twigs are as large as those of tall ones. The same line stands in TREE_GLSL
export const sizeOf = (h, r) => { const e = Math.max(h, 3 * r); return e < 20 ? Math.sqrt(20 * e) : e; };

// The shape that comes closest in size, slenderness and bare trunk; a little chance keeps neighbours different
function choose(list, h, r, base, seed) {
  let best = 0, score = Infinity; for (let i = 0; i < list.length; i++) { const v = list[i], chance = Math.abs(Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1, q = Math.abs(Math.log(h / v.height)) * 0.7 + Math.abs(Math.log(r / h * v.height / v.radius)) * 0.6 + Math.abs(base - v.base) * 1.5 + chance * 0.5; if (q < score) { score = q; best = i; } } return best;
}

export class Trees {
  // variants[s]: for each species the shapes to choose from {height, radius, base} (metres; share)
  // down(x, z): direction downhill as an angle from +x to +z, or NaN
  async load(url, variants, down, conifers = [0, 1, 2, 6], assets = './assets/') {
    const [rj, rb, feet] = await Promise.all([fetch(url + 'trees.json'), fetched(url + 'trees.bin'), fetch(url + 'young.bin').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null)]); if (!rj.ok || !rb.ok) throw new Error('The list of trees did not load (' + rj.status + '/' + rb.status + ')');
    const j = this.info = await rj.json(), S = j.cell, all = withYoung(new Uint8Array(await rb.arrayBuffer()), j.cells.filter(c => c.count > 0), S, feet), lines = await trailData(assets), trails = this.trails = lines && new Trails(lines), over = this.over = roomForPaths(all, S, HALF, trails), u8 = all.u8, u16 = new Uint16Array(u8.buffer), n = this.count = u8.length / 16 | 0;
    const x = this.x = new Float32Array(n), y = this.y = new Float32Array(n), z = this.z = new Float32Array(n), h = this.h = new Float32Array(n), r = this.r = new Float32Array(n), base = new Float32Array(n), sp = this.sp = new Uint8Array(n), kind = this.kind = new Uint8Array(n), seed = this.seed = new Uint8Array(n), eff = this.eff = new Float32Array(n), con = new Uint8Array(n);
    const rows = Math.max(1, Math.ceil(n / ROW)), d = this.data = new Uint32Array(rows * ROW * 8), C = all.cells; this.species = [0, 0, 0, 0, 0, 0, 0, 0];
    this.cells = C.map(c => ({ first: c.first, count: c.count, young: c.young, x0: c.ix * S - HALF, z0: c.iz * S - HALF, x1: c.ix * S - HALF + S, z1: c.iz * S - HALF + S, minY: c.minY, maxY: c.maxY, rMax: 0, hMax: 0, eMax: 0 })); this.above = new Uint16Array(C.length * HBINS);
    this.cells.forEach((c, ci) => { c.index = ci; const hist = this.above.subarray(ci * HBINS, (ci + 1) * HBINS);
      for (let i = c.first, e = c.first + c.count; i < e + c.young; i++) {
        const o = i * 8, b = i * 16, X = x[i] = c.x0 + u16[o] / 65535 * S, Z = z[i] = c.z0 + u16[o + 1] / 65535 * S, Y = y[i] = u16[o + 2] * 0.05, Hh = h[i] = u8[b + 6] * 0.2, Rr = r[i] = Math.max(u8[b + 7] * 0.05, 0.2); base[i] = u8[b + 8] / 255; sp[i] = Math.min(u8[b + 9], 6); seed[i] = u8[b + 13]; con[i] = conifers.includes(sp[i]) ? 1 : 0; this.species[sp[i]]++;
        c.rMax = Math.max(c.rMax, Rr); c.hMax = Math.max(c.hMax, Hh); c.eMax = Math.max(c.eMax, eff[i] = sizeOf(Hh, Rr)); if (i < e) hist[Math.min(Hh | 0, HBINS - 1)]++;                                        // the young ones follow behind the measured ones and are counted apart
        kind[i] = sp[i] * 4 + choose(variants[sp[i]], Hh, Rr, base[i], seed[i]);
        let turn = u8[b + 13]; if (sp[i] === 4 && down) { const a = down(X, Z); if (a === a) turn = Math.round((a / 6.2831853 + 2 + (turn / 256 - 0.5) * 0.14) * 256) * 183 & 255; }              // green alder grows downhill; the seed gives the turn (seven times around over its range, 183 undoes that)
        const t = i * 8; d[t] = Math.round((X + OFFSET) * UNIT) | u8[b + 6] << 20 | (sp[i] & 7) << 28; d[t + 1] = Math.round((Z + OFFSET) * UNIT) | (u8[b + 7] || 4) << 20 | (kind[i] & 3) << 28; d[t + 2] = u16[o + 2] | u8[b + 8] << 16 | turn << 24; seed[i] = turn; d[t + 3] = u8[b + 10] | u8[b + 11] << 8 | u8[b + 12] << 16 | u8[b + 14] << 24;
      }
      for (let k = HBINS - 2; k >= 0; k--) hist[k] += hist[k + 1]; });                                                 // hist[k] = trees at least k metres high = the first ones of the cell
    this.texture = new THREE.DataTexture(d, ROW * 2, rows, THREE.RGBAIntegerFormat, THREE.UnsignedIntType); this.texture.internalFormat = 'RGBA32UI'; this.texture.minFilter = this.texture.magFilter = THREE.NearestFilter; this.texture.generateMipmaps = false; this.texture.unpackAlignment = 4; this.texture.userData.once = true; this.texture.needsUpdate = true;
    for (let i = 0; i < n; i++) d.fill(0xF0000000, i * 8 + 4, i * 8 + 8);                                               // until the worker is done: free sky
    this.ready = this.neighbours({ n, x, y, z, h, r, base, conifer: con }, d).then(() => { this.texture.needsUpdate = true; this.done = true; });
    return this;
  }
  // The neighbours' horizon of all trees, worked out by a few workers next to each other, straight into the second texel of every tree
  neighbours(q, d) {
    const W = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) >> 1)), put = (H, from) => { for (let i = 0; i < H.length; i += 4) { const t = (from + i / 4) * 8 + 4; d[t] = H[i]; d[t + 1] = H[i + 1]; d[t + 2] = H[i + 2]; d[t + 3] = H[i + 3]; } };
    return Promise.all(Array.from({ length: W }, (_, k) => new Promise(ok => { const from = Math.floor(q.n * k / W), to = Math.floor(q.n * (k + 1) / W), done = H => { put(H, from); ok(); }; let w; const here = () => { w?.terminate(); done(horizons({ ...q, from, to })); }; try { w = new Worker(new URL('./horizon-worker.js', import.meta.url), { type: 'module' }); w.onmessage = e => { w.terminate(); done(e.data); }; w.onerror = here; w.postMessage({ ...q, from, to }); } catch { here(); } })));
  }
  dispose() { this.texture?.dispose(); }
}
