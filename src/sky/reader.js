// Takes a strip of the canvas and hands back its bytes. The waiting for the graphics chip happens here, away from the page.
let c, x;
onmessage = e => { try { const b = e.data; if (!c) { c = new OffscreenCanvas(b.width, b.height); x = c.getContext('2d', { willReadFrequently: true, alpha: false }); } x.drawImage(b, 0, 0); b.close(); const d = x.getImageData(0, 0, c.width, c.height).data; postMessage(d, [d.buffer]); } catch (err) { postMessage(String(err)); } };
