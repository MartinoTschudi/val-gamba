// The Rià de la Montogna and every other stream of the valley. The surface comes from a shallow-water computation over the real ground
// (tools/pipeline/water_flow.py, water_fine.py) for three discharges; the date picks a discharge between them.
//   const water = new Water(ctx); await water.load(progress); water.update(frame);
//   water.setDischarge(m3s | null)   discharge at the mouth of the valley instead of the one of the date;   water.discharge   the current one
import { bytes } from '../core/bytes.js';
import * as THREE from 'three';
import { WATER_VERT, waterFrag } from './shader.js'; import { Stones, records as stoneRecords } from './stones.js'; import { Falls } from './falls.js'; import { smallRock } from '../cover/rock.js';

// Monthly mean discharge of the stream at the lower end of the valley, m3/s (BAFU, "Mittlere Abflüsse", regime nival méridional), January to December
const DISCHARGE = [0.06, 0.06, 0.13, 0.40, 0.93, 0.63, 0.32, 0.24, 0.37, 0.42, 0.25, 0.11], LEVELS = [0.10, 0.32, 0.95];
// Mean air temperature at 1500 m in the southern Alps (C), January to December
const TEMPERATURE = [-2.5, -2.5, 0.2, 3.2, 7.6, 11.3, 13.8, 13.4, 10.0, 6.2, 1.2, -1.6];
const month = (T, day) => { const m = (day - 15.5) / 30.42, i = Math.floor(m), t = m - i, a = T[(i + 12) % 12], b = T[(i + 13) % 12]; return a + (b - a) * (t * t * (3 - 2 * t)); };
export const dischargeOf = day => month(DISCHARGE, day);
export function levelOf(q) { const l = Math.log(Math.max(q, 1e-3)); for (let i = 0; i < 2; i++) { const a = Math.log(LEVELS[i]), b = Math.log(LEVELS[i + 1]); if (l < b) return Math.max(i + (l - a) / (b - a), 0); } return 2; }
const SWITCH = [260, 900];                               // m: from the 0.5 m mesh to 1 m, then 2 m
const FINE = { high: 90, medium: 55, low: 0 };           // m: chunks this near get the picture of the flow around single stones
const BLEND = { transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };

export class Water {
  constructor(ctx, opts = {}) { this.ctx = ctx; this.opts = opts; this.object = new THREE.Group(); this.object.name = 'water'; this.object.matrixAutoUpdate = false; this.chunks = []; this.scale = 1; this.quality = ctx.quality; this.files = new Map(); this.fixed = null; this.jobs = 0; }
  async load(progress = () => {}) {
    const L = this.ctx.light, real = 'uLtSun' in L.uniforms, light = await (real ? import('../light/index.js') : import('../light/stub.js')); this.base = this.ctx.assets + 'water/'; this.real = real;
    const get = async f => { const r = await fetch(this.base + f); if (!r.ok) throw new Error('The water data did not load (' + f + ', ' + r.status + ')'); return r; };
    const [[extra, records], gneiss, blocks, meta, bin, ripple, bed, bedN] = await Promise.all([stoneRecords(get), this.quality === 'low' ? smallRock(this.ctx.assets) : this.texture('stone.webp'), this.texture('blocks.webp', false, 1), get('water.json').then(r => r.json()), bytes(this.base + 'water.bin'), this.texture('ripple.png', false, 2), this.texture('bed.webp', true), this.texture('bed_n.webp')]); progress(0.8); this.meta = meta;
    const u = this.uniforms = { ...L.uniforms, uSkyMap: { value: null }, uSkyTop: { value: 0 }, uTime: { value: 0 }, uLevel: { value: 1 }, uCold: { value: new THREE.Vector2(13, 0) }, uPixel: { value: 0.001 }, uHmax: { value: meta.hmax }, uVmax: { value: meta.vmax }, uYstep: { value: meta.ystep }, uRipple: { value: ripple }, uBed: { value: bed }, uBedN: { value: bedN } };
    const vert = light.LIGHT_GLSL.split('#ifndef LIGHT_GLSL')[0] + WATER_VERT, frag = waterFrag(light.LIGHT_GLSL, real ? light.SKY_GLSL : ''), blank = new THREE.DataTexture(new Uint8Array([80, 0, 128, 255]), 1, 1); blank.needsUpdate = true; this.blank = blank;
    const make = (c, fine) => new THREE.ShaderMaterial({ name: 'water' + (fine ? ' fine' : ''), glslVersion: THREE.GLSL3, defines: fine ? { FINE: 1 } : {}, uniforms: { ...u, uChunk: { value: c }, ...(fine ? { uFineA: { value: blank }, uFineB: { value: blank }, uFineMix: { value: new THREE.Vector2() } } : {}) }, vertexShader: vert, fragmentShader: frag, ...BLEND });
    for (const c of meta.chunks) {
      const box = new THREE.Box3(new THREE.Vector3(c.x, c.minY - 1, c.z), new THREE.Vector3(c.x + 128, c.maxY + 3, c.z + 128)), sphere = box.getBoundingSphere(new THREE.Sphere()), chunk = { box, lods: [], fine: null, tex: null, share: 0, data: c.fine }, place = [];
      const add = (g, step, fine) => { const m = new THREE.Mesh(g, make(place[step] ||= new THREE.Vector4(c.x, c.z, c.y0, step), fine)); m.matrixAutoUpdate = false; m.visible = false; m.renderOrder = 20; this.object.add(m); return m; };
      for (const l of c.lods) {
        const g = new THREE.BufferGeometry(), C = new THREE.InterleavedBuffer(new Int8Array(bin, l.c, l.n * 12), 12);
        g.setAttribute('aPos', new THREE.BufferAttribute(new Uint16Array(bin, l.a, l.n * 4), 4)); g.setAttribute('aNor', new THREE.BufferAttribute(new Int8Array(bin, l.b, l.n * 4), 4, true));
        ['aLow', 'aMean', 'aHigh'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(C, 4, 4 * i, true))); g.setIndex(new THREE.BufferAttribute(new (l.i[2] === 2 ? Uint16Array : Uint32Array)(bin, l.i[0], l.i[1]), 1)); g.boundingSphere = sphere; g.boundingBox = box;
        chunk.lods.push(add(g, l.step, false)); if (l.step === 1 && c.fine) chunk.fine = add(g, 1, true);
      }
      this.chunks.push(chunk);
    }
    this.stones = new Stones(this); this.stones.make(extra, records, light, gneiss, blocks); this.falls = new Falls(this); this.falls.make(extra.falls, light, null, BLEND); this.falls.list = extra.falls.map(f => ({ x: f.pts[0][0], y: f.pts[0][1], z: f.pts[0][2], drop: f.drop })); this.object.add(this.stones.object, this.falls.object);
    this.ready = true; progress(1);
  }
  async texture(url, srgb = false, aniso = 4) {
    const r = await fetch(this.base + url); if (!r.ok) throw new Error('A water texture did not load (' + url + ')'); const t = new THREE.Texture(await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso; t.needsUpdate = true; return t;
  }
  // The three pictures of the flow of one chunk
  async fetchFine(c) {
    c.tex = 'loading'; this.jobs++;
    try {
      const [f, parts] = c.data; let p = this.files.get(f); if (!p) this.files.set(f, p = fetch(this.base + this.meta.fine[f]).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })); const d = await p;
      const tex = await Promise.all(parts.map(async a => { if (!a) return this.blank; const t = new THREE.Texture(await createImageBitmap(new Blob([new Uint8Array(d, a[0], a[1])], { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t; }));
      if (c.tex === 'loading') c.tex = tex; else this.free(tex);
    } catch (e) { this.files.delete(c.data[0]); c.tex = null; c.data = null; console.warn('Water stays coarse here:', e.message); } finally { this.jobs--; }
  }
  free(tex) { for (const t of tex) if (t !== this.blank) { t.dispose(); t.image?.close?.(); } }
  get idle() { return !this.jobs && this.chunks.every(c => !c.fine?.visible || c.share >= 1); }      // only what is on show: a stretch one flew past stays loaded without ever fading in
  setDischarge(q) { this.fixed = q; }
  update(frame) {
    if (!this.ready) return; const day = frame.season?.day ?? 196, q = this.fixed ?? dischargeOf(day), u = this.uniforms, cam = frame.camera, p = cam.position, k = this.scale, near = FINE[this.quality] ?? 90, sky = this.ctx.light.sky; this.discharge = q; const level = levelOf(q), l0 = Math.min(Math.floor(level), 1);
    u.uLevel.value = level; u.uTime.value = frame.time; u.uCold.value.x = month(TEMPERATURE, day); u.uPixel.value = 2 * Math.tan(cam.fov * Math.PI / 360) / Math.max(frame.view.h * frame.view.dpr, 1); if (this.real && sky) { u.uSkyMap.value = sky.uniforms.uSkyMap.value; u.uSkyTop.value = sky.uniforms.uSkyTop.value; }
    this.stones.update(frame);
    for (const c of this.chunks) {
      const d = c.box.distanceToPoint(p), want = d < SWITCH[0] * k ? 0 : d < SWITCH[1] * k ? 1 : 2, i = Math.min(want, c.lods.length - 1);
      if (c.data && d < near && !c.tex) this.fetchFine(c); if (Array.isArray(c.tex) && d > near * 2.5) { this.free(c.tex); c.tex = null; c.share = 0; }
      const fine = Array.isArray(c.tex) && i === 0 && d < near * 1.4; if (fine) { c.share = Math.min(c.share + frame.dt * 2, 1); const U = c.fine.material.uniforms, far = Math.min(Math.max((near * 1.4 - d) / (near * 0.4), 0), 1); U.uFineA.value = c.tex[l0]; U.uFineB.value = c.tex[l0 + 1]; U.uFineMix.value.set(level - l0, c.share * far); }
      for (let j = 0; j < c.lods.length; j++) c.lods[j].visible = j === i && !fine; if (c.fine) c.fine.visible = fine;
    }
  }
  // for others: the falls as points to look at or to place sound: [{x, y, z, drop}]
  get waterfalls() { return this.meta ? this.falls.list : []; }
  setQuality(q) { this.quality = q; this.scale = q === 'high' ? 1 : q === 'medium' ? 0.6 : 0.3; if (q !== 'low') this.stones?.full(); }
  dispose() { this.stones?.dispose(); this.falls?.dispose(); this.object.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); for (const c of this.chunks) if (Array.isArray(c.tex)) this.free(c.tex); for (const k of ['uRipple', 'uBed', 'uBedN']) this.uniforms?.[k].value.dispose(); this.blank?.dispose(); this.object.removeFromParent(); this.ready = false; }
}
