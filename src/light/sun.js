// Where the sun stands over Val Gamba for a Swiss clock time. Astronomical Almanac / Meeus low-precision series, good to about 0.01 degrees until 2050.
import { LAT, LON, E0, N0 } from '../core/frame.js';

const RAD = Math.PI / 180, sin = d => Math.sin(d * RAD), cos = d => Math.cos(d * RAD);
// The world's axes follow the national grid, which is turned against true north away from its central meridian (Bern). At the origin of the model: 1.33 degrees.
export const GRID_CONVERGENCE = (LON - 7.43958333) * sin(46.95240556) * (1 + 0.6e-3);     // deg by which grid north lies east of true north; grid azimuth = true azimuth - this

// Swiss civil time: summer time from the last Sunday of March to the last Sunday of October, changing at 01:00 UTC.
export function isSummerTime(utc) { const y = new Date(utc).getUTCFullYear(), last = m => { const d = new Date(Date.UTC(y, m + 1, 0, 1)); return d.getTime() - d.getUTCDay() * 864e5; }; return utc >= last(2) && utc < last(9); }
// date carries the Swiss clock in its local fields, whatever the time zone of the computer.
export function swissToUTC(date) { const wall = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()), winter = wall - 36e5; return isSummerTime(winter - 1) || isSummerTime(winter) ? wall - 72e5 : winter; }

// {elevation: apparent, with refraction at 1500 m; trueElevation; azimuth: from true north, clockwise; grid: azimuth in the model; declination}, radians
export function sunPosition(utc, lat = LAT, lon = LON) {
  const n = utc / 864e5 - 10957.5, T = n / 36525;                                             // days and centuries since J2000.0 (UT is close enough to TT here: 70 s = 0.0008 deg)
  const L = 280.46646 + 36000.76983 * T + 0.0003032 * T * T, g = 357.52911 + 35999.05029 * T - 0.0001537 * T * T;
  const C = (1.914602 - 0.004817 * T) * sin(g) + (0.019993 - 0.000101 * T) * sin(2 * g) + 0.000289 * sin(3 * g), node = 125.04 - 1934.136 * T;
  const lambda = L + C - 0.00569 - 0.00478 * sin(node), eps = 23.439291 - 0.0130042 * T + 0.00256 * cos(node);
  const ra = Math.atan2(cos(eps) * sin(lambda), cos(lambda)) / RAD, dec = Math.asin(sin(eps) * sin(lambda)) / RAD;
  const sidereal = 280.46061837 + 360.98564736629 * n + 0.000387933 * T * T, H = sidereal + lon - ra;
  const h = Math.asin(sin(lat) * sin(dec) + cos(lat) * cos(dec) * cos(H)) / RAD, az = Math.atan2(-sin(H), (Math.tan(dec * RAD) * cos(lat) - sin(lat) * cos(H))) / RAD;
  const refraction = h > -2 ? 0.0172 / Math.tan((h + 7.31 / (h + 4.4)) * RAD) * 0.83 : 0.32;      // Bennett, scaled to the thinner air of 1500 m
  const a = (az + 360) % 360; return { elevation: (h + refraction) * RAD, trueElevation: h * RAD, azimuth: a * RAD, grid: (a - GRID_CONVERGENCE) * RAD, declination: dec * RAD };
}
export const sunAt = date => sunPosition(swissToUTC(date));
export function direction({ grid, elevation }, out) { const c = Math.cos(elevation); return out.set(c * Math.sin(grid), Math.sin(elevation), -c * Math.cos(grid)); }

// Swiss clock hours at which the sun's middle passes this elevation (deg) on that day: [morning, evening], null if it never does.
export function passes(date, elevationDeg = -0.27) {
  const at = h => sunAt(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, h * 3600)).elevation / RAD - elevationDeg, out = [null, null]; let a = at(0);
  for (let h = 0.25; h <= 24; h += 0.25) { const b = at(h); if (a * b <= 0 && a !== b) { let p = h - 0.25, q = h, u = a; for (let i = 0; i < 20; i++) { const m = (p + q) / 2, v = at(m); if (u * v <= 0) q = m; else { p = m; u = v; } } out[b > a ? 0 : 1] = (p + q) / 2; } a = b; }
  return out;
}
// Mean direction of sunlight over the past weeks, weighted by its strength: what has been working on the snow. Length 0..1 = share of a day at full strength.
export function meltSun(utc, out) {
  let x = 0, y = 0, z = 0; for (const back of [3, 12, 25]) for (let h = 0; h < 24; h += 1) { const s = sunPosition(utc - back * 864e5 + (h - 12) * 36e5), e = Math.sin(s.trueElevation); if (e <= 0.02) continue; const w = Math.exp(-0.18 / e), c = Math.cos(s.trueElevation); x += w * c * Math.sin(s.grid); y += w * e; z -= w * c * Math.cos(s.grid); }
  return out.set(x, y, z).multiplyScalar(1 / 72);
}
