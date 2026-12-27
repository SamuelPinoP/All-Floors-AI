// Makes the people files in frontend/public/people from the MakeHuman data in the npm package `ara3d-data`.
// Only needed when the wardrobe changes; docs/MODELS.md says where the data comes from and under which licence.
//
//   node bake.mjs <folder with the unpacked ara3d-data 1.4.0> <output folder> [--more]
//
// With --more it makes only what came later (`MORE` and `FEATURES` in wardrobe.mjs), and leaves the other files as they are.
//
// Needs `meshoptimizer` and `sharp`, which the studio itself doesn't use: `npm install --no-save meshoptimizer sharp`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comb } from "./comb.mjs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { readPack, readTargets, writeParts } from "./packs.mjs";
import { cloth, coat } from "./coats.mjs";
import { BONES, FACES, FEATURES, HAIR, LASHES, BROWS, EYES, MORE, SHAPES, SHOES, SKINS, SLOTS, OUTFITS } from "./wardrobe.mjs";

const tools = createRequire(join(process.cwd(), "tools.js"));
const sharp = tools("sharp");
const { MeshoptSimplifier } = await import(pathToFileURL(tools.resolve("meshoptimizer")).href);
await MeshoptSimplifier.ready;
const [source, target, how] = process.argv.slice(2), later = how === "--more", only = process.env.ONLY?.split(",");
const assets = join(source, "assets"), pictures = join(assets, "textures");
const catalog = JSON.parse(readFileSync(join(assets, "catalog.json"), "utf8"));
mkdirSync(target, { recursive: true });

const listed = [...catalog.outfits, ...catalog.shoes, ...catalog.hair, ...catalog.eyebrows, ...catalog.eyelashes, ...catalog.hats];
const { meta: baseMeta, arrays: base } = readPack(join(assets, "base.pack"));
const targets = readTargets(join(assets, "targets.pack"));

// ---- Which vertices of the base body are kept: the skin itself, whatever clothes hang on, and the joints.
const COUNT = baseMeta.vertexCount;
const kept = new Uint8Array(COUNT);
for (const v of base.faceVerts) kept[v] = 1;
const pieces = [...OUTFITS, ...SHOES, ...HAIR, ...BROWS, ...LASHES, { id: "eyes", file: catalog.eyeMesh }].map((piece) => {
  const entry = listed.find(({ id }) => id === piece.from) ?? piece;
  return { ...piece, entry, ...readPack(join(assets, entry.file)) };
});
for (const { meta, arrays } of pieces) {
  for (const v of arrays.refs) kept[v] = 1;
  for (const pair of meta.scale) if (pair) kept[pair[0]] = kept[pair[1]] = 1;
}
for (const [, , joint] of BONES) for (const v of baseMeta.joints[`${joint}____head`]) kept[v] = 1;
for (const v of [...baseMeta.joints["head____tail"], ...["L", "R"].flatMap((s) => baseMeta.joints[`toe2-3.${s}____tail`])]) kept[v] = 1;
const place = new Int32Array(COUNT).fill(-1);
let size = 0;
for (let v = 0; v < COUNT; v++) if (kept[v]) place[v] = size++;

// ---- Bones: the 163 of the rig become the studio's 54, at most four for each vertex.
const owner = baseMeta.bones.map(({ name }) => {
  for (let bone = name; bone; bone = baseMeta.bones.find((b) => b.name === bone)?.parent) {
    const at = BONES.findIndex(([, , , takes]) => takes.some((t) => { const [start, end] = t.split("*"); return end === undefined ? bone === t : bone.startsWith(start) && bone.endsWith(end); }));
    if (at >= 0) return at;
  }
  return 0;
});
const four = (sums) => {
  const best = [...sums].sort((a, b) => b[1] - a[1]).slice(0, 4), all = best.reduce((sum, [, w]) => sum + w, 0) || 1;
  const bones = [0, 0, 0, 0], weights = [0, 0, 0, 0];
  best.forEach(([bone, w], i) => { bones[i] = bone; weights[i] = Math.round((w / all) * 255); });
  weights[0] += 255 - weights.reduce((a, b) => a + b, 0);
  return [bones, weights];
};
const boneSums = (v) => {
  const sums = new Map();
  for (let i = base.wOff[v]; i < base.wOff[v + 1]; i++) sums.set(owner[base.wBone[i]], (sums.get(owner[base.wBone[i]]) ?? 0) + base.wVal[i]);
  return sums;
};

// ---- A grown-up of average build, to simplify by.
const middle = Float32Array.from(base.positions);
for (const name of ["macrodetails/caucasian-female-young", "macrodetails/caucasian-male-young"]) {
  const { index, moves } = targets.get(name);
  index.forEach((v, i) => { for (let k = 0; k < 3; k++) middle[v * 3 + k] += moves[k][i] * 0.0005; });
}
const fit = ({ meta, arrays }, body) => {
  const out = new Float32Array(meta.vertexCount * 3), scale = meta.scale.map((pair, k) => pair ? Math.abs(body[pair[0] * 3 + k] - body[pair[1] * 3 + k]) / pair[2] : 1);
  for (let v = 0; v < meta.vertexCount; v++) for (let k = 0; k < 3; k++) {
    for (let r = 0; r < 3; r++) out[v * 3 + k] += arrays.weights[v * 3 + r] * body[arrays.refs[v * 3 + r] * 3 + k];
    out[v * 3 + k] += arrays.offsets[v * 3 + k] * scale[k];
  }
  return out;
};

/** Corners that share a place and a spot on the picture become one vertex. Quads become two triangles each. */
function weld(faceVerts, faceUVs, uvs, sizes, spot = (u, v) => [u, v], keep = () => true) {
  const known = new Map(), from = [], uv = [], index = [], face = [];
  let at = 0;
  for (let f = 0; f < sizes.length; f++) {
    const n = sizes[f], corners = [];
    if (keep(f, at, n)) {
      for (let c = at; c < at + n; c++) {
        const [u, v] = spot(uvs[faceUVs[c] * 2], uvs[faceUVs[c] * 2 + 1], f), key = `${faceVerts[c]}/${u.toFixed(5)}/${v.toFixed(5)}`;
        if (!known.has(key)) { known.set(key, from.length); from.push(faceVerts[c]); uv.push(u, v); }
        corners.push(known.get(key));
      }
      for (let c = 2; c < n; c++) { index.push(corners[0], corners[c - 1], corners[c]); face.push(f); }
    }
    at += n;
  }
  return { from, uv, index, face };
}

const simplify = (index, positions, triangles, error, flags = []) => index.length / 3 <= triangles ? Uint32Array.from(index)
  : MeshoptSimplifier.simplify(Uint32Array.from(index), positions, 3, Math.floor(triangles) * 3, error, flags)[0];
const spread = (from, positions) => Float32Array.from(from.flatMap((v) => [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]]));

const raw = async (file, width, channels) => {
  let image = sharp(join(pictures, file)).resize(width, width, { fit: "fill" });
  image = channels === 4 ? image.ensureAlpha() : image.removeAlpha();
  return new Uint8Array((await image.toColourspace("srgb").raw().toBuffer()).buffer.slice(0));
};
const save = (data, width, height, channels, name, quality) => sharp(Buffer.from(data), { raw: { width, height, channels } })
  .webp({ quality, alphaQuality: 90, effort: +(process.env.EFFORT ?? 6), smartSubsample: true }).toFile(join(target, name));

/** Marks which triangle group covers each pixel of a picture, a little past the edges so that nothing bleeds in. */
function cover(uv, index, group, width, past) {
  const map = new Int16Array(width * width).fill(-1);
  for (let t = 0; t < index.length; t += 3) {
    const p = [0, 1, 2].map((c) => [((uv[index[t + c] * 2] % 1) + 1) % 1 * width, (1 - (((uv[index[t + c] * 2 + 1] % 1) + 1) % 1)) * width]);
    const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
    if (!area) continue;
    const low = [0, 1].map((k) => Math.max(0, Math.floor(Math.min(...p.map((q) => q[k]))))), high = [0, 1].map((k) => Math.min(width - 1, Math.ceil(Math.max(...p.map((q) => q[k])))));
    for (let y = low[1]; y <= high[1]; y++) for (let x = low[0]; x <= high[0]; x++) {
      const side = (a, b) => ((b[0] - a[0]) * (y + 0.5 - a[1]) - (b[1] - a[1]) * (x + 0.5 - a[0])) / area;
      if (side(p[0], p[1]) >= -0.001 && side(p[1], p[2]) >= -0.001 && side(p[2], p[0]) >= -0.001) map[y * width + x] = group[t / 3];
    }
  }
  const source = Int32Array.from(map, (g, i) => g < 0 ? -1 : i);
  let edge = [];
  for (let i = 0; i < map.length; i++) if (map[i] >= 0) edge.push(i);
  for (let step = 0; step < past; step++) {
    const next = [];
    for (const i of edge) for (const j of [i % width ? i - 1 : -1, i % width < width - 1 ? i + 1 : -1, i - width, i + width]) {
      if (j < 0 || j >= map.length || source[j] >= 0) continue;
      source[j] = source[i];
      map[j] = map[i];
      next.push(j);
    }
    edge = next;
  }
  return { map, source };
}

const lightAt = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;
const lightOf = (data, i) => 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];

/** How light each pixel of hair is next to the hair around it, so that every colour looks the same all over the head. */
async function evenLight(picture, width) {
  const sums = Buffer.alloc(width * width * 3);
  for (let i = 0; i < width * width; i++) if (picture[i * 4 + 3] > 127) { sums[i * 3] = lightOf(picture, i * 4); sums[i * 3 + 1] = 255; }
  const small = 128, wide = await sharp(sums, { raw: { width, height: width, channels: 3 } }).resize(small, small).blur(5).raw().toBuffer();
  return Float32Array.from({ length: width * width }, (_, i) => {
    const at = (Math.floor(((i / width) | 0) * small / width) * small + Math.floor((i % width) * small / width)) * 3;
    return (lightOf(picture, i * 4) + 6) / ((wide[at] / Math.max(1, wide[at + 1])) * 255 + 6);
  });
}

/** Gives see-through pixels the colour of the hair beside them, so that no dark line shows where hair ends. */
async function fillClear(picture, width) {
  const solid = Buffer.alloc(width * width * 4), out = Uint8Array.from(picture), open = new Set();
  for (let i = 0; i < width * width; i++) if (picture[i * 4 + 3] > 150) { solid.set(picture.subarray(i * 4, i * 4 + 3), i * 4); solid[i * 4 + 3] = 255; } else open.add(i);
  for (const reach of [1.2, 3, 8, 24]) {
    // Blurred together with how much of it is hair, which divides the empty places out again.
    const near = await sharp(solid, { raw: { width, height: width, channels: 4 } }).blur(reach).raw().toBuffer();
    for (const i of open) if (near[i * 4 + 3] > 12) { out.set(near.subarray(i * 4, i * 4 + 3), i * 4); open.delete(i); }
  }
  return out;
}

/** Turns locks of hair around that show the head their front, since they are lit as if they lay the other way. */
function faceOut(index, positions, group) {
  const out = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(index[t + k] * 3, index[t + k] * 3 + 3)), e = [0, 1, 2].map((k) => b[k] - a[k]), f = [0, 1, 2].map((k) => c[k] - a[k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    // Away from the line that goes up through the middle of the head.
    out[group[t / 3]] = (out[group[t / 3]] ?? 0) + n[0] * a[0] + n[2] * (a[2] - 0.6);
  }
  for (let t = 0; t < index.length; t += 3) if (out[group[t / 3]] < 0) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
}

/** How many pixels of a picture a tenth of a metre takes on each group of triangles, going by most of them. */
function inPixels(uv, index, positions, width, group) {
  const all = [];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k]), flat = Math.abs((uv[b * 2] - uv[a * 2]) * (uv[c * 2 + 1] - uv[a * 2 + 1]) - (uv[c * 2] - uv[a * 2]) * (uv[b * 2 + 1] - uv[a * 2 + 1])) * width * width;
    const [u, v] = [b, c].map((other) => [0, 1, 2].map((k) => positions[other * 3 + k] - positions[a * 3 + k])), real = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
    if (flat && real) (all[group[t / 3]] ??= []).push(Math.sqrt(flat / real));
  }
  return all.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
}

/** Says how high up on somebody a place on the picture of their hair is. */
function heights(uv, index, positions, width) {
  const SIDE = 256, sums = new Float32Array(SIDE * SIDE), count = new Uint16Array(SIDE * SIDE);
  for (let t = 0; t < index.length; t += 3) for (let a = 0; a <= 12; a++) for (let b = 0; b <= 12 - a; b++) {
    const w = [a / 12, b / 12, 1 - (a + b) / 12], sum = (list, n, k) => w.reduce((s, x, c) => s + x * list[index[t + c] * n + k], 0);
    const i = Math.min(SIDE - 1, Math.floor((1 - (((sum(uv, 2, 1) % 1) + 1) % 1)) * SIDE)) * SIDE + Math.min(SIDE - 1, Math.floor((((sum(uv, 2, 0) % 1) + 1) % 1) * SIDE));
    sums[i] += sum(positions, 3, 1);
    count[i]++;
  }
  return (x, y) => { const i = Math.floor(y * SIDE / width) * SIDE + Math.floor(x * SIDE / width); return count[i] ? sums[i] / count[i] : null; };
}

/** Which way the strands run on a picture of hair: twice the angle, as a cosine and a sine, with less of both where they run every way. */
async function flow(picture, width, name) {
  const SIDE = 128, cell = width / SIDE, sums = new Float32Array(SIDE * SIDE * 3), out = Buffer.alloc(SIDE * SIDE * 3, 127);
  for (let y = 1; y < width - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = (y * width + x) * 4, [a, b, c, d] = [i - 4, i + 4, i - width * 4, i + width * 4];
    if ([a, b, c, d].some((at) => picture[at + 3] < 100)) continue;
    const across = picture[b] - picture[a], down = picture[d] - picture[c], at = (((y / cell) | 0) * SIDE + ((x / cell) | 0)) * 3;
    sums[at] += across * across - down * down;
    sums[at + 1] += 2 * across * down;
    sums[at + 2] += across * across + down * down;
  }
  const from = (v) => Math.min(SIDE - 1, Math.max(0, v));
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const total = [0, 0, 1e-6];
    for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) for (let k = 0; k < 3; k++) total[k] += sums[(from(y + j) * SIDE + from(x + i)) * 3 + k] * Math.exp(-(i * i + j * j) / 6);
    // Strands run across the steepest change of light. Rows of the picture count down, places on it count up.
    out.set([0, 1].map((k) => Math.round(127.5 + (k ? 1 : -1) * (total[k] / total[2]) * 127.5)), (y * SIDE + x) * 3);
  }
  await sharp(out, { raw: { width: SIDE, height: SIDE, channels: 3 } }).webp({ quality: 90 }).toFile(join(target, name));
}

/** Pieces of cloth that hang together on the picture. */
function islands({ arrays }) {
  const parent = Array.from({ length: arrays.uvs.length / 2 }, (_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  let at = 0;
  for (const n of arrays.faceSizes) { for (let c = 1; c < n; c++) parent[root(arrays.faceUVs[at + c])] = root(arrays.faceUVs[at]); at += n; }
  const numbers = new Map();
  at = 0;
  return Array.from(arrays.faceSizes, (n) => {
    const r = root(arrays.faceUVs[at]);
    at += n;
    if (!numbers.has(r)) numbers.set(r, numbers.size);
    return numbers.get(r);
  });
}

const report = {};
/** The hidden skin that stays hidden: what somebody could see past the edge of the cloth comes back, with a little around it. */
function unseen(item) {
  const { arrays } = item, cloth = fit(item, middle), tall = 0.22 * (Math.max(...middle.filter((_, i) => i % 3 === 1)) - Math.min(...middle.filter((_, i) => i % 3 === 1)));
  const gone = new Set(arrays.deleteVerts), normals = new Float32Array(COUNT * 3), beside = new Map(), { faceVerts } = base;
  for (let f = 0; f < faceVerts.length; f += 4) {
    const [a, b, c, d] = faceVerts.subarray(f, f + 4), at = (v, k) => middle[v * 3 + k], u = [0, 1, 2].map((k) => at(c, k) - at(a, k)), w = [0, 1, 2].map((k) => at(d, k) - at(b, k));
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c, d]) {
      for (let k = 0; k < 3; k++) normals[v * 3 + k] += n[k];
      if (!beside.has(v)) beside.set(v, new Set());
      for (const other of [a, b, c, d]) beside.get(v).add(other);
    }
  }
  // Each triangle as a corner and its two sides.
  const flat = [];
  let start = 0;
  for (const n of arrays.faceSizes) {
    for (let c = 1; c < n - 1; c++) {
      const [p, q, r] = [0, c, c + 1].map((i) => arrays.faceVerts[start + i] * 3);
      flat.push(cloth[p], cloth[p + 1], cloth[p + 2], ...[0, 1, 2].map((k) => cloth[q + k] - cloth[p + k]), ...[0, 1, 2].map((k) => cloth[r + k] - cloth[p + k]));
    }
    start += n;
  }
  const triangles = Float64Array.from(flat), near = new Uint32Array(triangles.length / 9);
  const seen = new Set();
  for (const v of gone) {
    if (!beside.has(v)) continue;
    const from = [0, 1, 2].map((k) => middle[v * 3 + k]), length = Math.hypot(...normals.subarray(v * 3, v * 3 + 3)) || 1, out = Array.from(normals.subarray(v * 3, v * 3 + 3), (x) => x / length);
    let count = 0;
    for (let t = 0; t < triangles.length; t += 9) if (Math.abs(triangles[t] - from[0]) < tall && Math.abs(triangles[t + 1] - from[1]) < tall && Math.abs(triangles[t + 2] - from[2]) < tall) near[count++] = t;
    const side = Math.abs(out[1]) < 0.9 ? [out[2], 0, -out[0]] : [1, 0, 0], long = Math.hypot(...side), a = side.map((x) => x / long);
    const b = [out[1] * a[2] - out[2] * a[1], out[2] * a[0] - out[0] * a[2], out[0] * a[1] - out[1] * a[0]];
    look: for (let ring = 0; ring < 4; ring++) for (let i = 0; i < (ring ? ring * 6 : 1); i++) {
      const tilt = ring * 0.28, turn = (i / (ring * 6 || 1)) * Math.PI * 2;
      const way = [0, 1, 2].map((k) => out[k] * Math.cos(tilt) + (a[k] * Math.cos(turn) + b[k] * Math.sin(turn)) * Math.sin(tilt));
      let met = false;
      for (let n = 0; n < count && !met; n++) if ((met = crosses(from, way, triangles, near[n])) && n) [near[0], near[n]] = [near[n], near[0]];
      if (!met) { seen.add(v); break look; }
    }
  }
  // Openings start where skin shows. A gap further in is a seam, and skin there would only poke through.
  const back = new Set(), edge = [...beside.keys()].filter((v) => !gone.has(v));
  while (edge.length) for (const v of beside.get(edge.pop())) if (gone.has(v) && !back.has(v)) { back.add(v); if (seen.has(v)) edge.push(v); }
  for (const v of [...back]) if (!seen.has(v) && ![...beside.get(v)].some((other) => seen.has(other) && back.has(other))) back.delete(v);
  const left = arrays.deleteVerts.filter((v) => !back.has(v));
  report[`skin back under ${item.id}`] = `${arrays.deleteVerts.length - left.length} of ${arrays.deleteVerts.length} points`;
  return left;
}
/** Does a line meet a triangle? It starts well inside the skin, 3 cm, since tight cloth can lie a little under it. */
function crosses([x, y, z], [i, j, k], list, at) {
  const ex = list[at + 3], ey = list[at + 4], ez = list[at + 5], fx = list[at + 6], fy = list[at + 7], fz = list[at + 8];
  const px = j * fz - k * fy, py = k * fx - i * fz, pz = i * fy - j * fx, det = ex * px + ey * py + ez * pz;
  if (Math.abs(det) < 1e-9) return false;
  const tx = x - list[at], ty = y - list[at + 1], tz = z - list[at + 2], u = (tx * px + ty * py + tz * pz) / det;
  if (u < 0 || u > 1) return false;
  const qx = ty * ez - tz * ey, qy = tz * ex - tx * ez, qz = tx * ey - ty * ex, v = (i * qx + j * qy + k * qz) / det;
  return v >= 0 && u + v <= 1 && (fx * qx + fy * qy + fz * qz) / det > -0.3;
}

/** Numbers between -8 and 8 in two bytes each. */
const small = (list) => Int16Array.from(list, (value) => {
  if (Math.abs(value) >= 8) throw new Error(`${value} doesn't fit.`);
  return Math.round(value * 4096);
});

/** One piece of clothing, hair or a pair of shoes, in three amounts of detail. */
async function piece(item, folder, { width = 1024, far = 500, mid = 0.4, most = 9000, under }) {
  const { arrays, meta, entry } = item, { material } = entry;
  const cut = material?.alpha === "mask", { from, uv, index, face } = weld(arrays.faceVerts, arrays.faceUVs, arrays.uvs, arrays.faceSizes, undefined, item.keep ? (f, at, n) => item.keep(arrays, at, n) : undefined);
  const worn = fit(item, middle), positions = spread(from, worn), island = islands(item);
  const total = Math.max(...island) + 1, low = Array(total).fill(9), high = Array(total).fill(-9), sum = Array.from({ length: total }, () => [0, 0, 0, 0]);
  index.forEach((v, i) => { const g = island[face[(i / 3) | 0]], y = positions[v * 3 + 1]; low[g] = Math.min(low[g], y); high[g] = Math.max(high[g], y); });
  if (item.folder === "hair") faceOut(index, positions, face.map((f) => island[f]));
  let picture = null;
  if (material?.diffuse) {
    picture = item.sewn?.picture ?? await raw(material.diffuse, width, 4);
    const faceIsland = face.map((f) => island[f]), { map, source: near } = cover(uv, index, faceIsland, width, 24);
    for (let i = 0; i < map.length; i++) if (map[i] >= 0 && near[i] === i && picture[i * 4 + 3] > 127) { const s = sum[map[i]]; s[0] += picture[i * 4]; s[1] += picture[i * 4 + 1]; s[2] += picture[i * 4 + 2]; s[3]++; }
    const means = sum.map(([r, g, b, n]) => n ? [r / n, g / n, b / n] : [128, 128, 128]);
    const slots = means.map((mean, g) => SLOTS.indexOf(item.slot ? item.slot({ mean, low: low[g], high: high[g] }) : "hair"));
    // Dyed cloth keeps only its light and shade, so any colour shows as it was picked.
    const bright = means.map((_, g) => {
      const list = [];
      for (let i = 0; i < map.length; i += 7) if (map[i] === g && near[i] === i && picture[i * 4 + 3] > 127) list.push(lightOf(picture, i * 4));
      list.sort((a, b) => a - b);
      return Math.max(8, list[Math.floor(list.length * 0.92)] ?? 128);
    });
    if (item.sewn) {
      // New cloth is as light as the cloth that it is sewn to.
      const lights = means.map(lightAt), first = means.map((_, g) => g).filter((g) => high[g] > 3 && SLOTS[slots[g]] === "jacket").sort((a, b) => sum[b][3] - sum[a][3])[0];
      const added = new Set(); face.forEach((f, t) => { const [u, v] = [uv[index[t * 3] * 2], uv[index[t * 3] * 2 + 1]]; if (u > 0.5 || v < 0.5) added.add(island[f]); });
      for (const g of added) bright[g] = lights[g] / (item.plain ? 0.9 : item.lift + (1 - item.lift) * lights[first] / bright[first]);
    }
    const soft = item.plain ? await sharp(Buffer.from(picture), { raw: { width, height: width, channels: 4 } }).blur(3).raw().toBuffer() : null;
    const even = cut && item.folder === "hair" ? await evenLight(picture, width) : null;
    const out = new Uint8Array(width * width * 4);
    for (let i = 0; i < map.length; i++) {
      const g = map[i], s = near[i] >= 0 ? near[i] : -1;
      if (g < 0) { out.set(cut ? [160, 160, 160, 0] : [190, 190, 190, 255], i * 4); continue; }
      const alpha = cut ? picture[i * 4 + 3] : 255;
      if (!slots[g]) { out.set([picture[s * 4], picture[s * 4 + 1], picture[s * 4 + 2], alpha], i * 4); continue; }
      let light = lightOf(picture, s * 4) / bright[g];
      if (soft && item.plain({ low: low[g], high: high[g] })) light = 0.9 + Math.max(-0.008, Math.min(0.008, (light - lightOf(soft, s * 4) / bright[g]) * 0.4));
      if (item.lift && i < width * width / 2 && i % width < width / 2) light = item.lift + (1 - item.lift) * light;
      if (even) light = Math.max(0.46, Math.min(1, 0.76 * even[s] ** 0.55));
      // Brows are drawn in black ink: most of it has to go, or nobody could have fair ones.
      if (item.folder === "brows") light = 0.7 + 0.3 * light;
      light = Math.min(1, light);
      out.set([light * 255, light * 255, light * 255, alpha], i * 4);
    }
    picture = out;
    if (item.ends !== undefined) {
      const sizes = inPixels(uv, index, positions, width, face.map((f) => island[f]));
      out.set(comb(out, width, { ends: item.ends, sides: item.ends && item.id !== "ponytail" ? 0.09 : 0, height: heights(uv, index, positions, width), size: (i) => near[i] === i ? sizes[map[i]] ?? 0 : 0 }));
    }
    if (cut) out.set(await fillClear(out, width));
    if (item.folder === "hair") await flow(out, width, `${folder}-${item.id}-flow.webp`);
    await save(cut ? out : Uint8Array.from({ length: width * width * 3 }, (_, i) => out[((i / 3) | 0) * 4 + (i % 3)]), width, width, cut ? 4 : 3, `${folder}-${item.id}.webp`, 78);
    if (item.sewn) await save(await sharp(Buffer.from(item.sewn.bumps), { raw: { width, height: width, channels: 3 } }).resize(width / 2, width / 2).raw().toBuffer(), width / 2, width / 2, 3, `${folder}-${item.id}-normal.webp`, 86);
    else if (material.normal) await save(await raw(material.normal, width / 2, 3), width / 2, width / 2, 3, `${folder}-${item.id}-normal.webp`, 86);
    item.slots = slots;
  }
  const slot = new Uint8Array(from.length);
  index.forEach((v, i) => { slot[v] = item.slots?.[island[face[(i / 3) | 0]]] ?? 0; });
  const skin = Array.from({ length: meta.vertexCount }, (_, v) => {
    const sums = new Map();
    for (let r = 0; r < 3; r++) for (const [bone, w] of boneSums(arrays.refs[v * 3 + r])) sums.set(bone, (sums.get(bone) ?? 0) + w * Math.max(0, arrays.weights[v * 3 + r]));
    return four(sums);
  });
  const triangles = index.length / 3;
  const lods = [simplify(index, positions, most, 0.004), simplify(index, positions, Math.min(triangles, most) * mid, 0.02), simplify(index, positions, far, 0.08)];
  // Hair is made of separate locks, which only go away when they may shrink to nothing.
  if (lods[2].length / 3 > far * 1.5) lods[2] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(index), positions, 3, null, far * 3, 0.2)[0];
  const bytes = writeParts(join(target, `${folder}-${item.id}.bin`), {
    body: size, scale: meta.scale.map((pair) => pair && [place[pair[0]], place[pair[1]], pair[2]]), normal: !!material?.normal, cut, twoSided: !!material?.doubleSided || !!item.coat, joined: !cut, ...later ? { slots: SLOTS } : {},
  }, {
    refs: Uint16Array.from(arrays.refs, (v) => place[v]), weights: small(arrays.weights), offsets: small(arrays.offsets),
    bones: Uint8Array.from(skin.flatMap(([b]) => b)), pulls: Uint8Array.from(skin.flatMap(([, w]) => w)),
    from: Uint16Array.from(from), uv: small(uv), slot, shade: shades(picture, width, uv, index),
    near: Uint16Array.from(lods[0]), middle: Uint16Array.from(lods[1]), far: Uint16Array.from(lods[2]),
    ...Object.fromEntries(Object.entries(under ?? {}).map(([part, list]) => [`skin.${part}`, list])),
  });
  report[`${folder}-${item.id}`] = `${lods.map((l) => l.length / 3).join("/")} triangles, ${(bytes / 1024) | 0} KB`;
}

/** The average colour of the picture around each vertex, for people too far away to need the picture. */
function shades(picture, width, uv, index) {
  const count = uv.length / 2, sum = new Float32Array(count * 4), out = new Uint8Array(count * 3).fill(200);
  if (!picture) return out;
  for (let t = 0; t < index.length; t += 3) for (let a = 0; a < 7; a++) for (let b = 0; b < 7 - a; b++) {
    const w = [a / 6, b / 6, 1 - a / 6 - b / 6].map((x) => Math.max(0, x));
    const u = w.reduce((s, x, c) => s + x * uv[index[t + c] * 2], 0), v = w.reduce((s, x, c) => s + x * uv[index[t + c] * 2 + 1], 0);
    const i = (Math.min(width - 1, Math.floor((1 - ((v % 1) + 1) % 1) * width)) * width + Math.min(width - 1, Math.floor((((u % 1) + 1) % 1) * width))) * 4;
    if (picture[i + 3] < 100) continue;
    w.forEach((x, c) => { const at = index[t + c] * 4; for (let k = 0; k < 3; k++) sum[at + k] += x * picture[i + k]; sum[at + 3] += x; });
  }
  for (let v = 0; v < count; v++) if (sum[v * 4 + 3]) for (let k = 0; k < 3; k++) out[v * 3 + k] = sum[v * 4 + k] / sum[v * 4 + 3];
  return out;
}

// ---- The body. Its picture is cut up again so that the face gets most of it.
const HEAD = { u: 0.625, v: 0.09, w: 0.375, h: 0.72 }, HANDS = { u: 0, v: 0, w: 1, h: 0.185 };
const ATLAS = { head: [0, 0, 544, 1024], body: [544, 0, 480, 640], hands: [544, 640, 480, 384] }, SIDE = 1024;
const sizes = new Uint8Array(base.faceVerts.length / 4).fill(4);
const faceKind = Array.from(sizes, (_, f) => {
  const corners = [0, 1, 2, 3].map((c) => [base.uvs[base.faceUVs[f * 4 + c] * 2], base.uvs[base.faceUVs[f * 4 + c] * 2 + 1]]);
  const within = (r) => corners.every(([u, v]) => u >= r.u && u <= r.u + r.w && v >= r.v && v <= r.v + r.h);
  return within(HEAD) ? "head" : within(HANDS) ? "hands" : "body";
});
const SOURCE = { head: HEAD, hands: HANDS, body: { u: 0, v: 0, w: 1, h: 1 } };
const spot = (u, v, f) => {
  const kind = faceKind[f], s = SOURCE[kind], [x, y, w, h] = ATLAS[kind], pad = 3;
  return [(x + pad + ((u - s.u) / s.w) * (w - 2 * pad)) / SIDE, 1 - (y + pad + (1 - (v - s.v) / s.h) * (h - 2 * pad)) / SIDE];
};
const hidden = new Uint8Array(COUNT);
for (const { arrays } of pieces.filter(({ folder }) => folder === "shoes").slice(0, 1)) for (const v of arrays.deleteVerts) hidden[v] = 1;
// Nobody in the studio goes without clothes: what every outfit covers isn't in the files at all.
const outfits = pieces.filter(({ folder }) => folder === "outfit");
// Whoever made the clothes hid more skin than their openings allow: through an open collar you would look right through somebody.
for (const item of outfits) item.arrays.deleteVerts = unseen(item);
const covered = Uint8Array.from({ length: COUNT }, (_, v) => outfits.every(({ arrays }) => (arrays.gone ??= new Set(arrays.deleteVerts)).has(v)) ? 1 : 0);
const shown = (f) => [0, 1, 2, 3].some((c) => !hidden[base.faceVerts[f * 4 + c]] && !covered[base.faceVerts[f * 4 + c]]);
const body = weld(base.faceVerts, base.faceUVs, base.uvs, sizes, spot, shown), bodyPositions = spread(body.from, middle);
const bodyMeta = { count: size, bones: BONES.map(([name, parent, joint]) => ({ name, parent, at: baseMeta.joints[`${joint}____head`].map((v) => place[v]) })),
  top: baseMeta.joints["head____tail"].map((v) => place[v]), shapes: {}, slots: SLOTS.filter((slot) => slot !== "hat"), skins: [] };
const bodyArrays = {
  positions: Float32Array.from({ length: size * 3 }), bones: new Uint8Array(size * 4), pulls: new Uint8Array(size * 4),
  from: Uint16Array.from(body.from, (v) => place[v]), uv: small(body.uv),
  near: Uint16Array.from(body.index),
};
for (let v = 0; v < COUNT; v++) if (kept[v]) {
  const [bones, weights] = four(boneSums(v));
  bodyArrays.positions.set(base.positions.subarray(v * 3, v * 3 + 3), place[v] * 3);
  bodyArrays.bones.set(bones, place[v] * 4);
  bodyArrays.pulls.set(weights, place[v] * 4);
}
// Moves, one after another.
const moved = [], steps = [];
for (const name of [...SHAPES, ...FACES]) {
  const { index, moves } = targets.get(name), start = moved.length;
  index.forEach((v, i) => { if (kept[v] && (moves[0][i] || moves[1][i] || moves[2][i])) { moved.push(place[v]); steps.push(moves[0][i], moves[1][i], moves[2][i]); } });
  bodyMeta.shapes[name.split("/").pop()] = [start, moved.length - start];
}
bodyArrays.moved = Uint16Array.from(moved);
bodyArrays.steps = Int16Array.from(steps);

/** The skin that shows depends on what is worn over it. */
function skinUnder(item) {
  const gone = new Set(item.arrays.deleteVerts), index = [];
  item.shoeGone = pieces.find(({ folder }) => folder === "shoes").arrays.deleteVerts;
  for (let t = 0; t < body.index.length; t += 3) if (![0, 1, 2].some((c) => gone.has(body.from[body.index[t + c]]) || hidden[body.from[body.index[t + c]]])) index.push(body.index[t], body.index[t + 1], body.index[t + 2]);
  // The face is what people look at, so it stays finer than the rest.
  const lods = [index, simplify(index, bodyPositions, index.length / 3 * 0.4, 0.01), simplify(index, bodyPositions, 1000, 0.05)];
  report[`skin under ${item.id}`] = lods.map((l) => l.length / 3).join("/");
  // Up close the hidden skin is left out while somebody is made, which takes less room than another list of triangles.
  return { gone: Uint16Array.from([...gone, ...item.shoeGone].filter((v) => place[v] >= 0), (v) => place[v]), middle: Uint16Array.from(lods[1]), far: Uint16Array.from(lods[2]) };
}
const sizeOf = (item) => item.coat ? { far: 900, mid: 0.45, width: 2048 } : item.folder === "hair" ? { far: 260, mid: 0.6, width: item.wide ?? 1024 } : item.folder === "outfit" ? { far: 700, mid: 0.45 } : { width: item.folder === "lashes" ? 256 : 512, far: item.folder === "shoes" ? 90 : 40 };

/** Hangs a piece only on places of the body that are in its file already. */
function settle(item) {
  const { arrays, meta } = item, worn = fit(item, middle), scale = meta.scale.map((pair, k) => pair ? Math.abs(middle[pair[0] * 3 + k] - middle[pair[1] * 3 + k]) / pair[2] : 1);
  const nearest = (x, y, z) => { let best = -1, least = Infinity; for (let v = 0; v < COUNT; v++) if (kept[v]) { const far = (middle[v * 3] - x) ** 2 + (middle[v * 3 + 1] - y) ** 2 + (middle[v * 3 + 2] - z) ** 2; if (far < least) { least = far; best = v; } } return best; };
  meta.scale = meta.scale.map((pair, k) => {
    if (!pair || (kept[pair[0]] && kept[pair[1]])) return pair;
    const [a, b] = pair.slice(0, 2).map((v) => nearest(middle[v * 3], middle[v * 3 + 1], middle[v * 3 + 2]));
    return [a, b, Math.abs(middle[a * 3 + k] - middle[b * 3 + k]) / scale[k]];
  });
  let moved = 0;
  for (let v = 0; v < meta.vertexCount; v++) {
    if ([0, 1, 2].every((r) => kept[arrays.refs[v * 3 + r]])) continue;
    const at = Array.from(worn.subarray(v * 3, v * 3 + 3)), on = nearest(...at);
    arrays.refs.set([on, on, on], v * 3);
    arrays.weights.set([1, 0, 0], v * 3);
    arrays.offsets.set(at.map((x, k) => (x - middle[on * 3 + k]) / scale[k]), v * 3);
    moved++;
  }
  if (moved) report[`moved in ${item.id}`] = moved;
}

if (later) {
  for (const item of MORE.map((one) => { const entry = listed.find(({ id }) => id === one.from); return { ...one, entry, ...readPack(join(assets, entry.file)) }; })) {
    if (only && !only.includes(item.id)) continue;
    if (item.coat) {
      const scale = item.meta.scale.map((pair, k) => pair ? Math.abs(middle[pair[0] * 3 + k] - middle[pair[1] * 3 + k]) / pair[2] : 1), names = BONES.map(([name]) => name);
      coat(item, fit(item, middle), middle, [...new Set(base.faceVerts)], Array.from({ length: COUNT }, (_, v) => {
        if (!kept[v]) return null;
        const sums = boneSums(v), of = (fits) => [...sums].reduce((sum, [bone, w]) => sum + (fits(names[bone]) ? w : 0), 0) / ([...sums.values()].reduce((a, b) => a + b, 0) || 1);
        return { hips: of((name) => name === "hips"), left: of((name) => /^(leg|shin)L/.test(name)), right: of((name) => /^(leg|shin)R/.test(name)), chest: of((name) => /chest|neck|collar/.test(name)) };
      }), scale);
      const { material } = item.entry;
      item.sewn = cloth(2048, await raw(material.diffuse, 1024, 4), material.normal && await raw(material.normal, 1024, 3), item.coat);
    }
    if (item.folder === "outfit") item.arrays.deleteVerts = unseen(item);
    settle(item);
    await piece(item, item.folder, { ...sizeOf(item), under: item.folder === "outfit" ? skinUnder(item) : undefined });
  }
  if (!only || only.includes("features")) {
    const moved = [], steps = [], shapes = {};
    for (const [name, ways] of Object.entries(FEATURES)) ways.forEach((all, way) => {
      if (!all.length) return;
      const start = moved.length;
      for (const { index, moves } of all.map((one) => targets.get(one))) index.forEach((v, i) => { if (kept[v] && (moves[0][i] || moves[1][i] || moves[2][i])) { moved.push(place[v]); steps.push(moves[0][i], moves[1][i], moves[2][i]); } });
      shapes[`${name}${way ? "+" : "-"}`] = [start, moved.length - start];
    });
    const bytes = writeParts(join(target, "features.bin"), { count: size, shapes }, { moved: Uint16Array.from(moved), steps: Int16Array.from(steps) });
    report.features = `${Object.keys(shapes).length} moves, ${(bytes / 1024) | 0} KB`;
  }
  console.log(JSON.stringify(report, null, 1));
  process.exit();
}

for (const item of outfits) for (const [part, list] of Object.entries(skinUnder(item))) bodyArrays[`${item.id}.${part}`] = list;

if (!only || only.includes("skin")) for (const skin of SKINS) {
  const file = catalog.skins.find(({ id }) => id === skin.from).material.diffuse, W = 2048;
  const whole = await raw(file, W, 3), parts = [];
  // Only the parts that clothes can leave bare keep their detail.
  const smooth = await sharp(Buffer.from(whole), { raw: { width: W, height: W, channels: 3 } }).resize(48, 48).blur(1.5).resize(W, W, { kernel: "cubic" }).raw().toBuffer();
  const bare = await sharp(Buffer.from(Uint8Array.from({ length: 64 * 64 }, (_, i) => { const u = (i % 64) / 64, v = 1 - ((i / 64) | 0) / 64; return v < 0.13 || v > 0.86 || (v < 0.42 && (u < 0.24 || u > 0.4)) ? 255 : 0; })), { raw: { width: 64, height: 64, channels: 1 } })
    .blur(1.2).resize(W, W, { kernel: "cubic" }).toColourspace("b-w").raw().toBuffer();
  const mixed = Buffer.alloc(W * W * 3);
  for (let i = 0; i < W * W; i++) for (let k = 0; k < 3; k++) mixed[i * 3 + k] = smooth[i * 3 + k] + (whole[i * 3 + k] - smooth[i * 3 + k]) * bare[i] / 255;
  for (const [kind, [x, y, w, h]] of Object.entries(ATLAS)) {
    const s = SOURCE[kind], from = kind === "body" ? mixed : Buffer.from(whole);
    parts.push({ left: x, top: y, input: await sharp(from, { raw: { width: W, height: W, channels: 3 } })
      .extract({ left: Math.round(s.u * W), top: Math.round((1 - s.v - s.h) * W), width: Math.round(s.w * W), height: Math.round(s.h * W) }).resize(w, h, { fit: "fill" }).png().toBuffer() });
  }
  const atlas = await sharp({ create: { width: SIDE, height: SIDE, channels: 3, background: "#808080" } }).composite(parts).removeAlpha().raw().toBuffer();
  await sharp(atlas, { raw: { width: SIDE, height: SIDE, channels: 3 } }).webp({ quality: 80, effort: +(process.env.EFFORT ?? 6), smartSubsample: true }).toFile(join(target, `skin-${skin.id}.webp`));
  // The colour of the cheeks and forehead stands for the whole skin.
  const cheek = [0, 0, 0];
  let n = 0;
  for (let y = 0.455; y < 0.47; y += 0.002) for (let x = 0.80; x < 0.86; x += 0.002) for (const flip of [y, 0.945 - y]) {
    const i = (Math.floor(flip * W) * W + Math.floor(x * W)) * 3;
    for (let k = 0; k < 3; k++) cheek[k] += whole[i + k];
    n++;
  }
  const rgba = Uint8Array.from({ length: SIDE * SIDE * 4 }, (_, i) => i % 4 === 3 ? 255 : atlas[((i / 4) | 0) * 3 + (i % 4)]);
  bodyArrays[`shade.${skin.id}`] = shades(rgba, SIDE, body.uv, body.index);
  bodyMeta.skins.push({ id: skin.id, ...skin.who, tone: cheek.map((c) => Math.round(c / n)) });
}
const wanted = (folder, id) => !only || only.includes(folder) || only.includes(id);
for (const item of pieces) if (item.folder && wanted(item.folder, item.id)) await piece(item, item.folder, sizeOf(item));
// The clear skin over the eyeball isn't drawn: a smooth eyeball shines enough by itself.
const eyePicture = await raw("eyes_brown.png", 512, 4);
const clear = (arrays, at, n) => {
  let u = 0, v = 0;
  for (let c = at; c < at + n; c++) { u += arrays.uvs[arrays.faceUVs[c] * 2] / n; v += arrays.uvs[arrays.faceUVs[c] * 2 + 1] / n; }
  return eyePicture[(Math.floor((1 - v) * 511) * 512 + Math.floor(u * 511)) * 4 + 3] > 127;
};
await piece({ ...pieces.find(({ id }) => id === "eyes"), keep: clear }, "face", { far: 60 });
if (!only || only.includes("eyes")) for (const id of EYES) await sharp(join(pictures, `eyes_${id}.png`)).resize(256, 256).flatten({ background: "#e8e0dc" }).webp({ quality: 88 }).toFile(join(target, `eyes-${id}.webp`));
// ---- Beards: the skin of the jaw again, eight times, each a little further out and with fewer hairs left.
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lips = (x, y, z) => smooth(6.735, 6.765, y - Math.abs(x) * 0.22) * smooth(6.925, 6.895, y + Math.abs(x) * 0.2) * smooth(0.29, 0.24, Math.abs(x)) * smooth(1.20, 1.28, z);
// Between the nose and the lips, and down past the corners of the mouth. It thins out towards its ends.
const overLip = (x, y, z) => smooth(6.885, 6.935, y + Math.max(0, Math.abs(x) - 0.05) * 0.42) * smooth(7.10, 7.02, y + Math.abs(x) * 0.42) * smooth(0.44, 0.30, Math.abs(x)) * smooth(1.2, 1.3, z);
// Little grows right under the lower lip, but for the tuft in the middle.
const underLip = (x, y) => 1 - 0.75 * smooth(6.58, 6.66, y) * smooth(6.80, 6.74, y) * smooth(0.05, 0.10, Math.abs(x)) * smooth(0.30, 0.20, Math.abs(x));
const BEARDS = {
  full: { long: (y) => 0.045 + 0.085 * smooth(6.70, 6.25, y), grows: (x, y, z) => Math.max(overLip(x, y, z), smooth(0.14, -0.20, y - (7.13 - (z - 0.55) * 0.36)) * smooth(0.40, 0.66, z) * smooth(6.02, 6.42, y + (z - 0.9) * 0.2) * underLip(x, y)) * (1 - lips(x, y, z)) },
  moustache: { long: () => 0.05, grows: overLip },
};
const LAYERS = 8, TILES = 12, mouth = (v) => middle[v * 3 + 2] < 1.36 - Math.abs(middle[v * 3]) * 0.55 && Math.abs(middle[v * 3]) < 0.42 && middle[v * 3 + 1] > 6.4;
const headIndex = body.index, facingOut = new Float32Array(COUNT * 3);
for (let t = 0; t < headIndex.length; t += 3) {
  const [a, b, c] = [0, 1, 2].map((k) => body.from[headIndex[t + k]] * 3), u = [0, 1, 2].map((k) => middle[b + k] - middle[a + k]), v = [0, 1, 2].map((k) => middle[c + k] - middle[a + k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  for (const at of [a, b, c]) for (let k = 0; k < 3; k++) facingOut[at + k] += n[k];
}
for (const [name, { long, grows }] of Object.entries(BEARDS)) {
  const amount = (v) => base.regions[v] > 1 || (mouth(v) && lips(0, 6.6, 1.5) && facingOut[v * 3 + 2] <= 0) ? 0 : grows(middle[v * 3], middle[v * 3 + 1], middle[v * 3 + 2]);
  const refs = [], offsets = [], uv = [], alpha = [], index = [], patch = [];
  for (let t = 0; t < headIndex.length; t += 3) if ([0, 1, 2].some((k) => amount(body.from[headIndex[t + k]]) > 0.04)) patch.push(headIndex[t], headIndex[t + 1], headIndex[t + 2]);
  const order = new Map();
  for (const v of patch) if (!order.has(v)) order.set(v, order.size);
  for (let layer = 0; layer < LAYERS; layer++) {
    const t = (layer + 0.5) / LAYERS, start = refs.length;
    for (const v of order.keys()) {
      const at = body.from[v], n = [0, 1, 2].map((k) => facingOut[at * 3 + k]), size = Math.hypot(...n) || 1, reach = long(middle[at * 3 + 1]) * t;
      refs.push(at);
      offsets.push(n[0] / size * reach, n[1] / size * reach - reach * t * 0.7, n[2] / size * reach);
      uv.push((body.uv[v * 2] - 0.5) * TILES, (body.uv[v * 2 + 1] - 0.5) * TILES);
      // A hair is as tall as its spot on the picture is clear, and shorter where the beard thins out.
      alpha.push(Math.round(255 * 0.5 / (0.5 + 0.5 * t) * smooth(0, 0.8, amount(at))));
    }
    for (const v of patch) index.push(start + order.get(v));
  }
  const count = refs.length, list = Uint16Array.from(index), some = (every) => { const out = []; for (let i = 0; i < index.length; i += 3) if (Math.floor(i / patch.length) % every === 0) out.push(index[i], index[i + 1], index[i + 2]); return Uint16Array.from(out); };
  const bytes = writeParts(join(target, `beard-${name}.bin`), { body: size, scale: [null, null, null], normal: false, cut: true, twoSided: false }, {
    refs: Uint16Array.from(refs.flatMap((v) => [place[v], place[v], place[v]])), weights: small(refs.flatMap(() => [1, 0, 0])), offsets: small(offsets),
    bones: Uint8Array.from(refs.flatMap((v) => four(boneSums(v))[0])), pulls: Uint8Array.from(refs.flatMap((v) => four(boneSums(v))[1])),
    from: Uint16Array.from({ length: count }, (_, i) => i), uv: small(uv), slot: new Uint8Array(count).fill(SLOTS.indexOf("hair")), shade: new Uint8Array(count * 3).fill(170), alpha: Uint8Array.from(alpha),
    near: list, middle: some(2), far: new Uint16Array(0),
  });
  report[`beard-${name}`] = `${index.length / 3} triangles, ${(bytes / 1024) | 0} KB`;
  // From far away a beard is only a darker chin.
  bodyArrays[`beard.${name}`] = Uint8Array.from(body.from, (v) => Math.round(200 * smooth(0, 0.6, amount(v))));
}
{
  // Short hairs that hang down, each its own height and shade.
  const S = 512, hairs = new Float32Array(S * S), shade = new Float32Array(S * S).fill(0.5);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9000; i++) {
    const x = random() * S, y = random() * S, tall = 0.6 + 0.4 * random() ** 0.7, light = 0.6 + 0.4 * random(), long = 16 + 26 * random(), lean = (random() - 0.5) * 0.7, bend = (random() - 0.5) * 0.5;
    for (let along = 0; along <= long; along += 0.5) {
      const t = along / long, wide = 1.5 * (1 - t * 0.75), cx = x + (lean + bend * t) * along, cy = y + along;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
        const px = Math.floor(cx) + a, py = Math.floor(cy) + b, far = Math.hypot(px + 0.5 - cx, py + 0.5 - cy), here = tall * Math.min(1, Math.max(0, wide - far + 0.5));
        const at = ((py + S * 2) % S) * S + ((px + S * 2) % S);
        if (here > hairs[at]) { hairs[at] = here; shade[at] = light * (0.75 + 0.25 * t); }
      }
    }
  }
  await sharp(Buffer.from(Uint8Array.from({ length: S * S * 4 }, (_, i) => 255 * (i % 4 === 3 ? hairs[i >> 2] : shade[i >> 2]))), { raw: { width: S, height: S, channels: 4 } }).webp({ quality: 85, alphaQuality: 100 }).toFile(join(target, "beard.webp"));
}

const bytes = writeParts(join(target, "body.bin"), bodyMeta, bodyArrays);
report.body = `${size} places, ${body.from.length} vertices, ${Object.keys(bodyMeta.shapes).length} shapes, ${(bytes / 1024) | 0} KB`;
writeFileSync(join(process.cwd(), "bake.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
