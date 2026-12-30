// Numbers that several files of the forest share.
export const NEAR_SUN_TO = [300, 350];                       // m: sharp shadows of single trees up to here (as in light/glsl.js), beyond it the shade stored with every tree
// Fineness of the picture (pixels per CSS pixel) for everything that chooses its detail by size on screen. The automatic resolution (gpu/pace.js) changes it in steps, every 20 to 40 pictures when the chip is busy;
// taken as it is, hundreds of trees and bushes changed their detail, and with it their brightness, in the same picture. So the choice follows within about a second.
export const calm = (was, now, dt) => { if (!(was > 0)) return now; const v = was + (now - was) * (1 - Math.exp(-Math.min(dt || 0.016, 0.1) * 2.5)); return Math.abs(v / now - 1) < 0.004 ? now : v; };
