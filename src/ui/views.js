// Named views in the groups of the menu, each group in alphabetical order. at: what you look at (LV95, m above the ground there). stand: where you are, in the same way, or from: relative to that point (m east, north, up).
// h: height in the list (ground of the model, summits after swissNAMES3D). ground: ground heights under at and stand, so that no place waits for a tile (print them with app.tiles.heightNow after a change of the ground or of a view).
// walk: one stands there on foot, with the eyes at the height of stand until the first step (sitting behind the dead larch, on the block of the sherpa). turn: exact direction [azimuth, pitch] in degrees instead of at
export const VIEWS = [
  { id: 'overview', ground: [1605.3, 1372.5], at: [2740700, 1128900, 0], stand: [2739850, 1131850, 520], fov: 48 },      // where the page opens; not in the menu
  { id: 'bon', group: 'Huts', name: 'Bon', h: 1812, ground: [1811.8, 1807.7], at: [2739394, 1130590, 3], stand: [2739440, 1130560, 14], fov: 48 },
  { id: 'setag', group: 'Huts', name: 'Setag', h: 1882, at: [2741345, 1129766, 2], from: [-17, -13, 5] },
  { id: 'setaggie', group: 'Huts', name: 'Setaggié', h: 1951, at: [2740708, 1128043, 2], from: [-14, 20, 5] },
  { id: 'gamba-in-dent', group: 'Huts', name: 'Val Gamba in Dent', h: 1469, at: [2740597, 1129633, 2], from: [22, 12, 6] },
  { id: 'gamba-in-fora', group: 'Huts', name: 'Val Gamba in Fora', h: 1355, ground: [1354.6, 1364], at: [2740272, 1130955, 2], stand: [2740292, 1130975, 7], fov: 55 },
  { id: 'bocheta-d-egion', group: 'POI', name: 'Bocheta d’Egion', h: 2145, ground: [2146, 2035.5], at: [2739791, 1127578, 0], from: [190, 80, 60] },
  { id: 'bocheta-de-setag', group: 'POI', name: 'Bocheta de Setag', h: 2374, ground: [2373.7, 2224], at: [2742246, 1129274, 0], from: [-230, 40, 60] },
  { id: 'laghiton', group: 'POI', name: 'Laghiton', h: 2144, ground: [2144.1, 2156.4], at: [2739617, 1128762, 0], from: [28, -34, 12] },
  { id: 'padion', group: 'POI', name: 'Padion', h: 2144, ground: [2192.8, 1822.9], at: [2741680, 1130903, 20], from: [-820, -130, 250] },
  { id: 'lareson', group: 'Hunting spots', name: 'Lareson', h: 1598, ground: [1598.27], turn: [204, -1], stand: [2740446.8, 1128936.2, 0.75], walk: true, fov: 55 },
  { id: 'sit-del-sherpa', group: 'Hunting spots', name: 'Sit del sherpa', h: 1550, ground: [1550.33], turn: [229.152, 0.731], stand: [2740891.99, 1130097.4, 2.19], walk: true, fov: 55 },
  { id: 'head', group: 'Valley', name: 'Head of the valley', h: 2196, ground: [2195.6, 1931.6], at: [2740560, 1127330, 0], from: [250, 900, 300] },
  { id: 'mouth', group: 'Valley', name: 'Mouth of the valley', h: 1313, ground: [1487.8, 1384.9], at: [2740250, 1130500, 0], from: [-900, 1750, 1150] },
  // Peaks of earlier versions of this page: not in the menu, but their addresses still lead there
  { id: 'pizzo-dello-strecciolino', ground: [2584.4, 2043.6], at: [2741958.1, 1130333.8, 0], from: [-560, -120, 160] },
  { id: 'piz-de-setag', ground: [2476.2, 1941.3], at: [2741935.5, 1128777.3, -40], from: [-560, 420, 220] },
  { id: 'piz-di-setaggiolo-di-dentro', ground: [2566.8, 2014.8], at: [2740361.6, 1126923.4, -60], from: [120, 760, 200] },
];
// Addresses of earlier versions of this page
export const OLD = { 'alp-de-bon': 'bon', 'alp-de-setag': 'setag', 'alp-de-setaggie': 'setaggie', laghitt: 'laghiton', 'piz-padion': 'padion' };
