// Pictures that lie over the core raster instead of the landscape: official map, geology, slope classes
import * as THREE from 'three';
const SHORT = [['Migmatite', 'Migmatite, half molten gneiss'], ['Mica schist', 'Mica schist and gneiss'], ['Granite gneiss, the', 'Granite gneiss (Argio unit)'], ['Granite gneiss and banded gneiss (Groven', 'Banded gneiss (Groven unit)'], ['Granite gneiss and banded gneiss (Gana', 'Banded gneiss (Gana unit)'], ['Mixed gneiss with lenses of eclogite, amphibolite and marble (Soazza', 'Gneiss with eclogite and marble'], ['Scree', 'Scree'], ['Mixed debris', 'Stream and avalanche debris'], ['Moraine', 'Moraine'], ['Rockfall', 'Rockfall blocks'], ['Rock glacier', 'Former rock glacier'], ['River gravel', 'River gravel'], ['Whole slope', 'Sagging slope'], ['Fault', 'Fault, unit boundary']];
const HATCH = 'repeating-linear-gradient(45deg, #333 0 1.5px, #fff 1.5px 4px)';
export class Drapes {
  constructor(ctx) { this.ctx = ctx; this.kept = null; this.info = null; }
  // -> {texture, legend: [[css colour, text], ...], title, note, source}; null for the landscape itself
  async get(name) {
    if (name !== 'map' && name !== 'geology' && name !== 'slope') return null; const turn = this.turn = (this.turn || 0) + 1, dir = this.ctx.assets + 'places/'; this.info ??= await fetch(dir + 'drapes.json').then(r => r.json()); const D = this.info[name]; let t = this.kept?.name === name ? this.kept.texture : null;
    if (!t) {
      const r = await fetch(dir + name + '.webp'); if (!r.ok) throw new Error(name + '.webp ' + r.status); const small = Math.min(this.ctx.renderer.capabilities.maxTextureSize, this.ctx.quality === 'low' ? 2048 : 8192), full = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), k = Math.min(1, small / Math.max(full.width, full.height)), img = k < 1 ? await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeHeight: Math.round(full.height * k), resizeQuality: 'high', premultiplyAlpha: 'none' }) : full;
      t = new THREE.Texture(img); t.flipY = false; t.premultiplyAlpha = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; t.onUpdate = () => { img.close?.(); t.onUpdate = null; };
      if (turn === this.turn) { const old = this.kept; this.kept = { name, texture: t }; if (old) setTimeout(() => old.texture.dispose(), 2000); }                          // one of them on the GPU at a time: about 100 MB
    }
    const legend = name === 'slope' ? D.legend.map(l => [l.color, `${l.name}, ${Math.round(l.share * 100)} % of the valley`]) : name === 'geology' ? SHORT.map(([a, b]) => { const l = D.legend.find(q => q.name.startsWith(a)); return l && [l.color === 'hatch' ? HATCH : l.color, b]; }).filter(Boolean) : [];
    return { texture: t, legend, title: D.title, note: D.note, source: D.source };
  }
  dispose() { this.kept?.texture.dispose(); this.kept = null; }
}
