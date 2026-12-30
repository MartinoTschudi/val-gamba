// Takes the place of fetch() for the page's own files, in both editions and in workers: a lost request is sent again, up to five times with growing pauses. This is the only place that does so; nobody else needs to try again.
// The answer is handed over when all of it is there, so that a connection which breaks off half way counts as lost as well.
// A request is given up when nothing arrives any more, never because it takes long: on a slow line some files wait for minutes while others travel. As long as those do, asking again is no failed try.
const send = self.fetch.bind(self), here = new URL('../../', import.meta.url).href, PAUSE = [400, 1200, 3600, 10000], page = typeof document === 'object';
const ALONE = page ? 10 : 30, QUIET = 6, LONG = 60;      // seconds without a byte: for one request while the whole line is quiet (a worker does not see what the page loads and waits longer), for the line, for one request while others travel
const open = new Set(); let quiet = 0, clock = null;
// Counted by a clock that stands while the page sleeps or is busy: then the bytes may be there, only nobody has looked yet
const tick = () => { quiet++; for (const r of open) if (++r.still > LONG || r.still > ALONE && quiet > QUIET) { r.waiting = quiet <= QUIET; r.cut.abort(new Error('no answer')); } if (!open.size) { clearInterval(clock); clock = null; } }, heard = r => { r.still = quiet = 0; };
async function once(what, options, r) {
  const a = await send(what, { ...options, signal: r.cut.signal }); heard(r); if (a.status >= 500 || a.status === 429 || a.status === 408) throw new Error('HTTP ' + a.status); if (!a.body) return a;
  const parts = [], from = a.body.getReader(); for (;;) { const { done, value } = await from.read(); heard(r); if (done) break; parts.push(value); }
  let i = 0; return new Response(new ReadableStream({ pull(c) { if (i < parts.length) { c.enqueue(parts[i]); parts[i++] = null; } else c.close(); } }), { status: a.status, statusText: a.statusText, headers: a.headers });
}
self.fetch = async (what, options) => {
  const asked = typeof what === 'object' && 'url' in what, url = new URL(asked ? what.url : what, page ? document.baseURI : location.href).href, stop = options?.signal; if (!url.startsWith(here) || ((asked && what.method) || options?.method || 'GET') !== 'GET') return send(what, options);
  for (let t = 0; ; t++) {
    const r = { still: 0, waiting: false, cut: new AbortController() }, end = () => r.cut.abort(stop.reason); stop?.addEventListener('abort', end); open.add(r); clock ??= (quiet = 0, setInterval(tick, 1000));
    try { stop?.throwIfAborted(); return await once(what, options, r); } catch (e) { if (stop?.aborted || t >= PAUSE.length && !r.waiting) throw e; if (r.waiting) { t--; continue; } } finally { open.delete(r); stop?.removeEventListener('abort', end); }
    await new Promise(ok => { const off = navigator.onLine === false, go = () => { clearTimeout(h); removeEventListener('online', go); ok(); }, h = setTimeout(go, off ? 20000 : PAUSE[t]); if (off) addEventListener('online', go); });      // no reception at all: as soon as it is back
  }
};
