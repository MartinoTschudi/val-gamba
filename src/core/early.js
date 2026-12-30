// Files a module asks for late but that can travel while others still work: early(url) sends the request, fetched(url) hands the answer over, or asks now.
const sent = new Map();
export function early(url, priority = 'auto') { if (sent.has(url)) return; const p = fetch(url, { priority }); p.catch(() => {}); sent.set(url, p); }
export function fetched(url) { const p = sent.get(url); sent.delete(url); return p ?? fetch(url); }
