// What grows and lies where: reads the ground tiles (masks, colour, heights) and fills blocks of 16 x 16 m with tufts and plants.
// Pure functions of the place, so the same tuft always stands at the same spot. Runs in worker.js, or on the main thread where workers are not allowed.
import { Trails, ROAD, TRACK, MARKED } from '../core/trails.js';
export const PATCH = 2, SIDE = 8, BLOCK = PATCH * SIDE;       // m per patch, patches per side of a block, m per block
export const TUFTS = 128, SPAN = TUFTS, GROUND = 64;          // tufts per patch, texels per patch, side of the map of the ground of a block (density of the turf, contact shade)
export const WIDTH = SPAN * SIDE, WORDS = WIDTH * SIDE * 4;   // texture width; words per block
export const PLANTS = 2048, PLANT_WORDS = 8;                  // most plants and stones per block, words each

const { min, max, floor, sqrt, abs, atan2, PI, exp, sin, cos, round, hypot } = Math;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
// Integer hash: 0..1, the same everywhere
export const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1); h = Math.imul(h ^ h >>> 15, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
export const noise = (x, y, s = 0) => { const i = floor(x), j = floor(y); let a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); return mix(mix(hash(i, j, s), hash(i + 1, j, s), a), mix(hash(i, j + 1, s), hash(i + 1, j + 1, s), a), b); };

const L_ = T => T ? T.stony : 0, WORN = 252 / 255, STEP = [3, 3, 4, 5], HEAP = 254 / 255;      // STEP: the shapes of 'slab' with a flat top and square sides. WORN: weight of the colour of a stone that is walked on, which keeps lichen off (plants.js). HEAP: of a block in a block field, whose size is counted in steps of 4 cm
const PILE = [7, 5, 3.4, 2.2, 1.4, .92, .62, .42, .30, .24], BUMP = [.15, .15, .15, .145, .125], BIG = BUMP.length, LAST = PILE.length - 1;      // m: sizes of the blocks in a block field, largest first; how high the survey must stand there above its surroundings (share of the size) for one of the first five
// FILL: share of the cells of each smaller size that hold a block. Few large and many small ones, as the photographs show; with a block in every cell the field was a pavement. The last size stands for handfuls of eight small stones, 3.4 times as wide
const FILL = [0, 0, 0, 0, 0, .20, .36, .54, .52, .72], WIDE = 3.4;
// Shapes of gneiss.js by size, chances added up: slabs 0 to 2, blocks 3 to 5, wedges 6 and 7, worn blocks 8 and 9, boulders 10 and 11; along water more of the worn ones
const SHAPES = [[.12, .22, .30, .44, .56, .68, .76, .84, .91, .96, .98, 1], [.06, .12, .18, .27, .36, .44, .50, .56, .70, .82, .92, 1]];
// Tints of single stones: share (added up), red, green, blue, darkest, lightest. Grey, warm grey, brown, rusty, light with quartz and feldspar. The same in src/water/stones.js
const TINTS = [[.46, .98, .985, 1.07, .50, .98], [.66, 1.05, .99, .96, .55, 1], [.79, 1.11, .99, .84, .50, .88], [.90, 1.11, .97, .92, .50, .88], [1, 1.03, .99, .98, 1.08, 1.36]];
const LAWN = [93, 107, 58], SOIL = [112, 95, 71], LIN = v => ((v / 255 + .055) / 1.055) ** 2.4;                                    // sown grass at Alp de Setag, measured in the photograph of its west gable

// ---- Ground tiles --------------------------------------------------------------------------------------------------------
const pixels = async (bmp, n) => { const c = new OffscreenCanvas(n, n), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(bmp, 0, 0, n, n); return x.getImageData(0, 0, n, n).data; };
export class Grower {
  constructor() { this.nodes = new Map(); this.zones = null; this.classes = null; }
  setup({ classes, zones, meshes, huts, trails, stream, laid }) { this.laid = laid; if (stream && !this.stream) { this.stream = new Map(); for (let i = 0; i < stream.length; i += 3) { const k = (floor(stream[i] / 4) + 2048) * 4096 + floor(stream[i + 1] / 4) + 2048; this.stream.get(k)?.push(i) ?? this.stream.set(k, [i]); } this.beds = stream; } this.classes = classes; this.zones = zones; this.meshes = meshes; this.huts = huts; if (trails && !this.trails) this.trails = new Trails(trails); }
  // Pictures come as {bmp, x, y, s}: the part of the picture that covers this node (an ancestor's picture covers more)
  async node(d) {
    const n = { x: d.x, z: d.z, size: d.size, h: d.h, stride: d.stride, stones: d.stones, up: d.up }; const cut = async (p, res) => { if (!p) return null; const full = round(res / p.s), D = await pixels(p.bmp, full); p.bmp.close?.(); return { d: D, w: full, x: p.x * full, y: p.y * full, n: res }; };
    [n.c, n.m, n.n, n.a] = await Promise.all([cut(d.c, 512), cut(d.m, 256), cut(d.n, 256), cut(d.a, 256)]); n.t = this.turf(n.c); this.nodes.set(d.key, n);
  }
  // Mean colour of what is green or straw, 2 m wide: a tuft beside a stone must not take the colour of the stone, which the picture mixes in
  turf(c) {
    const n = 64, q = c.n / n, a = new Float32Array(n * n * 4), out = new Uint8ClampedArray(n * n * 4), d = c.d; for (let j = 0; j < c.n; j++) for (let i = 0; i < c.n; i++) { const o = ((j + c.y | 0) * c.w + (i + c.x | 0)) * 4, r = d[o], g = d[o + 1], b = d[o + 2], hi = max(r, g, b), sat = (hi - min(r, g, b)) / max(hi, 1), w = step(.14, .30, sat) * step(28, 48, g) + 1e-4, k = ((j / q | 0) * n + (i / q | 0)) * 4; a[k] += r * w; a[k + 1] += g * w; a[k + 2] += b * w; a[k + 3] += w; }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let r = 0, g = 0, b = 0, w = 0; for (let y = max(j - 1, 0); y <= min(j + 1, n - 1); y++) for (let x = max(i - 1, 0); x <= min(i + 1, n - 1); x++) { const k = (y * n + x) * 4; r += a[k]; g += a[k + 1]; b += a[k + 2]; w += a[k + 3]; } const o = (j * n + i) * 4; out[o] = r / w; out[o + 1] = g / w; out[o + 2] = b / w; out[o + 3] = 255; } return { d: out, w: n, x: 0, y: 0, n };
  }
  drop(key) { this.nodes.delete(key); }
  // Height of the drawn mesh: cells are cut from the south-west to the north-east corner, and lower qualities use every second vertex
  height(n, x, z) {
    const s = n.stride, k = 256 / s, u = clamp((x - n.x) / n.size * k, 0, k - 1e-4), v = clamp((z - n.z) / n.size * k, 0, k - 1e-4), i = u | 0, j = v | 0, a = u - i, b = v - j, o = (j * s + 1) * 259 + i * s + 1, h = n.h, r = 259 * s;
    this.gx = (a + b <= 1 ? h[o + s] - h[o] : h[o + r + s] - h[o + r]) * k / n.size; this.gz = (a + b <= 1 ? h[o + r] - h[o] : h[o + r + s] - h[o + s]) * k / n.size;
    return a + b <= 1 ? h[o] + (h[o + s] - h[o]) * a + (h[o + r] - h[o]) * b : h[o + r + s] + (h[o + r] - h[o + r + s]) * (1 - a) + (h[o + s] - h[o + r + s]) * (1 - b);
  }
  // How much higher the next coarser mesh lies here. The terrain slides from one to the other, and all that grows goes with it
  above(n, x, z, y) { const gx = this.gx, gz = this.gz, d = n.up ? this.height(n.up, x, z) - y : 0; this.gx = gx; this.gz = gz; return d; }
  // Bilinear value of a picture, all channels, into out
  read(p, n, x, z, out) {
    const u = clamp(p.x + (x - n.x) / n.size * p.n - 0.5, 0, p.w - 1.001), v = clamp(p.y + (z - n.z) / n.size * p.n - 0.5, 0, p.w - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = (j * p.w + i) * 4, q = o + p.w * 4, d = p.d;
    for (let c = 0; c < 3; c++) out[c] = (d[o + c] * (1 - a) + d[o + 4 + c] * a) * (1 - b) + (d[q + c] * (1 - a) + d[q + 4 + c] * a) * b; return out;
  }
  // Everything the ground says about a point
  site(n, x, z, s) {
    const M = this.read(n.m, n, x, z, s.m), K = this.read(n.n, n, x, z, s.n), C = this.read(n.c, n, x, z, s.c); s.y = this.height(n, x, z); s.gx = this.gx; s.gz = this.gz; s.slope = hypot(s.gx, s.gz);
    s.rock = M[0] / 255; s.scree = M[1] / 255; s.wood = M[2] / 255; s.sky = K[0] / 255; s.wet = K[1] / 255; s.shrub = K[2] / 255; s.grass = clamp(1 - s.rock - s.scree - s.wood, 0, 1);
    s.trees = s.wood * step(.03, .15, s.wood - .7 * s.shrub);                     // the mask of the wood also carries 0.7 for dwarf shrubs: no needles, cones or shade there
    if (n.a) this.read(n.a, n, x, z, s.a); else s.a[0] = s.a[1] = s.a[2] = 128;
    const hi = max(C[0], C[1], C[2]), lo = min(C[0], C[1], C[2]), sat = (hi - lo) / max(hi, 1), lum = (C[0] * .3 + C[1] * .6 + C[2] * .1) / 255; s.lum = lum; s.warm = C[0] / max(C[1], 1);
    s.stone = step(.20, .09, sat) * step(.42, .58, lum);                          // a pale grey pixel in the turf is a stone, also where the masks say nothing
    // Turf grows where the ground is drawn as turf: a green pixel counts there more than the coarse masks of rock and scree (terrain/material.js, stone)
    const r = LIN(C[0]), g = LIN(C[1]), b = LIN(C[2]), sum = r + g + b + 1e-4, green = 1 - step(.22, .28, b / sum) * (1 - step(.37, .41, g / sum)) * step(.02, .05, sum); s.open = 1 - .65 * green; s.turf = clamp(1 - (s.rock + s.scree) * s.open - s.trees, 0, 1);
    s.lawn = 0; s.short = 0; s.bare = 0; s.dock = 0; s.tall = 0; s.paved = 0; s.graze = 0; s.straw = 0; s.cut = false; this.near(s, x, z); this.walk(s, x, z);
    if (s.straw > 0) { const k = 1 - s.straw; s.wood *= k; s.trees *= k; s.shrub *= k; s.turf = max(s.turf, s.straw * (1 - .7 * max(s.rock, s.scree))); s.grass = max(s.grass, s.straw); } return s;      // a dry glade at the edge of a wood, which the coarse mask counts as wood
  }
  // The footpath: s.tread 0..1 trodden bare, s.worn 0..1 its margin with low, worn grass, s.off distance from the edge of the tread (m, negative on it)
  walk(s, x, z) {
    s.tread = s.worn = s.hold = 0; s.off = 9; const T = this.path; if (!T || !T.near(x, z)) return; const kind = T.flags & 7, on = (kind === MARKED ? .28 + .72 * T.on : T.on), d = s.off = T.d - T.half, rag = (noise(x * 2.3, z * 2.3, 91) - .5) * .16 + (noise(x * 7, z * 7, 92) - .5) * .09; if (d > .9) return;
    const hold = s.hold = step(.26, .66, on + .75 * (noise(x * .55, z * .55, 93) - .5) + .35 * (noise(x * 2.4, z * 2.4, 94) - .5) + .3 * T.stony); s.tread = step(.06, -.06, d + rag) * hold; if (kind === TRACK && T.d < .42) s.tread *= .45; s.worn = step(.50, -.05, d + rag * 1.6) * (.35 + .65 * on);
  }
  // Colour a plant takes from the picture
  tint(n, s, x, z) { const c = s.c, hi = max(c[0], c[1], c[2]), sat = (hi - min(c[0], c[1], c[2])) / max(hi, 1), k = 1 - step(.13, .27, sat) * step(30, 46, c[1]); const t = this.read(n.t, n, x, z, s.t ??= [0, 0, 0]); for (let i = 0; i < 3; i++) c[i] = mix(c[i], t[i], .25 + .75 * k); if (s.lawn > 0) for (let i = 0; i < 3; i++) c[i] = mix(c[i], LAWN[i], s.lawn * .75); if (s.dock > .05) c[0] = min(c[0], c[1] * .96); }
  // Hand-drawn places around the huts, pads and cut-outs (world x, z); see assets/cover/zones.json
  near(s, x, z) {
    const Z = this.zones; if (!Z) return; for (const q of Z) { if (x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1) continue; const d = away(q.poly, x, z); if (q.kind === 'cut') { if (d < (q.edge || 0.03)) s.cut = true; } else { const k = step(q.edge || 1, 0, d + (q.edge || 1) * .5 + (noise(x * 2.3, z * 2.3, 9) - .5) * (q.edge || 1)); if (k > 0) s[q.kind] = max(s[q.kind] || 0, k * (q.share ?? 1)); } }
    if (s.lawn > .3) s.bare = max(s.bare, .82 * s.lawn * step(.36, .25, noise(x * .85 + 3, z * .85, 5) * .65 + noise(x * 2.9, z * 2.9, 6) * .35));      // young lawn: soil still shows in patches
  }

  // ---- One block: 64 patches of tufts, and its plants --------------------------------------------------------------------
  block(key, bx, bz) {
    const n = this.nodes.get(key), out = new Uint32Array(WORDS), s = this.s ??= { m: [0, 0, 0], n: [0, 0, 0], c: [0, 0, 0], a: [0, 0, 0] }, info = new Float32Array(SIDE * SIDE * 4), C = this.classes, dens = this.dens ??= new Float32Array(33 * 33), dye = this.dye ??= new Float32Array(33 * 33 * 3); const X0 = bx * BLOCK, Z0 = bz * BLOCK; this.path = this.trails?.any(X0 - 1, Z0 - 1, X0 + BLOCK + 1, Z0 + BLOCK + 1) ? this.trails : null; this.signs = this.path ? this.path.marks.filter(m => m.x > X0 - 2 && m.x < X0 + BLOCK + 2 && m.z > Z0 - 2 && m.z < Z0 + BLOCK + 2) : [];
    for (let pz = 0; pz < SIDE; pz++) for (let px = 0; px < SIDE; px++) {
      const x0 = X0 + px * PATCH, z0 = Z0 + pz * PATCH, base = (pz * WIDTH + px * SPAN) * 4, cx = floor(x0 / PATCH), cz = floor(z0 / PATCH); let lo = 1e9, hi = -1e9, sky = 0, some = 0;
      const y0 = this.height(n, x0 + 1, z0 + 1);
      for (let k = 0; k < 25; k++) {
        const x = x0 + (k % 5) * .5, z = z0 + (k / 5 | 0) * .5; this.site(n, x, z, s); lo = min(lo, s.y); hi = max(hi, s.y); sky += s.sky / 25; dens[(pz * 4 + (k / 5 | 0)) * 33 + px * 4 + k % 5] = this.sward(s, x, z); this.dyed(n, s, x, z, dye, ((pz * 4 + (k / 5 | 0)) * 33 + px * 4 + k % 5) * 3);
      }
      // An even sequence with its own offset: any first k of its points cover the patch evenly
      const ox = hash(cx, cz, 1), oz = hash(cx, cz, 2);
      for (let i = 0; i < TUFTS; i++) {
        const u = (ox + (i + 1) * .7548776662466927 + .07 * hash(cx * 131 + i, cz, 71)) % 1, v = (oz + (i + 1) * .5698402909980532 + .07 * hash(cx * 131 + i, cz, 72)) % 1, x = x0 + u * PATCH, z = z0 + v * PATCH; this.site(n, x, z, s); const h = hash(cx * 131 + i, cz, 3), g = this.sward(s, x, z); if (h > g) continue;
        const T = this.kind(s, x, z, cx, cz, i); if (T.size <= 0) continue; this.tint(n, s, x, z); const o = base + i * 4, c = s.c, a = s.a, l = 1 / sqrt(1 + s.gx * s.gx + s.gz * s.gz); some = i + 1;
        out[o] = (u * 4095 | 0) | (v * 4095 | 0) << 12 | T.variant << 24; out[o + 1] = (clamp(round((s.y - y0) * 2000) + 32768, 0, 65535)) | clamp(round(T.size * 100), 1, 255) << 16 | (round(T.yaw / (2 * PI) * 256) & 255) << 24;
        out[o + 2] = round(c[0]) | round(c[1]) << 8 | round(c[2]) << 16 | (clamp(round(this.above(n, x, z, s.y) * 100), -127, 127) & 255) << 24;
        out[o + 3] = (round(a[0] / 255 * 31) | round(a[1] / 255 * 63) << 5 | round(a[2] / 255 * 31) << 11) | (round(-s.gx * l * 127) & 255) << 16 | (round(-s.gz * l * 127) & 255) << 24;
      }
      const q = (pz * SIDE + px) * 4; info[q] = lo; info[q + 1] = hi; info[q + 2] = y0; info[q + 3] = some + clamp(sky, 0, .99);
    }
    const P = this.plants(n, bx, bz), ground = this.shade(dens, P, X0, Z0); return { tufts: out, info, plants: P.plants, count: P.count, ground, way: this.way };
  }

  // Where the ground was changed after the picture was taken (lawn, soil): factor that turns the colour of the picture into today's
  dyed(n, s, x, z, D, o) {
    const b = s.bare * .85 * (1 - s.scree), l = s.lawn * .85 * (1 - b) * (1 - s.scree); if (b + l < .02) { D[o] = D[o + 1] = D[o + 2] = 1; return; } const t = this.read(n.t, n, x, z, s.t ??= [0, 0, 0]);
    for (let i = 0; i < 3; i++) { const now = max(LIN(t[i]), .004); D[o + i] = clamp((now * (1 - b - l) + LIN(SOIL[i]) * b + LIN(LAWN[i]) * l) / now, .25, 2); }
  }
  // Map of the ground of a block: how much turf stands there, and how much light stones and bushes take from their foot
  shade(D, P, X0, Z0) {
    const n = GROUND, m = BLOCK / n, out = new Uint8Array(n * n * 4), L = this.path, way = this.way = L ? new Uint8Array(n * n * 4) : null, s = this.s, T = this.dye, F = new Float32Array(P.plants.buffer), W = P.plants, A = this.contact ??= new Float32Array(n * n); A.fill(1);
    for (let i = 0; i < P.count; i++) {
      const o = i * 8, stone = W[o + 4] >>> 24 === 1, r = F[o + 7]; if (r < .10 || W[o + 4] >>> 24 > 1 || P.quiet?.has(W[o + 3] & 255)) continue; const cm = W[o + 5] >>> 24 === 254 ? .02 : .005, a = stone ? (W[o + 4] & 255) * cm : r * .62, b = stone ? (W[o + 4] >>> 16 & 255) * cm : a, t = (W[o + 3] >>> 8 & 255) / 128 * PI, c = cos(t), q = sin(t), X = (F[o] - X0) / m - .5, Z = (F[o + 2] - Z0) / m - .5, e = .10 + r * .35, R = (max(a, b) + e) / m, dark = stone ? .62 : .42;
      for (let z = max(floor(Z - R), 0); z <= min(Z + R, n - 1); z++) for (let x = max(floor(X - R), 0); x <= min(X + R, n - 1); x++) { const u = (x - X) * m, v = (z - Z) * m, f = hypot((u * c + v * q) / a, (v * c - u * q) / b), d = (f - 1) * min(a, b); if (d < e) A[z * n + x] *= 1 - dark * step(e, -.05, d); }
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / 2 + .25, v = j / 2 + .25, x = u | 0, z = v | 0, a = u - x, b = v - z, k = z * 33 + x, o = (j * n + i) * 4, wx = X0 + (i + .5) * m, wz = Z0 + (j + .5) * m, thick = this.bare(s, L, way, o, wx, wz) * mix(mix(D[k], D[k + 1], a), mix(D[k + 33], D[k + 34], a), b), dim = 1 - thick * (.14 + .34 * step(.35, .70, noise(wx * 1.9, wz * 1.9, 81) * .6 + noise(wx * .7, wz * .7, 82) * .4)); for (let q = 0, e = k * 3; q < 3; q++, e++) out[o + q] = min(127 * A[j * n + i] * dim * mix(mix(T[e], T[e + 3], a), mix(T[e + 99], T[e + 102], a), b) + .5, 255); out[o + 3] = 255 * clamp(thick, 0, 1); }
    return out;
  }
  // Second half of the map of the ground: place across the path (128 = its middle, 80 steps per metre; with a sign, so that it stays straight between two texels), how trodden, half width (cm), stones all around. Gives the share of the turf that is left
  bare(s, L, way, o, x, z) {
    if (!L) return 1; this.walk(s, x, z); if (s.off > 1.1 || (L.flags & 7) === ROAD) { if (s.off < 9) way[o] = clamp(round(128 + L.u * 80), 0, 255); return s.off < 0 ? .1 : 1; }
    way[o] = clamp(round(128 + L.u * 80), 0, 255); way[o + 1] = (41 + 214 * s.hold) * step(1.05, .55, s.off); way[o + 2] = min(L.half * 100, 255); way[o + 3] = 255 * L.stony; return (1 - s.tread) * (1 - .5 * s.worn);
  }

  // ---- Herbs, dwarf shrubs, stones and litter of a block ------------------------------------------------------------------
  // Record, 8 words: x, y, z (float) · shape, turn, chance, free sky (bytes) · size along x, y, z (cm; for plants percent), kind (bytes) · colour (sRGB) and its weight · rise of the coarser ground (mm) and slope · radius (float)
  plants(n, bx, bz) {
    const M = this.meshes; if (!M) return { plants: new Uint32Array(0), count: 0 }; const W = this.w ??= new Uint32Array(PLANTS * PLANT_WORDS), F = new Float32Array(W.buffer), s = this.s, X0 = bx * BLOCK, Z0 = bz * BLOCK; let count = 0;
    const put = (name, x, z, s, sx, sy, sz, turn, seed, color, weight, kind, sink = 0, shape = -1) => {
      if (count >= PLANTS) return; const m = M[name], o = count++ * PLANT_WORDS, l = 1 / sqrt(1 + s.gx * s.gx + s.gz * s.gz), stone = kind === 1, r = stone ? max(sx, sz) * .5 : max(m.radius, m.height * .7) * sx, u = weight === HEAP ? 25 : 100;
      F[o] = x; F[o + 1] = s.y - sink; F[o + 2] = z; W[o + 3] = m.first + (shape < 0 ? seed * 977 % 1 * m.count | 0 : shape) | (round(turn / (2 * PI) * 256) & 255) << 8 | (seed * 255 | 0) << 16 | round(s.sky * 255) << 24;
      W[o + 4] = clamp(round(sx * u), 1, 255) | clamp(round(sy * u), 1, 255) << 8 | clamp(round(sz * u), 1, 255) << 16 | kind << 24; W[o + 5] = round(color[0]) | round(color[1]) << 8 | round(color[2]) << 16 | round(weight * 255) << 24;
      W[o + 6] = (clamp(round(this.above(n, x, z, s.y) * 1000), -32767, 32767) & 65535) | (round(-s.gx * l * 127) & 255) << 16 | (round(-s.gz * l * 127) & 255) << 24; F[o + 7] = r;
    };
    // How far a stone must sink on a hump until no side of it hangs in the air; 9 where a side would lie in a hut or in a modelled rock
    const hang = (x, z, l, w, turn) => {
      const ca = cos(turn), sa = sin(turn), P = this.probe ??= {}; let gap = 0; for (let q = 0; q < 4; q++) { const e = (q < 2 ? l : w) * (q & 1 ? .42 : -.42), dx = q < 2 ? ca * e : -sa * e, dz = q < 2 ? sa * e : ca * e; P.lawn = P.short = P.bare = P.dock = P.tall = P.paved = P.graze = 0; P.cut = false; this.near(P, x + dx, z + dz); if (P.cut) return 9; gap = max(gap, s.y + (s.gx * dx + s.gz * dz) * .9 - this.height(n, x + dx, z + dz)); }
      return gap;
    };
    const heap = this.heap(n, bx, bz, s, put);
    // Stones seen in the aerial picture: place, outline and colour are real, height and shape are not
    const S = n.stones; if (S) for (let i = 0; i < S.length; i += 9) { const x = S[i], z = S[i + 1]; if (x < X0 || x >= X0 + BLOCK || z < Z0 || z >= Z0 + BLOCK) continue; const l = S[i + 2], w = S[i + 3]; if (l > 2.1) continue; this.site(n, x, z, s); if (s.cut || s.paved > .2 || s.bare > .5 && l > .8 || s.lawn > .5 || s.short > .6) continue; const y = s.y, k = l * .75, bump = y - (this.height(n, x + k, z) + this.height(n, x - k, z) + this.height(n, x, z + k) + this.height(n, x, z - k)) / 4; if (bump > .10 + .16 * l) continue;      // the ground already has this block in its shape
      this.site(n, x, z, s); const gap = hang(x, z, l, w, S[i + 4]);
      const h = hash(x * 100, z * 100, 31), h2 = hash(x * 100, z * 100, 32); let t = min(l, w) * (.40 + .45 * h), low = 0; if (gap > t * .75 || this.path?.marks.some(m => hypot(m.x - x, m.z - z) < .5)) continue;
      // On the path a stone is a step: only its worn top looks out. What is too big for that lies beside it
      if (s.off < min(l, w) * .42 && s.tread + s.worn > .2) { if (l > (L_(this.path) > .5 ? 1.3 : .75) && s.off < 0) continue; low = max(t * .5 - .02 - .04 * h2, 0) * step(min(l, w) * .42, -.05, s.off); } const c = s.k ??= [0, 0, 0]; c[0] = S[i + 5]; c[1] = S[i + 6]; c[2] = S[i + 7]; put(h2 < .62 ? 'slab' : h2 < .97 ? 'block' : 'round', x, z, s, l * 1.04, t, w * 1.04, S[i + 4], h, c, low > .02 ? WORN : 1, 1, max(min(t * (.10 + .14 * h2) + gap * .9, t * .8), low)); }
    if (this.path) this.stairs(n, s, X0, Z0, put, hang);
    // Stones somebody laid, one by one (assets/cover/zones.json, stones): x, z, length, height, depth, turn, shape, colour, share of the height in the ground
    if (this.laid) for (const q of this.laid) { const x = q[0], z = q[1]; if (x < X0 || x >= X0 + BLOCK || z < Z0 || z >= Z0 + BLOCK) continue; this.site(n, x, z, s); if (s.cut) continue; const c = s.k5 ??= [0, 0, 0]; c[0] = min(q[7], 235); c[1] = min(q[8], 235); c[2] = min(q[9], 235); put('gneiss', x, z, s, q[2], q[3], q[4], q[5] % (2 * PI), hash(x * 100, z * 100, 33), c, max(q[2], q[3], q[4]) > 2.55 ? HEAP : 1, 1, q[3] * (q[10] - .5), q[6]); }
    // Small things on a grid of 0.5 m, moved about by chance
    const alpine = step(1500, 1750, this.height(n, X0 + 8, Z0 + 8)), hut = this.huts?.some(h => hypot(h.x - X0 - 8, h.z - Z0 - 8) < 75), T = s.k2 ??= [0, 0, 0];
    for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) {
      const gi = bx * 32 + i, gj = bz * 32 + j, x = X0 + (i + hash(gi, gj, 41)) * .5, z = Z0 + (j + hash(gi, gj, 42)) * .5, h = hash(gi, gj, 43), h2 = hash(gi, gj, 44), h3 = hash(gi, gj, 45), turn = h3 * 2 * PI; this.site(n, x, z, s); if (s.cut || s.paved > .25) continue;
      // Beaten earth: small stones set in it flat, their tops worn; no plant, only here and there a cone or a twig
      if (s.tread > .35) { if (h < .55 - .22 * s.trees) { const l = mix(.05, .24, h2 * h2) * (1 + .4 * h3), t = l * (.30 + .3 * h3), g = (.82 + .3 * h2) * (1 - .16 * s.trees), e = clamp(s.lum * 255, 96, 170) * (1 - .34 * s.trees); T[0] = clamp(mix(e, 150, .5) * g * 1.03, 20, 235); T[1] = clamp(mix(e, 145, .5) * g, 20, 235); T[2] = clamp(mix(e, 132, .5) * g * .92, 20, 235); put('slab', x, z, s, l, t, l * (.6 + .35 * h2), turn, h3, T, WORN, 1, t * .5 - .004 - .02 * h2 * h3); } else if (s.trees > .4 && h > .93) put(h2 < .5 ? 'twig' : s.y > 1700 ? 'larchcone' : 'cone', x, z, s, .8, .8, .8, turn, h2, s.c, .15, 2, .002); continue; }
      const c = s.c, soil = clamp(s.scree * .55 + s.bare * .45 + s.rock * .10 + .012 * s.grass * (1 + 2 * alpine), 0, 1) * (1 - .9 * max(s.lawn, s.short));
      if (h < soil) { if (heap && this.under(x, z, .10)) continue; const q = h2 * h2, l = mix(.035, s.bare > .3 ? .11 : .30, q * h2) * (1 + .4 * h3), g = .8 + .35 * h2; const gap = l > .12 ? hang(x, z, l, l * .8, turn) : 0; if (gap > l * .3) continue; const e = s.lum * 255; T[0] = clamp(mix(e, 146, .45) * g * 1.03, 20, 235); T[1] = clamp(mix(e, 142, .45) * g, 20, 235); T[2] = clamp(mix(e, 128, .45) * g * .90, 20, 235); put(h3 < .6 ? 'slab' : 'block', x, z, s, l, l * (.35 + .4 * h3), l * (.55 + .4 * h2), turn, h3, T, 1, 1, l * .10 + gap * .9); continue; }
      const u = (h - soil) / max(1 - soil, .01), dwarf = s.shrub * step(1450, 1650, s.y) * step(2480, 2250, s.y), damp = noise(x * .4, z * .4, 47);
      if (s.stone < .5 && h >= soil) this.tint(n, s, x, z);
      if (s.trees > .4 && s.stone < .5) { if (u < .15) { put('twig', x, z, s, .8 + .7 * h2, 1, .8 + .7 * h2, turn, h2, c, .2, 2, 0); continue; } if (u < .19) { put(s.y > 1700 ? 'larchcone' : 'cone', x, z, s, .8 + .4 * h2, .8 + .4 * h2, .8 + .4 * h2, turn, h2, c, .1, 2, .004); continue; } if (u < .195 + .24 * damp * damp) { const k = .5 + .9 * h2; put('moss', x, z, s, k, k * .7, k, turn, h3, c, .25, 3, .01); continue; } }
      if (s.off < .16 || s.off < 2.6 && this.path.marks.some(m => hypot(m.x - x, m.z - z) < .55)) continue;
      if (s.wood > .12 && u > .55 && u < .55 + (.22 + .28 * step(1400, 1520, s.y)) * s.wood * step(.35, .7, noise(x * .15, z * .15, 48))) { const k = .7 + .5 * h2; put('bilberry', x, z, s, k, k, k, turn, h3, c, .45, 0); continue; }
      if (dwarf > .12 && u < dwarf * .62 && s.stone < .5) { const k = .75 + .55 * h2; put('bilberry', x, z, s, k, k, k, turn, h3, c, .45, 0); continue; }
      // Flowers stand in loose groups of one kind; the meadow has its own, the alpine turf too
      const fl = s.grass * (1 - s.stone) * (1 - s.shrub) * (1 - s.bare) * (1 - s.lawn * .9); if (fl > .5 && u > .62 && u < .62 + .30 * step(.42, .80, noise(x * .13, z * .13, 61)) * (1 - .6 * step(2100, 2500, s.y))) {
        const w = noise(x * .21 + 9, z * .21, 62) + (h2 - .5) * .35, kind = alpine < .5 ? (w < .42 ? 'buttercup' : w < .58 ? 'clover' : w < .70 ? 'umbel' : 'hawkbit') : (w < .50 ? 'hawkbit' : w < .60 ? 'bell' : w < .68 ? 'arnica' : w < .74 ? 'clover' : 'hawkbit'), k = .8 + .4 * h3; put(kind, x, z, s, k, k * .95, k, turn, h2, c, 0, 0); continue; }
      if ((s.wet > .22 || s.rock > .25 && s.rock < .8) && u < .05 + .10 * s.wet) { const k = .4 + 1.0 * h2; put('moss', x, z, s, k, k * .7, k, turn, h3, c, .3, 3, .008); continue; }
    }
    // Large herbs and shrubs on a grid of 0.64 m
    for (let j = 0; j < 25; j++) for (let i = 0; i < 25; i++) {
      const gi = bx * 25 + i, gj = bz * 25 + j, x = X0 + (i + hash(gi, gj, 51)) * .64, z = Z0 + (j + hash(gi, gj, 52)) * .64, h = hash(gi, gj, 53), h2 = hash(gi, gj, 54), h3 = hash(gi, gj, 55), turn = h3 * 2 * PI; this.site(n, x, z, s); if (s.cut || s.paved > .05 || s.stone > .5 || s.rock > .55 || s.wet > .38 || s.off < .24 + .26 * h2 || this.path?.marks.some(m => hypot(m.x - x, m.z - z) < .85)) continue; this.tint(n, s, x, z); const c = s.c, patch = noise(x * .11, z * .11, 56) * .65 + noise(x * .45, z * .45, 57) * .35, k = (.72 + .5 * h2) * mix(1, .7, step(1950, 2200, s.y)), high = step(2230, 2060, s.y) * (1 - step(.15, .45, s.rock + s.scree * .6)), ferny = step(2120, 1960, s.y);
      if (s.dock > .05 && h < s.dock * (s.dock > .8 ? 1 : 2.1 * step(.36, .66, patch))) { const big = s.lawn > .4 ? .55 : 1; put(s.lawn > .4 && h3 < .8 ? 'dockyoung' : 'dock', x, z, s, k * big, k * big, k * big, turn, h2, c, .35, 0); continue; }
      if (s.tall > .05 && h < s.tall) { put(h3 < .62 ? 'adenostyles' : 'petasites', x, z, s, k, k, k, turn, h2, c, .3, 0); continue; }
      const heath = s.shrub * step(1600, 1780, s.y) * step(2480, 2250, s.y), low = s.shrub * step(1950, 1750, s.y); if (h < heath * .42 * (1 - step(.3, .5, s.rock))) { const dry = noise(x * .2, z * .2, 58) + clamp(-s.gz, -.4, .4) * .5; put(dry > .62 ? 'juniper' : 'alpenrose', x, z, s, k, k * .95, k, turn, h2, c, .45, 0); continue; }
      const gap = s.wood * (1 - s.wood) * 2 + low * .8; if (h < gap * .5 * step(.42, .68, patch) * high) { if (h3 < .7 && h2 > ferny) continue; put(h3 < .7 ? 'fern' : s.y > 1500 ? 'adenostyles' : 'petasites', x, z, s, k, k, k, turn, h2, c, .3, 0); continue; }
      // Inside the wood ferns stand in loose groups where it is damp
      if (s.trees > .5 && h < .14 * step(.50, .68, patch) * high && h2 < ferny) { T[0] = 74; T[1] = 88; T[2] = 44; put('fern', x, z, s, k * .85, k * .85, k * .85, turn, h2, T, .75, 0); continue; }
      if (s.scree > .25 && s.grass > .25 && h < .05 * step(.55, .75, patch) * step(2080, 1900, s.y) && s.wet < .2) { put('fern', x, z, s, k * .8, k * .8, k * .8, turn, h2, c, .3, 0); }
    }
    // Largest first, so that the frame loop can stop early
    const N = count, order = Array.from({ length: N }, (_, i) => i).sort((a, b) => F[b * 8 + 7] - F[a * 8 + 7]), out = new Uint32Array(N * PLANT_WORDS); for (let i = 0; i < N; i++) out.set(W.subarray(order[i] * 8, order[i] * 8 + 8), i * 8); if (!this.quiet) { this.quiet = new Set(); for (const k of ['buttercup', 'hawkbit', 'clover', 'umbel', 'bell', 'arnica']) if (M[k]) for (let i = 0; i < M[k].count; i++) this.quiet.add(M[k].first + i); } return { plants: out, count: N, quiet: this.quiet };
  }
  // Block fields. The survey has every block as a smooth bump (cells of 0.5 m): an angular block of its size takes its place, turned along it. What is too small for the survey
  // (under a metre) fills the space between, as dense as the mask of loose rock says. ESTIMATED: shape, tilt, and place of the small ones. A pure function of the place: each
  // size has its own grid of cells, looked at some way beyond the edge of the block of 16 m, so that neighbours agree
  heap(n, bx, bz, s, put) {
    const M_ = this.meshes;     const X0 = bx * BLOCK, Z0 = bz * BLOCK, H = this.pile ??= [], plot = this.plot ??= Array.from({ length: PLOT * PLOT }, () => []); H.length = 0; for (const l of plot) l.length = 0; this.px = X0 - 12; this.pz = Z0 - 12; let some = 0; for (let k = 0; k < 25 && !some; k++) { this.read(n.m, n, X0 + (k % 5) * 4, Z0 + (k / 5 | 0) * 4, s.m); some = s.m[1] > 60; } if (!some) return false;
    if (this.huts?.some(h => hypot(h.x - X0 - 8, h.z - Z0 - 8) < 70)) return false;      // the ground of the huts has its own stones, and what one sees from there was matched with photographs
    const R = this.ring ??= new Float32Array(8), c = s.k4 ??= [0, 0, 0], ring = (x, z, r) => { let m = 0; for (let q = 0; q < 8; q++) m += R[q] = this.height(n, x + r * CO[q], z + r * SI[q]); return this.height(n, x, z) - m / 8; }; let count = 0;
    for (let p = 0; p < PILE.length; p++) {
      const heaped = p === LAST, L = heaped ? PILE[p] * WIDE : PILE[p], g = L * (p < BIG ? .95 : heaped ? .80 : 1.02), far = p < 7 ? L * .9 : 0, i0 = floor((X0 - far) / g), i1 = floor((X0 + BLOCK + far) / g), j0 = floor((Z0 - far) / g), j1 = floor((Z0 + BLOCK + far) / g), first = H.length, many = p < 3 ? 4 : p < 4 ? 3 : p < BIG ? 2 : 1;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        let x = (i + .1 + .8 * hash(i, j, 111 + p)) * g, z = (j + .1 + .8 * hash(i, j, 121 + p)) * g, best = -1; const M = this.read(n.m, n, x, z, s.m); if (M[1] + M[0] * .8 < 60) continue;
        if (many > 1) for (let q = 0; q < many * many; q++) { const u = (i + (q % many + .5) / many) * g, v = (j + ((q / many | 0) + .5) / many) * g, d = ring(u, v, L * .62); if (d > best) { best = d; x = u; z = v; } }
        if (p < BIG) { const wide = ring(x, z, L * 1.15); best = ring(x, z, L * .62); if (best < L * BUMP[p] || wide > max(best * 1.62, L * .30)) continue; } const D = p < BIG ? best : p < 7 ? ring(x, z, L * .62) : 0;      // where it goes on falling beyond the block, this is only the top of a larger one
        let flat = 9, cx = 0, cy = 0; const y = this.height(n, x, z); for (let q = 0; q < 4; q++) { const d = y - (R[q] + R[q + 4]) / 2; flat = min(flat, d); cx += d * CO[q * 2 % 8]; cy += d * SI[q * 2 % 8]; } if (p < BIG && flat < L * .03) continue;      // a ridge, no block
        const e = p < 7 ? 1 / (L * 2.48) : 0; H.push({ p, x, z, L, D, i, j, turn: p < BIG ? atan2(-cy, -cx) / 2 : hash(i, j, 131 + p) * 2 * PI, long: clamp(hypot(cx, cy) / max(D * 2, .01), 0, 1), gx: (R[0] - R[4] + (R[1] - R[5] + R[7] - R[3]) * .7071) * e, gz: (R[2] - R[6] + (R[1] - R[5] + R[3] - R[7]) * .7071) * e, on: true });
      }
      // Of two that would stand in each other the higher bump stays; a small one gives way to every larger one
      for (let a = first; a < H.length; a++) {
        const A = H[a]; if (first && this.under(A.x, A.z, heaped ? -.10 * L : .14 * L)) A.on = false; if (p < BIG) for (let b = first; b < H.length && A.on; b++) { const B = H[b]; if (b !== a && (B.D > A.D || B.D === A.D && b < a) && hypot(A.x - B.x, A.z - B.z) < L * .72) A.on = false; }
      }
      for (let a = first; a < H.length; a++) {
        const A = H[a], { x, z, i, j } = A; if (!A.on) continue; const h = hash(i, j, 141 + p), h2 = hash(i, j, 151 + p), h3 = hash(i, j, 161 + p), h4 = hash(i, j, 171 + p); A.l = L * mix(.92, 1.12, h) * (1 + (p < 2 ? .2 : .4) * A.long); A.w = L * mix(p < 3 ? .80 : .66, .97, h2) * (1 - .15 * A.long); if (p < 3) A.l *= 1.07; A.ca = cos(A.turn); A.sa = sin(A.turn); if (x < X0 || x >= X0 + BLOCK || z < Z0 || z >= Z0 + BLOCK) continue; if (p >= BIG && h4 > FILL[p]) { A.on = false; continue; } const rare = p < BIG ? h4 : h4 / FILL[p];
        if (p < BIG) { let a = 0, b = 0; const r = max(L * .9, 2); for (let q = 0; q < 8; q += 2) { this.read(n.m, n, x + r * CO[q], z + r * SI[q], s.m); a += s.m[1] / 1020; b += s.m[0] / 1020; } if (a < .40 || a + b < .70) { A.on = false; continue; } }      // a single boulder in the turf, or a hump of the bedrock, keeps the shape of the survey
        this.site(n, x, z, s); const loose = max(s.scree, s.rock * .9), wall = p < 7 ? hypot(A.gx, A.gz) : s.slope; A.on = false; if (s.cut || s.paved > .05 || s.lawn > .1 || s.short > .1 || s.bare > .5 || s.wet > .34 || wall > 1.25 || s.scree < .25 && p >= BIG || rare > step(.30, .75, loose) * (p < BIG ? 2 : 1) * (1 - .7 * s.trees)) continue;
        // The footpath stays clear, and beside it nothing stands higher than a step. Where it is only a trace across the blocks, small ones lie flat in it. No marked stone is buried
        const half = max(A.l, A.w) * .5; if (!heaped && this.taken(x, z, half)) continue; const edge = s.off - half, lies = p >= BIG && s.off < half + .10; if (lies ? s.tread > .45 : edge < .10) continue; if (this.path?.marks.some(m => hypot(m.x - x, m.z - z) < half + .6)) continue;
        const kind = heaped ? -1 : SHAPES[s.wet > .10 ? 1 : 0].findIndex(v => h3 < v); if (heaped && lies) continue;
        let t = L * (p < BIG ? mix(.50, .78, h) : heaped ? .30 : kind < 3 ? mix(.26, .46, h) : kind > 7 ? mix(.60, .92, h) : mix(.42, .80, h)), up = lies ? .08 / t - .1 * h : p < BIG ? min(.16 + .12 * h, (.28 + .24 * h) / t) : heaped ? .72 : .36 + .30 * h2; if (!lies && edge < 1.5) t = min(t, .5 / (.5 + up));
        const lean = lies ? .10 : p < 3 ? .16 : p < BIG ? .30 : .62; if (p > 6) { s.gx = clamp(s.gx, -1, 1); s.gz = clamp(s.gz, -1, 1); } else { s.gx = A.gx; s.gz = A.gz; } s.gx += (h2 - .5) * lean; s.gz += (h4 * 7 % 1 - .5) * lean; const { ca, sa } = A; let gap = 0;
        for (let q = 0; q < 4; q++) { const e = (q < 2 ? A.l : A.w) * (q & 1 ? .40 : -.40), dx = q < 2 ? ca * e : -sa * e, dz = q < 2 ? sa * e : ca * e, d = s.y + s.gx * dx + s.gz * dz - this.height(n, x + dx, z + dz); gap = max(gap, d); } if (p >= BIG) { if (gap > t * (1.1 - up)) continue; } else if (gap > t * (up + .85)) t = min(gap / (up + .85), L);      // no side hangs in the air
        // The colour of the ground there, but of rock and not of what grows between; then the tint of this stone. The largest ones keep the tone of the picture, which shows them
        const u = hash(i, j, 181 + p), tint = TINTS.find(t => u < t[0]), grey = s.c[0] * .3 + s.c[1] * .59 + s.c[2] * .11, own = p < BIG ? .45 : 1, k = mix(.88, tint[4] + (tint[5] - tint[4]) * hash(i, j, 191 + p), own); for (let q = 0; q < 3; q++) c[q] = clamp(mix(grey, s.c[q], .30) * (k * mix(1, tint[q + 1], own)) ** .45, 20, 245);
        A.on = true; put(heaped ? 'rubble' : 'gneiss', x, z, s, A.l, t, A.w, A.turn, h2, c, HEAP, 1, t * (.5 - up) + (p < BIG ? 0 : min(gap * .7, t * .35)), heaped ? h3 * M_.rubble.count | 0 : kind); count++;
      }
      this.settle(first);
    }
    return count > 0;
  }
  // Does a stone of the stream lie there already? It is often the very block that the survey shows as a bump, and two in one place cut through each other. A much larger block stays and swallows the stone
  taken(x, z, r) { const S = this.beds, i = floor(x / 4) + 2048, j = floor(z / 4) + 2048; if (S) for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const k of this.stream.get(a * 4096 + b) ?? []) if (S[k + 2] > r * .7 && hypot(S[k] - x, S[k + 1] - z) < (S[k + 2] + r) * .85) return true; return false; }
  // Does a point lie within a block of the heap (or closer than e to it)?
  under(x, z, e) { const i = (x - this.px) / 2 | 0, j = (z - this.pz) / 2 | 0; if (i < 0 || j < 0 || i >= PLOT || j >= PLOT) return false; for (const B of this.plot[j * PLOT + i]) { const dx = x - B.x, dz = z - B.z; if (hypot((dx * B.ca + dz * B.sa) / B.l, (dz * B.ca - dx * B.sa) / B.w) < .5 + e / B.L) return true; } return false; }
  // Enters the blocks of one size into a map with cells of 2 m, for under()
  settle(first) { for (let a = first; a < this.pile.length; a++) { const B = this.pile[a]; if (!B.on) continue; const r = max(B.l, B.w) * .5 + .8, x1 = min((B.x + r - this.px) / 2 | 0, PLOT - 1), z1 = min((B.z + r - this.pz) / 2 | 0, PLOT - 1); for (let j = max((B.z - r - this.pz) / 2 | 0, 0); j <= z1; j++) for (let i = max((B.x - r - this.px) / 2 | 0, 0); i <= x1; i++) this.plot[j * PLOT + i].push(B); } }
  // Steps of stone where the path climbs, and the painted stones beside it (assets/places/trails.bin). ESTIMATED: no survey shows them
  stairs(n, s, X0, Z0, put, hang) {
    const L = this.path, P = L.p, W = 9, T = s.k3 ??= [0, 0, 0], inside = (x, z) => x >= X0 && x < X0 + BLOCK && z >= Z0 && z < Z0 + BLOCK, seen = new Set();
    for (let z = Z0 + 4; z < Z0 + BLOCK; z += 8) for (let x = X0 + 4; x < X0 + BLOCK; x += 8) { const c = L.cell(x, z); if (c < 0) continue; for (let j = L.at[c]; j < L.at[c + 1]; j++) seen.add(L.list[j]); }
    for (const i of seen) {
      const a = i * W, b = a + W, kind = P[a + 8] & 7, ex = P[b] - P[a], ez = P[b + 1] - P[a + 1], l = hypot(ex, ez) || 1, tx = ex / l, tz = ez / l, steep = P[a + 7]; if (kind < 2 || P[a + 8] & 16) continue;
      // Somebody laid them where the ground washes out: a few steps in a row, then beaten earth again. Points lie 1 m apart, so i runs along the way
      const flight = step(.50, .60, noise(i * .15, .5, 106) + .35 * (min(steep, .6) - .42) + (kind === 2 ? 0 : -.05)) * step(.18, .30, steep), n2 = steep > .40 ? 2 : 1;
      for (let q = 0; q < n2; q++) {
        const h = hash(i, q, 101), h2 = hash(i, q, 102), h3 = hash(i, q, 103); if (h2 > max(flight * .74, .05 * step(.10, .25, steep))) continue; const t = (q + .5 + .75 * (h - .5)) / n2, X = P[a] + ex * t, Z = P[a + 1] + ez * t; if (!inside(X, Z)) continue;
        this.site(n, X, Z, s); if (s.cut || s.tread < .3 || s.wet > .5) continue; const gx = s.gx, gz = s.gz, along = gx * tx + gz * tz, across = gz * tx - gx * tz, up = min(abs(along), .8), wide = P[a + 2] * 2 * (.80 + .40 * h3), parts = wide < .52 || h < .55 ? 1 : 2, share = .34 + .32 * hash(i, q, 110), stain = 1 - .34 * s.trees, e = clamp(s.lum * 255, 100, 150), Y = s.y; let at = -wide / 2 + (hash(i, q, 107) - .5) * .12;
        for (let k = 0; k < parts; k++) {       // one long stone or two unequal ones beside each other, each a little out of line and level
          const r = hash(i * 7 + k, q, 108), r2 = hash(i * 7 + k, q, 109), w = wide * (parts > 1 ? k ? 1 - share : share : 1), deep = min(.25 + .15 * r2, w * .95), high = up * deep + .10 + .05 * r, off = at + w / 2, go = (r2 - .5) * .10, x = X - tz * off + tx * go, z = Z + tx * off + tz * go, g = (.84 + .30 * r) * stain; at += w * .97;
          T[0] = min(mix(e, 138, .6) * g * 1.03, 235); T[1] = min(mix(e, 132, .6) * g, 235); T[2] = min(mix(e, 119, .6) * g * .95, 235);
          // level along the way, leaning with the ground across it; the upper edge flush with the earth, the front free
          s.gx = tx * along * .12 - tz * across * .8; s.gz = tz * along * .12 + tx * across * .8; s.y = Y + across * off + along * go; put('slab', x, z, s, w * 1.02, high, deep, atan2(tx, -tz) + (r - .5) * .22, r2, T, WORN, 1, high * .5 - .008 - .012 * r - up * deep * .26, STEP[r * 977 % 1 * STEP.length | 0]);
        }
        s.gx = gx; s.gz = gz; s.y = Y;
      }
    }
    for (const m of L.marks) if (inside(m.x, m.z)) {
      this.site(n, m.x, m.z, s); if (s.cut || s.wet > .5) continue; const gap = min(hang(m.x, m.z, m.l, m.w, m.turn), .3); let h = max(m.h * 1.2, .46); for (let k = 0; k < 3; k++) T[k] = m.c[k]; h = max(h, gap * 1.6); const e = hash(m.x * 10, m.z * 10, 104); h *= 1.12; put(m.w > .55 ? 'block' : 'slab', m.x, m.z, s, m.l, h, m.w, m.turn, e, T, floor(m.face / (2 * PI) * 200) / 255, 1, min(gap * .8, h * .3) - h * .06, m.w > .55 ? [2, 3, 4][e * 3 | 0] : [0, 4, 6][e * 3 | 0]);      // the weight of a stone is not used for its colour: below 1 it is the side that carries the mark (200 steps to a turn)
    }
  }
  // Share of the ground that turf covers here, 0..1
  sward(s, x, z) {
    if (s.cut) return 0; for (const m of this.signs) if (hypot(m.x + cos(m.face) * (.30 + m.w * .5) - x, m.z + sin(m.face) * (.30 + m.w * .5) - z) < .42) return .08; let g = s.turf * .96 + (s.scree * .16 + s.rock * .03) * s.open + s.trees * .30; g *= 1 - .60 * s.shrub; g *= 1 - s.stone; if (s.wet > .75) g *= step(1, .75, s.wet);
    g = max(g, s.short * .97 * (1 - s.stone), s.lawn * mix(.55, 1, step(.30, .52, noise(x * .85 + 3, z * .85, 5) * .65 + noise(x * 2.9, z * 2.9, 6) * .35))) * (1 - s.bare); g *= mix(1, step(.12, .34, noise(x * 1.7, z * 1.7, 4)), .30 * (1 - s.lawn)); if (s.paved > 0) g *= mix(1, .30 * step(.56, .72, noise(x * 3.1, z * 3.1, 7)), s.paved); if (s.off < .9) { const mid = s.tread < .75 ? 1 : 0; g *= (1 - s.tread) * (1 - .30 * s.worn * mid); } return s.slope > 1.6 ? g * step(2.8, 1.6, s.slope) : g;
  }
  // Which tuft, how large, which way
  kind(s, x, z, cx, cz, i) {
    const C = this.classes, r = hash(cx * 131 + i, cz, 5), r2 = hash(cx * 131 + i, cz, 6), alpine = step(1560, 1760, s.y), big = noise(x * .31, z * .31, 11), mid = noise(x * .95, z * .95, 12), T = this.t ??= { variant: 0, size: 1, yaw: 0 }; let c, size;
    const flow = noise(x * .42, z * .42, 21) * 2 * PI * 1.6, down = min(s.slope * 1.9, 1.15) / max(s.slope, 1e-3), vx = -s.gx * down + cos(flow) * .55, vz = -s.gz * down + sin(flow) * .55; T.yaw = atan2(vz, vx) + (r2 - .5) * 1.5;
    if (s.paved > .4) { c = C.lawn; size = .55 + .5 * r2; }
    else if (s.short > .5) { c = r < .93 ? C.lawn : C.fine; size = c === C.fine ? .7 : .95 + .6 * mid; }
    else if (s.lawn > .5) { c = r < .985 ? C.lawn : C.culm; size = c === C.culm ? .30 : 1 + .5 * mid * mid; }
    else if (s.straw > .4) { c = r < .62 ? C.thatch : r < .74 ? C.culm : r < .94 ? C.fine : C.meadow; size = c === C.culm ? .85 + .3 * r2 : .95 + .6 * mid; }
    else if (s.trees > .55) { c = r < .55 ? C.thatch : r < .8 ? C.fine : C.broad; size = .7 + .4 * mid; }
    else if (r < .018 + .034 * big) { c = C.culm; size = mix(1, .85, alpine) * (.75 + .5 * r2); }
    else if (r < .20) { c = C.thatch; size = .9 + .6 * mid; }
    else if (s.wet > .35 && r < .75) { c = C.sedge; size = .75 + .5 * mid; }
    else if (r2 < alpine) {
      const red = noise(x * .55 + 7, z * .55, 13), lush = noise(x * .23, z * .23, 14) * .6 + mid * .4;
      if (red > .74 && r < .60) { c = C.rust; size = .85 + .55 * mid; } else if (lush > .60 && r < .60) { c = C.broad; size = .70 + .45 * mid; } else { c = C.fine; size = .72 + .75 * mid; }
      size *= mix(1, .55, step(2150, 2450, s.y));
    } else { c = r < .82 ? C.meadow : r < .92 ? C.broad : C.fine; size = .70 + .65 * mid; }
    size *= .82 + .36 * r2; size *= mix(1, .55, (s.rock * .7 + s.scree * .5) * s.open) * mix(1, .8, s.shrub); size *= 1 - .62 * s.graze * (1 - max(s.lawn, s.short)); if (s.off < .9) size *= (1 - .62 * s.worn) * (1 - .45 * s.tread); T.variant = c.first + (hash(cx * 131 + i, cz, 8) * c.count | 0); T.size = min(size, 2.5); return T;
  }
}
const PLOT = 20, CO = [0, 1, 2, 3, 4, 5, 6, 7].map(q => cos(q * PI / 4)), SI = [0, 1, 2, 3, 4, 5, 6, 7].map(q => sin(q * PI / 4));      // cells of 2 m along each side of the map of a pile; eight directions
// Signed distance to a polygon [[x, z], ...]: negative inside
export function away(P, x, z) {
  let d = 1e18, inside = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const ax = P[j][0], az = P[j][1], bx = P[i][0], bz = P[i][1], ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1), dx = x - ax - ex * t, dz = z - az - ez * t; d = min(d, dx * dx + dz * dz);
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  d = sqrt(d); return inside ? -d : d;
}
