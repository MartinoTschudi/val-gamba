// Places: houses, names and map drapes of the valley.
//   places.drape('map' | 'geology' | 'slope')  -> {texture, legend, title, note, source} for terrain.setSurface(name, texture)
//   places.setNames(true | false)              names in the view;   places.at(x, z) -> {name} of the building there
//   places.footprints                          [[x, z], ...] per building, for grass and trees to stay away from
import * as THREE from 'three';
import { LIGHT_GLSL } from '../light/index.js';
import { Buildings } from './buildings.js'; import { Labels } from './labels.js'; import { Drapes } from './drapes.js';

// Drawn by src/huts; here only so that a click on them finds their name. Half sizes include the walls.
const HUTS = [['Setag', 545.1, -466.9, 4.2], ['Setaggié', -91.6, 1256.9, 4.2], ['Val Gamba in Dent', -204.4, -333.8, 5]];
export class Places {
  constructor(ctx, opts = {}) { this.ctx = ctx; this.opts = opts; this.object = new THREE.Group(); this.object.name = 'places'; this.buildings = new Buildings(ctx, opts.glsl || LIGHT_GLSL); this.labels = new Labels(ctx, opts); this.drapes = new Drapes(ctx); this.object.add(this.buildings.object); this.footprints = []; }
  async load(progress = () => { }) { await Promise.all([this.buildings.load(), this.labels.load()]); for (const h of this.buildings.houses) this.footprints.push(...h.foot); progress(1); }
  update(frame) { this.buildings.update(frame); this.labels.update(frame); }
  setNames(on) { this.labels.show(on); }
  async drape(name) { const d = await this.drapes.get(name); this.labels.onMap = name === 'map'; return d; }
  at(x, z) {
    for (const [name, a, b, r] of HUTS) if (Math.hypot(x - a, z - b) < r) return { name };
    for (const h of this.buildings.houses) if (Math.abs(x - h.at.x) < 34 && Math.abs(z - h.at.z) < 34) for (const f of h.foot) { let inside = false; for (let i = 0, j = f.length - 1; i < f.length; j = i++) if ((f[i][1] > z) !== (f[j][1] > z) && x < (f[j][0] - f[i][0]) * (z - f[i][1]) / (f[j][1] - f[i][1]) + f[i][0]) inside = !inside; if (inside) return { name: h.name.replace(/^Alp de Bon/, 'Bon').replace(/^Gamba in/, 'Val Gamba in'), id: h.id };      /* the owners' names */ }
    return null;
  }
  setQuality(q) { this.buildings.setQuality(q); this.labels.setQuality(q); }
  get idle() { return true; }
  dispose() { this.buildings.dispose(); this.labels.dispose(); this.drapes.dispose(); }
}
