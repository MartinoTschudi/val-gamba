// From scene light to screen: exposure that adapts like an eye (only in part: snow stays bright, dusk stays dark), a little lens bloom, a filmic curve, edge smoothing.
import * as THREE from 'three';
import { Pass, target } from '../gpu/pass.js';

const TONE = /* glsl */`
// From scene light to screen like a good camera. Curve and colour are fitted to photographs of this valley (June 2018, July 2020, autumn 2025): sunlit turf comes out at 0.28, sky at 0.35 to 0.45,
// shaded forest at 0.03 to 0.05, sunlit cloud at 0.9 of full light. An exponential film curve per channel does that; its shoulder lets highlights fade to white, a short toe keeps the blacks deep.
uniform vec4 look;                 // depth of the toe, crosstalk between the channels, colour, share of violet taken out of bluish greys
uniform vec3 white, whiteShade;    // white balance for the light of the day, and for a view that lies in the shade and has only the blue light of the sky
vec3 develop(vec3 c, float colour, float shade) {
  c = max(c * mix(white, whiteShade, shade), 0.0);
  // Rock in blue light is a cool grey to a camera, never violet: red may not exceed what goes with that much blue. Real violet (flowers, afterglow) has more red than green and stays.
  float most = c.g - 0.67 * max(c.b - c.g, 0.0); c.r = mix(c.r, min(c.r, max(most, 0.0)), look.w * smoothstep(1.12, 0.96, c.r / max(c.g, 1e-6)) * smoothstep(1.9, 1.4, c.b / max(c.g, 1e-6)));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); float hi = max(c.r, max(c.g, c.b)), pure = 1.0 - min(c.r, min(c.g, c.b)) / max(hi, 1e-6); c = max(l + (c - l) * mix(colour, 1.0 + 0.3 * (colour - 1.0), smoothstep(0.6, 0.95, pure)), vec3(0.0)); c = mix(c, vec3(l), look.y);      // what is strongly coloured already gets little more
  c = min((1.0 - exp(-c)) * 1.045, 1.0); return c * (c + 0.15 * look.x) / (c + look.x) * (1.0 + look.x) / (1.0 + 0.15 * look.x);
}
bool isSound(vec3 c) { return c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0 && c.r + c.g + c.b < 2e5; }
// Photographs of the valley run from 4 to 245 (darkest and brightest hundredth), the curve above alone from 35 to 235: the last step of the camera is a gentle S around the middle.
vec3 punch(vec3 v, float k) { return mix(v, v * v * (3.0 - 2.0 * v), k); }
vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }`;

// Clouds that stand between the camera and the land: seen from their own height or from above. The sky behind the land has its clouds already.
const OVER = /* glsl */`uniform sampler2D depth, uCloudLight, uCloudAt; uniform vec4 lens; uniform float over;      // lens: near and far plane, tangents of the half angles
  vec3 withClouds(vec3 c, vec2 uv) {
    if (over < 0.5) return c; vec4 at = textureLod(uCloudAt, uv, 0.0); if (at.y < 0.002) return c; float b = textureLod(depth, uv, 0.0).r; if (b >= 1.0) return c;
    float d = lens.x * lens.y / (lens.y - b * (lens.y - lens.x)) * length(vec3((uv * 2.0 - 1.0) * lens.zw, 1.0)); vec4 q = textureLod(uCloudLight, uv, 0.0); return mix(c, c * q.a + q.rgb, smoothstep(0.9, 1.1, d * at.y / (at.x * 1e3)));
  }
`;

export class Post {
  constructor(renderer, quality) {
    this.renderer = renderer; this.levels = 6; this.bloom = 0.03; this.exposureBias = 0; this.anchor = -1.3; this.white = new THREE.Vector3(1, 1, 1); this.whiteShade = new THREE.Vector3(1, 1, 1); this.glare = 1; this.instant = true;
    const U = v => ({ value: v });
    const O = this.over = { depth: U(null), uCloudLight: U(null), uCloudAt: U(null), lens: U(new THREE.Vector4(1, 2, 1, 1)), over: U(0) };
    this.down = new Pass('vec3 sound(vec3 c) { return c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0 && c.r + c.g + c.b < 2e5 ? c : vec3(0.0); }\n' + OVER + /* glsl */`uniform sampler2D t; uniform vec2 px; uniform float first; out vec4 o;
      vec3 f(vec2 d) { vec3 c = textureLod(t, vUv + d * px, 0.0).rgb; if (first > 0.5) c = min(sound(c), 300.0); return first > 0.5 ? c / (1.0 + dot(c, vec3(0.05))) : c; }   // tames single hot pixels
      void main() { vec3 a = f(vec2(0.0)) * 0.125, b = (f(vec2(-1, -1)) + f(vec2(1, -1)) + f(vec2(-1, 1)) + f(vec2(1, 1))) * 0.125,
        c = (f(vec2(-2, 0)) + f(vec2(2, 0)) + f(vec2(0, -2)) + f(vec2(0, 2))) * 0.0625, d = (f(vec2(-2, -2)) + f(vec2(2, -2)) + f(vec2(-2, 2)) + f(vec2(2, 2))) * 0.03125; vec3 s = a + b + c + d; if (first > 0.5) { s = s / max(1.0 - dot(s, vec3(0.05)), 0.02); o = vec4(withClouds(s, vUv), 1.0); return; } o = vec4(first > 0.5 ? s / max(1.0 - dot(s, vec3(0.05)), 0.02) : s, 1.0); }`, { ...O, t: U(null), px: U(new THREE.Vector2()), first: U(0) });
    this.up = new Pass(/* glsl */`uniform sampler2D t, base; uniform vec2 px; uniform float mixUp; out vec4 o; vec3 f(vec2 d) { return textureLod(t, vUv + d * px, 0.0).rgb; }
      void main() { vec3 s = f(vec2(0)) * 4.0 + (f(vec2(1, 0)) + f(vec2(-1, 0)) + f(vec2(0, 1)) + f(vec2(0, -1))) * 2.0 + f(vec2(1, 1)) + f(vec2(-1, 1)) + f(vec2(1, -1)) + f(vec2(-1, -1)); o = vec4(mix(textureLod(base, vUv, 0.0).rgb, s / 16.0, mixUp), 1.0); }`, { t: U(null), base: U(null), px: U(new THREE.Vector2()), mixUp: U(0.62) });
    this.meter = new Pass(/* glsl */`uniform sampler2D t, last, scene; uniform vec2 k, px, part; uniform vec3 sun; out vec4 o; void main() { float s = 0.0, w = 0.0, g = 0.0, h = 0.0; for (int y = 0; y < 14; y++) for (int x = 0; x < 20; x++) { vec2 p = (vec2(x, y) + 0.5) / vec2(20.0, 14.0); if (abs(p.x - 0.5) > part.x || abs(p.y - 0.5) > part.y) continue; vec3 c = textureLod(t, p, 0.0).rgb; float g = exp(-3.0 * dot(p - vec2(0.5, 0.42), p - vec2(0.5, 0.42))); float l = clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.0002, 24.0); s += g * log2(l); w += g; l *= l; h += g * l * l; }      // mean of the logarithm, and a mean that is led by the bright parts
      if (sun.z > 0.0) for (int i = 0; i < 40; i++) { float r = 1.05 * sqrt((float(i) + 0.5) / 40.0), a = 2.399963 * float(i); vec2 p = sun.xy + vec2(cos(a), sin(a)) * r * sun.z * vec2(px.x / px.y, 1.0); vec3 c = textureLod(scene, p, 0.0).rgb; if (all(greaterThan(p, vec2(0.0))) && all(lessThan(p, vec2(1.0)))) g += smoothstep(40.0, 2500.0, max(c.r, c.g)) / 40.0; }      // the whole disc, sun.z: its radius in heights of the picture
      vec3 l = texelFetch(last, ivec2(0), 0).rgb; o = vec4(mix(l, vec3(s / w, g, 0.25 * log2(max(h / w, 1e-9))), k.xyx), 1.0); }`, { t: U(null), last: U(null), scene: U(null), k: U(new THREE.Vector2(1, 1)), px: U(new THREE.Vector2()), part: U(new THREE.Vector2(1, 1)), sun: U(new THREE.Vector3()) });
    this.tone = new Pass(TONE + OVER + /* glsl */`uniform sampler2D t, glow, meter; uniform float bias, amount, time, aspect, dodge, anchor, indoor; uniform vec3 sun, sunColor; out vec4 o;
      // One broken number would spread over the whole picture with the glow, and as a black point it would flicker: its neighbours fill it.
      vec3 scene(vec2 uv) { vec3 c = textureLod(t, uv, 0.0).rgb; if (isSound(c)) return c; vec2 px = 1.0 / vec2(textureSize(t, 0)); vec4 s = vec4(0); for (int i = 0; i < 9; i++) { vec3 b = textureLod(t, uv + (vec2(i % 3, i / 3) - 1.0) * px, 0.0).rgb; if (isSound(b)) s += vec4(b, 1); } return s.rgb / max(s.a, 1.0); }
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() { vec3 soft = textureLod(glow, vUv, 0.0).rgb, c = mix(withClouds(scene(vUv), vUv), soft, amount);
        vec3 mt = texelFetch(meter, ivec2(0), 0).rgb; float ev = mt.r;
        if (sun.z * mt.g > 0.002) {                // the lens: a burnt-out core and a wide veil around the uncovered sun
          vec2 d = (vUv - sun.xy) * vec2(aspect, 1.0); float r2 = dot(d, d), g = 0.55 * exp(-r2 / 0.00022) + 0.022 / (1.0 + r2 / 0.0011) + 0.0028 / (1.0 + r2 / 0.02); c += sunColor * sun.z * mt.g * g * 6.0;
        }
        float part = clamp(log2(max(min(dot(soft, vec3(0.2126, 0.7152, 0.0722)), max(1.15 * dot(c, vec3(0.2126, 0.7152, 0.0722)), exp2(ev))), 1e-5)) - ev, -4.0, 2.0); c *= exp2(-mix(part < 0.0 ? 1.8 * dodge : dodge, 0.62, smoothstep(-8.5, -12.0, anchor)) * part);      // the eye opens a little in the dark parts of a view
        // Exposure: set by the light that falls on the valley (anchor), like with a hand-held meter, and only then by what the picture shows. So it does not pump while one turns,
        // and a dark porch does not burn the meadow around it: what is bright and large in the view has the last word.
        float d = ev - anchor, open = d > 0.0 ? -0.58 * d : mix(2.4 * (1.0 - exp(0.22 * d)) + 1.1 * smoothstep(-1.2, -3.6, d) * smoothstep(-5.5, -3.0, anchor), -0.66 * d, indoor), stops = -0.36 - (anchor > -1.3 ? 0.7 * (anchor + 1.3) : anchor > -4.5 ? 0.84 * (anchor + 1.3) : anchor > -8.5 ? -2.69 + 0.64 * (anchor + 4.5) : -5.25 + 0.57 * (anchor + 8.5)) + open + 0.55 * indoor, top = 0.75 - 0.8 * mt.b + 2.0 * indoor;      // after sunset it follows only halfway: dusk is to look like dusk
       
        stops = min(stops, top) - 0.35 * log2(1.0 + exp2(-abs(stops - top) / 0.35)); c *= exp2(bias + stops) * (1.0 - 0.12 * dot(vUv - 0.5, vUv - 0.5) * 2.0); c = punch(screen(develop(c, look.z * (1.0 - 0.30 * smoothstep(-5.0, -9.0, anchor)), smoothstep(-0.3, -2.8, d))), 0.62 * (1.0 - 0.75 * indoor) * mix(1.0, 0.45, smoothstep(-1.4, -3.2, d)) * smoothstep(-8.0, -3.5, anchor));      // colours fade at dusk
        c += (hash(gl_FragCoord.xy + fract(time) * 517.0) - 0.5) * (1.6 / 255.0); o = vec4(c, dot(c, vec3(0.299, 0.587, 0.114))); }`, { ...O, t: U(null), glow: U(null), meter: U(null), bias: U(0), amount: U(0), time: U(0), sun: U(new THREE.Vector3()), sunColor: U(new THREE.Color(1, 1, 1)), anchor: U(-1.3), indoor: U(0), white: U(new THREE.Vector3(1, 1, 1)), whiteShade: U(new THREE.Vector3(1, 1, 1)), look: U(new THREE.Vector4(0.034, 0.02, 1.18, 0.8)), aspect: U(1), dodge: U(0.14) });
    // FXAA 3.11 quality idea in a compact form: finds the edge direction and blends along it
    this.aa = new Pass(/* glsl */`uniform sampler2D t; uniform vec2 px; uniform float sharp; out vec4 o;
      // a smaller scene stretched to the canvas gets some of its bite back, held inside the range of its neighbours
      vec3 crisp(vec3 c) { if (sharp < 0.01) return c; vec3 a = textureLod(t, vUv + vec2(px.x, 0), 0.0).rgb, b = textureLod(t, vUv - vec2(px.x, 0), 0.0).rgb, e = textureLod(t, vUv + vec2(0, px.y), 0.0).rgb, f = textureLod(t, vUv - vec2(0, px.y), 0.0).rgb; return clamp(c + (c - 0.25 * (a + b + e + f)) * sharp, min(c, min(min(a, b), min(e, f))), max(c, max(max(a, b), max(e, f)))); }
      void main() { vec4 m = textureLod(t, vUv, 0.0); float nw = textureLod(t, vUv + vec2(-1, -1) * px, 0.0).a, ne = textureLod(t, vUv + vec2(1, -1) * px, 0.0).a, sw = textureLod(t, vUv + vec2(-1, 1) * px, 0.0).a, se = textureLod(t, vUv + vec2(1, 1) * px, 0.0).a;
        float lo = min(m.a, min(min(nw, ne), min(sw, se))), hi = max(m.a, max(max(nw, ne), max(sw, se))); if (hi - lo < max(0.045, hi * 0.13)) { o = vec4(crisp(m.rgb), 1.0); return; }
        vec2 d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); float r = max((nw + ne + sw + se) * 0.03, 0.008), k = 1.0 / (min(abs(d.x), abs(d.y)) + r); d = clamp(d * k, -6.0, 6.0) * px;
        vec3 a = 0.5 * (textureLod(t, vUv - d / 6.0, 0.0).rgb + textureLod(t, vUv + d / 6.0, 0.0).rgb), b = a * 0.5 + 0.25 * (textureLod(t, vUv - d * 0.5, 0.0).rgb + textureLod(t, vUv + d * 0.5, 0.0).rgb); float l = dot(b, vec3(0.299, 0.587, 0.114)); o = vec4(l < lo || l > hi ? a : b, 1.0); }`, { t: U(null), px: U(new THREE.Vector2()), sharp: U(0) });
    // Where the scene has several samples per pixel the pass above would smear every leaf, blade and stone along some edge it believes in. This one takes out only what is no detail:
    // points that stand out from all around them (they flicker in motion and look like pepper in grass), and steps along edges that really run on, as a roof against the sky (the samples are mixed before the film curve).
    // Then every point takes an eighth from its neighbours, as in any lens (less where the picture is stretched, which does the same). More bite than before at the same flicker: measured with the turn taken out, docs/ARCHITECTURE.md
    this.clean = new Pass(/* glsl */`uniform sampler2D t, was; uniform float even, edge, fade; out vec4 o;
      #define T(x, y) textureLodOffset(t, vUv, 0.0, ivec2(x, y))
      void main() { vec4 m = textureLod(t, vUv, 0.0), n = T(0, 1), s = T(0, -1), e = T(1, 0), w = T(-1, 0), nw = T(-1, 1), ne = T(1, 1), sw = T(-1, -1), se = T(1, -1), cross = n + s + e + w, mean = 0.125 * (cross + nw + ne + sw + se), a = vec4(n.a, s.a, e.a, w.a), b = vec4(nw.a, ne.a, sw.a, se.a), p = min(a, b), q = max(a, b);
        float off = abs(m.a - mean.a), most = 1.2 * sqrt(0.125 * (dot(a - mean.a, a - mean.a) + dot(b - mean.a, b - mean.a))) + 0.01; vec4 c = mix(mix(m, mean, off > most ? 0.9 * (1.0 - most / off) : 0.0), 0.25 * cross, even);
        float lo = min(m.a, min(min(p.x, p.y), min(p.z, p.w))), hi = max(m.a, max(max(q.x, q.y), max(q.z, q.w))), room = hi - lo; vec2 px = 1.0 / vec2(textureSize(t, 0));
        if (room > max(0.045, hi * 0.13)) {
          vec2 d = vec2(b.x + b.y - b.z - b.w, b.x + b.z - b.y - b.w); d = clamp(d / (min(abs(d.x), abs(d.y)) + max(dot(b, vec4(0.03)), 0.008)), -6.0, 6.0) * px;
          vec4 h = textureLod(t, vUv - d / 6.0, 0.0), i = textureLod(t, vUv + d / 6.0, 0.0), j = textureLod(t, vUv - d * 0.5, 0.0), k = textureLod(t, vUv + d * 0.5, 0.0), near = 0.5 * (h + i), far = 0.5 * near + 0.25 * (j + k);
          float uneven = max(max(abs(h.a - i.a), abs(j.a - k.a)), abs(near.a - 0.5 * (j.a + k.a))) / room; 
          vec2 u = normalize(d * vec2(textureSize(t, 0))), v = vec2(-u.y, u.x) * 1.25; v *= px; u *= 3.0 * px;
          #define G(p) (textureLod(t, vUv + (p) + v, 0.0).a - textureLod(t, vUv + (p) - v, 0.0).a)
          float g = G(vec2(0)), run = min(G(u) * sign(g), G(-u) * sign(g)) / max(abs(g), 0.4 * room);
          c = mix(c, far.a < lo || far.a > hi ? near : far, max(0.7 * smoothstep(0.3, 0.12, uneven), edge * smoothstep(0.1, 0.45, run)));      // run: the same step from light to dark three points further on, both ways: the verge of a roof, not a leaf or a stone
        }
        o = vec4(fade > 0.0 ? mix(c.rgb, textureLod(was, vUv, 0.0).rgb, fade) : c.rgb, 1.0); }`, { t: U(null), was: U(null), even: U(0.12), edge: U(0.4), fade: U(0) });
    // A smaller scene is stretched with a cubic filter (Catmull-Rom in five reads) and gets some of its bite back, held inside the range of its neighbours
    this.stretch = new Pass(/* glsl */`uniform sampler2D t; uniform float sharp; out vec4 o;
      void main() { vec2 s = vec2(textureSize(t, 0)), i = 1.0 / s, p = vUv * s, q = floor(p - 0.5) + 0.5, f = p - q, w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), v = w1 + w2, a = (q - 1.0) * i, b = (q + w2 / v) * i, e = (q + 2.0) * i;
        vec4 c = vec4(textureLod(t, vec2(b.x, a.y), 0.0).rgb, 1) * (v.x * w0.y) + vec4(textureLod(t, vec2(a.x, b.y), 0.0).rgb, 1) * (w0.x * v.y) + vec4(textureLod(t, b, 0.0).rgb, 1) * (v.x * v.y) + vec4(textureLod(t, vec2(e.x, b.y), 0.0).rgb, 1) * (w3.x * v.y) + vec4(textureLod(t, vec2(b.x, e.y), 0.0).rgb, 1) * (v.x * w3.y);
        vec3 m = textureLod(t, vUv, 0.0).rgb, l = textureLod(t, vUv - vec2(i.x, 0), 0.0).rgb, r = textureLod(t, vUv + vec2(i.x, 0), 0.0).rgb, d = textureLod(t, vUv - vec2(0, i.y), 0.0).rgb, u = textureLod(t, vUv + vec2(0, i.y), 0.0).rgb;
        o = vec4(clamp(c.rgb / c.a + (m - 0.25 * (l + r + d + u)) * sharp, min(m, min(min(l, r), min(d, u))), max(m, max(max(l, r), max(d, u)))), 1.0); }`, { t: U(null), sharp: U(0) });
    this.ev = [0, 1].map(() => target(1, 1)); this.flip = 0; this.mips = []; this.ups = [];
  }
  // w, h: size of the drawn scene. The last pass stretches it to the canvas, so changing the scene size never clears the canvas.
  resize(w, h) {
    // the view comes to rest (gpu/rest.js): the last picture of the smaller scene is kept as it was on the screen, and the full one grows out of it. Blades of grass are drawn at least one point wide, so a meadow is not only softer in the smaller one but lighter or darker, too
    if (this.fade > 0 && this.mid) { const c = this.renderer.domElement; this.was ??= target(c.width, c.height, { type: THREE.UnsignedByteType }); this.stretch.render(this.renderer, this.was); }
    for (const r of [...this.mips, ...this.ups, this.ldr, this.mid]) r?.dispose(); this.mid = null; this.mips = []; this.ups = []; const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.ldr = target(w, h, { ...o, type: THREE.UnsignedByteType });
    for (let i = 0; i < this.levels; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); this.mips.push(target(w, h, o)); this.ups.push(i > 0 && i < this.levels - 1 ? target(w, h, o) : null); }
  }
  // sun: { x, y } on screen 0..1, on: 0 or 1, color. Its glare comes from what the picture really shows at that place, so clouds, ridges and trees cover it.
  // clouds: {uniforms, near, far, tx, ty} when some may stand before the land, else null
  render(hdr, dt, time, sun, clouds = null) {
    const O = this.over; O.over.value = clouds ? 1 : 0; O.depth.value = hdr.depthTexture;      /* always the one of now: an old one that is still held here would be made anew after a change of the resolution, and nobody frees it */ if (clouds) { O.uCloudLight.value = clouds.uniforms.uCloudLight.value; O.uCloudAt.value = clouds.uniforms.uCloudAt.value; O.lens.value.set(clouds.near, clouds.far, clouds.tx, clouds.ty); }
    const r = this.renderer, d = this.down.uniforms, u = this.up.uniforms; let src = hdr.texture, w = hdr.width, h = hdr.height;
    this.mips.forEach((m, i) => { d.t.value = src; d.px.value.set(1 / w, 1 / h); d.first.value = i === 0 ? 1 : 0; this.down.render(r, m); src = m.texture; w = m.width; h = m.height; });
    let low = this.mips.at(-1); for (let i = this.levels - 2; i >= 1; i--) {      // down to a quarter of the size: finer than any glow
      u.t.value = low.texture; u.px.value.set(1 / low.width, 1 / low.height); u.base.value = this.mips[i].texture; this.up.render(r, this.ups[i]); low = this.ups[i]; }
    const m = this.meter.uniforms, now = this.ev[this.flip ^= 1]; m.t.value = this.mips[Math.min(3, this.levels - 1)].texture; m.scene.value = hdr.texture; m.last.value = this.ev[this.flip ^ 1].texture; m.k.value.set(this.instant ? 1 : 1 - Math.exp(-dt * (0.8 - 0.3 * (this.slow ?? 0) + 5 * (this.quick ?? 0))), this.instant ? 1 : 1 - Math.exp(-dt * 2.6)); m.sun.value.set(sun?.x ?? 0, sun?.y ?? 0, sun?.on ? sun.radius ?? 0.006 : 0);      // slowly, or the veil flickers when the sun passes behind trees
    m.px.value.set(1 / hdr.width, 1 / hdr.height); m.part.value.set(this.part?.x ?? 1, this.part?.y ?? 1); this.instant = false; this.meter.render(r, now);
    const t = this.tone.uniforms; t.t.value = hdr.texture; t.glow.value = low.texture; t.meter.value = now.texture; t.bias.value = this.exposureBias; t.anchor.value = this.anchor; t.indoor.value = this.slow ?? 0; t.white.value.copy(this.white); t.whiteShade.value.copy(this.whiteShade); t.amount.value = this.bloom; t.time.value = time % 600; t.aspect.value = hdr.width / hdr.height; t.sun.value.set(sun?.x ?? 0, sun?.y ?? 0, sun?.on ? this.glare : 0); if (sun?.color) t.sunColor.value.copy(sun.color); this.tone.render(r, this.ldr);
    const c = r.domElement, stretch = Math.max(1, c.height / hdr.height); if (hdr.samples > 0) return this.#last(stretch); this.aa.uniforms.t.value = this.ldr.texture; this.aa.uniforms.px.value.set(1 / this.ldr.width, 1 / this.ldr.height); this.aa.uniforms.sharp.value = Math.min(0.55, (stretch - 1) * 0.9); this.aa.render(r, null);
  }
  #last(stretch) {
    const r = this.renderer, L = this.ldr; const v = this.clean.uniforms; v.t.value = L.texture; if (this.was && !(this.fade > 0)) { this.was.dispose(); this.was = v.was.value = null; } v.fade.value = this.was ? this.fade : 0; if (this.was) v.was.value = this.was.texture; const far = Math.min(1, (stretch - 1) / 0.3); v.even.value = 0.12 - 0.07 * far; v.edge.value = 0.4 + 0.6 * far; if (stretch < 1.004) return this.clean.render(r, null);
    this.clean.render(r, this.mid ??= target(L.width, L.height, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.UnsignedByteType })); const u = this.stretch.uniforms; u.t.value = this.mid.texture; u.sharp.value = Math.min(0.35, (stretch - 1) * 0.9); this.stretch.render(r, null);
  }
  dispose() { for (const r of [...this.mips, ...this.ups, this.ldr, this.mid, this.was, ...this.ev]) r?.dispose(); for (const p of [this.down, this.up, this.meter, this.tone, this.aa, this.clean, this.stretch]) p.dispose(); }
}
