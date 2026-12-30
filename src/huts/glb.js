// Reads a hut GLB into few big pieces: one per material and moving part, with all node transforms applied. Runs in the worker.
// Out: { parts, nodes, materials, images, empties, tris, box }. See docs/dev/huts/FORMAT.md for what the files may contain.
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const MOVES = /^(door|shutter_)/i, MARKS = /^(fire_|flue)/i;

const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
function local(n) {
  if (n.matrix) return Float64Array.from(n.matrix); const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [a, b, c] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return Float64Array.from([(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, t[0], t[1], t[2], 1]);
}

export function parseGlb(buffer) {
  const v = new DataView(buffer); if (v.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file'); let at = 12, json = null, bin = null;
  while (at < v.getUint32(8, true)) { const n = v.getUint32(at, true), t = v.getUint32(at + 4, true); at += 8; if (t === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, at, n))); else if (t === 0x004e4942) bin = { at, n }; at += n; }
  return { json, bin, buffer };
}

// Beams and boards that were mirrored while modelling come inside out: one sees through to their far side and they catch no light. Turns every closed
// piece with a negative volume the right way round. Closed = its area vectors add up to nothing. Returns how many pieces it turned.
export function turnInsideOut(position, normal, index, bake) {
  const n = position.length / 3, size = 1 << Math.ceil(Math.log2(n * 2 + 2)), table = new Int32Array(size).fill(-1), up = new Int32Array(n), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) { up[i] = i; const x = position[i * 3], y = position[i * 3 + 1], z = position[i * 3 + 2]; let h = (Math.imul(Math.round(x * 8192), 73856093) ^ Math.imul(Math.round(y * 8192), 19349663) ^ Math.imul(Math.round(z * 8192), 83492791)) & (size - 1); for (; ; h = (h + 1) & (size - 1)) { const k = table[h]; if (k < 0) { table[h] = i; break; } if (position[k * 3] === x && position[k * 3 + 1] === y && position[k * 3 + 2] === z) { up[i] = root(k); break; } } }
  for (let i = 0; i < index.length; i += 3) { const a = root(index[i]); up[root(index[i + 1])] = a; up[root(index[i + 2])] = a; }
  const sum = new Float64Array(n * 5);      // per piece: area vector, area, volume
  for (let i = 0; i < index.length; i += 3) {
    const g = root(index[i]), o = g * 3, a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3, ax = position[a] - position[o], ay = position[a + 1] - position[o + 1], az = position[a + 2] - position[o + 2], ux = position[b] - position[a], uy = position[b + 1] - position[a + 1], uz = position[b + 2] - position[a + 2], vx = position[c] - position[a], vy = position[c + 1] - position[a + 1], vz = position[c + 2] - position[a + 2];
    const x = (uy * vz - uz * vy) / 2, y = (uz * vx - ux * vz) / 2, z = (ux * vy - uy * vx) / 2, k = g * 5; sum[k] += x; sum[k + 1] += y; sum[k + 2] += z; sum[k + 3] += Math.hypot(x, y, z); sum[k + 4] += (ax * x + ay * y + az * z) / 3;
  }
  const bad = g => { const k = g * 5, A = sum[k + 3]; return sum[k + 4] < -1e-5 * A ** 1.5 && Math.hypot(sum[k], sum[k + 1], sum[k + 2]) < 1e-3 * A; }; let turned = 0;
  for (let i = 0; i < index.length; i += 3) if (bad(root(index[i]))) { const t = index[i + 1]; index[i + 1] = index[i + 2]; index[i + 2] = t; }
  for (let i = 0; i < n; i++) { const g = root(i); if (g === i && bad(i)) turned++; if (bad(g)) for (let c = 0; c < 3; c++) normal[i * 4 + c] = -normal[i * 4 + c]; if (bake) { const x = Math.sin((Math.round(position[g * 3] * 97) + Math.round(position[g * 3 + 1] * 89) * 3 + Math.round(position[g * 3 + 2] * 83) * 7) * 12.9898) * 43758.5453; bake[i * 4 + 1] = (x - Math.floor(x)) * 65535; } }      // one number per board or stone, so that no two look alike (the bake leaves this place free)
  return turned;
}

// What stands in a room, as a coarse 3D picture (about 11 cm): share of each cell that is filled with surfaces. The shader feels its way through it from a point
// towards window, lamp and stove, and sees corners and the dark under tables. box: { x, z, c, s, hx, hz, y0, h, n: [nx, ny, nz] }, doors left out.
export function fillRoom(parts, materials, box) {
  const [nx, ny, nz] = box.n, area = new Float32Array(nx * ny * nz), ex = 2 * box.hx / nx, ey = box.h / ny, ez = 2 * box.hz / nz, step = Math.min(ex, ey, ez) * 0.6, face = (ex * ey * ez) ** (2 / 3);
  for (const p of parts) {
    if (p.node >= 0 || /glass|leaf|grass/i.test(materials[p.material]?.name || '')) continue; const P = p.position, I = p.index, Q = new Float32Array(P.length);
    for (let i = 0; i < P.length; i += 3) { const x = P[i] - box.x, z = P[i + 2] - box.z; Q[i] = (x * box.c + z * box.s + box.hx) / ex; Q[i + 1] = (P[i + 1] - box.y0) / ey; Q[i + 2] = (z * box.c - x * box.s + box.hz) / ez; }
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3; if (Math.max(Q[a], Q[b], Q[c]) < 0 || Math.max(Q[a + 1], Q[b + 1], Q[c + 1]) < 0 || Math.max(Q[a + 2], Q[b + 2], Q[c + 2]) < 0 || Math.min(Q[a], Q[b], Q[c]) >= nx || Math.min(Q[a + 1], Q[b + 1], Q[c + 1]) >= ny || Math.min(Q[a + 2], Q[b + 2], Q[c + 2]) >= nz) continue;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], A = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2, long = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)), n = Math.min(Math.max(Math.ceil(long / step), 1), 90), w = A / (n * n) / face;
      for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) { let e = (k + 0.5) / n, f = (j + 0.5) / n; if (e + f > 1) { e = 1 - e; f = 1 - f; } const x = Math.floor(Q[a] + (Q[b] - Q[a]) * e + (Q[c] - Q[a]) * f), y = Math.floor(Q[a + 1] + (Q[b + 1] - Q[a + 1]) * e + (Q[c + 1] - Q[a + 1]) * f), z = Math.floor(Q[a + 2] + (Q[b + 2] - Q[a + 2]) * e + (Q[c + 2] - Q[a + 2]) * f); if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) area[(z * ny + y) * nx + x] += w; }
    }
  }
  return Uint8Array.from(area, v => Math.min(v * 1.6, 1) * 255);
}

export function readHut(buffer, room) {
  const { json: g, bin } = parseGlb(buffer);
  // An accessor as floats (normalised integers become 0..1 or -1..1) or, raw, as whole numbers
  const read = (i, raw) => {
    const a = g.accessors[i], w = SIZE[a.type], T = COMP[a.componentType], n = a.count, out = raw ? new Uint32Array(n * w) : new Float32Array(n * w); if (a.bufferView === undefined) return out;
    const b = g.bufferViews[a.bufferView], off = bin.at + (b.byteOffset || 0) + (a.byteOffset || 0), s = T.BYTES_PER_ELEMENT, stride = (b.byteStride || w * s), k = raw || !a.normalized ? 1 : { 5120: 1 / 127, 5121: 1 / 255, 5122: 1 / 32767, 5123: 1 / 65535 }[a.componentType] || 1;
    if (stride % s === 0 && off % s === 0) { const src = new T(buffer, off, ((n - 1) * stride) / s + w), q = stride / s; for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < w; c++) out[o++] = src[i * q + c] * k; }
    else { const d = new DataView(buffer), get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType]; for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < w; c++) out[o++] = d[get](off + i * stride + c * s, true) * k; }
    return out;
  };
  const nodes = [], empties = [], jobs = new Map(), prims = [];
  (function walk(list, M, moving) {
    for (const i of list || []) {
      const n = g.nodes[i], W = mul(M, local(n)); let m = moving;
      if (MOVES.test(n.name || '') && m < 0) { const l = Math.hypot(W[4], W[5], W[6]) || 1; m = nodes.length; nodes.push({ name: n.name, pivot: [W[12], W[13], W[14]], axis: [W[4] / l, W[5] / l, W[6] / l], extras: n.extras || null }); }
      if (MARKS.test(n.name || '')) empties.push({ name: n.name, p: [W[12], W[13], W[14]] });
      if (n.mesh !== undefined) for (const p of g.meshes[n.mesh].primitives) if ((p.mode ?? 4) === 4 && p.attributes.POSITION !== undefined) prims.push({ p, W, m });
      walk(n.children, W, m);
    }
  })(g.scenes?.[g.scene || 0]?.nodes || g.nodes.map((_, i) => i), Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), -1);
  for (const q of prims) { const key = q.m + '/' + (q.p.material ?? -1); if (!jobs.has(key)) jobs.set(key, { node: q.m, material: q.p.material ?? -1, prims: [], v: 0, n: 0 }); const j = jobs.get(key), vc = g.accessors[q.p.attributes.POSITION].count; j.prims.push(q); j.v += vc; j.n += q.p.indices === undefined ? vc : g.accessors[q.p.indices].count; }

  // White everywhere is a placeholder, not a bake
  const light = new Map(); let blank = true; for (const { p } of prims) { const c = p.attributes.COLOR_0; if (c === undefined || light.has(c)) continue; const C = read(c), w = SIZE[g.accessors[c].type]; light.set(c, C); if (blank) for (let i = 0; i < C.length; i += w) if (C[i] < 0.999) { blank = false; break; } }
  const parts = [], total = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; let tris = 0, turned = 0;
  for (const j of jobs.values()) {
    const position = new Float32Array(j.v * 3), normal = new Int16Array(j.v * 4), uv = new Float32Array(j.v * 2), bake = new Uint16Array(j.v * 4), index = new Uint32Array(j.n), box = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; let v0 = 0, i0 = 0, baked = true;
    for (const { p, W } of j.prims) {
      const P = read(p.attributes.POSITION), n = P.length / 3, pv = j.node >= 0 ? nodes[j.node].pivot : [0, 0, 0];
      const det = W[0] * (W[5] * W[10] - W[6] * W[9]) - W[4] * (W[1] * W[10] - W[2] * W[9]) + W[8] * (W[1] * W[6] - W[2] * W[5]), flip = det < 0, I = p.indices === undefined ? null : read(p.indices, true), ni = I ? I.length : n;
      for (let i = 0; i < ni; i += 3) { index[i0 + i] = v0 + (I ? I[i] : i); index[i0 + i + 1] = v0 + (I ? I[i + (flip ? 2 : 1)] : i + (flip ? 2 : 1)); index[i0 + i + 2] = v0 + (I ? I[i + (flip ? 1 : 2)] : i + (flip ? 1 : 2)); }
      for (let i = 0; i < n; i++) {
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], X = W[0] * x + W[4] * y + W[8] * z + W[12], Y = W[1] * x + W[5] * y + W[9] * z + W[13], Z = W[2] * x + W[6] * y + W[10] * z + W[14], o = (v0 + i) * 3; position[o] = X - pv[0]; position[o + 1] = Y - pv[1]; position[o + 2] = Z - pv[2];
        if (X < box[0]) box[0] = X; if (Y < box[1]) box[1] = Y; if (Z < box[2]) box[2] = Z; if (X > box[3]) box[3] = X; if (Y > box[4]) box[4] = Y; if (Z > box[5]) box[5] = Z;
      }
      // Normals go through the cofactor matrix, so any scale is fine
      let N = p.attributes.NORMAL !== undefined ? read(p.attributes.NORMAL) : null;
      if (N) { const c = [W[5] * W[10] - W[6] * W[9], W[6] * W[8] - W[4] * W[10], W[4] * W[9] - W[5] * W[8], W[2] * W[9] - W[1] * W[10], W[0] * W[10] - W[2] * W[8], W[1] * W[8] - W[0] * W[9], W[1] * W[6] - W[2] * W[5], W[2] * W[4] - W[0] * W[6], W[0] * W[5] - W[1] * W[4]], s = flip ? -1 : 1;
        for (let i = 0; i < n; i++) { const x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2], a = (c[0] * x + c[1] * y + c[2] * z) * s, b = (c[3] * x + c[4] * y + c[5] * z) * s, d = (c[6] * x + c[7] * y + c[8] * z) * s, l = 32767 / (Math.hypot(a, b, d) || 1), o = (v0 + i) * 4; normal[o] = a * l; normal[o + 1] = b * l; normal[o + 2] = d * l; } }
      else { const sum = new Float32Array(n * 3), q = position; for (let i = i0; i < i0 + ni; i += 3) { const a = index[i], b = index[i + 1], c = index[i + 2], ux = q[b * 3] - q[a * 3], uy = q[b * 3 + 1] - q[a * 3 + 1], uz = q[b * 3 + 2] - q[a * 3 + 2], vx = q[c * 3] - q[a * 3], vy = q[c * 3 + 1] - q[a * 3 + 1], vz = q[c * 3 + 2] - q[a * 3 + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const k of [a - v0, b - v0, c - v0]) { sum[k * 3] += nx; sum[k * 3 + 1] += ny; sum[k * 3 + 2] += nz; } }
        for (let i = 0; i < n; i++) { const l = 32767 / (Math.hypot(sum[i * 3], sum[i * 3 + 1], sum[i * 3 + 2]) || 1), o = (v0 + i) * 4; for (let c = 0; c < 3; c++) normal[o + c] = sum[i * 3 + c] * l; } }
      if (p.attributes.TEXCOORD_0 !== undefined) uv.set(read(p.attributes.TEXCOORD_0), v0 * 2);
      // Light parts are kept as square roots, which spends the 16 bits where rooms are dark
      if (!blank && p.attributes.COLOR_0 !== undefined) { const C = light.get(p.attributes.COLOR_0), w = SIZE[g.accessors[p.attributes.COLOR_0].type]; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) bake[(v0 + i) * 4 + c] = Math.sqrt(Math.min(Math.max(C[i * w + c], 0), 1)) * 65535; const mark = g.accessors[p.attributes.COLOR_0].componentType === 5121 ? 49000 : 65535; for (let i = 0; i < n; i++) bake[(v0 + i) * 4 + 3] = mark; }      // 8 bit: too coarse for rooms, the shader helps out
      else { baked = false; for (let i = 0; i < n; i++) { const o = (v0 + i) * 4; bake[o] = Math.sqrt(Math.max(0.5 + 0.5 * normal[o + 1] / 32767, 0.03)) * 65535; bake[o + 1] = bake[o + 2] = 65535; } }      // alpha 0 = not baked
      v0 += n; i0 += ni;
    }
    turned += turnInsideOut(position, normal, index, (g.materials?.[j.material]?.pbrMetallicRoughness?.baseColorFactor?.[3] ?? 1) < 0.75 ? null : bake);      // alpha 0.5: this place holds the height above the ground (snow in shaders.js)
    tris += j.n / 3; for (let k = 0; k < 3; k++) { total[k] = Math.min(total[k], box[k]); total[k + 3] = Math.max(total[k + 3], box[k + 3]); }
    parts.push({ node: j.node, material: j.material, position, normal, uv, bake, index: j.v < 65536 ? new Uint16Array(index) : index, box, baked });
  }
  const image = i => i === undefined ? null : g.textures[i].extensions?.EXT_texture_webp?.source ?? g.textures[i].source;
  const materials = (g.materials || []).map(m => { const p = m.pbrMetallicRoughness || {}, c = p.baseColorFactor || [1, 1, 1, 1]; return { name: m.name || '', base: c, metal: p.metallicFactor ?? 1, rough: p.roughnessFactor ?? 1, mask: m.alphaMode === 'MASK' ? m.alphaCutoff ?? 0.5 : 0, blend: m.alphaMode === 'BLEND', double: !!m.doubleSided, bump: m.normalTexture?.scale ?? 1, dark: m.occlusionTexture ? m.occlusionTexture.strength ?? 1 : 0, maps: { base: image(p.baseColorTexture?.index), normal: image(m.normalTexture?.index), orm: image(p.metallicRoughnessTexture?.index), ao: image(m.occlusionTexture?.index) }, extras: m.extras || null }; });
  const images = (g.images || []).map(m => { const b = g.bufferViews[m.bufferView]; return { type: m.mimeType || 'image/webp', bytes: buffer.slice(bin.at + (b.byteOffset || 0), bin.at + (b.byteOffset || 0) + b.byteLength) }; });
  return { parts, nodes, materials, images, empties, tris, turned, box: total, filled: room ? fillRoom(parts, materials, room) : null, extras: g.asset?.extras || g.scenes?.[g.scene || 0]?.extras || null };
}
export const buffersOf = h => [...h.parts.flatMap(p => [p.position.buffer, p.normal.buffer, p.uv.buffer, p.bake.buffer, p.index.buffer]), ...h.images.map(i => i.bytes), ...(h.filled ? [h.filled.buffer] : [])];
