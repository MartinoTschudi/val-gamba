// Runs grow.js beside the main thread. Messages: {id, setup | node | block | drop}
import { Grower } from './grow.js';
const G = new Grower(); let chain = Promise.resolve();
onmessage = e => { const d = e.data; chain = chain.then(async () => {
  try {
    if (d.setup) G.setup(d.setup); if (d.node) await G.node(d.node); if (d.drop) G.drop(d.drop);
    if (d.block) { const r = G.block(...d.block); postMessage({ id: d.id, r }, [r.tufts.buffer, r.info.buffer, ...(r.plants ? [r.plants.buffer] : []), r.ground.buffer, ...(r.way ? [r.way.buffer] : [])]); } else postMessage({ id: d.id });
  } catch (err) { postMessage({ id: d.id, error: String(err?.stack || err) }); }
}); };
