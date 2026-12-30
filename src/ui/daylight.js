// Sunrise and sunset for a flat horizon, in minutes of Swiss local time (NOAA formulas, good to a minute or two).
import { LAT, LON } from '../core/frame.js';
const R = Math.PI / 180;
export function summerTime(d) { const y = d.getFullYear(), last = m => { const e = new Date(y, m + 1, 0); return new Date(y, m, e.getDate() - e.getDay(), m === 2 ? 2 : 3); }; return d >= last(2) && d < last(9); }   // last Sunday in March to last Sunday in October
export function sunTimes(d) {
  const n = (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5, g = 2 * Math.PI / 365 * n, eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)), dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * R) / (Math.cos(LAT * R) * Math.cos(dec)) - Math.tan(LAT * R) * Math.tan(dec)) / R, off = summerTime(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12)) ? 120 : 60, noon = 720 - 4 * LON - eq + off; return { rise: noon - 4 * ha, set: noon + 4 * ha, noon };
}
