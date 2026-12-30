// Phones and tablets. Their browser closes a page that takes too much memory, so there the model keeps less of the ground ready, and gives back what the graphics chip has copied.
const N = globalThis.navigator ?? {};
// By the name of the device, or by the finger as pointer. An iPad says it is a Mac
export const SMALL = /iPhone|iPad|iPod|Android/.test(N.userAgent) || /Mac/.test(N.platform) && N.maxTouchPoints > 1 || !!globalThis.matchMedia?.('(pointer: coarse)').matches;

// The finer picture for recent phones, a choice under Layers: a level between low and medium, for which some tables ask FINER beside `low`. It needs about 140 MB more graphics memory, and a page cannot change it while it runs.
// `finer.open` stands in the browser only while such a page is in sight. Still there at the next start, it says that the browser closed the page without a goodbye, most likely for want of memory: back to the normal picture
const box = (k, v) => { try { if (v === undefined) return localStorage.getItem('valgamba.' + k); if (v) localStorage.setItem('valgamba.' + k, v); else localStorage.removeItem('valgamba.' + k); } catch { } return null; };
export const finer = { get wanted() { return box('finer') === '1'; }, set wanted(on) { box('finer', on ? '1' : ''); }, fell: false };
if (SMALL && finer.wanted && box('finer.open')) { finer.fell = true; finer.wanted = false; } if (SMALL) box('finer.open', '');
export const FINER = SMALL && finer.wanted;
if (FINER) { const mark = () => box('finer.open', document.hidden ? '' : '1'); mark(); document.addEventListener('visibilitychange', mark); addEventListener('pageshow', mark); addEventListener('pagehide', () => box('finer.open', '')); }

// Geometry that never changes: the arrays go as soon as they are in graphics memory
export function once(...attributes) { for (const a of attributes) a?.onUpload?.(function () { this.array = new this.array.constructor(0); }); }

// Pictures, and data textures marked with texture.userData.once: only their size stays. Nothing reads them again, because a page on a phone cannot change its quality
export function giveBack(renderer, roots) {
  const seen = new Set(); let bytes = 0; const take = v => { if (Array.isArray(v)) return v.forEach(take); if (!v?.isTexture || seen.has(v)) return; seen.add(v); if (v.isRenderTargetTexture || !v.version || renderer.properties.get(v).__version !== v.version) return; const i = v.image, w = i?.width, h = i?.height; if (!w) return;
    if (globalThis.ImageBitmap && i instanceof ImageBitmap) { bytes += w * h * 4; v.source.data = { width: w, height: h }; i.close(); } else if (v.userData.once && i.data) { bytes += i.data.byteLength; i.data = null; } };
  for (const root of roots) root?.traverse?.(o => { for (const m of [o.material, o.shadowMaterial, ...(o.userData.spare ?? [])].flat()) if (m?.uniforms) for (const k in m.uniforms) take(m.uniforms[k]?.value); }); return bytes;
}
