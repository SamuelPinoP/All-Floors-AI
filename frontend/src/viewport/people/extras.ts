import type { Look } from "../character/look";
import { block, join, limb, mesh, mirrored as both, type Shape, type V3 } from "../character/sculpt";
import type { Portion } from "./build";
import { hat, wrap } from "./woven";
import { toneOf, type Tone } from "./recipe";

/** Backpacks, which are modelled here. Everything is made for one head, neck and back, and then fitted. */
interface Part {
  shape: Shape; low: V3; high: V3; cell: number;
  paint: (x: number, y: number, z: number) => Tone;
  /** How much each joint pulls. */
  pull: (y: number) => [joint: string, weight: number][];
}

const ease = (from: number, to: number, value: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };
const lit = ([r, g, b]: Tone, light: number): Tone => [r * light, g * light, b * light];
const blend = (a: Tone, b: Tone, t: number): Tone => a.map((value, i) => value + (b[i] - value) * t) as Tone;

function packParts(look: Wearing): Part[] {
  const trim = toneOf(look.trim), shirt = toneOf(look.shirt), pack = toneOf(look.pack), packDark = lit(pack, 0.55);
  const bag = join(0.012, block([0, 1.265, -0.192], [0.132, 0.178, 0.076], 0.048), block([0, 1.425, -0.190], [0.140, 0.048, 0.086], 0.034), block([0, 1.215, -0.268], [0.092, 0.085, 0.026], 0.022));
  const roll = join(0.004, limb([-0.165, 1.048, -0.190], [0.165, 1.048, -0.190], 0.058, 0.058));
  const buckles = both((x, y, z) => Math.min(block([0.062, 1.27, -0.282], [0.011, 0.15, 0.010], 0.005)(x, y, z), Math.hypot(Math.max(0, Math.abs(x - 0.085) - 0.010), Math.hypot(y - 1.048, z + 0.190) - 0.0605) - 0.003));
  return [{
    shape: (x, y, z) => Math.min(bag(x, y, z), roll(x, y, z), buckles(x, y, z)), low: [-0.24, 0.97, -0.32], high: [0.24, 1.50, -0.08], cell: 0.0105,
    paint: (x, y, z) => buckles(x, y, z) < 0.003 ? packDark : roll(x, y, z) < 0.004 ? blend(trim, shirt, 0.35) : y > 1.385 ? lit(pack, 0.82) : pack,
    pull: () => [["chest", 1]],
  }];
}

export type Wearing = Pick<Look, "hat" | "hatColor" | "trim" | "carries" | "pack" | "shirt" | "jacket">;

/** The body that hats and packs have to fit. All in metres. */
export interface Fitting {
  bones: string[];
  /** The top, and the middle from front to back, of the skull, and how it compares with the one hats are modelled on. */
  crown: V3; skull: number;
  neck: V3; girth: number;
  /** Everything worn on the chest, to lay straps on. */
  chest: { position: ArrayLike<number>; index: ArrayLike<number> };
  spine: V3;
}

const CROWN: V3 = [0, 1.785, -0.012], NECK: V3 = [0, 1.495, -0.018];

/** The line where an upright plane from front to back cuts a surface, as metres from the middle in every direction. */
function outline({ position, index }: Fitting["chest"], x: number, middle: V3, turns: number): Float32Array {
  const reach = new Float32Array(turns);
  for (let t = 0; t < index.length; t += 3) {
    const cut: [number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const a = index[t + k] * 3, b = index[t + (k + 1) % 3] * 3, da = position[a] - x, db = position[b] - x;
      if (da * db >= 0) continue;
      const s = da / (da - db);
      cut.push([position[a + 1] + (position[b + 1] - position[a + 1]) * s - middle[1], position[a + 2] + (position[b + 2] - position[a + 2]) * s - middle[2]]);
    }
    if (cut.length < 2) continue;
    for (let s = 0; s <= 1; s += 0.25) {
      const y = cut[0][0] + (cut[1][0] - cut[0][0]) * s, z = cut[0][1] + (cut[1][1] - cut[0][1]) * s, far = Math.hypot(y, z);
      // Only the chest itself, not a head or the legs further along the same plane.
      if (far > 0.42) continue;
      const turn = Math.floor(((Math.atan2(z, y) / (Math.PI * 2)) + 1) * turns) % turns;
      reach[turn] = Math.max(reach[turn], far);
    }
  }
  return reach;
}

function straps(look: Wearing, fitting: Fitting): Portion {
  const turns = 72, middle: V3 = [0, fitting.spine[1], fitting.spine[2]], colour = lit(toneOf(look.pack), 0.55), size = fitting.girth, position: number[] = [], index: number[] = [];
  for (const side of [1, -1]) {
    // The chest falls back towards the arms, so the way over it is measured in a few places.
    const x = side * 0.092 * size, wide = 0.019 * size, reaches = [0, 0.03, 0.06, 0.09].map((more) => {
      const reach = outline(fitting.chest, x + side * more * size, middle, turns);
      return Array.from(reach, (_, i) => { let best = 0; for (let k = -1; k <= 1; k++) best = Math.max(best, reach[(i + k + turns) % turns]); return best; });
    });
    const over = (i: number, more: number) => { const at = Math.min(2.999, Math.max(0, more / 0.03)), low = Math.floor(at), a = reaches[low][(i + turns) % turns], b = reaches[low + 1][(i + turns) % turns]; return a && b ? a + (b - a) * (at - low) : a || b; };
    const start = position.length / 3;
    let rows = 0;
    // From the small of the back up over the shoulder and down to the ribs. Turning counts from straight up towards the front.
    for (let i = -22; i <= 21; i++) {
      const turn = (i / turns) * Math.PI * 2, more = ease(i < 0 ? 7 : 9, 21, Math.abs(i)) * (i < 0 ? 0.045 : 0.086), far = (over(i - 1, more) + 2 * over(i, more) + over(i + 1, more)) / 4;
      if (far < 0.05) continue;
      const lean = x + side * more * size;
      // Its lower end goes in under the arm.
      const sunk = ease(18, 21, i) * 0.016;
      for (const [across, off] of [[-1, 0.001 - sunk], [-0.8, 0.011 - sunk], [0.8, 0.011 - sunk], [1, 0.001 - sunk]]) {
        position.push(lean + across * wide, middle[1] + Math.cos(turn) * (far + off), middle[2] + Math.sin(turn) * (far + off));
      }
      if (rows++) for (let k = 0; k < 3; k++) { const a = start + (rows - 2) * 4 + k; index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
    }
  }
  const { bones } = fitting, chest = bones.indexOf("chest"), spine = bones.indexOf("spine"), count = position.length / 3;
  const places = Float32Array.from(position), skinIndex = new Uint8Array(count * 4), skinWeight = new Uint8Array(count * 4), color = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const up = Math.round(ease(middle[1] - 0.12, middle[1] + 0.06, places[v * 3 + 1]) * 255);
    skinIndex.set([chest, spine, 0, 0], v * 4);
    skinWeight.set([up, 255 - up, 0, 0], v * 4);
    color.set(colour, v * 3);
  }
  return { picture: "", normal: false, cut: false, twoSided: true, position: places, normals: facing(places, index), uv: new Float32Array(0), color, skinIndex, skinWeight, index: Uint32Array.from(index) };
}

function facing(position: Float32Array, index: ArrayLike<number>): Float32Array {
  const out = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k] * 3), u = [0, 1, 2].map((k) => position[b + k] - position[a + k]), v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) out[p + k] += n[k];
  }
  for (let v = 0; v < out.length; v += 3) { const length = Math.hypot(out[v], out[v + 1], out[v + 2]) || 1; for (let k = 0; k < 3; k++) out[v + k] /= length; }
  return out;
}

function model(parts: Part[], coarse: number, bones: string[], put: (x: number, y: number, z: number) => V3): Portion {
  const position: number[] = [], normals: number[] = [], color: number[] = [], skinIndex: number[] = [], skinWeight: number[] = [], index: number[] = [];
  for (const { shape, low, high, cell, paint, pull } of parts) {
    const clay = mesh(shape, low, high, cell * coarse), start = position.length / 3;
    for (let v = 0; v < clay.positions.length; v += 3) {
      const [x, y, z] = [clay.positions[v], clay.positions[v + 1], clay.positions[v + 2]], joints = pull(y);
      let open = 0;
      for (const far of [0.012, 0.03]) open += 0.5 * Math.min(1, Math.max(0, shape(x + clay.normals[v] * far, y + clay.normals[v + 1] * far, z + clay.normals[v + 2] * far) / far));
      position.push(...put(x, y, z));
      normals.push(clay.normals[v], clay.normals[v + 1], clay.normals[v + 2]);
      color.push(...lit(paint(x, y, z), 0.45 + 0.55 * open));
      const first = Math.round((joints[0][1]) * 255);
      skinIndex.push(bones.indexOf(joints[0][0]), joints[1] ? bones.indexOf(joints[1][0]) : 0, 0, 0);
      skinWeight.push(first, 255 - first, 0, 0);
    }
    for (const value of clay.indices) index.push(value + start);
  }
  return {
    picture: "", normal: false, cut: false, twoSided: false, position: Float32Array.from(position), normals: Float32Array.from(normals), uv: new Float32Array(0), color: Float32Array.from(color),
    skinIndex: Uint8Array.from(skinIndex), skinWeight: Uint8Array.from(skinWeight), index: Uint32Array.from(index),
  };
}

const moved = (from: V3, to: V3, size: number) => (x: number, y: number, z: number): V3 => [(x - from[0]) * size + to[0], (y - from[1]) * size + to[1], (z - from[2]) * size + to[2]];

/** Where a place on a scarf goes: around the neck, and with its end on whatever is worn on the chest. */
function lying({ neck, girth, chest: { position } }: Fitting) {
  const put = moved(NECK, neck, girth), STEP = 0.01, front = new Map<number, number>(), [, high, deep] = put(0, 1.48, 0.098), [, low] = put(0, 1.225, 0);
  for (let v = 0; v < position.length; v += 3) {
    if (position[v] < 0 || position[v] > 0.105 * girth) continue;
    const row = Math.round(position[v + 1] / STEP);
    front.set(row, Math.max(front.get(row) ?? -1, position[v + 2]));
  }
  // The end hangs down from the furthest place above it, as cloth does.
  const hang = new Map<number, number>();
  let far = -1;
  for (let row = Math.round(high / STEP); row >= Math.round(low / STEP) - 3; row--) { far = Math.max(far - 0.0012, front.get(row) ?? -1); hang.set(row, far); }
  return (x: number, y: number, z: number): V3 => {
    const place = put(x, y, z), down = ease(1.475, 1.44, y);
    if (!down) return place;
    const t = (1.48 - y) / 0.255, own = deep + (ease(0, 0.5, t) * 0.036 + ease(0.5, 1, t) * 0.012) * girth, rows = place[1] / STEP, a = hang.get(Math.floor(rows)) ?? -1, b = hang.get(Math.ceil(rows)) ?? a;
    return [place[0], place[1], place[2] + down * Math.max(0, a + (b - a) * (rows - Math.floor(rows)) + 0.011 - own)];
  };
}

/** Whatever somebody wears or carries besides clothes. `coarse` above 1 saves triangles, and `plain` leaves the pictures out. */
export function extras(look: Wearing, fitting: Fitting, coarse: number, plain: boolean): Portion[] {
  const { bones, crown, skull, girth, spine } = fitting, out: Portion[] = [];
  if (look.hat !== "none" && look.hat !== "fedora") out.push(...hat(look.hat, look, coarse, plain, bones.indexOf("head"), moved(CROWN, crown, skull)));
  if (look.carries === "scarf") out.push(...wrap(look, coarse, plain, bones.indexOf("chest"), bones.indexOf("neck"), lying(fitting)));
  if (look.carries === "pack") {
    const back = outline(fitting.chest, 0.004, [0, spine[1], spine[2]], 72), behind = Math.max(...back.slice(52, 57));
    out.push(model(packParts(look), coarse, bones, moved([0, 1.265, -0.116], [0, spine[1] + 0.02, spine[2] - behind], girth)), straps(look, fitting));
  }
  return out;
}

const HATS: Record<Exclude<Look["hat"], "none">, { edge: number; size: V3; middle: V3 }> = {
  straw: { edge: 1.722, size: [0.092, 0.086, 0.100], middle: [0, 1.738, -0.012] },
  beanie: { edge: 1.70, size: [0.093, 0.108, 0.107], middle: [0, 1.712, -0.016] },
  fedora: { edge: 1.73, size: [0.088, 0.090, 0.101], middle: [0, 1.738, -0.012] },
  cap: { edge: 1.70, size: [0.090, 0.090, 0.103], middle: [0, 1.716, -0.014] },
};

/** Presses hair flat under a hat. Places are in metres and are changed in place. Answers with the triangles that still show. */
export function underHat(hat: Look["hat"], { crown, skull }: Pick<Fitting, "crown" | "skull">, position: Float32Array, index: Uint32Array): Uint32Array {
  if (hat === "none") return index;
  const { edge, size, middle } = HATS[hat], to = moved(CROWN, crown, skull), [cx, cy, cz] = to(...middle), rim = to(0, edge, 0)[1];
  for (let v = 0; v < position.length; v += 3) {
    const above = ease(rim - 0.045, rim + 0.005, position[v + 1]);
    if (!above) continue;
    const x = position[v] - cx, y = position[v + 1] - cy, z = position[v + 2] - cz, out = Math.hypot(x / size[0], y / size[1], z / size[2]) / skull, in_ = out > 0.97 ? 1 + (0.97 / out - 1) * above : 1;
    position[v] = cx + x * in_; position[v + 1] = cy + y * in_; position[v + 2] = cz + z * in_;
  }
  if (hat !== "fedora") return index;
  // Felt is pinched at the top, where even flat hair would come through, so what is inside goes.
  const inside = (v: number) => position[v * 3 + 1] > rim - 0.003 && Math.hypot((position[v * 3] - cx) / size[0], (position[v * 3 + 2] - cz) / size[2]) < skull * 1.12, out: number[] = [];
  for (let t = 0; t < index.length; t += 3) if (!inside(index[t]) && !inside(index[t + 1]) && !inside(index[t + 2])) out.push(index[t], index[t + 1], index[t + 2]);
  return Uint32Array.from(out);
}
