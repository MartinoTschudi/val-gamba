// The torrent's surface. One mesh, drawn over the ground it lies on, so everything thin (wet stones, a film of water) keeps the ground's own detail.
// Movement without pulsing: every vertex of the mesh carries its own flow direction and speed and slides the wave pattern along it for ever;
// a pixel mixes the patterns of its triangle's three corners. The mix is normalised to constant variance, so nothing blurs in the middle of a triangle.
// The three corners are told apart by colouring the grid with three colours, (x + 2z) mod 3: each corner writes into its own varying.
// FINE: depth, foam and the shape of the surface come from a picture of 0.25 m per pixel (flow around the single stones) instead of the mesh.
import { mirrorGlsl } from './light-slot.js';

export const WATER_VERT = /* glsl */`
in vec4 aPos;                    // x, z in half metres from the corner of the chunk, ground height in steps, -
in vec4 aNor;                    // nx, nz of the surface, -, -
in vec4 aLow, aMean, aHigh;      // depth code, vx, vz, foam for the three discharges
uniform vec4 uChunk;             // corner x, z, y0, step of the grid in half metres (1, 2, 4)
uniform float uLevel, uTime, uHmax, uVmax, uYstep;
out vec3 vW; out vec3 vN; out vec4 vA, vB, vC; out vec4 vS; out vec2 vL;   // vS: depth (m), foam, covered share, speed; vL: metres from the corner
void main() {
  vec4 a = uLevel < 1.0 ? mix(aLow, aMean, uLevel) : mix(aMean, aHigh, uLevel - 1.0);
  bool fine = uChunk.w < 1.5; float depth = fine ? sign(a.x) * a.x * a.x * uHmax : 0.18 * clamp(a.x * 2.0, 0.0, 1.0);
  vec2 v = a.yz * uVmax; float speed = length(v); vec2 dir = speed > 0.02 ? v / speed : vec2(0.0, 1.0);
  vL = aPos.xy * 0.5; vec3 w = vec3(uChunk.x + vL.x, uChunk.z + aPos.z * uYstep, uChunk.y + vL.y); w.y += max(depth, 0.0) + 0.012;
  vN = normalize(vec3(aNor.x, sqrt(max(1.0 - dot(aNor.xy, aNor.xy), 0.02)), aNor.y)); vW = w; vS = vec4(depth, max(a.w, 0.0), fine ? 1.0 : a.x, speed);
  // the pattern's own shift, in periods of 2 m stretched with the speed; fract keeps it exact after hours
  float stretch = 1.0 + 0.55 * speed; vec4 c = vec4(dir * stretch, fract(uTime * speed / (2.0 * stretch)), 1.0);
  int k = (int(aPos.x / uChunk.w + 0.5) + 2 * int(aPos.y / uChunk.w + 0.5)) % 3; vA = k == 0 ? c : vec4(0.0); vB = k == 1 ? c : vec4(0.0); vC = k == 2 ? c : vec4(0.0);
  vec3 q = curve(w); vec4 p = projectionMatrix * viewMatrix * vec4(q, 1.0);
  // Far away the ground is drawn with fewer triangles and may stand a little above the water: judge depth as if the water were nearer to the eye
  float d = distance(w, uCamera); vec3 near = q + (uCamera - q) / d * min(0.02 + 0.007 * d, 0.5 * d); vec4 b = projectionMatrix * viewMatrix * vec4(near, 1.0); p.z = b.z / b.w * p.w;
  gl_Position = p;
}`;

export const waterFrag = (LIGHT_GLSL, SKY_GLSL) => LIGHT_GLSL + (SKY_GLSL || '') + mirrorGlsl(!!SKY_GLSL) + /* glsl */`
uniform sampler2D uRipple, uBed, uBedN; uniform float uTime, uPixel; uniform vec2 uCold;      // uCold: mean air temperature at 1500 m (C), -
#ifdef FINE
uniform sampler2D uFineA, uFineB; uniform vec2 uFineMix;                                       // share of B, share of the fine picture (fades in after loading)
uniform float uHmax;
#endif
in vec3 vW; in vec3 vN; in vec4 vA, vB, vC; in vec4 vS; in vec2 vL; out vec4 outColor;
#define TILE 2.0
const float PI_ = 3.14159265;
// slope (xy) and foam rank (z) of one corner's sliding pattern
vec3 corner(vec4 c, vec2 p, float scale, vec2 shift) {
  vec2 q = c.xy / max(c.w, 1e-4); float s = max(length(q), 1e-3); vec2 d = q / s; float off = c.z / max(c.w, 1e-4);
  vec2 uv = vec2(dot(p, d) / s, dot(p, vec2(-d.y, d.x))) / TILE - vec2(off, 0.0);
  vec3 t = texture(uRipple, uv * scale + shift, scale * 0.45).xyz * 2.0 - 1.0; return vec3(d * t.x / s + vec2(-d.y, d.x) * t.y, t.z);
}
// The first metres of air change nothing that could be seen, but cost as much as the water itself
vec3 nearAir(vec3 c, vec3 w) { float d = distance(w, uCamera); return d < 25.0 ? c : mix(c, air(c, w), smoothstep(25.0, 50.0, d)); }
vec3 pattern(vec2 p, float scale, vec2 shift) {
  vec3 w = vec3(vA.w, vB.w, vC.w), s = vec3(0.0); if (w.x > 0.02) s += w.x * corner(vA, p, scale, shift); if (w.y > 0.02) s += w.y * corner(vB, p, scale, shift); if (w.z > 0.02) s += w.z * corner(vC, p, scale, shift);
  return s / sqrt(max(dot(w, w), 1e-4));
}
// Stones of the bed in two sizes, whichever stands higher shows. Normal (xy) and height (z) as stored, w: share of the large ones
vec4 bedShape(vec2 uv, vec2 gx, vec2 gy, float pix, float still) {
  vec3 n = textureGrad(uBedN, uv, gx, gy).xyz; if (pix > 0.02) return vec4(n, 0.0);
  vec3 m = textureGrad(uBedN, uv.yx * vec2(0.43, -0.43) + 0.37, gx.yx * vec2(0.43, -0.43), gy.yx * vec2(0.43, -0.43)).xyz; float k = smoothstep(-0.10, 0.10, m.z - n.z + (still - 0.60) * 1.1); return vec4(mix(n, vec3(1.0 - m.y, m.x, m.z), k), k);
}
vec3 bedColor(vec2 uv, vec2 gx, vec2 gy, float k) {
  vec3 c = vec3(0.0); if (k < 0.99) c += (1.0 - k) * textureGrad(uBed, uv, gx, gy).rgb; if (k > 0.01) c += k * textureGrad(uBed, uv.yx * vec2(0.43, -0.43) + 0.37, gx.yx * vec2(0.43, -0.43), gy.yx * vec2(0.43, -0.43)).rgb; return c;
}
void main() {
  vec3 view = uCamera - vW; float dist = length(view); view /= dist; vec2 p = vW.xz; float pix = dist * uPixel;                                     // pix: size of a screen pixel here (m)
  float depth = vS.x, foam0 = vS.y, cover = clamp(vS.z, 0.0, 1.0), speed = vS.w; vec2 lift = vec2(0.0);
#ifdef FINE
  vec2 fuv = (vL * 4.0 + 2.5) / 517.0; const vec2 fe = vec2(1.0 / 517.0, 0.0);
  vec3 fa = texture(uFineA, fuv).rgb; if (uFineMix.x > 0.004) fa = mix(fa, texture(uFineB, fuv).rgb, uFineMix.x); float fd = (fa.r * 255.0 - 128.0) / 127.0; fd = sign(fd) * fd * fd * uHmax;
  if (pix < 0.02 && fd > -0.05) {                                                               // the shape of the surface: humps over stones, hollows behind them
    #define FL(t, o) textureLod(t, fuv + o, 0.0).b
    lift = vec2(FL(uFineA, fe.xy) - FL(uFineA, -fe.xy), FL(uFineA, fe.yx) - FL(uFineA, -fe.yx)); if (uFineMix.x > 0.004) lift = mix(lift, vec2(FL(uFineB, fe.xy) - FL(uFineB, -fe.xy), FL(uFineB, fe.yx) - FL(uFineB, -fe.yx)), uFineMix.x); lift *= uFineMix.y;
  }
  depth = mix(depth, fd, uFineMix.y); foam0 = mix(foam0, fa.g, uFineMix.y);
#endif
  vec2 buv = p / 2.0 * mat2(0.8, 0.6, -0.6, 0.8), gx = dFdx(buv), gy = dFdy(buv);
  float still = texture(uRipple, p * 0.043).z; vec4 bedN = bedShape(buv, gx, gy, pix, still); float bedH = bedN.z - 0.45, d = depth - bedH * 0.10;                                                                // the shore is broken up by the stones of the bed
  float a = vS.z > 0.999 ? smoothstep(-0.004, 0.03 + min(pix, 0.05), d) : cover; a *= smoothstep(0.40, 0.68, vN.y); float wet = smoothstep(-0.17, -0.01, d) * (1.0 - a) * cover * 0.5;
  // ---- cold: snow closes over the narrow, quiet water, ice grows from the banks ----
  float temp = uCold.x - 0.0055 * (vW.y - 1500.0), cold = smoothstep(2.5, -4.0, temp), ice = 0.0, lid = 0.0;
  if (cold > 0.01 || uSnowLine < vW.y + 300.0) {
    float sd, sc = snow(vW, vec3(0.0, 1.0, 0.0), 0.8, sd); float quiet = 0.80 - 0.95 * speed - 1.3 * foam0 - 1.1 * max(depth, 0.0) + (still - 0.5) * 1.1;
    ice = smoothstep(0.30, 0.42, quiet * cold + cold * 0.12) * a; lid = sc * smoothstep(0.0, 0.16, quiet * 1.2 + cold * 0.05 - 0.10 + min(sd, 1.0) * 0.06); wet *= 1.0 - sc;
  }
  float alpha0 = (a + max(wet, step(depth, 0.03) * step(pix, 0.016) * step(-0.17, depth) * cover)) * (1.0 - lid); if (alpha0 < 0.004) discard;
  float sunV = sunVisible(vW, vN, 0.0), shadeV = 1.0 - canopyShade(vW); vec3 sun = ltSunAt(vW.y) * sunV; vec3 skyE = skyLight(vW, vec3(0.0, 1.0, 0.0), 0.72 * shadeV);
  // The bank: close to the eye the stones of the bed go on above the water, wet at first, then dry, fewer and fewer until the ground takes over
  float mine = 1.0 - smoothstep(0.004, 0.016, pix), bank = 0.0; vec3 bankC = vec3(0.0);
  if (mine > 0.01 && a < 0.99 && lid < 0.5) {
    float up = clamp(-depth / 0.16, 0.0, 1.0); up = clamp(up + (texture(uRipple, p * 0.19).z - 0.5) * 1.6 * up, 0.0, 1.0); bank = smoothstep(-0.05, 0.05, bedH + (still - 0.5) * 0.5 - mix(-0.42, 0.56, up)) * mine * cover * (1.0 - ice) * smoothstep(0.60, 0.80, vN.y) * (1.0 - lid);
    if (bank > 0.004) { float damp = 1.0 - smoothstep(0.02, 0.07, -depth + bedH * 0.06), gapv = smoothstep(-0.30, 0.10, bedH); vec3 q = bedN.xyz * 2.0 - 1.0; q = normalize(vN + vec3(q.x * 0.8 - q.y * 0.6, 0.0, -(q.x * 0.6 + q.y * 0.8)) * 0.8); vec3 s = bedColor(buv, gx, gy, bedN.w) * mix(vec3(0.80, 0.78, 0.73), vec3(0.34, 0.32, 0.26), damp) * mix(0.72, 1.20, still) * (0.45 + 0.55 * gapv);
      bankC = shade(s, vW, q, view, mix(0.85, 0.35, damp), (0.4 + 0.6 * gapv) * (0.4 + 0.6 * shadeV), sunV); }
  }
  if (a < 0.006 && lid < 0.5) {                                                                                                // only wet stones: a dark film with a little sky on it
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(vN, view), 0.05), 5.0); vec3 light = skyE * 0.31831 * min(F, 0.08) * 0.5 * wet; float cov = mix(wet, 1.0, bank); outColor = vec4(nearAir(mix(light, bankC, bank) / max(cov, 1e-3), vW) * cov, cov) * (1.0 - lid); return;
  }
  vec3 big = pattern(p, 1.0, vec2(0.0)), small = pattern(p, 3.0, vec2(0.37, 0.61));
  float rough = clamp(0.10 + 0.62 * speed + 0.7 * foam0, 0.0, 1.25) * (1.0 - ice), body = smoothstep(0.0, 0.10, d + 0.03);
  vec2 sl = ((big.xy * 1.55 + small.xy * 1.25) * rough + lift * 1.2) * body; vec3 n = normalize(vN + vec3(-sl.x, 0.0, -sl.y));
  float nv0 = dot(n, view); if (nv0 < 0.06) n = normalize(n + view * (0.06 - nv0)); float nv = max(dot(n, view), 0.05);
  float lost = 0.33 * rough * (1.0 - exp(-pix * pix * 90.0)), sigma = 0.05 + 0.05 * rough + lost;                                                     // waves too small for the pixel make the mirror blunt
  // ---- through the water: the stones of the bed, shifted by refraction ----
  vec3 refr = refract(-view, n, 0.75); float dd = max(d, 0.0), run = 1.0 / max(-refr.y, 0.35), path = dd * (run + 1.15); vec2 b2 = (p + refr.xz * run * dd) / 2.0 * mat2(0.8, 0.6, -0.6, 0.8);
  vec3 T = exp(-path * vec3(0.66, 0.21, 0.29)); // The waves gather the sun into a net of moving lines on the bed
  float net = 1.0 - min(abs(big.z * 0.62 + small.z * 0.5), 1.0), focus = 1.0 + (2.6 * pow(net, 6.0) - 0.40) * smoothstep(0.015, 0.10, dd) * exp(-dd * 1.2) * exp(-pix * 60.0) * (1.0 - 0.7 * min(foam0 * 2.0, 1.0));
  vec3 under = (sun * max(uSunDir.y, 0.0) + skyE) * vec3(0.0030, 0.0125, 0.0110) * (1.0 - T);
  if (mine > 0.004) {
    vec4 bs = bedShape(b2, gx, gy, pix, still); vec3 bed = bedColor(b2, gx, gy, bs.w) * (0.42 + 0.68 * smoothstep(0.12, 0.62, bs.z)) * mix(vec3(0.52, 0.48, 0.37), vec3(0.28, 0.30, 0.21), still), bn = bs.xyz * 2.0 - 1.0; bn = normalize(vec3(bn.x * 0.8 - bn.y * 0.6, 1.0, -(bn.x * 0.6 + bn.y * 0.8)));
    under += bed / PI_ * (sun * max(dot(bn, uSunDir), 0.0) * max(focus, 0.35) + skyE * (0.6 + 0.4 * bn.y)) * T * mine;
  }
  // ---- on the water: sky, slopes, forest and sun ----
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0); vec3 r = reflect(-view, n); r.y = max(r.y, 0.02); r = normalize(r); vec3 sky = waterMirror(vW, r, sigma, F) * (0.35 + 0.65 * shadeV);
  float al = max(sigma * 1.4, 0.05), a2 = al * al; vec3 h = normalize(view + uSunDir); float nh = max(dot(n, h), 0.0), q = nh * nh * (a2 - 1.0) + 1.0, nl = max(dot(n, uSunDir), 0.0), Fh = 0.02 + 0.98 * pow(1.0 - max(dot(h, view), 0.0), 5.0);
  vec3 glint = sun * min(a2 / (PI_ * q * q) * Fh * 0.25 / max(mix(nl, 1.0, al * 0.5) * mix(nv, 1.0, al * 0.5), 0.05) * nl, 12.0);
  vec3 c = under * (1.0 - F) + sky * F + glint;
  // ---- foam: the share of white is known from the flow, the pattern says where it sits ----
  float share = clamp(foam0 * 1.25, 0.0, 0.88), rank = 0.5 + 0.5 * (big.z * 0.70 + small.z * 0.52), soft = 0.07 + min(pix * 1.5, 0.45), white = smoothstep(1.0 - share - soft, 1.0 - share + soft + 0.12, rank) * smoothstep(0.0, 0.10, share);
  vec3 fn = normalize(n + vec3(-big.x - small.x * 0.8, 0.0, -big.y - small.y * 0.8) * 1.1); vec3 fc = vec3(0.82, 0.85, 0.86) / PI_ * (sun * (0.25 + 0.75 * max(dot(fn, uSunDir), 0.0)) + skyLight(vW, fn, 0.72 * shadeV)) * mix(0.50, 1.04, smoothstep(0.15, 0.85, rank + small.z * 0.15));
  c = mix(c, fc, white * mix(0.55, 0.95, smoothstep(0.1, 0.8, share) * smoothstep(0.2, 0.7, rank)) * (1.0 - ice));
  if (ice > 0.0) { vec3 ic = mix(vec3(0.30, 0.42, 0.44), vec3(0.74, 0.78, 0.80), smoothstep(0.25, 0.8, still + bedH * 0.4)); c = mix(c, ic / PI_ * (sun * max(uSunDir.y, 0.0) + skyE) + sky * F * 0.6 + glint * 0.3, ice * 0.92); }
  // ---- the edge: wet stones above the water line, darker and glossy, then dry ----
  // From further away the ground's own picture shows through instead of the drawn stones: it is a photograph of this very bed
  float film = mix(1.0 - 0.45 * dot(T, vec3(0.333)) * (1.0 - F), 1.0, max(max(mine, white), ice)); bank *= 1.0 - a; vec3 light = c * a + sky * min(F, 0.08) * 0.5 * wet * (1.0 - bank) + bankC * bank; float cov = mix(a * film + wet, 1.0, bank);
  outColor = vec4(nearAir(light / max(cov, 1e-3), vW) * cov, cov) * (1.0 - lid);
}`;
