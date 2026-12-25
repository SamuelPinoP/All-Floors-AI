import { extras, underHat, type Fitting } from "./extras";
import type { BodyMeta, CostumeMeta, Library, Parts, PieceMeta } from "./library";
import type { Rig } from "../character/person";
import { toneOf, type Recipe, type Tone } from "./recipe";

export type Detail = "near" | "middle" | "far";
/** A part of somebody that is drawn with one picture. */
export interface Portion {
  /** Which picture: `skin-…`, `eyes-…`, or the file of a piece. "" when the colours say it all. */
  picture: string;
  normal: boolean; cut: boolean; twoSided: boolean;
  position: Float32Array; normals: Float32Array; uv: Float32Array;
  /** Red, green and blue, and for a beard how clear it is too. */
  color: Float32Array;
  skinIndex: Uint8Array; skinWeight: Uint8Array; index: Uint32Array;
}
export interface Built extends Rig { portions: Portion[] }

type Numbers = ArrayLike<number>;
/** Numbers from -8 to 8 are kept in two bytes. */
const UNIT = 1 / 4096;

/** The body's own places after every move, in decimetres. */
export function shapeBody({ meta, arrays }: Parts<BodyMeta>, shapes: Recipe["shapes"]): Float32Array {
  const places = Float32Array.from(arrays.positions), { moved, steps } = arrays;
  for (const [name, amount] of shapes) {
    const [start, count] = meta.shapes[name] ?? [0, 0], by = amount * 0.001;
    for (let i = start; i < start + count; i++) {
      const v = moved[i] * 3;
      places[v] += steps[i * 3] * by;
      places[v + 1] += steps[i * 3 + 1] * by;
      places[v + 2] += steps[i * 3 + 2] * by;
    }
  }
  return places;
}

/** Puts a piece on a body: every vertex hangs on three of the body's, a little way off. */
export function fit({ meta, arrays }: Parts<PieceMeta>, body: Float32Array): Float32Array {
  const { refs, weights, offsets } = arrays, out = new Float32Array(refs.length);
  const scale = meta.scale.map((pair, k) => pair ? Math.abs(body[pair[0] * 3 + k] - body[pair[1] * 3 + k]) / pair[2] : 1);
  for (let v = 0; v < refs.length; v += 3) for (let k = 0; k < 3; k++) {
    out[v + k] = (weights[v] * body[refs[v] * 3 + k] + weights[v + 1] * body[refs[v + 1] * 3 + k] + weights[v + 2] * body[refs[v + 2] * 3 + k] + offsets[v + k] * scale[k]) * UNIT;
  }
  return out;
}

/** Which way the surface faces at each place, from the finest triangles there are. */
function facing(places: Float32Array, from: Numbers, index: Numbers): Float32Array {
  const out = new Float32Array(places.length);
  for (let t = 0; t < index.length; t += 3) {
    const a = from[index[t]] * 3, b = from[index[t + 1]] * 3, c = from[index[t + 2]] * 3;
    const ux = places[b] - places[a], uy = places[b + 1] - places[a + 1], uz = places[b + 2] - places[a + 2];
    const vx = places[c] - places[a], vy = places[c + 1] - places[a + 1], vz = places[c + 2] - places[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const v of [a, b, c]) { out[v] += x; out[v + 1] += y; out[v + 2] += z; }
  }
  for (let v = 0; v < out.length; v += 3) {
    const length = Math.hypot(out[v], out[v + 1], out[v + 2]) || 1;
    out[v] /= length; out[v + 1] /= length; out[v + 2] /= length;
  }
  return out;
}

interface Sheet {
  picture: string; normal: boolean; cut: boolean; twoSided: boolean;
  places: Float32Array; from: Numbers; uv: Numbers; fine: Numbers; index: Numbers;
  bones: Numbers; pulls: Numbers;
  colour: (vertex: number) => Tone;
  /** How clear each vertex is, from 0 to 255. */
  alpha?: Numbers;
  /** The picture's own colour at a vertex, from 0 to 255, for when the picture isn't drawn. */
  shade?: Numbers;
}

const linear = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });

/** Lays sheets out as one portion, with only the vertices its triangles use. `plain` paints the pictures into the colours. */
function portion(sheets: Sheet[], plain: boolean, ground: number, size: number): Portion {
  const used = sheets.map(({ index }) => { const order = new Map<number, number>(); for (let i = 0; i < index.length; i++) if (!order.has(index[i])) order.set(index[i], order.size); return order; });
  const count = used.reduce((sum, { size: n }) => sum + n, 0), [first] = sheets, tones = first.alpha && !plain ? 4 : 3;
  const out: Portion = {
    picture: plain ? "" : first.picture, normal: !plain && first.normal, cut: !plain && first.cut, twoSided: first.twoSided,
    position: new Float32Array(count * 3), normals: new Float32Array(count * 3), uv: new Float32Array(plain ? 0 : count * 2), color: new Float32Array(count * tones),
    skinIndex: new Uint8Array(count * 4), skinWeight: new Uint8Array(count * 4), index: new Uint32Array(sheets.reduce((sum, { index }) => sum + index.length, 0)),
  };
  let start = 0, at = 0;
  sheets.forEach((sheet, s) => {
    const { places, from, uv, bones, pulls, shade } = sheet, normals = facing(places, from, sheet.fine);
    for (const [vertex, order] of used[s]) {
      const to = start + order, v = from[vertex], colour = sheet.colour(vertex);
      for (let k = 0; k < 3; k++) {
        out.position[to * 3 + k] = (places[v * 3 + k] - (k === 1 ? ground : 0)) * size;
        out.normals[to * 3 + k] = normals[v * 3 + k];
        out.color[to * tones + k] = colour[k] * (plain && shade ? linear[shade[vertex * 3 + k]] : 1);
      }
      if (tones === 4) out.color[to * 4 + 3] = sheet.alpha![vertex] / 255;
      if (!plain) { out.uv[to * 2] = uv[vertex * 2] * UNIT; out.uv[to * 2 + 1] = uv[vertex * 2 + 1] * UNIT; }
      for (let k = 0; k < 4; k++) { out.skinIndex[to * 4 + k] = bones[v * 4 + k]; out.skinWeight[to * 4 + k] = pulls[v * 4 + k]; }
    }
    for (let i = 0; i < sheet.index.length; i++) out.index[at++] = start + used[s].get(sheet.index[i])!;
    start += used[s].size;
  });
  return out;
}

/** The triangles of the skin that an outfit leaves in sight. */
function uncovered({ near, from, ...arrays }: Record<string, Numbers>, outfit: string): Uint16Array {
  const gone = new Set(Array.from(arrays[`${outfit}.gone`])), out: number[] = [];
  for (let t = 0; t < near.length; t += 3) if (!gone.has(from[near[t]]) && !gone.has(from[near[t + 1]]) && !gone.has(from[near[t + 2]])) out.push(near[t], near[t + 1], near[t + 2]);
  return Uint16Array.from(out);
}

export async function build(library: Library, recipe: Recipe, detail: Detail): Promise<Built> {
  const costume = recipe.costume ? await library.costume(recipe.costume) : null, names = { outfit: `outfit-${recipe.outfit}`, shoes: `shoes-${recipe.shoes}`, hair: recipe.hair && `hair-${recipe.hair}`, beard: recipe.beard && `beard-${recipe.beard}`, eyes: "face-eyes", brows: `brows-${recipe.brows}`, lashes: `lashes-${recipe.lashes}` };
  const body = await library.body(), pieces = new Map(await Promise.all(Object.values(names).filter((name) => name !== null).map(async (name) => [name, await library.piece(name)] as const)));
  const places = shapeBody(body, recipe.shapes), { slots } = body.meta, white: Tone = [1, 1, 1];
  const sheet = (name: string, picture = name, colour?: Tone): Sheet => {
    const piece = pieces.get(name)!, { arrays, meta } = piece;
    return {
      picture, normal: meta.normal, cut: meta.cut, twoSided: meta.twoSided, places: fit(piece, places), from: arrays.from, uv: arrays.uv, fine: arrays.near, index: arrays[detail],
      bones: arrays.bones, pulls: arrays.pulls, shade: arrays.shade, alpha: arrays.alpha, colour: colour ? () => colour : (vertex) => recipe.colours[slots[arrays.slot[vertex]]] ?? white,
    };
  };
  const far = detail === "far", beard = recipe.beard ? body.arrays[`beard.${recipe.beard}`] : null, { arrays } = body, bare = uncovered(arrays, recipe.outfit), skin: Sheet = {
    picture: `skin-${recipe.skin}`, normal: false, cut: false, twoSided: false, places, from: arrays.from, uv: arrays.uv, fine: bare, index: detail === "near" ? bare : arrays[`${recipe.outfit}.${detail}`],
    bones: arrays.bones, pulls: arrays.pulls, shade: arrays[`shade.${recipe.skin}`], // Under a beard the skin is darker, and from far away that is all there is of it.
    colour: beard ? (vertex) => recipe.colours.skin.map((value, k) => value + (recipe.colours.hair[k] * 0.8 - value) * (beard[vertex] / 255) * (far ? 1 : 0.6)) as Tone : () => recipe.colours.skin,
  };
  const outfit = sheet(names.outfit), shoes = sheet(names.shoes);
  if (costume) under(costume, body, skin, outfit);
  let ground = Infinity, top = -Infinity;
  for (let v = 1; v < shoes.places.length; v += 3) ground = Math.min(ground, shoes.places[v]);
  for (const v of body.meta.top) top = Math.max(top, places[v * 3 + 1]);
  const neck = body.meta.bones.find(({ name }) => name === "head")!.at, base = neck.reduce((sum, v) => sum + places[v * 3 + 1], 0) / neck.length;
  const size = recipe.height / (base - ground + (top - base) * recipe.head), joints: Built["joints"] = {};
  for (const { name, at } of body.meta.bones) {
    const middle: [number, number, number] = [0, 0, 0];
    for (const v of at) for (let k = 0; k < 3; k++) middle[k] += places[v * 3 + k] / at.length;
    joints[name] = [middle[0] * size, (middle[1] - ground) * size, middle[2] * size];
  }
  const lay = (sheets: Sheet[], plain = false) => portion(sheets, plain, ground, size);
  const layers = costume ? layersOf(costume, body, places, detail) : [], shod = costume?.meta.hides.shoes ? [] : [shoes];
  const clothes = lay([outfit], far), hair = names.hair ? lay([sheet(names.hair)], far) : null, { wearing } = recipe;
  const fitting: Fitting = { bones: body.meta.bones.map(({ name }) => name), ...skullOf(body, places, ground, size), neck: joints.neck, girth: recipe.height / 1.785, chest: clothes, spine: joints.chest };
  if (hair) underHat(wearing.hat, fitting, hair.position);
  const more = extras(wearing, fitting, { near: 1, middle: 1.6, far: 3.2 }[detail], far), rig = { joints, bones: body.meta.bones, height: recipe.height, head: recipe.head };
  if (far) return { ...rig, portions: [together([lay([skin], true), clothes, lay([...shod, sheet(names.eyes, "", [0.05, 0.04, 0.04])], true), ...hair ? [hair] : [], ...more, ...layers.length ? [lay(layers, true)] : []])] };
  const dark = (by: number) => recipe.colours.hair.map((value) => value * by) as Tone;
  return { ...rig, portions: [
    lay([skin]), clothes, ...shod.map((one) => lay([one])), lay([sheet(names.eyes, `eyes-${recipe.eyes}`, white)]), lay([sheet(names.brows, names.brows, dark(0.6))]), lay([sheet(names.lashes, names.lashes, dark(0.25))]),
    ...hair ? [hair] : [], ...names.beard ? [lay([sheet(names.beard, "beard")])] : [], ...[...new Set(more.map(({ picture }) => picture))].map((picture) => together(more.filter((one) => one.picture === picture))),
    ...[...new Set(layers.map(({ picture }) => picture))].map((picture) => lay(layers.filter((one) => one.picture === picture))),
  ] };
}

/** The layers of a costume on this body, each in its own colour, darker in its folds and dusty at the hem. */
function layersOf({ meta, arrays }: Parts<CostumeMeta>, body: Parts<BodyMeta>, places: Float32Array, detail: Detail): Sheet[] {
  const { refs, weights, tone, uv } = arrays, count = refs.length / 3, from = Uint32Array.from({ length: count }, (_, v) => v), at = fit({ meta: { body: meta.body, scale: [null, null, null], normal: false, cut: false, twoSided: true }, arrays }, places);
  const bones = new Uint8Array(count * 4), pulls = new Uint8Array(count * 4), sums = new Map<number, number>();
  for (let v = 0; v < count; v++) {
    sums.clear();
    for (let k = 0; k < 3; k++) for (let i = 0; i < 4; i++) { const bone = body.arrays.bones[refs[v * 3 + k] * 4 + i], pull = body.arrays.pulls[refs[v * 3 + k] * 4 + i] * weights[v * 3 + k]; if (pull > 0) sums.set(bone, (sums.get(bone) ?? 0) + pull); }
    const top = [...sums].sort((a, b) => b[1] - a[1]).slice(0, 4), all = top.reduce((sum, [, pull]) => sum + pull, 0);
    let left = 255;
    top.forEach(([bone, pull], i) => { bones[v * 4 + i] = bone; pulls[v * 4 + i] = Math.round((pull / all) * 255); left -= pulls[v * 4 + i]; });
    pulls[v * 4] += left;
  }
  return meta.layers.map((layer) => {
    const own = toneOf(layer.color), part = (level: Detail) => (arrays[level] as Uint16Array).subarray(layer[level][0], layer[level][0] + layer[level][1]);
    return { picture: `costume-${layer.kind}`, normal: false, cut: false, twoSided: true, places: at, from, uv, fine: part("near"), index: part(detail), bones, pulls, colour: (v) => own.map((value, k) => value * tone[v * 3 + k] / 160) as Tone };
  });
}

/** Takes away what a costume covers, so that nothing pokes through it: feet in boots, trouser legs in their shafts, sleeves in sleeves. */
function under({ meta: { hides } }: Parts<CostumeMeta>, body: Parts<BodyMeta>, skin: Sheet, outfit: Sheet) {
  const ankle = body.meta.bones.find(({ name }) => name === "footL")!.at, foot = ankle.reduce((sum, v) => sum + skin.places[v * 3 + 1], 0) / ankle.length + 0.3;
  const arms = new Set(body.meta.bones.flatMap(({ name }, i) => /^arm[LR]$/.test(name) ? [i] : [])), most = (v: number) => { let best = 0; for (let k = 1; k < 4; k++) if (outfit.pulls[v * 4 + k] > outfit.pulls[v * 4 + best]) best = k; return outfit.bones[v * 4 + best]; };
  const keep = (sheet: Sheet, wanted: (v: number) => boolean) => { const { index, from } = sheet, out: number[] = []; for (let t = 0; t < index.length; t += 3) if (wanted(from[index[t]]) || wanted(from[index[t + 1]]) || wanted(from[index[t + 2]])) out.push(index[t], index[t + 1], index[t + 2]); sheet.index = Uint32Array.from(out); };
  if (hides.shoes) keep(skin, (v) => skin.places[v * 3 + 1] > foot);
  keep(outfit, (v) => outfit.places[v * 3 + 1] > hides.below && !(hides.sleeves && arms.has(most(v))));
}

/** Where the top of the skull is and how wide it is, next to the one hats are modelled on. */
function skullOf({ meta, arrays }: Parts<BodyMeta>, places: Float32Array, ground: number, size: number): Pick<Fitting, "crown" | "skull"> {
  const top = Math.max(...meta.top.map((v) => places[v * 3 + 1]));
  let wide = 0, front = -Infinity, back = Infinity;
  for (let i = 0; i < arrays.from.length; i++) {
    const v = arrays.from[i] * 3, under = (top - places[v + 1]) * size;
    if (under < 0.05 || under > 0.075) continue;
    wide = Math.max(wide, Math.abs(places[v]));
    front = Math.max(front, places[v + 2]);
    back = Math.min(back, places[v + 2]);
  }
  return { crown: [0, (top - ground) * size - 0.008, ((front + back) / 2) * size], skull: (wide * size) / 0.0755 };
}

/** Several portions with the same picture, or none, as one, so that they are drawn in one go. */
function together(list: Portion[]): Portion {
  const join = (key: "position" | "normals" | "color" | "uv") => { const out = new Float32Array(list.reduce((sum, one) => sum + one[key].length, 0)); let at = 0; for (const one of list) { out.set(one[key], at); at += one[key].length; } return out; };
  const pulls = (key: "skinIndex" | "skinWeight") => { const out = new Uint8Array(list.reduce((sum, one) => sum + one[key].length, 0)); let at = 0; for (const one of list) { out.set(one[key], at); at += one[key].length; } return out; };
  const index = new Uint32Array(list.reduce((sum, one) => sum + one.index.length, 0));
  let at = 0, start = 0;
  for (const one of list) {
    for (let i = 0; i < one.index.length; i++) index[at++] = one.index[i] + start;
    start += one.position.length / 3;
  }
  return { ...list[0], twoSided: list.some(({ twoSided }) => twoSided), position: join("position"), normals: join("normals"), uv: join("uv"), color: join("color"), skinIndex: pulls("skinIndex"), skinWeight: pulls("skinWeight"), index };
}
