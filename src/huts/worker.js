// Loads and prepares huts away from the main thread. Messages: {id, cmd: 'glb', url} or {id, cmd: 'maps', job}
import { bytes } from '../core/bytes.js'; import { readHut, buffersOf } from './glb.js'; import { makeMaps, buffersIn } from './pixels.js';
onmessage = async e => {
  const { id, cmd, url, job, room } = e.data;
  try {
    if (cmd === 'glb') { const h = readHut(await bytes(url), room); postMessage({ id, ok: h }, buffersOf(h)); }
    else { const m = await makeMaps(job); postMessage({ id, ok: m }, buffersIn(m)); }
  } catch (err) { postMessage({ id, error: String(err?.message || err) }); }
};
