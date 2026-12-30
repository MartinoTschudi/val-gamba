// Brings a hut from the network into GPU memory without holding up a frame: workers read and compress, the main thread sends a few megabytes per frame.
// Pictures arrive twice: first small levels of everything (within about a second), then the fine ones.
import * as THREE from 'three'; import { formatsOf, PLAIN } from '../gpu/phoneblocks.js';

const LIMIT = { high: { top: 4096, bytes: 560e6, first: 1024, frame: 5e6 }, medium: { top: 2048, bytes: 220e6, first: 512, frame: 2.5e6 }, low: { top: 1024, bytes: 60e6, first: 256, frame: 1.2e6 } };

class Workers {                                              // two workers, or the main thread where workers are not allowed
  constructor(n = 3) { this.n = n; this.list = []; this.wait = new Map(); this.queue = []; this.id = 0; }
  // rank: 2 = somebody is on the way there, 1 = first pictures, 0 = fine pictures, which always leave one worker free for the rest
  run(msg, rank = 2) { return new Promise((ok, no) => { const j = { msg, rank, ok, no }, i = this.queue.findIndex(q => q.rank < rank); i < 0 ? this.queue.push(j) : this.queue.splice(i, 0, j); this.next(); }); }
  spawn() { try { const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); w.free = true; w.onmessage = e => { const j = this.wait.get(e.data.id); this.wait.delete(e.data.id); w.free = true; this.next(); e.data.error ? j.no(new Error(e.data.error)) : j.ok(e.data.ok); }; w.onerror = e => { e.preventDefault?.(); this.broken = true; if ((this.lost = (this.lost ?? 0) + 1) < 6) setTimeout(() => { this.broken = false; this.next(); }, 2000);      /* perhaps only its script got lost */ this.list = this.list.filter(x => x !== w); for (const j of [...this.wait.values()].filter(j => j.w === w)) { this.wait.delete(j.id); this.queue.unshift(j); } this.next(); }; this.list.push(w); return w; } catch { this.broken = true; return null; } }
  async next() {
    while (this.queue.length) {
      const idle = this.list.filter(w => w.free).length + (this.broken ? 0 : this.n - this.list.length); if (this.queue[0].rank === 0 && this.n > 1 && idle < 2 && !(this.broken && !this.list.length)) return;
      let w = this.list.find(w => w.free) || (!this.broken && this.list.length < this.n ? this.spawn() : null);
      if (w) { const j = this.queue.shift(); j.id = ++this.id; j.w = w; w.free = false; this.wait.set(j.id, j); w.postMessage({ id: j.id, ...j.msg }); }       // no transfer: a job may have to run again
      else if (this.broken && !this.list.length) { if (this.busy) return; this.busy = true; const j = this.queue.shift(); try { const [{ readHut }, { makeMaps }] = await Promise.all([import('./glb.js'), import('./pixels.js')]); if (j.msg.cmd === 'glb') { const { bytes } = await import('../core/bytes.js'); j.ok(readHut(await bytes(j.msg.url))); } else j.ok(await makeMaps(j.msg.job)); } catch (e) { j.no(e); } this.busy = false; }
      else return;
    }
  }
  dispose() { for (const w of this.list) w.terminate(); this.list = []; }
}

export class Store {
  constructor(renderer, quality) {
    this.renderer = renderer; const gl = this.gl = renderer.getContext(); this.workers = new Workers(quality === 'low' ? 1 : (navigator.hardwareConcurrency || 4) > 9 ? 5 : 3); this.tasks = []; this.setQuality(quality); this.aniso = gl.getExtension('EXT_texture_filter_anisotropic'); this.most = this.aniso ? gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1;      // asked once: every question to the graphics chip waits until it has caught up, up to 200 ms
    const pack = formatsOf(gl); this.bc = { colour: pack.colour, pair: pack.pair }; this.f = { colour: pack.f.colour, orm: pack.f.plain, bump: pack.f.pair };
    const flat = (r, g, b, srgb) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }; this.plain = { colour: flat(255, 255, 255, true), bump: flat(128, 128, 255), orm: flat(255, 255, 255) };
  }
  setQuality(q) { this.quality = q; this.limit = LIMIT[q]; }
  get busy() { return this.tasks.length > 0 || this.workers.wait.size > 0 || this.workers.queue.length > 0; }
  // Work for the graphics chip, in steps; called once per frame. all = finish now (for tests)
  // In small pieces, because a large one can block the page for 20 ms; while the camera moves only a little per picture
  pump(all, moving = false) { let left = all ? 1e12 : moving ? Math.min(this.limit.frame, 1.5e6) : this.limit.frame; const t0 = performance.now(), ms = moving ? 1.2 : 2.5; while (this.tasks.length && left > 0 && (all || performance.now() - t0 < ms)) { const t = this.tasks[0]; if (t.dead) { this.tasks.shift(); continue; } left -= t.step(Math.min(left, all ? 4e6 : 5e5)); if (t.done) { this.tasks.shift(); t.after?.(); } } }

  // ---- Buffers: filled through COPY_WRITE, which leaves every vertex array alone ----
  // (an index buffer has to be introduced as one first, in a vertex array of our own)
  buffer(data, owner, index) {
    const gl = this.gl, b = gl.createBuffer(); owner.buffers.push(b); if (index) { const old = gl.getParameter(gl.VERTEX_ARRAY_BINDING); gl.bindVertexArray(this.vao ??= gl.createVertexArray()); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bindVertexArray(old); } let at = 0; const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    this.tasks.push({ get dead() { return owner.dead; }, done: false, step(n) { gl.bindBuffer(gl.COPY_WRITE_BUFFER, b); if (at === 0) gl.bufferData(gl.COPY_WRITE_BUFFER, bytes.length, gl.STATIC_DRAW); n = Math.min(Math.max(n & ~3, 65536), bytes.length - at); gl.bufferSubData(gl.COPY_WRITE_BUFFER, at, bytes, at, n); gl.bindBuffer(gl.COPY_WRITE_BUFFER, null); at += n; if (at >= bytes.length) this.done = true; return n; } });
    return b;
  }
  geometry(p, owner) {
    const gl = this.gl, g = new THREE.BufferGeometry(), n = p.position.length / 3, A = THREE.GLBufferAttribute, wide = p.index instanceof Uint32Array;
    g.setAttribute('position', new A(this.buffer(p.position, owner), gl.FLOAT, 3, 4, n)); g.setAttribute('normal', new A(this.buffer(p.normal, owner), gl.SHORT, 4, 2, n, true)); g.setAttribute('uv', new A(this.buffer(p.uv, owner), gl.FLOAT, 2, 4, n)); g.setAttribute('bake', new A(this.buffer(p.bake, owner), gl.UNSIGNED_SHORT, 4, 2, n, true));
    g.setIndex(new A(this.buffer(p.index, owner, true), wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 1, wide ? 4 : 2, p.index.length)); const b = p.box, c = new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2); g.boundingSphere = new THREE.Sphere(c, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2); return g;
  }
  // ---- Pictures ----
  texture(kind, n, owner, compressed) {
    const gl = this.gl, st = this.renderer.state, t = gl.createTexture(), T = gl.TEXTURE_2D, levels = Math.log2(n) + 1; owner.textures.push(t); st.activeTexture(gl.TEXTURE0); st.bindTexture(T, t);
    const f = compressed ? this.f[kind] : kind === 'colour' && !PLAIN.PLAIN ? gl.SRGB8_ALPHA8 : kind === 'bump' ? gl.RG8 : gl.RGBA8; gl.texStorage2D(T, levels, f, n, n); gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.REPEAT); gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (this.aniso) gl.texParameterf(T, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(this.quality === 'high' ? 8 : 4, this.most)); gl.texParameteri(T, gl.TEXTURE_BASE_LEVEL, levels - 1); st.unbindTexture(); const e = new THREE.ExternalTexture(t); e.needsUpdate = false; return { t, e, n, levels, f: compressed ? f : 0, kind, low: levels };
  }
  // Sends one level in strips; when it is complete the texture may use it. Levels must come from small to large.
  send(tex, size, data, owner) {
    const gl = this.gl, st = this.renderer.state, T = gl.TEXTURE_2D, l = Math.log2(tex.n / size), ch = tex.kind === 'bump' ? 2 : 4, bytes = new Uint8Array(data), rows = tex.f ? Math.max(1, size >> 2) : size, per = bytes.length / rows; let row = 0;
    this.tasks.push({ get dead() { return owner.dead; }, done: false, step(n) {
      n = bytes.length <= 1.5e6 ? rows : Math.min(Math.max(1, Math.floor(n / per)), rows - row); st.activeTexture(gl.TEXTURE0); st.bindTexture(T, tex.t); st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 1); st.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); const part = bytes.subarray(row * per, (row + n) * per);
      if (tex.f) gl.compressedTexSubImage2D(T, l, 0, row * 4, size, Math.min(n * 4, size - row * 4), tex.f, part); else gl.texSubImage2D(T, l, 0, row, size, n, ch === 2 ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, part);
      row += n; if (row >= rows) { this.done = true; tex.low = Math.min(tex.low, l); gl.texParameteri(T, gl.TEXTURE_BASE_LEVEL, tex.low); } st.unbindTexture(); return n * per; } });
  }
  // All pictures of a hut. materials[i].set(kind, texture) is called as soon as there is something to show. Resolves when the small levels are up; .fine when all are.
  async pictures(hut, owner, set) {
    const { limit, bc } = this, jobs = [], info = new Map(), size = async i => { if (!info.has(i)) { const w = widthOf(hut.images[i].bytes); if (w) { info.set(i, w); return w; } const b = await createImageBitmap(new Blob([hut.images[i].bytes], { type: hut.images[i].type })); info.set(i, b.width); b.close(); } return info.get(i); };
    for (const [k, m] of hut.materials.entries()) {
      const M = m.maps; if (!hut.parts.some(p => p.material === k)) continue; const list = [M.base, M.normal, M.orm, M.ao].filter(i => i != null); if (!list.length) continue; let n = 0; for (const i of list) n = Math.max(n, await size(i)); n = 2 ** Math.round(Math.log2(n)); jobs.push({ k, m, M, n: Math.min(n, limit.top), cut: m.mask > 0 });
    }
    const cost = j => j.n * j.n * 1.334 * ((j.M.base != null ? (this.bc.colour && !j.cut ? 1 : 4) : 0) + (j.M.normal != null ? (this.bc.pair ? 1 : 2) : 0) + (this.bc.colour ? 1 : 4)); let sum = jobs.reduce((s, j) => s + cost(j), 0);
    while (sum > limit.bytes && jobs.length) { const big = jobs.reduce((a, b) => b.n > a.n ? b : a); if (big.n <= 256) break; sum -= cost(big); big.n >>= 1; sum += cost(big); } owner.bytes = sum; if (owner.dead) return;
    const run = async (j, from, to) => {
      const im = i => i == null ? null : hut.images[i], same = j.M.ao === j.M.orm && j.M.ao != null, out = await this.workers.run({ cmd: 'maps', job: { top: from, from, to, colour: im(j.M.base), bump: im(j.M.normal), orm: im(j.M.orm), ao: same ? null : im(j.M.ao), sameAo: same, rough: j.m.rough, cut: j.cut, bc } }, from > limit.first ? 0 : 1); if (owner.dead) return;
      // Each round has textures of exactly its own size. One reserved at full size and drawn before its large levels were there was filled with zeros by the browser at that moment: 100 ms and more without a new picture, just as the hut appeared
      const fine = from > limit.first, made = {}, old = j.tex; for (const kind of ['colour', 'bump', 'orm']) if (out[kind]) {
        const tex = made[kind] = this.texture(kind, from, owner, kind === 'bump' ? bc.pair : bc.colour && !(kind === 'colour' && j.cut)), all = { ...(fine ? j.small?.[kind] : null), ...out[kind] }; if (j.n > from) (j.small ??= {})[kind] = out[kind]; for (const n of Object.keys(all).map(Number).sort((a, b) => a - b)) this.send(tex, n, all[n], owner); }
      await new Promise(ok => this.tasks.push({ done: true, step: () => 0, after: ok, dead: false })); if (fine) j.small = null; if (owner.dead) return; j.tex = { ...old, ...made }; set(j.k, Object.fromEntries(Object.entries(j.tex).map(([a, t]) => [a, t.e])));
      for (const k in made) if (old?.[k]) { const t = old[k].t; owner.textures = owner.textures.filter(q => q !== t); this.gl.deleteTexture(t); }
    };
    await Promise.all(jobs.map(j => run(j, Math.min(j.n, limit.first), 1)));
    owner.fine = Promise.all(jobs.filter(j => j.n > limit.first).map(j => run(j, j.n, limit.first * 2))).then(() => { hut.images = null; owner.complete = true; }).catch(e => console.warn('huts: fine pictures missing', e.message));
  }
  free(owner) { owner.dead = true; const gl = this.gl; for (const b of owner.buffers) gl.deleteBuffer(b); for (const t of owner.textures) gl.deleteTexture(t); owner.buffers = []; owner.textures = []; }
  dispose() { this.workers.dispose(); for (const t of Object.values(this.plain)) t.dispose(); }
}
// Width of a picture from its first bytes (WebP, PNG, AVIF): to decode forty large pictures only for that takes seconds. 0 = unknown
function widthOf(bytes) {
  const b = new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, Math.min(bytes.byteLength, 600)), is = (at, t) => [...t].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (is(0, 'RIFF') && is(8, 'WEBP')) return is(12, 'VP8X') ? 1 + (b[24] | b[25] << 8 | b[26] << 16) : is(12, 'VP8L') ? 1 + (b[21] | (b[22] & 63) << 8) : is(12, 'VP8 ') ? (b[26] | b[27] << 8) & 16383 : 0;
  if (is(1, 'PNG')) return b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]; if (is(4, 'ftypavif')) for (let i = 12; i < b.length - 12; i++) if (is(i, 'ispe')) return b[i + 8] << 24 | b[i + 9] << 16 | b[i + 10] << 8 | b[i + 11]; return 0;
}
