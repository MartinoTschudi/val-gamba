// What else shines in the sky: the Moon with its phase, the bright planets and the brightest stars, each where it stands over Val Gamba at that moment.
// Everything has its true brightness on the scale of the sun, so nothing has to be switched on or off: by day the Moon is a pale disc and the stars drown in the sky,
// and they come out one after the other as the sky darkens. Series after Meeus (Moon, about 0.1 degrees) and the JPL's approximate elements for 1800 to 2050 (planets, better than 0.1 degrees).
import * as THREE from 'three';
import { LAT, LON } from '../core/frame.js';
import { GRID_CONVERGENCE } from '../light/sun.js';
import { SUN_IRRADIANCE, sunTransmittance } from './atmosphere.js';

const RAD = Math.PI / 180, sin = d => Math.sin(d * RAD), cos = d => Math.cos(d * RAD), EARTH_KM = 6378.14;
export const MOON_KM = 1737.4;
const MAG0 = 2.54e-6 / 128000 * SUN_IRRADIANCE;       // irradiance of a star of magnitude 0 on the scale of the scene: 2.54 microlux where the sun above the air gives 128 kilolux
const SEEN = 6;                                       // the eye finds a point of light sooner than a picture shows it
const FAINT = 1400;                                   // stars of magnitude 2.6 to 5.4: how many and how they thicken towards the Milky Way is true, where each one stands is made up
const ALBEDO = 0.12;                                  // of the full Moon

// Right ascension (h), declination (deg), magnitude, colour index B - V. J2000; the 0.4 degrees of precession since then do not matter to the eye
const STARS = [6.7525, -16.716, -1.46, 0, 14.261, 19.182, -0.05, 1.23, 18.6156, 38.784, 0.03, 0, 5.2782, 45.998, 0.08, 0.8, 5.2423, -8.202, 0.13, -0.03, 7.655, 5.225, 0.34, 0.42, 5.9195, 7.407, 0.42, 1.85, 19.8464, 8.868, 0.76, 0.22, 4.5987, 16.509, 0.86, 1.54, 16.4901, -26.432, 0.96, 1.83,
  13.4199, -11.161, 0.97, -0.23, 7.7553, 28.026, 1.14, 1, 22.9608, -29.622, 1.16, 0.09, 20.6905, 45.28, 1.25, 0.09, 10.1395, 11.967, 1.35, -0.11, 6.9771, -28.972, 1.5, -0.21, 7.5767, 31.888, 1.58, 0.03, 17.5601, -37.104, 1.62, -0.22, 5.4189, 6.35, 1.64, -0.21, 5.4382, 28.608, 1.65, -0.13,
  5.6036, -1.202, 1.69, -0.18, 5.6793, -1.943, 1.77, -0.2, 12.9005, 55.96, 1.77, -0.02, 11.0621, 61.751, 1.79, 1.07, 3.4054, 49.861, 1.79, 0.48, 13.7923, 49.313, 1.86, -0.19, 5.9921, 44.947, 1.9, 0.03, 6.6285, 16.399, 1.92, 0, 2.5303, 89.264, 1.98, 0.6, 2.1195, 23.462, 2, 1.15,
  0.7265, -17.987, 2.02, 1.02, 18.9211, -26.297, 2.05, -0.22, 1.1622, 35.62, 2.05, 1.58, 0.1398, 29.091, 2.06, -0.11, 5.7959, -9.67, 2.06, -0.17, 17.5822, 12.56, 2.08, 0.15, 3.1361, 40.956, 2.12, -0.05, 11.8177, 14.572, 2.14, 0.09, 13.3988, 54.925, 2.23, 0.02, 15.5781, 26.715, 2.23, 0,
  5.5334, -0.299, 2.23, -0.22, 20.3705, 40.257, 2.23, 0.68, 17.9434, 51.489, 2.24, 1.52, 0.6751, 56.537, 2.24, 1.17, 2.065, 42.33, 2.26, 1.37, 0.153, 59.15, 2.28, 0.34, 11.0307, 56.382, 2.37, -0.02, 11.8972, 53.695, 2.44, 0];
// a (AU), e, inclination, mean longitude, perihelion, node (deg), each with its change per century; magnitude at 1 AU from both, colour index
const EARTH = [1.00000261, 0, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0], PLANETS = [
  [0.72333566, 0, 0.00677672, -0.00004107, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418, -4.4, 0.8],
  [1.52371034, 0, 0.0933941, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343, -1.6, 1.4],
  [5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106, -9.4, 0.8],
  [9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794, -8.9, 1.0]];
function orbit(p, T) {      // place in the ecliptic, seen from the sun (AU)
  const a = p[0] + p[1] * T, e = p[2] + p[3] * T, I = p[4] + p[5] * T, L = p[6] + p[7] * T, w = p[8] + p[9] * T, O = p[10] + p[11] * T, M = (L - w) % 360; let E = M + e / RAD * sin(M); for (let i = 0; i < 6; i++) E += (M - E + e / RAD * sin(E)) / (1 - e * cos(E));
  const x = a * (cos(E) - e), y = a * Math.sqrt(1 - e * e) * sin(E), o = w - O; return [(cos(o) * cos(O) - sin(o) * sin(O) * cos(I)) * x + (-sin(o) * cos(O) - cos(o) * sin(O) * cos(I)) * y, (cos(o) * sin(O) + sin(o) * cos(O) * cos(I)) * x + (-sin(o) * sin(O) + cos(o) * cos(O) * cos(I)) * y, sin(o) * sin(I) * x + cos(o) * sin(I) * y];
}
// Longitude and latitude in the ecliptic (deg) and distance (km) of the Moon's centre
export function moonEcliptic(utc) {
  const T = (utc / 864e5 - 10957.5) / 36525, L = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, m = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  return { lon: L + 6.288774 * sin(m) + 1.274027 * sin(2 * D - m) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * m) - 0.185116 * sin(M) - 0.114332 * sin(2 * F) + 0.058793 * sin(2 * D - 2 * m) + 0.057066 * sin(2 * D - M - m) + 0.053322 * sin(2 * D + m) + 0.045758 * sin(2 * D - M) - 0.040923 * sin(M - m) - 0.03472 * sin(D) - 0.030383 * sin(M + m) + 0.015327 * sin(2 * D - 2 * F),
    lat: 5.128122 * sin(F) + 0.280602 * sin(m + F) + 0.277693 * sin(m - F) + 0.173237 * sin(2 * D - F) + 0.055413 * sin(2 * D - m + F) + 0.046271 * sin(2 * D - m - F) + 0.032573 * sin(2 * D + F),
    km: 385000.56 - 20905.355 * cos(m) - 3699.111 * cos(2 * D - m) - 2955.968 * cos(2 * D) - 569.925 * cos(2 * m) + 48.888 * cos(M) + 246.158 * cos(2 * D - 2 * m) - 170.733 * cos(2 * D + m) };
}
export function planetsSeen(utc) {      // ecliptic directions from the Earth, magnitudes
  const T = (utc / 864e5 - 10957.5) / 36525, E = orbit(EARTH, T); return PLANETS.map(p => { const P = orbit(p, T), d = P.map((v, i) => v - E[i]), r = Math.hypot(...P), D = Math.hypot(...d), lit = 0.5 + 0.5 * (P[0] * d[0] + P[1] * d[1] + P[2] * d[2]) / (r * D); return { dir: d.map(v => v / D), mag: p[12] + 5 * Math.log10(r * D) - 2.5 * Math.log10(Math.max(lit, 0.05)), bv: p[13] }; });
}
// Turns places in the ecliptic and on the celestial sphere into directions in the model
function frame(utc) {
  const n = utc / 864e5 - 10957.5, T = n / 36525, eps = 23.439291 - 0.0130042 * T, side = 280.46061837 + 360.98564736629 * n + LON, ce = cos(eps), se = sin(eps), cs = cos(side), ss = sin(side), cl = cos(LAT), sl = sin(LAT), cg = cos(GRID_CONVERGENCE), sg = sin(GRID_CONVERGENCE);
  const equator = (x, y, z, out) => { const u = x * cs + y * ss, v = -x * ss + y * cs, north = z * cl - u * sl, up = u * cl + z * sl; return out.set(v * cg - north * sg, up, -(north * cg + v * sg)); };      // v: towards the east
  return { equator, ecliptic: (x, y, z, out) => equator(x, y * ce - z * se, y * se + z * ce, out) };
}
const lift = d => { const h = Math.asin(Math.min(1, d.y)) / RAD; if (h > -1.5) { const r = 0.0172 / Math.tan((h + 7.31 / (h + 4.4)) * RAD) * 0.83, l = Math.hypot(d.x, d.z) || 1e-6, c = cos(h + r) / l; d.set(d.x * c, sin(h + r), d.z * c); } return d; };      // refraction, as for the sun

const VS = /* glsl */`precision highp float; in vec3 position, aLight; uniform mat4 projectionMatrix, viewMatrix; uniform vec2 uPixels; out vec3 vLight;
void main() { vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = vec4(p.xy, p.w, p.w); float a = 4.0 * uPixels.x * uPixels.y / (projectionMatrix[0][0] * projectionMatrix[1][1]);      // solid angle of a pixel
  vLight = position.y < -0.03 ? vec3(0) : aLight / a; gl_PointSize = 5.0; }`;
const FS = /* glsl */`precision highp float; uniform sampler2D uCloudLight; uniform vec2 uPixels; in vec3 vLight; out vec4 o;
void main() { vec2 q = (gl_PointCoord - 0.5) * 5.0; float s = textureLod(uCloudLight, gl_FragCoord.xy * uPixels, 0.0).a; o = vec4(vLight * (exp(-dot(q, q) * 0.8) * 0.255 * s * s), 1.0); }`;

export class Night {
  // view: uniforms of the cloud picture, pixels: {value: 1 / size of the picture}
  constructor(view, pixels) {
    const n = STARS.length / 4 + PLANETS.length + FAINT, g = this.geometry = new THREE.BufferGeometry(); this.n = n; g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.material = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: FS, uniforms: { uCloudLight: view.uCloudLight, uPixels: pixels }, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthWrite: false, depthFunc: THREE.LessEqualDepth });
    this.stars = new THREE.Points(g, this.material); this.stars.frustumCulled = false; this.stars.renderOrder = 1001; this.stars.name = 'stars'; this.stars.userData.noShadow = true;
    const U = v => ({ value: v }); this.uniforms = { uMoon: U(new THREE.Vector4(0, -1, 0, 0.0045)), uMoonSun: U(new THREE.Vector3(0, 1, 0)), uMoonLight: U(new THREE.Vector3()) }; this.v = new THREE.Vector3(); this.T = [0, 0, 0]; this.at = null;
  }
  // air: {mie, layer} of the day, sun: its direction
  update(utc, mie, layer, sun) {
    const f = frame(utc), u = this.uniforms, v = this.v, m = moonEcliptic(utc), d = u.uMoon.value, c = cos(m.lat), T = this.T; f.ecliptic(c * cos(m.lon), c * sin(m.lon), sin(m.lat), v); v.multiplyScalar(m.km); v.y -= EARTH_KM; const km = v.length(); lift(v.divideScalar(km)); d.set(v.x, v.y, v.z, MOON_KM / km);      // seen from here, not from the middle of the Earth
    u.uMoonSun.value.copy(sun); sunTransmittance(Math.max(v.y, -0.02), mie, T, 1.5, layer); u.uMoonLight.value.fromArray(T).multiplyScalar(ALBEDO * SUN_IRRADIANCE / Math.PI * 1.5);
    this.stars.visible = sun.y < 0.03; if (!this.stars.visible) return; const P = this.geometry.attributes.position, L = this.geometry.attributes.aLight, k0 = STARS.length / 4;
    const deep = Math.min(1, Math.max(0, (-sun.y - 0.035) / 0.05)), seen = SEEN * (1 + 80 * deep * deep), step = 0.4 - 0.13 * deep;      // the picture stays brighter than the night, so the stars go along with it
    const put = (i, mag, bv) => { lift(v); sunTransmittance(Math.max(v.y, 0.005), mie, T, 1.5, layer); const E = seen * MAG0 * 10 ** (-step * mag), w = 0.35 * bv; P.setXYZ(i, v.x, v.y, v.z); L.setXYZ(i, E * T[0] * (0.95 + w), E * T[1], E * T[2] * (1.12 - 1.3 * w)); };
    for (let i = 0; i < k0; i++) { const a = STARS[i * 4] * 15, b = STARS[i * 4 + 1]; f.equator(cos(b) * cos(a), cos(b) * sin(a), sin(b), v); put(i, STARS[i * 4 + 2], STARS[i * 4 + 3]); }
    planetsSeen(utc).forEach((p, i) => { f.ecliptic(...p.dir, v); put(k0 + i, p.mag, p.bv); });
    let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, k1 = k0 + PLANETS.length, gx = -0.8677, gy = -0.1981, gz = 0.4560;      // pole of the galaxy
    for (let i = 0; i < FAINT; i++) { let x, y, z; do { z = rnd() * 2 - 1; const a = rnd() * 360, c = Math.sqrt(1 - z * z); x = c * cos(a); y = c * sin(a); } while (rnd() > 0.35 + 0.65 * Math.exp(-((x * gx + y * gy + z * gz) ** 2) / 0.05)); f.equator(x, y, z, v); put(k1 + i, 5.4 + Math.log10(Math.max(rnd(), 0.002)) / 0.5 * 0.55, rnd() * 1.4 - 0.1); } P.needsUpdate = L.needsUpdate = true;
  }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
// For the background: the Moon at direction d, pix = angle of a pixel. It adds to the light of the air in front of it; its dark side is as dark as the sky.
export const MOON_GLSL = /* glsl */`
uniform vec4 uMoon; uniform vec3 uMoonSun, uMoonLight;
vec3 moon(vec3 d, float pix) {
  vec3 m = d - uMoon.xyz * dot(d, uMoon.xyz); float r = length(m) / uMoon.w; if (r > 1.0 + pix / uMoon.w || dot(d, uMoon.xyz) < 0.0) return vec3(0.0);
  vec3 n = m / uMoon.w - uMoon.xyz * sqrt(max(1.0 - r * r, 0.0)); float i = dot(n, uMoonSun), e = max(dot(n, -uMoon.xyz), 0.05);      // the ground of the Moon throws light back the way it came: evenly bright to its rim (Lommel-Seeliger)
  // the dark plains, very roughly
  float sea = 0.22 * smoothstep(0.62, 0.25, length(m.xy / uMoon.w - vec2(-0.32, 0.25))) + 0.18 * smoothstep(0.38, 0.12, length(m.xy / uMoon.w - vec2(0.35, 0.22)));
  return uMoonLight * (max(i, 0.0) / (max(i, 0.0) + e) * (1.0 - sea) * smoothstep(1.0 + 0.5 * pix / uMoon.w, 1.0 - 0.5 * pix / uMoon.w, r));
}
`;
