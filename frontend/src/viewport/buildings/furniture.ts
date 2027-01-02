import * as THREE from "three";
import { leaves } from "./parts";
import { dice, type Dice } from "./plan";
import type { Piece } from "./rooms";
import { paint, type Paint, type Point, type Shape } from "./shape";

/** What a home or a shop chose its furniture in. */
export interface Taste { wood: Paint; dark: Paint; cloth: Paint; second: Paint; metal: Paint; paint: Paint; modern: boolean; gone: boolean }

const WOODS = ["#b98a58", "#a87647", "#8a5d3b", "#c9a477", "#6f4a30"], CLOTHS = ["#5d7a78", "#a65f42", "#b98f3f", "#8a8f86", "#40566e", "#76886a", "#9a8f7e", "#7a4f55"];
const LEAF = ["#3f6a35", "#4f7f3f", "#66954a", "#345a30"].map((tone) => new THREE.Color(tone)), WARM = new THREE.Color("#ffd9a0"), BLACK = paint("plain", "#1d1f21"), PALE = paint("plain", "#f2efe8");
const POT = ["#b46a4a", "#e4ded2", "#5b6a70", "#33373a", "#c9a477"], BOOK = ["#8c3b32", "#2f4e63", "#d8cfb8", "#5c6b46", "#b98a3c", "#3b3a3d", "#7d5a72", "#c06a45", "#9fb0b3"];

export function tasteOf(seed: number, modern: boolean, spooky = false): Taste {
  // Sheets over the seats, and wood that has gone dark.
  if (spooky) return { wood: paint("wood", "#4b382a"), dark: paint("wood", "#33261d"), cloth: paint("cloth", "#bdb8aa"), second: paint("cloth", "#a9a496"), metal: paint("plain", "#4d4333"), paint: paint("plain", "#5b5a52"), modern: false, gone: true };
  const roll = dice(seed * 71 + 29), wood = roll.pick(WOODS), cloth = roll.pick(CLOTHS);
  return {
    wood: paint("wood", wood), dark: paint("wood", roll.pick(["#5b3d29", "#4a3527", "#6f4a30"])), cloth: paint("cloth", cloth), second: paint("cloth", roll.pick(CLOTHS.filter((tone) => tone !== cloth))),
    metal: paint("plain", modern ? "#2a2c2e" : roll.pick(["#2a2c2e", "#8a6f45"])), paint: paint("plain", roll.pick(["#e9e4d8", "#54685f", "#3f5468", "#d9d2c3", "#7d8b86"])), modern, gone: false,
  };
}

interface Kit { shape: Shape; w: number; d: number; h: number; roll: Dice; taste: Taste; fine: number }
type Maker = (kit: Kit) => void;
const plain = (colour: THREE.ColorRepresentation) => paint("plain", colour);

function legs({ shape, w, d, taste }: Kit, top: number, look = taste.wood, thick = 0.045, inset = 0.05) {
  for (const x of [-w / 2 + inset, w / 2 - inset - thick]) for (const z of [-d / 2 + inset, d / 2 - inset - thick]) shape.soft(x, 0, z, x + thick, top, z + thick, look, 0.008, 1, { bottom: true });
}

/** A row of books, some leaning and some lying down. */
function books(shape: Shape, x0: number, x1: number, y: number, back: number, high: number, roll: Dice, fine: number) {
  if (fine === 0) { shape.box(x0 + 0.02, y, back, x1 - 0.05, y + high * 0.8, back + 0.19, plain(roll.pick(BOOK))); return; }
  for (let x = x0 + 0.01; x < x1 - 0.05;) {
    if (roll.chance(0.1)) {
      const wide = Math.min(0.2, x1 - x - 0.01);
      if (wide > 0.12) for (let i = 0; i < 3; i++) shape.box(x, y + i * 0.032, back, x + wide - i * 0.012, y + 0.03 + i * 0.032, back + 0.15, plain(roll.pick(BOOK)));
      x += wide + 0.02;
    } else if (roll.chance(0.07)) {
      const r = 0.045;
      if (x + r * 2 < x1) shape.post(x + r, y, y + high * 0.45, back + 0.12, r, plain(roll.pick(POT)), 8, r * 0.7);
      x += r * 2 + 0.03;
    } else {
      const thick = roll.range(0.022, 0.05), tall = high * roll.range(0.62, 0.9);
      if (x + thick < x1) shape.box(x, y, back, x + thick - 0.002, y + tall, back + roll.range(0.15, 0.2), plain(roll.pick(BOOK)), { back: false });
      x += thick;
    }
  }
}

function pot(shape: Shape, x: number, y: number, z: number, r: number, high: number, look: Paint, fine: number) {
  shape.post(x, y, y + high, z, r * 0.78, look, fine > 0 ? 14 : 8, r);
  shape.post(x, y + high - 0.02, y + high - 0.012, z, r * 0.9, plain("#3a2c20"), 8);
}

/** Long leaves that arch out of a pot. */
function fronds(shape: Shape, x: number, y: number, z: number, high: number, reach: number, count: number, roll: Dice) {
  for (let i = 0; i < count; i++) {
    const turn = i / count * Math.PI * 2 + roll.range(-0.3, 0.3), lean = roll.range(0.35, 1), long = high * roll.range(0.75, 1.05), wide = roll.range(0.05, 0.08), look = { wall: "plain" as const, colour: roll.pick(LEAF) };
    const at = (share: number, side: number): Point => {
      const out = reach * lean * share * share, up = long * (share - share * share * 0.32 * lean), half = wide * Math.sin(Math.PI * Math.min(1, share * 0.86 + 0.14)) * side;
      return [x + Math.cos(turn) * out - Math.sin(turn) * half, y + up, z + Math.sin(turn) * out + Math.cos(turn) * half];
    };
    for (let k = 0; k < 4; k++) {
      const a = k / 4, b = (k + 1) / 4, corners: [Point, Point, Point, Point] = [at(a, -1), at(a, 1), at(b, 1), at(b, -1)], [p, q, , s] = corners;
      const across = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2]), side = across.cross(new THREE.Vector3(s[0] - p[0], s[1] - p[1], s[2] - p[2])).normalize();
      // Light falls through a leaf, so both of its sides look up a little.
      shape.face(corners, look, undefined, [side.x, side.y + 0.8, side.z]);
      shape.face([corners[3], corners[2], corners[1], corners[0]], look, undefined, [-side.x, -side.y + 0.8, -side.z]);
    }
  }
}

function plant({ shape, w, h, roll, taste, fine }: Kit) {
  const r = w * 0.36, high = Math.min(0.42, h * 0.3);
  pot(shape, 0, 0, 0, r, high, plain(roll.pick(POT)), fine);
  if (taste.gone) {
    // Nobody has watered it for years: a bare stem and a few twigs.
    const dry = plain("#5a4a38");
    shape.post(0, high - 0.02, h * 0.6, 0, 0.016, dry, 6, 0.008);
    for (let i = 0; i < 9; i++) {
      const turn = i * 2.4 + roll.range(-0.4, 0.4), y0 = h * roll.range(0.36, 0.58), long = h * roll.range(0.16, 0.34), up = roll.range(0.3, 1.1);
      const tip: Point = [Math.cos(turn) * Math.cos(up) * long, y0 + Math.sin(up) * long, Math.sin(turn) * Math.cos(up) * long];
      bar(shape, [0, y0, 0], tip, 0.007, 0.003, dry, 4);
      if (fine > 0) bar(shape, [tip[0] * 0.6, y0 + (tip[1] - y0) * 0.6, tip[2] * 0.6], [tip[0] * 0.8 - Math.sin(turn) * long * 0.3, tip[1] + long * 0.1, tip[2] * 0.8 + Math.cos(turn) * long * 0.3], 0.004, 0.002, dry, 4);
    }
  } else if (roll.chance(0.5)) fronds(shape, 0, high - 0.02, 0, h - high, w * 0.62, fine > 0 ? 15 : 8, roll);
  else {
    shape.post(0, high - 0.02, h * 0.62, 0, 0.022, plain("#6a5137"), 6, 0.014);
    const size = 0.062;
    leaves(shape, fine > 1 ? 150 : fine ? 80 : 40, () => {
      const a = roll.range(0, Math.PI * 2), up = roll.range(-1, 1), out = Math.sqrt(1 - up * up), r2 = w * 0.5 * roll.range(0.75, 1);
      return [[Math.cos(a) * out * r2, h * 0.72 + up * h * 0.26, Math.sin(a) * out * r2], [Math.cos(a) * out, up * 0.6 + 0.5, Math.sin(a) * out]];
    }, fine > 1 ? size : size * 1.5, LEAF, roll);
  }
}

/** Seats with loose cushions, soft arms and short legs. `seats` is how many sit side by side. */
function seat({ shape, w, d, h, roll, taste, fine }: Kit, seats: number, look: Paint) {
  const arm = 0.17, low = 0.12, sit = 0.42, z0 = -d / 2, z1 = d / 2, r = fine > 0 ? 0.05 : 0;
  for (const x of [-w / 2 + 0.06, w / 2 - 0.1]) for (const z of [z0 + 0.05, z1 - 0.1]) shape.box(x, 0, z, x + 0.04, low, z + 0.04, taste.dark);
  shape.soft(-w / 2 + 0.02, low, z0, w / 2 - 0.02, 0.29, z1 - 0.03, look, r * 0.6);
  shape.soft(-w / 2 + 0.02, low, z0, w / 2 - 0.02, h, z0 + 0.2, look, r);
  for (const x of [-w / 2, w / 2 - arm]) shape.soft(x, low, z0, x + arm, 0.6, z1, look, r);
  const wide = (w - arm * 2) / seats;
  for (let i = 0; i < seats; i++) {
    const x = -w / 2 + arm + wide * i;
    shape.soft(x + 0.004, 0.28, z0 + 0.2, x + wide - 0.004, sit + 0.03, z1 - 0.01, look, r);
    shape.within(x + wide / 2, sit + 0.02, z0 + 0.27, 0, () => shape.soft(-wide / 2 + 0.01, 0, -0.08, wide / 2 - 0.01, h - sit + 0.02, 0.1, look, r * 1.3));
  }
  if (fine > 0) for (const side of seats > 1 ? [-1, 1] : [roll.chance(0.5) ? 1 : -1]) {
    const other = side > 0 ? taste.second : PALE;
    shape.within(side * (w / 2 - arm - 0.24), sit + 0.05, z0 + 0.47, side * -0.35, () => shape.soft(-0.2, 0, -0.06, 0.2, 0.36, 0.06, other.wall === "cloth" ? other : paint("cloth", "#e6dfd0"), 0.058));
  }
}

function painting({ shape, w, h, roll, taste }: Kit) {
  const x = w / 2, y = h / 2, rim = 0.035, z = -0.02, frame = roll.pick([taste.dark, BLACK, PALE, taste.wood]);
  shape.box(-x, -y, z, x, y, z + 0.028, frame, { bottom: true });
  shape.box(-x + rim, -y + rim, z + 0.02, x - rim, y - rim, z + 0.032, plain("#efe9dc"), { bottom: true });
  // A little landscape or a few plain shapes.
  const a = -x + rim * 2.2, b = x - rim * 2.2, low = -y + rim * 2.2, high = y - rim * 2.2, o = z + 0.0335;
  const patch = (u0: number, v0: number, u1: number, v1: number, u2: number, v2: number, u3: number, v3: number, tone: string, up: number) => shape.face([[u0, v0, o + up * 0.0012], [u1, v1, o + up * 0.0012], [u2, v2, o + up * 0.0012], [u3, v3, o + up * 0.0012]], plain(tone));
  if (taste.gone) {
    // Somebody whose face can't be made out any more, or the house itself by night.
    const c = (a + b) / 2, u = (high - low) / 2, m = (low + high) / 2, half = Math.min((b - a) / 2, u);
    const round = (x0: number, y0: number, wide: number, tall: number, tone: string, up: number) => {
      const at = (i: number): [number, number] => [x0 + Math.cos(i * Math.PI / 6) * wide, y0 + Math.sin(i * Math.PI / 6) * tall];
      for (let i = 0; i < 6; i++) { const [p, q, r, s] = [at(i), at(i + 1), at(11 - i), at(12 - i)]; patch(...p, ...q, ...r, ...s, tone, up); }
    };
    patch(a, low, b, low, b, high, a, high, roll.pick(["#2c2a24", "#24292a", "#2e2422"]), 0);
    if (roll.chance(0.6)) {
      patch(c - half * 0.72, low, c + half * 0.72, low, c + half * 0.34, m - u * 0.18, c - half * 0.34, m - u * 0.18, "#15130f", 1);
      patch(c - half * 0.16, m - u * 0.24, c + half * 0.16, m - u * 0.24, c + half * 0.13, m + u * 0.1, c - half * 0.13, m + u * 0.1, "#8d8168", 2);
      round(c, m + u * 0.3, half * 0.26, u * 0.36, "#9a8d72", 3);
      for (const way of [-1, 1]) round(c + way * half * 0.1, m + u * 0.34, half * 0.05, u * 0.05, "#1a1713", 4);
    } else {
      round(c + half * 0.5, high - u * 0.42, half * 0.2, u * 0.2, "#c9c2a4", 1);
      patch(a, low, b, low, b, low + u * 0.4, a, low + u * 0.55, "#14140f", 2);
      patch(c - half * 0.62, low + u * 0.3, c + half * 0.3, low + u * 0.3, c + half * 0.3, m + u * 0.1, c - half * 0.62, m + u * 0.1, "#0f0e0c", 3);
      patch(c - half * 0.74, m + u * 0.08, c + half * 0.42, m + u * 0.08, c - half * 0.16, m + u * 0.62, c - half * 0.18, m + u * 0.62, "#0f0e0c", 3);
      patch(c - half * 0.3, low + u * 0.62, c - half * 0.12, low + u * 0.62, c - half * 0.12, low + u * 0.86, c - half * 0.3, low + u * 0.86, "#d9a441", 4);
    }
  } else if (roll.chance(0.55)) {
    const [sky, far, near, sun] = roll.pick([["#d9c6a4", "#8a9a93", "#4f6350", "#e8a25c"], ["#b8cad2", "#6f8a99", "#38505c", "#f0e3c4"], ["#e6c3a8", "#b0705a", "#5b3f45", "#f3e2b8"], ["#cfd6cf", "#7f9a7f", "#44604a", "#e9d08e"]]);
    const mid = low + (high - low) * roll.range(0.35, 0.5), c = (a + b) / 2, rise = (high - low) * 0.22, s = (high - low) * 0.09, sx = a + (b - a) * roll.range(0.25, 0.75), sy = high - s * 2.2;
    patch(a, low, b, low, b, high, a, high, sky, 0);
    patch(sx - s, sy, sx, sy - s, sx + s, sy, sx, sy + s, sun, 1);
    patch(a, low, b, low, b, mid + rise * 0.4, c, mid + rise, far, 2);
    patch(a, low, b, low, c + (b - a) * 0.1, mid - rise * 0.3, a, mid + rise * 0.3, near, 3);
  } else {
    const tones = roll.pick([["#efe6d3", "#c0633f", "#2f4858", "#e0a94a"], ["#e9e4da", "#5f7f73", "#d08f6a", "#2b2f33"], ["#22303c", "#d9b36c", "#8fa7ad", "#c4553c"]]);
    patch(a, low, b, low, b, high, a, high, tones[0], 0);
    for (let i = 1; i < 4; i++) { const u = roll.range(a, a + (b - a) * 0.6), v = roll.range(low, low + (high - low) * 0.6), wide = (b - a) * roll.range(0.2, 0.4), tall = (high - low) * roll.range(0.2, 0.4); patch(u, v, u + wide, v, u + wide, v + tall, u, v + tall, tones[i], i); }
  }
}

/** Shelves between two sides, with what `fill` puts on each. */
function shelves({ shape, w, d, h, taste, fine }: Kit, count: number, look: Paint, fill: (y: number, high: number, x0: number, x1: number, back: number) => void, closed = 0) {
  const t = 0.03, back = -d / 2, r = fine > 0 ? 0.005 : 0, foot = 0.07, pitch = (h - foot - t) / count;
  for (const x of [-w / 2, w / 2 - t]) shape.soft(x, 0, back, x + t, h, d / 2, look, r, 1, { bottom: true });
  shape.box(-w / 2 + t, foot, back, w / 2 - t, h - t, back + 0.012, look, { back: false });
  shape.box(-w / 2 + t, 0, d / 2 - 0.05, w / 2 - t, foot, d / 2 - 0.03, taste.dark);
  for (let i = 0; i <= count; i++) {
    const y = foot + pitch * i;
    shape.soft(-w / 2 + t, y, back + 0.01, w / 2 - t, y + t, d / 2 - 0.004, look, r, 0);
    if (i === count) break;
    if (i < closed) for (const side of [-1, 1]) {
      const a = side < 0 ? -w / 2 + t + 0.004 : 0.003, b = side < 0 ? -0.003 : w / 2 - t - 0.004;
      shape.soft(a, y + t + 0.004, d / 2 - 0.03, b, y + pitch - 0.004, d / 2 - 0.006, look, r);
      shape.soft(side < 0 ? b - 0.06 : a + 0.045, y + pitch * 0.55, d / 2 - 0.008, side < 0 ? b - 0.045 : a + 0.06, y + pitch * 0.8, d / 2 + 0.012, taste.metal, 0.004);
    } else fill(y + t, pitch - t, -w / 2 + t, w / 2 - t, back + 0.015);
  }
}

/** Fronts of doors or drawers side by side. */
function fronts(shape: Shape, x0: number, x1: number, y0: number, y1: number, z: number, count: number, rows: number, look: Paint, metal: Paint, round: number) {
  const wide = (x1 - x0) / count, high = (y1 - y0) / rows;
  for (let i = 0; i < count; i++) for (let j = 0; j < rows; j++) {
    const a = x0 + wide * i + 0.004, b = x0 + wide * (i + 1) - 0.004, low = y0 + high * j + 0.004, top = y0 + high * (j + 1) - 0.004;
    shape.soft(a, low, z - 0.004, b, top, z + 0.018, look, round);
    const mid = (a + b) / 2;
    if (rows > 1) shape.soft(mid - 0.06, top - 0.055, z + 0.016, mid + 0.06, top - 0.043, z + 0.036, metal, 0.004);
    else { const u = i % 2 ? a + 0.03 : b - 0.042; shape.soft(u, (low + top) / 2 - 0.07, z + 0.016, u + 0.012, (low + top) / 2 + 0.07, z + 0.036, metal, 0.004); }
  }
}

/** Goods on a shelf: boxes, jars and tins. */
const goods = (kit: Kit) => (y: number, high: number, x0: number, x1: number, back: number) => {
  const { shape, roll, fine, d } = kit;
  if (fine === 0) { shape.box(x0 + 0.03, y, back, x1 - 0.06, y + high * 0.62, back + d * 0.55, plain(roll.pick(BOOK))); return; }
  for (let x = x0 + 0.03; x < x1 - 0.14;) {
    const wide = roll.range(0.08, 0.16), count = Math.max(1, Math.floor(roll.range(1, 4))), tall = high * roll.range(0.45, 0.82), look = plain(roll.pick(["#c0533f", "#d9a441", "#4f7d73", "#2f4e63", "#e6dcc6", "#8fa7ad", "#7a4f6b", "#6f8f4f"])), jar = roll.chance(0.4);
    for (let i = 0; i < count && x + wide < x1; i++, x += wide + 0.012) {
      if (jar) { shape.post(x + wide / 2, y, y + tall * 0.86, back + d * 0.42, wide * 0.44, look, 8); shape.post(x + wide / 2, y + tall * 0.86, y + tall, back + d * 0.42, wide * 0.34, plain("#d8d2c4"), 8); }
      else shape.box(x, y, back + 0.02, x + wide, y + tall, back + d * 0.62, look);
    }
    x += roll.range(0.02, 0.08);
  }
};

/** Loaves, buns and cakes: soft little shapes. */
function baked(shape: Shape, x0: number, x1: number, y: number, z: number, roll: Dice) {
  for (let x = x0; x < x1 - 0.1;) {
    const wide = roll.range(0.1, 0.24), tone = roll.pick(["#b9783f", "#c98f52", "#a4632f", "#dcb27a"]);
    if (x + wide < x1) shape.soft(x, y, z - 0.07, x + wide, y + roll.range(0.06, 0.1), z + 0.07, plain(tone), 0.035);
    x += wide + 0.025;
  }
}

function tins(shape: Shape, x: number, y: number, z: number, roll: Dice) {
  for (let i = 0; i < 3; i++) shape.post(x + i * 0.09, y, y + roll.range(0.1, 0.2), z + roll.range(-0.03, 0.03), 0.035, plain(roll.pick(POT)), 10);
}

function table(kit: Kit, look = kit.taste.wood) {
  const { shape, w, d, h, fine } = kit, r = fine > 0 ? 0.012 : 0;
  shape.soft(-w / 2, h - 0.04, -d / 2, w / 2, h, d / 2, look, r, 0);
  shape.box(-w / 2 + 0.07, h - 0.11, -d / 2 + 0.07, w / 2 - 0.07, h - 0.04, d / 2 - 0.07, look, { top: false });
  legs(kit, h - 0.04, look, 0.055, 0.05);
}

function crate(shape: Shape, x: number, y: number, z: number, w: number, h: number, d: number, roll: Dice) {
  const card = roll.chance(0.6), look = card ? plain(roll.pick(["#b08a5c", "#a47c4f", "#bd9a6c"])) : paint("planks", "#a9835a");
  shape.soft(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2, look, card ? 0.006 : 0.01, 0);
  if (card) shape.box(x - 0.03, y + h * 0.25, z + d / 2, x + 0.03, y + h + 0.002, z + d / 2 + 0.003, plain("#d9c39a"), { back: false });
}

function barrel(shape: Shape, x: number, y: number, z: number, look: Paint) {
  const r = 0.29, h = 0.88;
  shape.post(x, y, y + h, z, r, look, 16);
  for (const v of [0.02, h * 0.33, h * 0.66, h - 0.04]) shape.post(x, y + v, y + v + 0.025, z, r + 0.012, look, 16);
}

const MAKERS: Record<string, Maker> = {
  sofa: (kit) => seat(kit, kit.w > 2 ? 3 : 2, kit.taste.cloth),
  armchair: (kit) => seat(kit, 1, kit.taste.second),
  plant,
  painting,
  rug: ({ shape, w, d, roll }) => {
    const [main, rim, line] = roll.pick([["#b5a58a", "#6f4a3d", "#d9cdb4"], ["#7d8f8a", "#d8d0bd", "#4d5f5c"], ["#a05a44", "#e0d3b8", "#5b3a34"], ["#d3cabb", "#8a8477", "#efe9dc"]]);
    const flat = (inset: number, y: number, tone: string) => shape.box(-w / 2 + inset, 0.002, -d / 2 + inset, w / 2 - inset, y, d / 2 - inset, paint("cloth", tone), { back: true });
    flat(0, 0.012, rim); flat(0.1, 0.014, main); flat(0.24, 0.016, line); flat(0.28, 0.018, main);
  },
  runner: ({ shape, w, d, roll }) => {
    const tone = roll.pick(["#7a3f38", "#3f5a55", "#4a566b"]);
    shape.box(-w / 2, 0.002, -d / 2, w / 2, 0.012, d / 2, paint("cloth", tone));
    for (const z of [-d / 2 + 0.07, d / 2 - 0.12]) shape.box(-w / 2 + 0.02, 0.012, z, w / 2 - 0.02, 0.014, z + 0.05, paint("cloth", "#d8c79f"));
  },
  "low table": (kit) => {
    const { shape, w, d, h, roll, taste, fine } = kit;
    shape.soft(-w / 2, h - 0.035, -d / 2, w / 2, h, d / 2, taste.wood, fine > 0 ? 0.012 : 0, 0);
    shape.soft(-w / 2 + 0.06, 0.13, -d / 2 + 0.05, w / 2 - 0.06, 0.15, d / 2 - 0.05, taste.wood, 0, 0);
    legs(kit, h - 0.03, taste.modern ? taste.metal : taste.wood, 0.035);
    if (fine === 0) return;
    for (let i = 0; i < 3; i++) shape.box(-w * 0.34 + i * 0.008, h + i * 0.022, -0.1, -w * 0.34 + 0.24 - i * 0.02, h + 0.02 + i * 0.022, 0.08, plain(roll.pick(BOOK)));
    pot(shape, w * 0.22, h, 0, 0.06, 0.09, plain(roll.pick(POT)), fine);
    leaves(shape, 26, () => [[w * 0.22 + roll.range(-0.07, 0.07), h + roll.range(0.08, 0.2), roll.range(-0.07, 0.07)], [roll.range(-1, 1), 1, roll.range(-1, 1)]], 0.03, LEAF, roll);
  },
  "round table": ({ shape, w, h, taste, fine }) => {
    const n = fine > 0 ? 20 : 8;
    shape.post(0, h - 0.03, h, 0, w / 2, taste.wood, n);
    shape.post(0, 0.02, h - 0.03, 0, 0.03, taste.metal, 8);
    shape.post(0, 0, 0.02, 0, w * 0.32, taste.metal, n);
    if (fine > 0) { shape.post(0.12, h, h + 0.07, 0.05, 0.032, PALE, 10, 0.04); shape.post(-0.1, h, h + 0.1, -0.08, 0.025, plain("#5b6a70"), 8); }
  },
  table: (kit) => {
    table(kit);
    if (kit.fine === 0) return;
    const { shape, h, roll, fine } = kit;
    shape.post(0, h, h + 0.05, 0, 0.13, plain(roll.pick(POT)), 14, 0.17);
    for (let i = 0; i < 6; i++) { const a = i * 1.05, r = i ? 0.075 : 0; shape.soft(Math.cos(a) * r - 0.035, h + 0.035, Math.sin(a) * r - 0.035, Math.cos(a) * r + 0.035, h + 0.105, Math.sin(a) * r + 0.035, plain(roll.pick(["#c4553c", "#d9a441", "#7f9a45"])), 0.034); }
    if (fine > 1) for (const side of [-1, 1]) for (const x of [-kit.w * 0.25, kit.w * 0.25]) shape.post(x, h, h + 0.012, side * kit.d * 0.3, 0.11, PALE, 14, 0.12);
  },
  chair: (kit) => {
    const { shape, w, d, h, taste, fine } = kit, look = taste.wood, sit = 0.45, r = fine > 0 ? 0.012 : 0, back = -d / 2;
    shape.soft(-w / 2, sit - 0.035, back + 0.03, w / 2, sit, d / 2, look, r, 2);
    if (fine > 0) shape.soft(-w / 2 + 0.02, sit, back + 0.06, w / 2 - 0.02, sit + 0.03, d / 2 - 0.02, taste.second, 0.014);
    for (const x of [-w / 2 + 0.015, w / 2 - 0.055]) {
      shape.soft(x, 0, d / 2 - 0.06, x + 0.04, sit - 0.03, d / 2 - 0.02, look, r * 0.6, 1, { bottom: true });
      shape.soft(x, 0, back, x + 0.04, h, back + 0.04, look, r * 0.6, 1, { bottom: true });
    }
    for (const y of [0.6, 0.76]) shape.soft(-w / 2 + 0.05, y, back + 0.008, w / 2 - 0.05, y + (y > 0.7 ? 0.1 : 0.05), back + 0.03, look, r * 0.7, 0);
  },
  bookcase: (kit) => shelves(kit, 5, kit.taste.wood, (y, high, x0, x1, back) => books(kit.shape, x0, x1, y, back, high, kit.roll, kit.fine), 1),
  goods: (kit) => shelves(kit, 5, kit.taste.wood, goods(kit)),
  bread: (kit) => shelves(kit, 5, kit.taste.wood, (y, high, x0, x1, back) => (kit.fine > 0 && high > 0.2 && y > 0.5 ? baked(kit.shape, x0 + 0.04, x1 - 0.02, y, back + kit.d * 0.45, kit.roll) : goods(kit)(y, high, x0, x1, back)), 1),
  sideboard: ({ shape, w, d, h, roll, taste, fine }) => {
    const r = fine > 0 ? 0.01 : 0;
    for (const x of [-w / 2 + 0.06, w / 2 - 0.1]) for (const z of [-d / 2 + 0.05, d / 2 - 0.09]) shape.box(x, 0, z, x + 0.04, 0.16, z + 0.04, taste.dark);
    shape.soft(-w / 2, 0.15, -d / 2, w / 2, h, d / 2 - 0.02, taste.wood, r, 0);
    fronts(shape, -w / 2 + 0.02, w / 2 - 0.02, 0.17, h - 0.03, d / 2 - 0.02, 3, 1, taste.wood, taste.metal, r * 0.5);
    if (fine === 0) return;
    tins(shape, -w * 0.36, h, 0, roll);
    shape.post(w * 0.3, h, h + 0.24, 0, 0.05, plain(roll.pick(POT)), 12, 0.03);
    leaves(shape, 34, () => [[w * 0.3 + roll.range(-0.12, 0.12), h + roll.range(0.26, 0.52), roll.range(-0.1, 0.1)], [roll.range(-1, 1), 0.7, roll.range(-1, 1)]], 0.035, [...LEAF, new THREE.Color("#d9b0a0")], roll);
  },
  screen: ({ shape, w, d, h, taste, roll, fine }) => {
    shape.soft(-w / 2, 0.14, -d / 2, w / 2, 0.46, d / 2 - 0.02, taste.wood, 0.012, 0);
    fronts(shape, -w / 2 + 0.02, w / 2 - 0.02, 0.16, 0.44, d / 2 - 0.02, 3, 1, taste.paint, taste.metal, 0.006);
    for (const x of [-w / 2 + 0.1, w / 2 - 0.14]) shape.box(x, 0, -d / 2 + 0.06, x + 0.04, 0.14, d / 2 - 0.1, taste.metal);
    shape.soft(-0.66, 0.52, -d / 2 + 0.1, 0.66, h, -d / 2 + 0.135, BLACK, 0.008);
    shape.box(-0.12, 0.46, -d / 2 + 0.06, 0.12, 0.53, -d / 2 + 0.16, BLACK);
    if (fine > 0) tins(shape, w / 2 - 0.36, 0.46, 0.02, roll);
  },
  hearth: ({ shape, w, d, h, roll, taste, fine }) => {
    const brick = paint(roll.chance(0.5) ? "brick" : "stone", roll.pick(["#a65f45", "#b3a591", "#8f8a82"])), z0 = -d / 2, z1 = d / 2 - 0.08, open = 0.4;
    for (const side of [-1, 1]) shape.box(side < 0 ? -w / 2 + 0.08 : open, 0, z0, side < 0 ? -open : w / 2 - 0.08, h - 0.08, z1, brick);
    shape.box(-open, 0.72, z0, open, h - 0.08, z1, brick, { bottom: true });
    shape.box(-open, 0, z0, open, 0.72, z0 + 0.05, plain("#1b1917"), { back: false });
    shape.box(-w / 2 + 0.05, 0, z0, w / 2 - 0.05, 0.05, d / 2, paint("stone", "#8f897e"));
    shape.soft(-w / 2, h - 0.08, z0, w / 2, h, d / 2 + 0.02, taste.dark, fine > 0 ? 0.012 : 0, 0);
    // Logs, and embers that glow in the evening.
    for (const [x, y, turn] of [[-0.12, 0.1, 0.2], [0.1, 0.1, -0.25], [0, 0.19, 0.05]]) shape.within(x, y, 0, turn, () => shape.soft(-0.24, -0.05, -0.05, 0.24, 0.05, 0.05, plain("#4a3222"), 0.04));
    for (let i = 0; i < 5; i++) shape.light([[-0.2 + i * 0.08, 0.06, 0.07], [-0.15 + i * 0.08, 0.06, 0.07], [-0.17 + i * 0.08, 0.1 + roll.range(0, 0.1), 0.06], [-0.19 + i * 0.08, 0.1 + roll.range(0, 0.1), 0.06]], new THREE.Color("#ff7a2a"));
    if (fine === 0) return;
    tins(shape, -w * 0.36, h, 0, roll);
    shape.soft(0.18, h, -d / 2 + 0.05, 0.5, h + 0.3, -d / 2 + 0.08, taste.wood, 0.006);
  },
  "standing lamp": ({ shape, h, taste, fine }) => {
    const n = fine > 0 ? 18 : 8;
    shape.post(0, 0, 0.025, 0, 0.14, taste.metal, n);
    shape.post(0, 0.02, h - 0.22, 0, 0.012, taste.metal, 6);
    shape.post(0, h - 0.27, h, 0, 0.19, paint("cloth", "#efe3cc"), n, 0.13);
    shape.light([[-0.13, h - 0.268, 0.13], [-0.13, h - 0.268, -0.13], [0.13, h - 0.268, -0.13], [0.13, h - 0.268, 0.13]], WARM);
  },
  kitchen: ({ shape, w, d, h, roll, taste, fine }) => {
    const z0 = -d / 2, z1 = d / 2, r = fine > 0 ? 0.008 : 0, stone = paint(roll.chance(0.5) ? "enamel" : "stone", roll.pick(["#e3dfd6", "#55585a", "#cfc6b6"])), count = Math.max(2, Math.round(w / 0.6));
    shape.box(-w / 2 + 0.01, 0, z0, w / 2 - 0.01, 0.1, z1 - 0.08, BLACK);
    shape.box(-w / 2, 0.1, z0, w / 2, h - 0.04, z1 - 0.03, taste.paint);
    fronts(shape, -w / 2, w / 2, 0.11, h - 0.05, z1 - 0.03, count, 1, taste.paint, taste.metal, r);
    shape.soft(-w / 2 - 0.01, h - 0.04, z0, w / 2 + 0.01, h, z1, stone, r, 0);
    // Tiles behind it.
    shape.box(-w / 2, h, z0 - 0.015, w / 2, h + 0.55, z0 + 0.002, paint("tile", roll.pick(["#eef0ec", "#cfdcd6", "#e9e2d2", "#a9c0c2"])), { back: false });
    const sink = -w * 0.22, stove = w * 0.24;
    shape.box(sink - 0.25, h, -0.16, sink + 0.25, h + 0.004, 0.18, paint("enamel", "#9aa0a3"));
    shape.box(sink - 0.22, h + 0.004, -0.13, sink + 0.22, h + 0.006, 0.15, plain("#5c6164"));
    shape.post(sink, h, h + 0.24, -0.2, 0.014, STEELY, 8); shape.box(sink - 0.012, h + 0.22, -0.2, sink + 0.012, h + 0.245, -0.04, STEELY);
    shape.box(stove - 0.28, h, -0.24, stove + 0.28, h + 0.006, 0.24, BLACK);
    for (const [x, z] of [[-0.13, -0.11], [0.13, -0.11], [-0.13, 0.11], [0.13, 0.11]]) shape.post(stove + x, h + 0.006, h + 0.009, z, 0.08, plain("#4a4d50"), 14);
    if (fine === 0) return;
    shape.post(stove - 0.13, h + 0.01, h + 0.13, -0.11, 0.09, paint("enamel", roll.pick(["#b5402f", "#3f5f6a", "#c9ccce"])), 16);
    tins(shape, w * 0.02, h, z0 + 0.12, roll);
    shape.soft(-w / 2 + 0.06, h, -0.1, -w / 2 + 0.34, h + 0.02, 0.12, taste.wood, 0.008, 0);
    baked(shape, -w / 2 + 0.1, -w / 2 + 0.32, h + 0.02, 0, roll);
  },
  cupboards: ({ shape, w, h, taste, fine }) => {
    shape.box(-w / 2, -h / 2, -0.03, w / 2, h / 2, 0.29, taste.paint, { bottom: true });
    fronts(shape, -w / 2, w / 2, -h / 2, h / 2, 0.29, Math.max(2, Math.round(w / 0.5)), 1, taste.paint, taste.metal, fine > 0 ? 0.008 : 0);
  },
  fridge: ({ shape, w, d, h, roll, fine }) => {
    const look = paint("enamel", roll.pick(["#d9dcdd", "#a9c0b6", "#e6dfcd", "#b9bdc0"])), r = fine > 0 ? 0.03 : 0;
    shape.soft(-w / 2, 0.03, -d / 2, w / 2, h, d / 2 - 0.05, look, r);
    shape.soft(-w / 2, 0.05, d / 2 - 0.055, w / 2, h * 0.62, d / 2, look, r);
    shape.soft(-w / 2, h * 0.63, d / 2 - 0.055, w / 2, h, d / 2, look, r);
    for (const [low, high] of [[h * 0.36, h * 0.58], [h * 0.66, h * 0.82]]) shape.soft(-w / 2 + 0.06, low, d / 2, -w / 2 + 0.085, high, d / 2 + 0.035, STEELY, 0.008);
  },
  bed: ({ shape, w, d, h, roll, taste, fine }) => {
    const z0 = -d / 2, z1 = d / 2, r = fine > 0 ? 0.05 : 0, sheet = paint("cloth", "#efebe2");
    shape.soft(-w / 2, 0, z0, w / 2, h, z0 + 0.06, taste.wood, 0.015, 0);
    shape.soft(-w / 2, 0.1, z0 + 0.05, w / 2, 0.32, z1, taste.wood, 0.015, 0);
    for (const x of [-w / 2 + 0.05, w / 2 - 0.11]) shape.box(x, 0, z1 - 0.12, x + 0.06, 0.1, z1 - 0.06, taste.dark);
    shape.soft(-w / 2 + 0.03, 0.28, z0 + 0.07, w / 2 - 0.03, 0.5, z1 - 0.02, sheet, r);
    shape.soft(-w / 2 - 0.02, 0.33, z0 + 0.62, w / 2 + 0.02, 0.56, z1 + 0.01, taste.cloth, r * 1.2);
    shape.soft(-w / 2 - 0.025, 0.4, z0 + 0.6, w / 2 + 0.025, 0.575, z0 + 0.86, sheet, r);
    if (fine > 0) shape.soft(-w / 2 - 0.03, 0.42, z1 - 0.62, w / 2 + 0.03, 0.585, z1 - 0.2, taste.second, r);
    for (const x of [-w / 4, w / 4]) shape.within(x, 0.5, z0 + 0.32, roll.range(-0.08, 0.08), () => shape.soft(-0.33, 0, -0.2, 0.33, 0.15, 0.2, sheet, Math.max(r, 0.02) * 1.4));
  },
  "night table": ({ shape, w, d, h, roll, taste, fine }) => {
    shape.soft(-w / 2, 0.12, -d / 2, w / 2, h, d / 2, taste.wood, 0.008, 0);
    fronts(shape, -w / 2 + 0.02, w / 2 - 0.02, 0.14, h - 0.03, d / 2, 1, 2, taste.wood, taste.metal, 0.005);
    for (const x of [-w / 2 + 0.03, w / 2 - 0.06]) shape.box(x, 0, -d / 2 + 0.05, x + 0.03, 0.12, d / 2 - 0.05, taste.dark);
    shape.post(0, h, h + 0.16, -0.03, 0.05, plain(roll.pick(POT)), fine > 0 ? 12 : 6, 0.025);
    shape.post(0, h + 0.17, h + 0.36, -0.03, 0.12, paint("cloth", "#f0e6d2"), fine > 0 ? 16 : 8, 0.085);
    shape.light([[-0.08, h + 0.172, 0.05], [-0.08, h + 0.172, -0.11], [0.08, h + 0.172, -0.11], [0.08, h + 0.172, 0.05]], WARM);
  },
  bath: ({ shape, w, d, h, fine }) => {
    // A tub with an edge to sit on: four sides around the water, and a tap at one end.
    const r = fine > 0 ? 0.035 : 0, rim = 0.09, low = 0.16, deep = h - 0.08;
    shape.soft(-w / 2, 0, -d / 2, w / 2, deep - 0.05, d / 2 - 0.02, CHINA, 0.01, 0);
    for (const [x0, x1, z0, z1] of [[-w / 2, w / 2, -d / 2, -d / 2 + rim], [-w / 2, w / 2, d / 2 - rim, d / 2], [-w / 2, -w / 2 + rim * 1.6, -d / 2 + rim, d / 2 - rim], [w / 2 - rim, w / 2, -d / 2 + rim, d / 2 - rim]]) shape.soft(x0, low, z0, x1, h, z1, CHINA, r);
    shape.box(-w / 2 + rim, low, -d / 2 + rim, w / 2 - rim, deep - 0.06, d / 2 - rim, paint("enamel", "#cfe3e2"), { sides: false, back: false });
    shape.post(-w / 2 + 0.07, h, h + 0.16, 0, 0.018, STEELY, fine > 0 ? 10 : 6);
    shape.box(-w / 2 + 0.06, h + 0.13, -0.014, -w / 2 + 0.21, h + 0.158, 0.014, STEELY, { bottom: true });
    for (const z of [-0.1, 0.1]) shape.post(-w / 2 + 0.07, h, h + 0.06, z, 0.026, STEELY, fine > 0 ? 10 : 6);
  },
  shower: ({ shape, w, d, h, fine }) => {
    shape.soft(-w / 2, 0, -d / 2, w / 2, 0.09, d / 2, CHINA, fine > 0 ? 0.02 : 0);
    shape.box(-w / 2 + 0.05, 0.6, -d / 2, -w / 2 + 0.07, h - 0.06, -d / 2 + 0.03, STEELY);
    shape.box(-w / 2 + 0.05, h - 0.1, -d / 2 + 0.02, -w / 2 + 0.07, h - 0.08, -d / 2 + 0.32, STEELY, { bottom: true });
    shape.post(-w / 2 + 0.06, h - 0.14, h - 0.1, -d / 2 + 0.32, 0.1, STEELY, fine > 0 ? 16 : 8, 0.03);
    // Glass on the two open sides.
    for (const [a, b] of [[[-w / 2, d / 2 - 0.02], [w / 2, d / 2 - 0.02]], [[w / 2 - 0.02, d / 2], [w / 2 - 0.02, -d / 2]]]) {
      shape.screen([[a[0], 0.09, a[1]], [b[0], 0.09, b[1]], [b[0], h, b[1]], [a[0], h, a[1]]], a[1] === b[1] ? [0, 0, 1] : [1, 0, 0]);
      shape.box(Math.min(a[0], b[0]) - 0.01, h - 0.02, Math.min(a[1], b[1]) - 0.01, Math.max(a[0], b[0]) + 0.01, h, Math.max(a[1], b[1]) + 0.01, STEELY, { bottom: true });
    }
  },
  basin: ({ shape, w, d, h, taste, fine }) => {
    const r = fine > 0 ? 0.012 : 0;
    shape.soft(-w / 2 + 0.02, 0.12, -d / 2, w / 2 - 0.02, h - 0.14, d / 2 - 0.03, taste.wood, r, 0);
    fronts(shape, -w / 2 + 0.04, w / 2 - 0.04, 0.15, h - 0.17, d / 2 - 0.03, 2, 1, taste.wood, taste.metal, r * 0.6);
    // The bowl is what the raised edge leaves in the middle.
    shape.soft(-w / 2, h - 0.14, -d / 2, w / 2, h - 0.05, d / 2, CHINA, r, 0);
    for (const [x0, x1, z0, z1] of [[-w / 2, w / 2, -d / 2, -d / 2 + 0.12], [-w / 2, w / 2, d / 2 - 0.05, d / 2], [-w / 2, -w * 0.28, -d / 2 + 0.12, d / 2 - 0.05], [w * 0.28, w / 2, -d / 2 + 0.12, d / 2 - 0.05]]) shape.soft(x0, h - 0.06, z0, x1, h, z1, CHINA, r, 0);
    shape.post(0, h, h + 0.17, -d / 2 + 0.07, 0.014, STEELY, fine > 0 ? 10 : 6);
    shape.box(-0.012, h + 0.145, -d / 2 + 0.06, 0.012, h + 0.17, -d / 2 + 0.2, STEELY, { bottom: true });
  },
  toilet: ({ shape, w, d, h, fine }) => {
    const r = fine > 0 ? 0.04 : 0, lid = paint("enamel", "#e9e7e0");
    shape.soft(-w / 2 + 0.02, 0.4, -d / 2, w / 2 - 0.02, h - 0.03, -d / 2 + 0.17, CHINA, r * 0.7);
    shape.soft(-w / 2, h - 0.04, -d / 2, w / 2, h, -d / 2 + 0.19, CHINA, r * 0.4, 0);
    shape.box(-0.03, h, -d / 2 + 0.07, 0.03, h + 0.008, -d / 2 + 0.12, STEELY);
    shape.soft(-w * 0.3, 0, -d / 2 + 0.1, w * 0.3, 0.3, d / 2 - 0.16, CHINA, r);
    shape.soft(-w / 2 + 0.02, 0.26, -d / 2 + 0.15, w / 2 - 0.02, 0.41, d / 2, CHINA, r * 1.6);
    shape.soft(-w / 2 + 0.015, 0.41, -d / 2 + 0.17, w / 2 - 0.015, 0.44, d / 2 + 0.005, lid, r * 0.35);
  },
  wardrobe: ({ shape, w, d, h, taste, fine }) => {
    const r = fine > 0 ? 0.012 : 0;
    shape.soft(-w / 2, 0, -d / 2, w / 2, h, d / 2 - 0.02, taste.wood, r, 1, { bottom: true });
    shape.soft(-w / 2 - 0.02, h - 0.05, -d / 2, w / 2 + 0.02, h, d / 2 + 0.02, taste.wood, r, 0);
    fronts(shape, -w / 2 + 0.02, w / 2 - 0.02, 0.1, h - 0.07, d / 2 - 0.02, Math.max(2, Math.round(w / 0.5)), 1, taste.wood, taste.metal, r * 0.6);
  },
  desk: (kit) => {
    const { shape, w, d, h, roll, taste, fine } = kit;
    shape.soft(-w / 2, h - 0.035, -d / 2, w / 2, h, d / 2, taste.wood, 0.01, 0);
    shape.box(w / 2 - 0.45, 0.02, -d / 2 + 0.03, w / 2 - 0.03, h - 0.035, d / 2 - 0.05, taste.wood);
    fronts(shape, w / 2 - 0.44, w / 2 - 0.04, 0.04, h - 0.05, d / 2 - 0.05, 1, 3, taste.wood, taste.metal, 0.005);
    for (const z of [-d / 2 + 0.05, d / 2 - 0.1]) shape.box(-w / 2 + 0.04, 0, z, -w / 2 + 0.09, h - 0.035, z + 0.05, taste.wood);
    shape.soft(-0.34, h + 0.1, -0.2, 0.22, h + 0.46, -0.18, BLACK, 0.008);
    shape.box(-0.1, h, -0.24, -0.02, h + 0.14, -0.2, BLACK);
    if (fine > 0) { shape.soft(-0.3, h, 0.06, 0.14, h + 0.018, 0.2, plain("#d7d9da"), 0.006); tins(shape, w / 2 - 0.36, h, -0.2, roll); }
  },
  bench: (kit) => {
    const { shape, w, d, h, taste, fine } = kit;
    shape.soft(-w / 2, h - 0.05, -d / 2, w / 2, h, d / 2, taste.wood, fine > 0 ? 0.014 : 0, 0);
    for (const x of [-w / 2 + 0.12, w / 2 - 0.17]) shape.box(x, 0, -d / 2 + 0.04, x + 0.05, h - 0.05, d / 2 - 0.04, taste.metal);
    if (fine > 0) shape.soft(-w / 2 + 0.05, h, -d / 2 + 0.03, w / 2 - 0.05, h + 0.05, d / 2 - 0.03, taste.cloth, 0.022);
  },
  "letter boxes": ({ shape, w, h, taste }) => {
    const metal = paint("enamel", "#a8aeb0"), across = 6, up = 3;
    shape.box(-w / 2, -h / 2, -0.03, w / 2, h / 2, 0.13, taste.metal, { bottom: true });
    for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
      const a = -w / 2 + 0.02 + (w - 0.04) * i / across, b = a + (w - 0.04) / across, low = -h / 2 + 0.02 + (h - 0.04) * j / up, high = low + (h - 0.04) / up;
      shape.box(a + 0.006, low + 0.006, 0.12, b - 0.006, high - 0.006, 0.14, metal);
      shape.box(a + 0.04, high - 0.07, 0.14, b - 0.04, high - 0.05, 0.142, BLACK);
    }
  },
  mirror: ({ shape, w, h, taste }) => {
    shape.soft(-w / 2, -h / 2, -0.025, w / 2, h / 2, 0.005, taste.wood, 0.01);
    shape.box(-w / 2 + 0.05, -h / 2 + 0.05, 0, w / 2 - 0.05, h / 2 - 0.05, 0.008, paint("enamel", "#c9d3d6"));
  },
  till: ({ shape, w, d, h, roll, taste, fine }) => {
    const r = fine > 0 ? 0.012 : 0, stone = paint("stone", roll.pick(["#d9d3c6", "#6c6a66"]));
    shape.box(-w / 2 + 0.03, 0, -d / 2 + 0.03, w / 2 - 0.03, h - 0.05, d / 2 - 0.05, taste.wood);
    const slats = Math.round(w / 0.11);
    if (fine > 0) for (let i = 0; i < slats; i++) { const x = -w / 2 + 0.04 + (w - 0.08) * i / slats; shape.box(x, 0.08, d / 2 - 0.05, x + 0.06, h - 0.08, d / 2 - 0.025, taste.wood, { back: false }); }
    shape.box(-w / 2 + 0.03, 0, d / 2 - 0.05, w / 2 - 0.03, 0.08, d / 2 - 0.03, BLACK);
    shape.soft(-w / 2, h - 0.05, -d / 2, w / 2, h, d / 2, stone, r, 0);
    shape.within(-w * 0.3, h, 0, Math.PI, () => { shape.soft(-0.14, 0, -0.12, 0.14, 0.09, 0.14, BLACK, 0.012); shape.soft(-0.15, 0.1, -0.02, 0.15, 0.32, 0.005, BLACK, 0.008); });
    if (fine === 0 || w < 1.6) return;
    // Cakes under glass.
    const a = w * 0.02, b = w / 2 - 0.08;
    shape.box(a, h, -d / 2 + 0.12, b, h + 0.02, d / 2 - 0.08, taste.metal);
    baked(shape, a + 0.03, b - 0.02, h + 0.02, 0.02, roll);
    for (const [p, q, n] of [[[a, d / 2 - 0.09], [b, d / 2 - 0.09], [0, 0, 1]], [[b, d / 2 - 0.09], [b, -d / 2 + 0.14], [1, 0, 0]], [[a, -d / 2 + 0.14], [a, d / 2 - 0.09], [-1, 0, 0]]] as [number[], number[], Point][]) shape.screen([[p[0], h + 0.02, p[1]], [q[0], h + 0.02, q[1]], [q[0], h + 0.3, q[1]], [p[0], h + 0.3, p[1]]], n);
    shape.box(a, h + 0.3, -d / 2 + 0.12, b, h + 0.315, d / 2 - 0.08, taste.metal, { bottom: true });
  },
  display: (kit) => {
    table(kit);
    const { shape, w, d, h, roll } = kit, fill = goods({ ...kit, d: d * 0.7 });
    fill(h, 0.3, -w / 2 + 0.05, w / 2 - 0.05, -d / 2 + 0.06);
    if (kit.fine > 0) for (let i = 0; i < 4; i++) shape.box(-w * 0.4 + i * 0.27, h, d * 0.18, -w * 0.4 + i * 0.27 + 0.2, h + 0.03 + roll.range(0, 0.05), d * 0.18 + 0.15, plain(roll.pick(BOOK)));
  },
  "flower stand": ({ shape, w, d, h, roll, taste, fine }) => {
    const tones = ["#c8443c", "#e2879a", "#f0e8d8", "#e0a93f", "#9a6fb8", "#e06f45"], tiers = 3;
    for (let i = 0; i < tiers; i++) {
      const y = 0.16 + i * (h * 0.52) / tiers, z0 = -d / 2 + (tiers - 1 - i) * 0 + 0.02, z1 = d / 2 - i * d / tiers * 0.9;
      shape.soft(-w / 2, y, z0, w / 2, y + 0.03, z1, taste.wood, 0.006, 0);
      for (const x of [-w / 2 + 0.02, w / 2 - 0.05]) shape.box(x, 0, z1 - 0.05, x + 0.03, y, z1 - 0.02, taste.wood);
      const count = Math.floor(w / 0.24), z = z1 - 0.12;
      for (let k = 0; k < count; k++) {
        const x = -w / 2 + w * (k + 0.5) / count, petal = [new THREE.Color(roll.pick(tones))];
        pot(shape, x, y + 0.03, z, 0.075, 0.13, plain(roll.pick(["#b46a4a", "#8f9a9a", "#e4ded2"])), fine > 0 ? 1 : 0);
        leaves(shape, fine > 0 ? 16 : 6, () => [[x + roll.range(-0.09, 0.09), y + roll.range(0.15, 0.28), z + roll.range(-0.08, 0.08)], [roll.range(-1, 1), 0.8, roll.range(-1, 1)]], 0.04, LEAF, roll);
        leaves(shape, fine > 0 ? 14 : 5, () => [[x + roll.range(-0.1, 0.1), y + roll.range(0.26, 0.38), z + roll.range(-0.09, 0.09)], [roll.range(-1, 1), 1, roll.range(-0.4, 1)]], 0.032, petal, roll);
      }
    }
  },
  clothes: ({ shape, w, d, h, roll, taste, fine }) => {
    for (const x of [-w / 2 + 0.02, w / 2 - 0.05]) { shape.box(x, 0, -0.015, x + 0.03, h, 0.015, taste.metal); shape.box(x, 0, -d / 2 + 0.02, x + 0.03, 0.03, d / 2 - 0.02, taste.metal); }
    shape.box(-w / 2 + 0.02, h - 0.03, -0.012, w / 2 - 0.02, h - 0.005, 0.012, taste.metal, { bottom: true });
    const count = Math.round(w / (fine > 0 ? 0.075 : 0.2));
    for (let i = 0; i < count; i++) {
      const x = -w / 2 + 0.09 + (w - 0.18) * (i + 0.5) / count, long = roll.range(0.7, 1.05), look = paint("cloth", roll.pick([...CLOTHS, "#e6dfd0", "#2d3138"]));
      shape.soft(x - 0.022, h - 0.1 - long, -0.2, x + 0.022, h - 0.08, 0.2, look, 0.02);
    }
  },
  statue: ({ shape, w, h, roll, fine }) => {
    const base = h * 0.45, tone = roll.pick([paint("plain", "#d8d3c8"), paint("enamel", "#9a7a45"), paint("plain", "#33373a")]), n = fine > 0 ? 18 : 8;
    shape.soft(-w / 2, 0, -w / 2, w / 2, base, w / 2, PALE, 0.012);
    let y = base;
    for (let i = 0; i < 4; i++) { const r = w * [0.3, 0.18, 0.34, 0.12][i], next = w * [0.18, 0.34, 0.12, 0.02][i], high = (h - base) / 4; shape.post(0, y, y + high, 0, r, tone, n, next); y += high; }
  },
  menu: ({ shape, w, h, taste, roll }) => {
    shape.soft(-w / 2, -h / 2, -0.025, w / 2, h / 2, 0.005, taste.wood, 0.008, 0);
    shape.box(-w / 2 + 0.05, -h / 2 + 0.05, 0, w / 2 - 0.05, h / 2 - 0.05, 0.008, plain("#23282a"));
    for (let i = 0; i < 5; i++) for (const x of [-w / 2 + 0.12, 0.05]) shape.box(x, h / 2 - 0.16 - i * 0.115, 0.008, x + w * roll.range(0.2, 0.34), h / 2 - 0.145 - i * 0.115, 0.01, plain("#e9e4d6"), { back: false });
  },
  reception: ({ shape, w, d, h, roll, taste, fine }) => {
    const stone = paint("stone", roll.pick(["#d8d2c6", "#5d6063"])), r = fine > 0 ? 0.015 : 0;
    shape.soft(-w / 2, 0.06, d / 2 - 0.12, w / 2, h, d / 2, taste.wood, r, 0);
    for (const x of [-w / 2, w / 2 - 0.1]) shape.soft(x, 0.06, -d / 2, x + 0.1, h, d / 2 - 0.1, taste.wood, r, 1);
    shape.box(-w / 2 + 0.06, 0, -d / 2 + 0.05, w / 2 - 0.06, 0.06, d / 2 - 0.05, BLACK);
    shape.soft(-w / 2 - 0.03, h, d / 2 - 0.32, w / 2 + 0.03, h + 0.045, d / 2 + 0.03, stone, r, 0);
    shape.box(-w / 2 + 0.1, 0.72, -d / 2 + 0.02, w / 2 - 0.1, 0.75, d / 2 - 0.1, stone);
    shape.light([[-w / 2 + 0.05, h - 0.05, d / 2 + 0.004], [w / 2 - 0.05, h - 0.05, d / 2 + 0.004], [w / 2 - 0.05, h - 0.025, d / 2 + 0.004], [-w / 2 + 0.05, h - 0.025, d / 2 + 0.004]], WARM);
    for (const x of [-w * 0.24, w * 0.22]) { shape.soft(x - 0.26, 0.86, -0.02, x + 0.26, 1.18, 0.0, BLACK, 0.008); shape.box(x - 0.03, 0.75, -0.03, x + 0.03, 0.9, 0.01, BLACK); }
    if (fine > 0) { pot(shape, w * 0.4, h + 0.045, d / 2 - 0.14, 0.07, 0.1, PALE, fine); leaves(shape, 30, () => [[w * 0.4 + roll.range(-0.1, 0.1), h + roll.range(0.14, 0.34), d / 2 - 0.14 + roll.range(-0.1, 0.1)], [roll.range(-1, 1), 1, roll.range(-1, 1)]], 0.035, [...LEAF, new THREE.Color("#efe8da")], roll); }
  },
  /** The solid middle of an office's street floor. */
  core: ({ shape, w, d, h, roll, taste, fine }) => {
    const stone = paint("stone", roll.pick(["#b9b0a2", "#8b8780", "#cbc4b7"]));
    shape.box(-w / 2, 0, -d / 2, w / 2, h + 0.14, d / 2, stone, { top: false });
    const slats = fine > 0 ? Math.round((w - 0.5) / 0.16) : 6;
    for (let i = 0; i < slats; i++) { const x = -w / 2 + 0.25 + (w - 0.5) * i / slats; shape.box(x, 0.12, d / 2, x + (fine > 0 ? 0.09 : 0.3), h + 0.1, d / 2 + 0.05, taste.wood, { back: false, top: false }); }
    shape.light([[-w / 2 + 0.25, 2.35, d / 2 + 0.056], [w / 2 - 0.25, 2.35, d / 2 + 0.056], [w / 2 - 0.25, 2.41, d / 2 + 0.056], [-w / 2 + 0.25, 2.41, d / 2 + 0.056]], WARM);
    for (const side of [-1, 1]) shape.within(side * (w / 2 + 0.028), 1.7, 0, side * Math.PI / 2, () => painting({ shape, w: Math.min(1.8, d * 0.6), d: 0.05, h: 1.2, roll, taste, fine }));
  },
  "name wall": ({ shape, w, h, taste, fine }) => {
    const slats = fine > 0 ? Math.round(w / 0.14) : 6;
    shape.box(-w / 2, -h / 2, -0.028, w / 2, h / 2, 0, taste.dark, { bottom: true });
    for (let i = 0; i < slats; i++) { const x = -w / 2 + w * i / slats; shape.box(x + 0.01, -h / 2, 0, x + w / slats - 0.03, h / 2, 0.035, taste.wood, { back: false, bottom: true }); }
    shape.light([[-w * 0.3, -0.03, 0.04], [w * 0.3, -0.03, 0.04], [w * 0.3, 0.03, 0.04], [-w * 0.3, 0.03, 0.04]], WARM);
  },
  planter: ({ shape, w, d, h, roll, fine }) => {
    shape.soft(-w / 2, 0, -d / 2, w / 2, 0.5, d / 2, paint("plain", roll.pick(["#3a3e41", "#d8d3c8", "#8a7f70"])), fine > 0 ? 0.02 : 0);
    shape.box(-w / 2 + 0.03, 0.49, -d / 2 + 0.03, w / 2 - 0.03, 0.505, d / 2 - 0.03, plain("#33261b"));
    for (const x of [-w * 0.32, 0, w * 0.32]) fronds(shape, x, 0.5, 0, h - 0.5, d * 0.6, fine > 0 ? 11 : 6, roll);
  },
  rack: ({ shape, w, d, h, roll, fine }) => {
    const post = paint("plain", "#2f5a86"), beam = paint("plain", "#d9772f"), levels = Math.max(2, Math.round(h / 1.15)), pitch = (h - 0.25) / (levels - 1);
    for (const x of [-w / 2, w / 2 - 0.08]) for (const z of [-d / 2, d / 2 - 0.08]) shape.box(x, 0, z, x + 0.08, h, z + 0.08, post);
    for (let i = 0; i < levels; i++) {
      const y = 0.14 + pitch * i;
      for (const z of [-d / 2 + 0.01, d / 2 - 0.06]) shape.box(-w / 2 + 0.08, y - 0.1, z, w / 2 - 0.08, y, z + 0.05, beam, { bottom: true });
      shape.box(-w / 2 + 0.05, y, -d / 2 + 0.03, w / 2 - 0.05, y + 0.025, d / 2 - 0.03, paint("planks", "#b0895c"), { bottom: true });
      for (let x = -w / 2 + 0.12; x < w / 2 - 0.4;) {
        const wide = roll.range(0.4, 0.8), tall = Math.min((i === levels - 1 ? 0.9 : pitch) - 0.25, roll.range(0.35, 0.75));
        if (x + wide > w / 2 - 0.1) break;
        if (roll.chance(0.86)) crate(shape, x + wide / 2, y + 0.025, 0, wide - 0.05, tall, d * 0.72, roll);
        if (fine > 1 && roll.chance(0.25) && tall < pitch * 0.45) crate(shape, x + wide / 2, y + 0.025 + tall, 0, wide * 0.6, 0.26, d * 0.5, roll);
        x += wide;
      }
    }
  },
  candles: ({ shape, h, roll }) => {
    const iron = plain("#2b2826"), wax = plain("#e8e0c8"), flame = new THREE.Color("#ffb050");
    shape.post(0, 0, 0.03, 0, 0.16, iron, 12);
    shape.post(0, 0.02, h - 0.3, 0, 0.016, iron, 6);
    shape.box(-0.17, h - 0.32, -0.012, 0.17, h - 0.3, 0.012, iron, { bottom: true });
    for (const x of [-0.16, 0, 0.16]) {
      const high = roll.range(0.1, 0.22);
      shape.post(x, h - 0.3, h - 0.285, 0, 0.04, iron, 10);
      shape.post(x, h - 0.29, h - 0.29 + high, 0, 0.02, wax, 8);
      fire(shape, x, h - 0.28 + high, 0, 0.02, flame);
    }
  },
  chest: ({ shape, w, d, h, roll, fine }) => {
    const wood = paint("planks", "#6d4426"), band = paint("enamel", "#8a7440"), gold = paint("enamel", "#e0ad3a"), low = h * 0.5, r = fine > 0 ? 0.012 : 0, x = w / 2, z = d / 2;
    shape.box(-x, 0, -z, x, 0.05, z, wood);
    for (const [a, b, c, e] of [[-x, -z, x, -z + 0.05], [-x, z - 0.05, x, z], [-x, -z, -x + 0.05, z], [x - 0.05, -z, x, z]]) shape.soft(a, 0, b, c, low, e, wood, r, 0);
    for (const u of [-x * 0.62, x * 0.62]) shape.soft(u - 0.035, 0, z - 0.004, u + 0.035, low + 0.004, z + 0.014, band, 0.004);
    shape.soft(-0.07, low - 0.14, z, 0.07, low + 0.02, z + 0.03, band, 0.006);
    // The lid stands open behind it, rounded like a barrel.
    const steps = fine > 0 ? 8 : 4, high = h - low;
    for (let i = 0; i < steps; i++) {
      const p = (k: number, out: number): [number, number] => { const a = k / steps * Math.PI; return [low + high * (1 - Math.cos(a)) / 2, -z - 0.02 - Math.sin(a) * (0.2 + out)]; };
      const [y0, a0] = p(i, 0), [y1, a1] = p(i + 1, 0), [, b0] = p(i, -0.05), [, b1] = p(i + 1, -0.05);
      shape.face([[x, y0, a0], [-x, y0, a0], [-x, y1, a1], [x, y1, a1]], wood);
      shape.face([[-x, y0, b0], [x, y0, b0], [x, y1, b1], [-x, y1, b1]], paint("cloth", "#6b2430"));
    }
    // A heap of coins, highest in the middle, with a few stones among them.
    shape.box(-x + 0.05, 0.05, -z + 0.05, x - 0.05, low - 0.09, z - 0.05, gold);
    for (let i = 0; i < (fine > 0 ? 70 : 16); i++) {
      const u = roll.range(-1, 1), v = roll.range(-1, 1), y = low - 0.1 + 0.16 * (1 - u * u) * (1 - v * v) + roll.range(-0.01, 0.01);
      shape.post(u * (x - 0.12), y, y + 0.014, v * (z - 0.12), 0.034, gold, 8);
    }
    for (const [u, v, tone] of [[-0.2, 0.05, "#c02a3a"], [0.16, -0.04, "#2f7fc0"], [0.03, 0.12, "#2f9a5a"]] as const) shape.soft(u, low + 0.02, v, u + 0.06, low + 0.075, v + 0.06, paint("enamel", tone), 0.025);
  },
  crystal: ({ shape, h, roll, fine }) => {
    const stone = paint("stone", "#6d6a66"), foot = h * 0.42, tones = ["#7fd8ff", "#a98bff", "#66f0d0"], tone = roll.pick(tones), glass = paint("enamel", tone), glow = new THREE.Color(tone);
    shape.post(0, 0, 0.08, 0, 0.36, stone, 8);
    shape.post(0, 0.08, foot - 0.07, 0, 0.21, stone, 8, 0.17);
    shape.post(0, foot - 0.07, foot, 0, 0.27, stone, 8);
    const spike = (x: number, z: number, r: number, high: number, lean: number, turn: number) => {
      const sides = 6, tip = (y: number, radius: number, i: number): Point => {
        const a = i / sides * Math.PI * 2, off = lean * y;
        return [x + Math.cos(turn) * off + Math.cos(a) * radius, foot + y, z + Math.sin(turn) * off - Math.sin(a) * radius];
      };
      for (let i = 0; i < sides; i++) {
        const body: [Point, Point, Point, Point] = [tip(-0.02, r * 0.8, i), tip(-0.02, r * 0.8, i + 1), tip(high * 0.76, r, i + 1), tip(high * 0.76, r, i)], top = tip(high, 0, i);
        const point: [Point, Point, Point, Point] = [body[3], body[2], top, top];
        // Every other side shines, so its edges can be seen in the dark.
        for (const corners of [body, point]) if (i % 2) shape.light(corners, glow); else shape.face(corners, glass);
      }
    };
    spike(0, 0, 0.09, h - foot, 0, 0);
    for (let i = 0; i < (fine > 0 ? 7 : 3); i++) { const a = i * 0.9 + roll.range(0, 0.4); spike(Math.cos(a) * 0.11, Math.sin(a) * 0.11, roll.range(0.035, 0.06), (h - foot) * roll.range(0.35, 0.68), 0.38, a); }
  },
  telescope: ({ shape, h, fine }) => {
    const brass = paint("enamel", "#b98a3a"), oak = paint("wood", "#6b4426"), n = fine > 0 ? 16 : 8, top = h * 0.72;
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + Math.PI / 2;
      bar(shape, [Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4], [0, top, 0], 0.024, 0.02, oak, 6);
    }
    shape.post(0, top - 0.06, top + 0.1, 0, 0.05, brass, n);
    // It looks up and out of the window.
    const way: Point = [0, 0.5, 0.87], at = (out: number): Point => [way[0] * out, top + 0.13 + way[1] * out, way[2] * out];
    bar(shape, at(-0.4), at(-0.08), 0.034, 0.034, brass, n); bar(shape, at(-0.1), at(0.28), 0.046, 0.046, oak, n); bar(shape, at(0.26), at(0.6), 0.058, 0.058, brass, n);
    for (const [from, to, r] of [[-0.45, -0.39, 0.042], [-0.12, -0.08, 0.052], [0.24, 0.29, 0.063], [0.57, 0.62, 0.068]]) bar(shape, at(from), at(to), r, r, brass, n);
  },
  gramophone: ({ shape, w, d, h, taste, fine }) => {
    const brass = paint("enamel", "#c0903c"), dark = plain("#17181a"), n = fine > 0 ? 20 : 10, table = h * 0.5, r = fine > 0 ? 0.01 : 0, x = w / 2, z = d / 2;
    shape.soft(-x, table - 0.04, -z, x, table, z, taste.dark, r, 0);
    for (const u of [-x + 0.05, x - 0.09]) for (const v of [-z + 0.05, z - 0.09]) shape.box(u, 0, v, u + 0.04, table - 0.04, v + 0.04, taste.dark);
    shape.soft(-0.2, table, -0.2, 0.2, table + 0.13, 0.2, taste.wood, r, 0);
    shape.post(0, table + 0.13, table + 0.145, 0, 0.17, dark, n);
    shape.post(0, table + 0.145, table + 0.149, 0, 0.05, paint("plain", "#a33a2c"), n);
    bar(shape, [0.21, table + 0.07, 0], [0.31, table + 0.07, 0], 0.009, 0.009, brass, 6); bar(shape, [0.31, table + 0.07, 0], [0.31, table + 0.01, 0], 0.012, 0.012, brass, 6);
    // The horn: a neck that bends up from behind, and a mouth like a flower.
    const line: [Point, number][] = [[[0.1, table + 0.17, 0.02], 0.013], [[0.06, table + 0.2, -0.16], 0.016], [[0.02, table + 0.32, -0.23], 0.022], [[0, table + 0.44, -0.16], 0.04], [[-0.01, h - 0.2, 0.0], 0.085], [[-0.02, h - 0.13, 0.12], 0.16], [[-0.02, h - 0.1, 0.19], 0.25]];
    for (let i = 0; i + 1 < line.length; i++) bar(shape, line[i][0], line[i + 1][0], line[i][1], line[i + 1][1], brass, n, i > 2);
  },
  old_book: ({ shape, w, d, h, roll, taste, fine }) => {
    const page = plain("#e6d9b8"), ink = plain("#5a4a38"), r = fine > 0 ? 0.01 : 0, top = h * 0.8;
    shape.soft(-w * 0.36, 0, -d * 0.36, w * 0.36, 0.06, d * 0.36, taste.dark, r);
    shape.post(0, 0.05, top, 0, 0.06, taste.wood, fine > 0 ? 12 : 6, 0.045);
    // A slanted desk that whoever reads looks down on.
    const lift = 0.16, on = (u: number, v: number, up = 0): Point => [u, top + 0.02 + lift * (0.5 - v) + up, -d * 0.34 + d * 0.68 * v], slab = (u0: number, v0: number, u1: number, v1: number, a: number, b: number, look: Paint) => {
      shape.face([on(u0, v1, b), on(u1, v1, b), on(u1, v0, b), on(u0, v0, b)], look, [[u0, -v1], [u1, -v1], [u1, -v0], [u0, -v0]]);
      shape.face([on(u0, v1, a), on(u1, v1, a), on(u1, v1, b), on(u0, v1, b)], look); shape.face([on(u1, v0, a), on(u0, v0, a), on(u0, v0, b), on(u1, v0, b)], look);
      shape.face([on(u1, v1, a), on(u1, v0, a), on(u1, v0, b), on(u1, v1, b)], look); shape.face([on(u0, v0, a), on(u0, v1, a), on(u0, v1, b), on(u0, v0, b)], look);
    };
    slab(-w / 2, 0, w / 2, 1, -0.04, 0, taste.wood);
    slab(-w / 2, 0.94, w / 2, 1, 0, 0.04, taste.wood);
    slab(-w * 0.4, 0.1, w * 0.4, 0.92, 0, 0.012, paint("cloth", roll.pick(["#5a1f24", "#26364a", "#2f4030"])));
    for (const side of [-1, 1]) {
      const a = side < 0 ? -w * 0.38 : 0.006, b = side < 0 ? -0.006 : w * 0.38;
      slab(a, 0.13, b, 0.89, 0.012, 0.045, page);
      if (fine > 0) for (let i = 0; i < 9; i++) slab(a + 0.025, 0.2 + i * 0.07, b - 0.025 - (i % 4 === 3 ? 0.06 : roll.range(0, 0.02)), 0.212 + i * 0.07, 0.045, 0.0465, ink);
    }
    for (const x of [-w / 2 + 0.04, w / 2 - 0.04]) { shape.post(x, top + 0.1, top + 0.21, -d * 0.3, 0.018, plain("#e8e0c8"), 8); fire(shape, x, top + 0.22, -d * 0.3, 0.018, new THREE.Color("#ffb050")); }
  },
  workbench: (kit) => {
    const { shape, w, d, h, roll, fine } = kit, steel = paint("plain", "#4d565c"), top = paint("planks", "#a77b4c");
    shape.soft(-w / 2, h - 0.07, -d / 2, w / 2, h, d / 2, top, 0.008, 0);
    for (const x of [-w / 2 + 0.04, w / 2 - 0.12]) for (const z of [-d / 2 + 0.05, d / 2 - 0.13]) shape.box(x, 0, z, x + 0.08, h - 0.07, z + 0.08, steel);
    shape.box(-w / 2 + 0.06, 0.24, -d / 2 + 0.06, w / 2 - 0.06, 0.27, d / 2 - 0.06, top, { bottom: true });
    fronts(shape, w / 2 - 0.62, w / 2 - 0.13, h - 0.42, h - 0.08, d / 2 - 0.06, 1, 3, paint("plain", "#a63f2f"), steel, 0.004);
    if (fine === 0) return;
    crate(shape, -w * 0.3, 0.27, 0, 0.5, 0.32, 0.4, roll);
    // A board with tools over it.
    shape.box(-w / 2 + 0.1, h + 0.25, -d / 2 - 0.01, w / 2 - 0.1, h + 1.05, -d / 2 + 0.015, paint("planks", "#7d6a52"), { back: false, bottom: true });
    for (let i = 0; i < 9; i++) { const x = -w / 2 + 0.22 + i * (w - 0.44) / 8.5, long = roll.range(0.2, 0.42); shape.box(x, h + 0.95 - long, -d / 2 + 0.015, x + 0.025, h + 0.95, -d / 2 + 0.035, plain(roll.pick(["#b5402f", "#33383c", "#c9a24a", "#2f5a86"]))); shape.box(x - 0.025, h + 0.92 - long, -d / 2 + 0.015, x + 0.05, h + 0.97 - long, -d / 2 + 0.04, STEELY); }
    shape.soft(w * 0.12, h, -0.1, w * 0.12 + 0.2, h + 0.16, 0.12, paint("enamel", "#3f5f6a"), 0.02);
    tins(shape, -w * 0.12, h, -0.2, roll);
  },
  pallet: ({ shape, w, d, h, roll }) => {
    const wood = paint("planks", "#a88457");
    for (const z of [-d / 2, -0.05, d / 2 - 0.1]) shape.box(-w / 2, 0, z, w / 2, 0.09, z + 0.1, wood);
    for (let i = 0; i < 6; i++) { const x = -w / 2 + (w - 0.14) * i / 5; shape.box(x, 0.09, -d / 2, x + 0.14, 0.115, d / 2, wood, { bottom: true }); }
    const rows = Math.max(1, Math.round((h - 0.12) / 0.45));
    for (let j = 0; j < rows; j++) for (const x of [-w / 4, w / 4]) for (const z of [-d / 4, d / 4]) if (j < rows - 1 || roll.chance(0.7)) crate(shape, x, 0.115 + j * 0.44, z, w / 2 - 0.03, 0.43, d / 2 - 0.03, roll);
  },
  barrels: ({ shape, w, d, roll }) => {
    const look = paint("enamel", roll.pick(["#2f5a86", "#a63f2f", "#4f7d4f", "#8a8f93"]));
    for (const [x, z] of [[-w / 2 + 0.31, -d / 2 + 0.31], [w / 2 - 0.31, -d / 2 + 0.33], [-0.02, d / 2 - 0.32]]) barrel(shape, x, 0, z, look);
  },
  machine: ({ shape, w, d, h, roll, fine }) => {
    const body = paint("enamel", roll.pick(["#6f8f86", "#c9b27a", "#7f8c99"])), grey = paint("plain", "#3c4246"), r = fine > 0 ? 0.03 : 0;
    shape.soft(-w / 2, 0, -d / 2, w / 2, 0.12, d / 2, grey, 0.01);
    shape.soft(-w / 2 + 0.05, 0.12, -d / 2 + 0.05, w / 2 - 0.05, h * 0.55, d / 2 - 0.05, body, r);
    shape.soft(-w / 2 + 0.1, h * 0.55, -d / 2 + 0.08, w * 0.05, h, d * 0.1, body, r);
    shape.box(-w / 2 + 0.2, h * 0.62, d * 0.1, -w * 0.05, h - 0.12, d * 0.1 + 0.012, plain("#1e2a30"));
    shape.post(w * 0.28, h * 0.55, h * 0.9, 0, 0.16, STEELY, 16);
    shape.box(w * 0.05, h * 0.7, -0.05, w * 0.28, h * 0.76, 0.05, STEELY, { bottom: true });
    for (let i = 0; i < 4; i++) shape.post(w * 0.08 + i * 0.12, h * 0.55, h * 0.55 + 0.02, d / 2 - 0.2, 0.03, plain(["#b5402f", "#4f8f4f", "#d9a441", "#33383c"][i]), 10);
    shape.box(-w / 2, 0.121, d / 2 - 0.045, w / 2, 0.16, d / 2, paint("plain", "#d6a02c"));
  },
};
const STEELY = paint("enamel", "#b9bfc2"), CHINA = paint("enamel", "#f2f1ec");

/** A round bar between two places, thicker at one end if asked. `hollow` ones show their inside too. */
function bar(shape: Shape, a: Point, b: Point, r0: number, r1: number, look: Paint, sides: number, hollow = false) {
  const way = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), u = new THREE.Vector3(0, 1, 0).cross(way);
  if (u.lengthSq() < 1e-4) u.set(1, 0, 0);
  const v = way.clone().cross(u.normalize()), at = (p: Point, r: number, i: number): Point => {
    const t = i / sides * Math.PI * 2, c = Math.cos(t) * r, s = Math.sin(t) * r;
    return [p[0] + u.x * c + v.x * s, p[1] + u.y * c + v.y * s, p[2] + u.z * c + v.z * s];
  };
  for (let i = 0; i < sides; i++) {
    const corners: [Point, Point, Point, Point] = [at(a, r0, i), at(a, r0, i + 1), at(b, r1, i + 1), at(b, r1, i)];
    shape.face(corners, look);
    if (hollow) shape.face([corners[1], corners[0], corners[3], corners[2]], look);
    else shape.face([at(b, r1, i), at(b, r1, i + 1), b, b], look);
  }
}

/** A small flame that stands still, bright when the lamps are on. */
function fire(shape: Shape, x: number, y: number, z: number, r: number, colour: THREE.Color) {
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2, b = a + Math.PI / 2, on = (t: number): Point => [x + Math.cos(t) * r * 0.7, y + r * 1.1, z - Math.sin(t) * r * 0.7];
    shape.light([[x, y, z], [x, y, z], on(b), on(a)], colour);
    shape.light([on(a), on(b), [x, y + r * 3.6, z], [x, y + r * 3.6, z]], colour);
  }
}

/** Builds one piece of furniture at its place. `floor` is the height of the room's floor. */
export function makePiece(shape: Shape, piece: Piece, floor: number, taste: Taste, fine: number) {
  const make = MAKERS[piece.kind], { w, d, h } = piece;
  if (!make) throw new Error(`Nothing builds a ${piece.kind}.`);
  shape.within(piece.x, floor + (piece.y ?? 0), piece.z, piece.turn * Math.PI / 2, () => make({ shape, w, d, h, roll: dice(piece.seed + 1), taste, fine }));
}
