import { decodeNode, transfer } from './decode.js';
onmessage = async e => { try { const o = await decodeNode(e.data); postMessage(o, transfer(o)); } catch (err) { postMessage({ id: e.data.id, error: String(err?.stack || err) }); } };
