// Which quality a computer starts with. Only until somebody chooses one under Layers; phones and tablets always have the low one (core/small.js).
// The name of the graphics chip decides, because a short measurement is easily disturbed by whatever else the machine is doing. Only where the name says nothing
// (Safari hides it, Firefox names a whole family) the chip draws a test picture. The limits are estimates from one fast computer, no table of measured laptops.
export const LEVELS = ['high', 'medium', 'low'];
const NAMES = [
  [/swiftshader|llvmpipe|softpipe|basic render|software/i, 'none'],                                        // no graphics chip at work: the processor draws, a hundred times too slow
  [/or similar|Vega (3|5|6|7|8|9|10|11)\b/i, null],                                                         // Firefox: some chip of that kind or better; small Vega chips sit in very different laptops
  [/Apple M\d+ (Pro|Max|Ultra)/i, 'high'], [/Apple M\d+/i, 'medium'],
  [/RTX|GTX 16\d\d|Radeon(\(TM\))? (RX [5-9]\d\d\d|PRO W)|Arc(\(TM\))? (Pro )?[AB]\d/i, 'high'],              // chips with 4 GB of their own or more
  [/NVIDIA|GeForce|Quadro|Radeon(\(TM\))? RX/i, 'medium'], [/Iris(\(R\))? Xe|Intel(\(R\))? Arc|Adreno.*X\d|Radeon(\(TM\))? [678]\d0M/i, 'medium'],
  [/(Intel|Mesa).*(HD Graphics|Iris)/i, 'low'],                                                             // Intel's HD, UHD and Iris Graphics
];
export function byName(name) { const n = NAMES.find(([re]) => re.test(name)); return n ? n[1] : null; }
// ms: time of the test picture per million pixels. An M5 Pro at rest needs about 1, an M1 some 3, a UHD 620 some 20 (the last two estimated)
export const bySpeed = ms => !ms ? 'medium' : ms < 2.5 ? 'high' : ms < 9 ? 'medium' : 'low';
// memory: GB as the browser tells it, undefined where it does not. gave: the level at which this computer gave up before
export function choose({ name = '', ms, memory, gave } = {}) {
  let i = LEVELS.indexOf(byName(name) ?? bySpeed(ms)); if (memory < 8) i = 2; if (gave) i = Math.max(i, Math.min(LEVELS.indexOf(gave) + 1, 2)); return LEVELS[Math.max(i, 0)];
}

const VS = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;
// Work of the same kind as the ground's: many looks at a filtered picture, at places that depend on each other, with arithmetic between
const FS = `#version 300 es
precision highp float; uniform sampler2D t; uniform float k; out vec4 o;
void main() { vec2 p = gl_FragCoord.xy * 0.0131 + k; vec4 s = vec4(0); for (int i = 0; i < 48; i++) { vec4 a = textureGrad(t, p, vec2(0.02, 0.004), vec2(0.003, 0.01)); s += a * exp(-s.w * 0.02) * pow(a.x + 0.1, 1.3); p = p * 1.07 + a.xy * 0.13 + 0.017; } o = s; }`;
const W = 640, H = 360;
// What this browser draws with: { none } without WebGL 2, else { name, level } and, where the name says nothing, { ms }
export function probe() {
  const c = document.createElement('canvas'); c.width = c.height = 1; const gl = c.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' }); if (!gl) return { none: true };
  const name = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)), out = { name, level: byName(name) }; if (!out.level) try { out.ms = time(gl); } catch (e) { console.warn('speed test: ' + e.message); }
  gl.getExtension('WEBGL_lose_context')?.loseContext(); return out;
}
function time(gl) {
  if (!gl.getExtension('EXT_color_buffer_float')) return undefined; const p = gl.createProgram(); for (const [k, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const h = gl.createShader(k); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(p, h); } gl.linkProgram(p); gl.useProgram(p);
  const n = 512, d = new Uint8Array(n * n * 4); let x = 1; for (let i = 0; i < d.length; i++) { x = x * 16807 % 2147483647; d[i] = x >> 8; } gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H); gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.viewport(0, 0, W, H); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);      // added up: some chips leave out what a later picture hides
  const px = new Float32Array(4), at = gl.getUniformLocation(p, 'k'), run = m => { const t0 = performance.now(); for (let i = 0; i < m; i++) { gl.uniform1f(at, i * 0.37 + t0 % 1); gl.drawArrays(gl.TRIANGLES, 0, 3); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px); return performance.now() - t0; };
  // As many pictures in one go as take 12 ms, so that the way there and back hardly counts; the lowest of several goes, because a resting chip needs a moment to wake up
  const start = performance.now(); let m = 2, v = run(m); for (; v < 12 && m < 512; m *= 2) v = run(m * 2); let a = v / m; for (let i = 0; i < 8 && (i < 2 || performance.now() - start < 200); i++) a = Math.min(a, run(m) / m); return a / (W * H / 1e6);
}
