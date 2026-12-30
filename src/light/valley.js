// Shadows of the mountains and of the forest for any sun direction.
// For every place the map holds the height below which the sun is hidden: S(p) = max over all distances d towards the sun of  H(p + d) - d tan(e) - d^2 / 2R.
// Materials compare their own height with it, so edges stay sharp at any zoom, and the distance d to the edge gives the penumbra of a sun 0.53 degrees wide.
// Close edges are found by marching the 2 m map, distant ones by doubling (each pass looks twice as far as the one before), level by level out to 131 km.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';
import { FULL, RINGS, PLACE_GLSL, CORE_MIN, CORE_SIZE } from './maps.js';
import { CURVE_RADIUS } from '../core/frame.js';

const f = x => { const s = String(+(+x).toPrecision(9)); return /[.e]/.test(s) ? s : s + '.0'; };
const COMMON = PLACE_GLSL + /* glsl */`
uniform sampler2DArray uGround; uniform sampler2D uCover; uniform vec2 uToSun; uniform float uTan, uBare; uniform bool uSmooth;      // uBare: thickets up to this height (m) have lost their leaves
const float BEND = ${f(0.5 / CURVE_RADIUS)};
float heightTexel(vec3 uv) {
  if (uSmooth) return textureLod(uGround, uv, 0.0).r;
  vec2 s = vec2(textureSize(uGround, 0).xy), p = uv.xy * s - 0.5, k = floor(p), t = p - k; ivec3 i = ivec3(ivec2(k), int(uv.z + 0.5));
  return mix(mix(texelFetch(uGround, i, 0).r, texelFetch(uGround, i + ivec3(1, 0, 0), 0).r, t.x), mix(texelFetch(uGround, i + ivec3(0, 1, 0), 0).r, texelFetch(uGround, i + ivec3(1, 1, 0), 0).r, t.x), t.y);
}
float ring(vec2 p) { float r; return heightTexel(vec3(ltRingUv(p, r), 1)); }
float ground(vec2 p) { return ltInCore(p) ? heightTexel(vec3(ltCoreUv(p), 0)) : ring(p); }
float forest(vec2 p) { if (!ltInCore(p)) return 0.0; float h = textureLod(uCover, ltCoreUv(p), 0.0).r * 51.0; return h * smoothstep(uBare - 1.5, uBare + 1.5, h + 1.5); }
// The sun stands higher the further one goes towards it: the earth is round
float tanAt(vec2 p) { return uTan + dot(p, uToSun) * ${f(1 / CURVE_RADIUS)} * (1.0 + uTan * uTan); }
`;
// Distant edges. Grid: uBox = corner and size in m.
const FAR0_FS = COMMON + /* glsl */`
uniform vec4 uBox; uniform float uStart, uStep; out vec4 o;
void main() {
  vec2 p = uBox.xy + vUv * uBox.zw; float t = tanAt(p); vec2 s = vec2(-1e5, uStart);
  for (int j = 0; j < 4; j++) { float d = uStart + float(j) * uStep; vec2 q = p + uToSun * d; float h = (uStep < 10.0 ? ground(q) + 0.8 * forest(q) : ring(q)) - d * t - d * d * BEND; if (h > s.x) s = vec2(h, d); }
  o = vec4(s, 0, 1);
}`;
const FAR1_FS = COMMON + /* glsl */`
uniform vec4 uBox; uniform float uJump; uniform sampler2D uFrom; out vec4 o;
vec2 from(vec2 uv) { if (uSmooth) return textureLod(uFrom, uv, 0.0).rg; vec2 s = vec2(textureSize(uFrom, 0)), p = uv * s - 0.5, k = floor(p), t = p - k; ivec2 i = ivec2(k); return mix(mix(texelFetch(uFrom, i, 0).rg, texelFetch(uFrom, i + ivec2(1, 0), 0).rg, t.x), mix(texelFetch(uFrom, i + ivec2(0, 1), 0).rg, texelFetch(uFrom, i + ivec2(1, 1), 0).rg, t.x), t.y); }
void main() {
  vec2 p = uBox.xy + vUv * uBox.zw, a = texelFetch(uFrom, ivec2(gl_FragCoord.xy), 0).rg, uv = vUv + uToSun * uJump / uBox.zw, e = 1.0 / vec2(textureSize(uFrom, 0));
  if (all(greaterThan(uv, e)) && all(lessThan(uv, 1.0 - e))) { vec2 b = from(uv); b.x -= uJump * tanAt(p) + uJump * uJump * BEND; b.y += uJump; if (b.x > a.x) a = b; }
  o = vec4(a, 0, 1);
}`;
// Edges close by, joined with what the coarser levels found. Writes height of the shadow above the ground and distance / 4.
const FINE_FS = COMMON + /* glsl */`
uniform int uKind; uniform sampler2D uFar[4]; uniform vec4 uFarBox[4]; uniform float uCell, uDivide; out vec4 o;   // uKind: 0 mountains in the core, 1 forest in the core, 2 rings
vec2 farAt(int k, vec2 p) {
  vec2 uv = (p - uFarBox[k].xy) / uFarBox[k].zw; if (any(lessThan(uv, vec2(0.002))) || any(greaterThan(uv, vec2(0.998)))) return vec2(-1e5, 1.0);
  #define TAP(T) if (uSmooth) return textureLod(T, uv, 0.0).rg; else { vec2 s = vec2(textureSize(T, 0)), q = uv * s - 0.5, c = floor(q), t = q - c; ivec2 i = ivec2(c); return mix(mix(texelFetch(T, i, 0).rg, texelFetch(T, i + ivec2(1, 0), 0).rg, t.x), mix(texelFetch(T, i + ivec2(0, 1), 0).rg, texelFetch(T, i + ivec2(1, 1), 0).rg, t.x), t.y); }
  if (k == 0) { TAP(uFar[0]) } if (k == 1) { TAP(uFar[1]) } if (k == 2) { TAP(uFar[2]) } TAP(uFar[3])
}
void join(inout vec2 s, vec2 b) { if (b.x > s.x) s = b; }
// Level k from outside the next finer one. Its nearer finds only count where they lie beyond the edge of the finer map: inside, the finer map knows better, and beyond it nobody else looks.
void joinFar(inout vec2 s, int k, vec2 p) {
  vec2 b = farAt(k, p); if (b.y < (k == 1 ? 768.0 : k == 2 ? 5200.0 : 25000.0)) { vec2 u = (p + uToSun * b.y - uFarBox[k - 1].xy) / uFarBox[k - 1].zw; if (all(greaterThan(u, vec2(0.004))) && all(lessThan(u, vec2(0.996)))) return; }
  join(s, b);
}
void main() {
  vec2 px = gl_FragCoord.xy * uDivide, s = vec2(-1e5, 10.0), p; float h, t;
  if (uKind == 2) {
    int k = px.y < 2048.0 ? 0 : px.x < 1024.0 ? 1 : 2; if (px.x >= 2048.0) { o = vec4(0); return; } float r = k == 0 ? 8.0 : k == 1 ? 64.0 : 256.0; p = (px - (k == 0 ? vec2(0) : k == 1 ? vec2(0, 2048) : vec2(1024, 2048))) * r - r * (k == 0 ? 1024.0 : 512.0);
    float d = 1.6 * r * uDivide, end = k == 0 ? 800.0 : k == 1 ? 5400.0 : 26000.0; h = heightTexel(vec3(px / LT_FULL, 1)); t = tanAt(p);
    for (int i = 0; i < 44 && d < end; i++) { float y = (k == 0 ? ground(p + uToSun * d) : ring(p + uToSun * d)) - d * t - d * d * BEND; if (y > s.x) s = vec2(y, d); d = max(d + r, d * 1.07); }
    if (k < 1) joinFar(s, 1, p); if (k < 2) joinFar(s, 2, p); joinFar(s, 3, p);
  } else {
    p = vec2(${f(CORE_MIN[0])}, ${f(CORE_MIN[1])}) + px * 2.0; h = heightTexel(vec3(px / LT_FULL, 0)); t = tanAt(p); float d = uKind == 0 ? 1.5 * uCell : 1.4 * uCell, end = uKind == 0 ? 100.0 : min(100.0, 62.0 / max(t, 0.3));
    if (uKind == 1) s = vec2(h - 400.0, 0.0);
    for (int i = 0; i < 64 && d < end; i++) {
      vec2 q = p + uToSun * d; float y;
      if (uKind == 0) { y = ground(q) - d * t; if (y > s.x) s = vec2(y, d); d = d < 32.0 ? d + uCell : d * 1.06; }
      else { float c = forest(q); if (c > 1.0) { y = ground(q) + c - d * t; if (y > s.x) s = vec2(y, d); } d += d < 48.0 ? uCell : 1.5 * uCell; }
    }
    if (uKind == 0) { join(s, farAt(0, p)); joinFar(s, 1, p); joinFar(s, 2, p); joinFar(s, 3, p); }
  }
  o = vec4(clamp(s.x - h, -1000.0, 8000.0), s.y * 0.25, 0, 1);
}`;

export class ValleyShadow {
  constructor(renderer, ground, quality) {
    this.renderer = renderer; this.ground = ground; this.shown = this; this.div = ground.div; const div = ground.div, U = v => ({ value: v }), smooth = ground.smooth, o = { type: THREE.FloatType, format: THREE.RGFormat, ...(smooth ? { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } : {}) };
    this.map = new THREE.WebGLArrayRenderTarget(ground.w, ground.h, 3, { type: THREE.HalfFloatType, format: THREE.RGFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace });
    const shared = this.shared = { uGround: U(ground.height), uCover: U(ground.cover), uToSun: U(new THREE.Vector2(0, -1)), uTan: U(1), uSmooth: U(smooth), uBare: U(0) };
    // Levels of distant edges: grid, cell (m), first and last distance (m)
    const ringBox = i => new THREE.Vector4(-RINGS[i].half, -RINGS[i].half, 2 * RINGS[i].half, 2 * RINGS[i].half), n = 1024 / div;
    this.levels = [
      { w: FULL[0] / 2 / div, h: FULL[1] / 2 / div, box: new THREE.Vector4(...CORE_MIN, ...CORE_SIZE), step: 4 * div, start: 96, end: 800 },
      { w: n, h: n, box: ringBox(0), step: 8 * div, start: 96, end: 5400 }, { w: n, h: n, box: ringBox(1), step: 64 * div, start: 768, end: 26000 }, { w: n, h: n, box: ringBox(2), step: 256 * div, start: 5200, end: 170000 }];
    for (const l of this.levels) { l.rt = [target(l.w, l.h, o), target(l.w, l.h, o)]; l.jumps = []; for (let j = 4; j * l.step < l.end - l.start; j *= 2) l.jumps.push(j * l.step); l.out = l.rt[l.jumps.length % 2]; }
    this.far0 = new Pass(FAR0_FS, { ...shared, uBox: U(new THREE.Vector4()), uStart: U(0), uStep: U(0) }); this.far1 = new Pass(FAR1_FS, { ...shared, uBox: U(new THREE.Vector4()), uJump: U(0), uFrom: U(null) });
    this.fine = new Pass(FINE_FS, { ...shared, uKind: U(0), uFar: U(this.levels.map(l => l.out.texture)), uFarBox: U(this.levels.map(l => l.box)), uCell: U(2 * (ground.step ?? div)), uDivide: U(div) });
    // One round of work in pieces of similar cost: distant levels from the outside in, then the maps in strips.
    this.jobs = [() => { this.#far(3); this.#far(2); }, () => this.#far(1), () => this.#far(0)]; const S = quality === 'high' ? 10 : 4; for (let k = 0; k < 3; k++) for (let i = 0; i < S; i++) this.jobs.push(() => this.#strip(k, i, S));
    this.next = this.jobs.length; this.drawn = null; this.want = new THREE.Vector3(); this.passes = [this.far0, this.far1, this.fine];
  }
  #far(i) {
    const l = this.levels[i], a = this.far0.uniforms, b = this.far1.uniforms, r = this.renderer; a.uBox.value = b.uBox.value = l.box; a.uStart.value = l.start; a.uStep.value = l.step; this.far0.render(r, l.rt[0]);
    l.jumps.forEach((j, k) => { b.uJump.value = j; b.uFrom.value = l.rt[k % 2].texture; this.far1.render(r, l.rt[(k + 1) % 2]); });
  }
  #strip(layer, i, n) { const m = this.map; this.fine.uniforms.uKind.value = layer; m.scissorTest = true; m.scissor.set(0, Math.floor(m.height * i / n), layer === 2 ? Math.ceil(m.width * 0.8) : m.width, Math.ceil(m.height / n)); this.fine.render(this.renderer, m, layer); }
  // leaves: share of the leaves on bushes, 0 in winter
  season(leaves) { this.leaves = leaves; const b = Math.round(4 * (1 - leaves)) || 0; if (b === this.shared.uBare.value) return; this.shared.uBare.value = b; if (this.drawn) this.drawn.set(0, -1, 0); this.next = this.jobs.length; }
  // sun: unit vector. Draws what is due: everything at once (all), or a few pieces per frame when the sun has moved by more than a fraction of its own width. The map to use afterwards is shown.map.
  // While somebody turns the clock, all pieces in every picture took 20 to 25 ms, and spread over several pictures neighbouring strips would show different moments: steps in the edges of the shadows when the sun is low.
  // So a map of half the size (looked up in steps as fine as ever, or the woods turn brighter) is drawn whole in each picture meanwhile; the full one follows as soon as the sun rests, and is shown when it is complete.
  // The coarser map of medium and low takes 3 ms and gains nothing by it
  update(sun, all = false, pieces = 1) {
    const now = performance.now(), last = this.movedAt ?? -1e9, moved = !this.seen || this.seen.distanceToSquared(sun) > 1e-12; (this.seen ??= new THREE.Vector3()).copy(sun); if (moved) this.movedAt = now;
    if (this.div === 1 && !this.quick) { const g = this.ground; this.quick = new ValleyShadow(this.renderer, { height: g.height, cover: g.cover, smooth: g.smooth, div: 2, step: 1, w: g.w / 2, h: g.h / 2 }, 'half'); this.quick.draw(sun, Infinity); }      // while the page loads, not in the first picture of a drag
    const far = this.drawn ? this.drawn.angleTo(sun) : 9, turning = this.div === 1 && this.drawn && now - this.movedAt < 80 && (this.shown !== this || far > 0.02) && (!all || now - last < 600);
    if (turning) {
      if (!moved && this.shown !== this) return false; const q = this.quick;
      q.season(this.leaves ?? 1); q.draw(sun, Infinity); this.shown = q; this.next = this.jobs.length; this.drawn.set(0, -1, 0); return true;
    }
    if (this.next >= this.jobs.length && far < 4e-4) return false; const back = this.shown !== this, n = all ? Infinity : back ? Math.ceil(this.jobs.length / 3) : far > 0.02 ? Infinity : pieces; if (back && this.want.distanceToSquared(sun) > 1e-12) this.next = this.jobs.length;
    this.draw(sun, n); if (this.next >= this.jobs.length) this.shown = this; return true;
  }
  draw(sun, n) {
    if (this.next >= this.jobs.length) { this.next = 0; this.want.copy(sun); this.drawn ??= new THREE.Vector3(); const l = Math.hypot(sun.x, sun.z) || 1; this.shared.uToSun.value.set(sun.x / l, sun.z / l); this.shared.uTan.value = sun.y / l; }
    for (let i = 0; i < n && this.next < this.jobs.length; i++) this.jobs[this.next++](); if (this.next >= this.jobs.length) this.drawn.copy(this.want);
  }
  dispose() { this.quick?.dispose(); this.map.dispose(); for (const l of this.levels) l.rt.forEach(t => t.dispose()); for (const p of this.passes) p.dispose(); }
}
