// Coats that MakeHuman doesn't have, sewn onto the jackets that it has: longer, with folds, and a hood that lies on the back.

const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
/** The same numbers every time, from 0 to 1. */
const noise = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
/** A soft wave that never repeats, along one line. */
const wander = (x, seed) => { const i = Math.floor(x), t = x - i; return mix(noise(i + seed * 57), noise(i + 1 + seed * 57), t * t * (3 - 2 * t)) * 2 - 1; };

/** The parts of a mesh that hang together. */
function parts({ faceVerts, faceSizes }, count) {
  const parent = Array.from({ length: count }, (_, i) => i), root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  let at = 0;
  for (const n of faceSizes) { for (let c = 1; c < n; c++) parent[root(faceVerts[at + c])] = root(faceVerts[at]); at += n; }
  return Array.from({ length: count }, (_, v) => root(v));
}

/**
 * Makes a coat of a jacket. `worn` is where the jacket is on `body`, a grown-up of average build, in decimetres, and `held` says for each
 * vertex of the body how much each leg moves it. `flesh` lists those that are skin. The new cloth gets the lower half of the picture, and the jacket keeps the upper left.
 */
export function coat(item, worn, body, flesh, held, scale) {
  const { arrays, meta } = item, { long, flare, folds, hood } = item.coat, count = meta.vertexCount, part = parts(arrays, count);
  // The jacket is the part with sleeves.
  const reach = new Map();
  for (let v = 0; v < count; v++) { const r = reach.get(part[v]) ?? [9, -9, 0]; r[0] = Math.min(r[0], worn[v * 3 + 1]); r[1] = Math.max(r[1], Math.abs(worn[v * 3])); r[2]++; reach.set(part[v], r); }
  const jacket = [...reach].filter(([, [, wide]]) => wide > 4).sort((a, b) => b[1][2] - a[1][2])[0][0];
  // Its hem: the edges of the cloth that no other face shares, near the hips.
  const edges = new Map();
  let at = 0;
  arrays.faceSizes.forEach((n) => {
    for (let c = 0; c < n; c++) {
      const a = arrays.faceVerts[at + c], b = arrays.faceVerts[at + (c + 1) % n], key = a < b ? `${a}/${b}` : `${b}/${a}`;
      if (part[a] === jacket) edges.set(key, edges.has(key) ? null : [a, b]);
    }
    at += n;
  });
  const hem = [...edges.values()].filter((edge) => edge && edge.every((v) => worn[v * 3 + 1] < 0.75 && Math.abs(worn[v * 3]) < 2.6)), next = new Map(hem.map(([a, b]) => [b, a]));
  const starts = [...next.keys()].filter((v) => ![...next.values()].includes(v)), chains = (starts.length ? starts : [next.keys().next().value]).map((start) => {
    const chain = [start];
    for (let v = next.get(start); v !== undefined && !chain.includes(v); v = next.get(v)) chain.push(v);
    return chain;
  }).filter((chain) => chain.length > 5);

  const verts = [], uvs = [], faces = [], add = (x, y, z, u, v, hang) => { verts.push({ at: [x, y, z], hang }); uvs.push(u, v); return verts.length - 1; };
  const middleZ = 0.12, rows = 12;
  /** How far the legs come out in one direction at one height. */
  const legs = (angle, y) => {
    let far = 0;
    for (const v of flesh) if (Math.abs(body[v * 3 + 1] - y) < 0.25) {
      const x = body[v * 3], z = body[v * 3 + 2] - middleZ, turn = Math.abs(Math.atan2(Math.sin(Math.atan2(x, z) - angle), Math.cos(Math.atan2(x, z) - angle)));
      if (turn < 0.2) far = Math.max(far, Math.hypot(x, z));
    }
    return far;
  };
  for (const chain of chains) {
    const place = chain.map((v) => [worn[v * 3], worn[v * 3 + 1], worn[v * 3 + 2]]), run = [0];
    for (let i = 1; i < place.length; i++) run.push(run[i - 1] + Math.hypot(...place[i].map((value, k) => value - place[i - 1][k])));
    const whole = run.at(-1), grid = place.map(([x, y, z], i) => {
      const angle = Math.atan2(x, z - middleZ), start = Math.hypot(x, z - middleZ), column = [];
      for (let row = 0; row <= rows; row++) {
        const t = row / rows, low = mix(y, long, t), edge = Math.min(run[i], whole - run[i]);
        // Folds start under the hips and grow deeper; the front edges hang straight.
        const wave = Math.sin(run[i] * folds + wander(run[i] * 0.7 + t * 1.3, 3) * 1.6) * 0.11 + wander(run[i] * 1.9 + t * 0.8, 9) * 0.07;
        const far = Math.max(start + flare * t ** 0.8 + wave * smooth(0.02, 0.8, t) * smooth(0.1, 0.8, edge), legs(angle, low) + 0.3 * smooth(0, 0.3, t));
        column.push(row ? add(Math.sin(angle) * far, low, middleZ + Math.cos(angle) * far, 0.03 + 0.94 * run[i] / whole, 0.47 - 0.44 * t, t) : -1 - chain[i]);
      }
      return column;
    });
    // The first row is the hem itself, which needs places of its own on the new half of the picture.
    grid.forEach((column, i) => { const v = chain[i]; column[0] = add(worn[v * 3], worn[v * 3 + 1], worn[v * 3 + 2], 0.03 + 0.94 * run[i] / whole, 0.47, null); verts.at(-1).same = v; });
    for (let i = 1; i < grid.length; i++) for (let row = 1; row <= rows; row++) faces.push([grid[i - 1][row - 1], grid[i][row - 1], grid[i][row], grid[i - 1][row]].reverse());
  }
  if (hood) {
    // A hood that is down: a soft roll around the neck, deep at the back, whose point rests between the shoulders.
    const around = 26, across = 12, neck = { y: 5.75, z: -0.1, wide: 0.78, deep: 0.80 };
    const grid = Array.from({ length: around + 1 }, (_, i) => {
      const s = i / around * 2 - 1, angle = s * 2.35, back = Math.cos(angle * 0.5) ** 2, thick = mix(0.12, 0.46, smooth(0.1, 0.95, back)), column = [];
      for (let j = 0; j <= across; j++) {
        const turn = j / across * Math.PI * 1.75 - 0.5, crease = wander(angle * 3 + j * 0.35, 5) * 0.05 + Math.sin(angle * 9 + j * 0.7) * 0.022;
        const out = thick * (1 - Math.cos(turn)) * 0.95 + crease, up = Math.sin(turn) * thick * 0.85;
        const droop = back ** 3 * smooth(0.9, 3.4, turn) * 0.95, rx = neck.wide + out, rz = neck.deep + out + back ** 4 * smooth(1, 3.5, turn) * 0.1;
        const x = -Math.sin(angle) * rx, z = neck.z - Math.cos(angle) * rz, y = neck.y + up - droop - (1 - back) * 0.62 + back * 0.12;
        column.push(add(x, y, z, 0.53 + 0.44 * i / around, 0.55 + 0.4 * j / across, "hood"));
      }
      return column;
    });
    for (let i = 1; i <= around; i++) for (let j = 1; j <= across; j++) faces.push([grid[i - 1][j - 1], grid[i][j - 1], grid[i][j], grid[i - 1][j]]);
  }

  // Everything hangs on the body like the rest of the jacket does.
  const nearest = ([x, y, z], fits) => { let best = 0, least = Infinity; for (let v = 0; v < held.length; v++) if (fits(held[v])) { const far = (body[v * 3] - x) ** 2 + (body[v * 3 + 1] - y) ** 2 + (body[v * 3 + 2] - z) ** 2; if (far < least) { least = far; best = v; } } return best; };
  const refs = [...arrays.refs], weights = [...arrays.weights], offsets = [...arrays.offsets], own = [];
  for (const { at: spot, hang, same } of verts) {
    if (same !== undefined) { own.push(same); continue; }
    const on = hang === "hood" ? [nearest(spot, (one) => one?.chest > 0.5)] : [nearest([spot[0], 0.3, spot[2]], (one) => one?.hips > 0.5), nearest([Math.max(0.3, Math.abs(spot[0])), Math.max(spot[1], -4.15), spot[2]], (one) => one?.left > 0.9), nearest([-Math.max(0.3, Math.abs(spot[0])), Math.max(spot[1], -4.15), spot[2]], (one) => one?.right > 0.9)];
    const with_ = hang === "hood" ? 0 : smooth(0, 0.45, hang) * 0.92, left = smooth(-0.75, 0.75, spot[0]), share = on.length === 1 ? [1] : [1 - with_, with_ * left, with_ * (1 - left)];
    own.push(refs.length / 3);
    for (let r = 0; r < 3; r++) { refs.push(on[r] ?? on[0]); weights.push(share[r] ?? 0); }
    for (let k = 0; k < 3; k++) offsets.push((spot[k] - on.reduce((sum, v, r) => sum + body[v * 3 + k] * share[r], 0)) / scale[k]);
  }
  // Trousers under the coat would come through it, so only what an open front shows of them stays.
  const { open } = item.coat, unseen = new Set();
  for (let v = 0; v < count; v++) {
    const [low, , many] = reach.get(part[v]);
    if (low < -5 && many > 200 && worn[v * 3 + 1] > long + (open ? 1.1 : 2) && (!open || Math.abs(Math.atan2(worn[v * 3], worn[v * 3 + 2] - middleZ)) > 0.75)) unseen.add(v);
  }
  item.keep = ({ faceVerts }, at, n) => { for (let c = at; c < at + n; c++) if (!unseen.has(faceVerts[c])) return true; return false; };
  const old = arrays.uvs.length / 2;
  item.arrays = {
    ...arrays, refs, weights, offsets,
    faceVerts: [...arrays.faceVerts, ...faces.flat().map((v) => own[v])], faceUVs: [...arrays.faceUVs, ...faces.flat().map((v) => v + old)], faceSizes: [...arrays.faceSizes, ...faces.map(({ length }) => length)],
    // The jacket's own picture becomes the upper left quarter.
    uvs: [...Array.from(arrays.uvs, (value, i) => i % 2 ? 0.5 + value * 0.5 : value * 0.5), ...uvs],
  };
  item.meta = { ...meta, vertexCount: refs.length / 3 };
}

/** Paints the new cloth beside the jacket's picture: folds as light and shade, and as the way the surface faces. */
export function cloth(width, before, normals, { folds, stitch = true }) {
  const half = width / 2, out = new Uint8Array(width * width * 4).fill(255), bumps = new Uint8Array(width * width * 3), high = new Float32Array(width * width);
  const lower = (x, y) => y >= half;
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, u = x / width, v = 1 - y / width;
    if (!lower(x, y) && x < half) continue;
    const along = lower(x, y) ? (u - 0.03) / 0.94 * 13 : (u - 0.53) * 20, down = lower(x, y) ? (0.47 - v) / 0.44 : (v - 0.55) / 0.4;
    // Long soft folds that lean, small ones between them, and the grain of the cloth.
    const long = Math.sin(along * folds * 1.5 + wander(along * 0.9 + down * 1.6, 21) * 2) * 0.5, short = wander(along * 4.2 + wander(down * 5, 31) * 0.6, 41) * 0.35 * (0.6 + 0.4 * wander(down * 7 + along, 51));
    high[i] = (long + short) * smooth(-0.02, 0.35, down) + (noise(x * 13.1 + y * 7.7) - 0.5) * 0.02;
    let light = 0.88 + high[i] * 0.075;
    if (lower(x, y) && stitch) {
      const edge = Math.min(Math.abs(1 - down) * 4.4, Math.abs(along) * 1, Math.abs(13 - along) * 1);
      if (edge > 0.3 && edge < 0.36 && (x + y) % 9 < 6) light *= 0.72;
      if (edge < 0.05) light *= 0.8;
    }
    out.set([light * 215, light * 215, light * 215, 255], i * 4);
  }
  for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) { out.set(before.subarray((y * half + x) * 4, (y * half + x) * 4 + 4), (y * width + x) * 4); if (normals) bumps.set(normals.subarray((y * half + x) * 3, (y * half + x) * 3 + 3), (y * width + x) * 3); }
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    if (y < half && x < half) { if (!normals) bumps.set([128, 128, 255], (y * width + x) * 3); continue; }
    const i = y * width + x, left = high[y * width + Math.max(0, x - 2)], right = high[y * width + Math.min(width - 1, x + 2)], up = high[Math.max(0, y - 2) * width + x], down = high[Math.min(width - 1, y + 2) * width + x];
    const nx = (left - right) * 2.2, ny = (down - up) * 2.2, length = Math.hypot(nx, ny, 1);
    bumps.set([128 + nx / length * 127, 128 + ny / length * 127, 128 + 127 / length], i * 3);
  }
  return { picture: out, bumps };
}
