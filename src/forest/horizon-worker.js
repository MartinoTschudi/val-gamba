import { horizons } from './horizon.js';
onmessage = e => { const o = horizons(e.data); postMessage(o, [o.buffer]); };
