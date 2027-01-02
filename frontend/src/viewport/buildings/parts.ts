import type { Rect } from "./cuts";
import * as THREE from "three";
import { HOME_MARGIN, ROOM } from "./materials";
import type { Hole } from "./frames";
import { dice, type Dice } from "./plan";
import { paint, Shape, type Paint, type Point, type Room, type Side } from "./shape";

export type { Hole } from "./frames";

export const WHITE = paint("plain", "#f1eee6");
export const DARK = paint("plain", "#2b2d30");
export const STEEL = paint("plain", "#767b80");
const LAMP = new THREE.Color("#ffd9a0");
/** How wide the frame of a door is. */
export const JAMB = 0.07;
const NO_COAT = new THREE.Color("#ffffff");

/** A wall with holes in it, and the sides of those holes. */
export function wall(side: Side, u0: number, v0: number, u1: number, v1: number, holes: Hole[], look: Paint, deep = 0.18, jamb: Paint = look) {
  const cut = (low: number, high: number, values: number[]) => [...new Set([low, ...values.filter((value) => value > low && value < high), high])].sort((a, b) => a - b);
  const rows = cut(v0, v1, holes.flatMap((hole) => [hole.v0, hole.v1]));
  for (let row = 0; row < rows.length - 1; row++) {
    const low = rows[row], high = rows[row + 1], mid = (low + high) / 2;
    let from = u0;
    for (const hole of holes.filter((item) => item.v0 < mid && item.v1 > mid).sort((a, b) => a.u0 - b.u0)) {
      side.quad(from, low, hole.u0, high, look);
      from = hole.u1;
    }
    side.quad(from, low, u1, high, look);
  }
  // With nothing behind it, as at the back of a wall whose front is cut right through, a hole has no sides of its own.
  if (deep > 0) for (const { u0: a, v0: low, u1: b, v1: high } of holes) {
    const { at } = { at: side.at.bind(side) }, shape = side.shape;
    shape.face([at(a, low, 0), at(a, low, -deep), at(a, high, -deep), at(a, high, 0)], jamb, [[a, low], [a + deep, low], [a + deep, high], [a, high]]);
    shape.face([at(b, low, -deep), at(b, low, 0), at(b, high, 0), at(b, high, -deep)], jamb, [[b - deep, low], [b, low], [b, high], [b - deep, high]]);
    shape.face([at(a, high, -deep), at(b, high, -deep), at(b, high, 0), at(a, high, 0)], jamb);
    shape.face([at(a, low, 0), at(b, low, 0), at(b, low, -deep), at(a, low, -deep)], jamb);
  }
}

export interface WindowLook {
  frame: Paint;
  /** Panes side by side and on top of each other. */
  panes: [number, number];
  sill?: Paint;
  /** A band above and around the hole. */
  surround?: Paint;
  shutters?: Paint;
  deep?: number;
  /** Width of the frame. */
  bar?: number;
}

/** The room behind a home's window. */
export function homeRoom(hole: Hole, floor: number, tall: number, roll: Dice, kind: number = ROOM.home): Room {
  return { size: [hole.u1 - hole.u0 + HOME_MARGIN * 2, Math.max(tall, hole.v1 - floor + 0.1), 4.2], u: hole.u0 - HOME_MARGIN, v: floor, mark: kind + 0.001 + roll.roll() * 0.998 };
}

/** Frame, glass, sill and what hangs beside a window. `fine` 0 leaves the frame flat. */
export function windowIn(side: Side, hole: Hole, look: WindowLook, room: Room, fine: number, coat = NO_COAT, strength = 0) {
  const { u0, v0, u1, v1 } = hole, deep = look.deep ?? 0.18, bar = look.bar ?? 0.06, glass = -deep + 0.015, front = -deep + 0.065;
  // With a real room behind it the glass is clear, and the frame has a side that belongs to the room.
  const middle = glass + 0.02;
  if (hole.real) side.screen(u0, v0, u1, v1, middle, true);
  else side.pane(u0, v0, u1, v1, glass, room, coat, strength);
  const piece = (a: number, b: number, c: number, d: number) => {
    if (fine > 0) side.box(a, b, hole.real ? middle : glass, c, d, front, look.frame);
    else side.quad(a, b, c, d, look.frame, middle);
    if (hole.real) side.shape.into("inside", () => side.box(a, b, glass - 0.02, c, d, middle, look.frame, { back: true, sides: fine > 0, top: fine > 0, bottom: fine > 0 }));
  };
  piece(u0, v0, u1, v0 + bar);
  piece(u0, v1 - bar, u1, v1);
  piece(u0, v0 + bar, u0 + bar, v1 - bar);
  piece(u1 - bar, v0 + bar, u1, v1 - bar);
  const [across, up] = look.panes, thin = bar * 0.55;
  for (let i = 1; i < across; i++) { const u = u0 + (u1 - u0) * i / across; piece(u - thin / 2, v0 + bar, u + thin / 2, v1 - bar); }
  for (let i = 1; i < up; i++) { const v = v0 + (v1 - v0) * i / up; piece(u0 + bar, v - thin / 2, u1 - bar, v + thin / 2); }
  if (look.sill) side.box(u0 - 0.09, v0 - 0.075, -deep, u1 + 0.09, v0, 0.10, look.sill);
  if (look.surround) {
    side.box(u0 - 0.13, v1, 0, u1 + 0.13, v1 + 0.16, 0.045, look.surround);
    if (fine > 0) for (const [a, b] of [[u0 - 0.13, u0], [u1, u1 + 0.13]]) side.box(a, v0, 0, b, v1, 0.035, look.surround, { bottom: false, top: false });
  }
  if (look.shutters && fine > 0) {
    const wide = Math.min(0.5, (u1 - u0) * 0.5);
    for (const [a, b] of [[u0 - wide - 0.14, u0 - 0.14], [u1 + 0.14, u1 + wide + 0.14]]) {
      side.box(a, v0 - 0.02, 0, b, v1 + 0.02, 0.045, look.shutters);
      if (fine > 1) for (const v of [v0 + 0.16, v1 - 0.2]) side.box(a + 0.03, v, 0.045, b - 0.03, v + 0.08, 0.065, look.shutters);
    }
  }
}

/** A door in a hole, with its frame and handle. One that leads into a real room gets leaves that open (doors.ts). */
export function doorIn(side: Side, hole: Hole, leaf: Paint, frame: Paint, fine: number, { deep = 0.18, glazed = false, room }: { deep?: number; glazed?: boolean; room?: Room } = {}) {
  const { u0, v0, u1, v1 } = hole, bar = JAMB, back = -deep + 0.01;
  const jambs = (from: number, to: number, faces?: { back: boolean }) => {
    side.box(u0, v0, from, u0 + bar, v1, to, frame, faces);
    side.box(u1 - bar, v0, from, u1, v1, to, frame, faces);
    side.box(u0 + bar, v1 - bar, from, u1 - bar, v1, to, frame, faces);
  };
  jambs(hole.real ? back + 0.05 : back, back + 0.09);
  if (hole.real) { side.shape.into("inside", () => jambs(back - 0.02, back + 0.05, { back: true })); side.shape.hang({ leaf, metal: STEEL, fine }); return; }
  const wide = u1 - u0 - bar * 2, leaves = wide > 1.35 ? 2 : 1;
  for (let i = 0; i < leaves; i++) {
    const a = u0 + bar + wide * i / leaves + 0.006, b = u0 + bar + wide * (i + 1) / leaves - 0.006, top = v1 - bar - 0.006;
    if (glazed && room) {
      side.pane(a, v0, b, top, back + 0.02, room, NO_COAT, 0);
      const rim = 0.09;
      for (const [c, d, e, f] of [[a, v0, a + rim, top], [b - rim, v0, b, top], [a + rim, v0, b - rim, v0 + rim * 1.6], [a + rim, top - rim, b - rim, top]]) side.box(c, d, back + 0.01, e, f, back + 0.055, leaf);
    } else {
      side.quad(a, v0, b, top, leaf, back + 0.045);
      if (fine > 1) for (const [low, high] of [[0.10, 0.44], [0.52, 0.92]]) {
        side.box(a + 0.12, v0 + (top - v0) * low, back + 0.045, b - 0.12, v0 + (top - v0) * high, back + 0.06, leaf);
      }
    }
    const handle = leaves === 2 ? (i === 0 ? b - 0.06 : a + 0.06) : b - 0.10;
    if (fine > 0) side.box(handle - 0.012, v0 + 0.95, back + 0.05, handle + 0.012, v0 + (glazed ? 1.45 : 1.09), back + 0.10, STEEL);
  }
}

export function lantern(side: Side, u: number, v: number, colour = LAMP) {
  side.box(u - 0.05, v + 0.24, 0, u + 0.05, v + 0.28, 0.17, DARK);
  side.box(u - 0.07, v - 0.03, 0.05, u + 0.07, v, 0.19, DARK);
  side.box(u - 0.06, v + 0.2, 0.06, u + 0.06, v + 0.24, 0.18, DARK);
  side.light(u - 0.05, v, u + 0.05, v + 0.2, 0.17, colour);
  const { at } = { at: side.at.bind(side) };
  side.shape.glow(at(u, v + 0.1, 0.5), colour, 3.2, 6);
  side.shape.light([at(u + 0.05, v, 0.17), at(u + 0.05, v, 0.07), at(u + 0.05, v + 0.2, 0.07), at(u + 0.05, v + 0.2, 0.17)], colour);
  side.shape.light([at(u - 0.05, v, 0.07), at(u - 0.05, v, 0.17), at(u - 0.05, v + 0.2, 0.17), at(u - 0.05, v + 0.2, 0.07)], colour);
}

/** A balcony with a railing of glass or bars. */
export function balcony(side: Side, u0: number, u1: number, v: number, out: number, slab: Paint, rail: Paint, glass: boolean, fine: number) {
  side.box(u0, v - 0.17, 0, u1, v, out, slab);
  const top = v + 1.02;
  side.box(u0, top, out - 0.07, u1, top + 0.05, out, rail);
  for (const u of [u0, u1 - 0.05]) side.box(u, top, 0, u + 0.05, top + 0.05, out - 0.07, rail);
  if (glass || fine === 0) {
    side.screen(u0 + 0.02, v + 0.06, u1 - 0.02, top, out - 0.035);
    const { at } = { at: side.at.bind(side) };
    for (const [u, sign] of [[u0 + 0.02, -1], [u1 - 0.02, 1]] as const) {
      const n: Point = [side.at(1, 0)[0] - side.at(0, 0)[0], 0, side.at(1, 0)[2] - side.at(0, 0)[2]];
      side.shape.screen([at(u, v + 0.06, out - 0.035), at(u, v + 0.06, 0.02), at(u, top, 0.02), at(u, top, out - 0.035)], [n[0] * sign, 0, n[2] * sign]);
    }
    for (const u of [u0, u1 - 0.04]) side.box(u, v, out - 0.055, u + 0.04, top, out - 0.015, rail);
    return;
  }
  const gap = fine > 1 ? 0.13 : 0.26, count = Math.max(2, Math.round((u1 - u0) / gap));
  for (let i = 0; i <= count; i++) { const u = u0 + (u1 - u0 - 0.02) * i / count; side.box(u, v, out - 0.045, u + 0.02, top, out - 0.025, rail, { top: false, bottom: false }); }
  const deep = Math.max(1, Math.round(out / gap));
  for (const u of [u0, u1 - 0.02]) for (let i = 1; i < deep; i++) side.box(u, v, out * i / deep - 0.01, u + 0.02, top, out * i / deep + 0.01, rail, { top: false, bottom: false });
}

interface Pitch { x: number; z: number; w: number; d: number; eave: number; rise: number; over: number }

/** A quad that slopes, with its tiles running up the slope. */
function slope(shape: Shape, a: Point, b: Point, c: Point, d: Point, look: Paint) {
  const span = (p: Point, q: Point) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const along = [(b[0] - a[0]) / (span(a, b) || 1), (b[1] - a[1]) / (span(a, b) || 1), (b[2] - a[2]) / (span(a, b) || 1)];
  const shift = (p: Point) => (p[0] - a[0]) * along[0] + (p[1] - a[1]) * along[1] + (p[2] - a[2]) * along[2];
  const rise = (p: Point) => Math.hypot(p[0] - a[0] - along[0] * shift(p), p[1] - a[1] - along[1] * shift(p), p[2] - a[2] - along[2] * shift(p));
  shape.face([a, b, c, d], look, [a, b, c, d].map((p) => [shift(p), rise(p)]) as [number, number][]);
}

/** A roof of two slopes. `alongX` says which way the ridge runs. */
export function gableRoof(shape: Shape, { x, z, w, d, eave, rise, over }: Pitch, alongX: boolean, tiles: Paint, trim: Paint) {
  const span = alongX ? d : w, run = alongX ? w : d, low = eave - over * rise / (span / 2), top = eave + rise, thick = 0.16;
  // `along` the ridge and `across` it, turned into x and z.
  const at = (along: number, y: number, across: number): Point => alongX ? [x + along, y, z + across] : [x + across, y, z - along];
  const end = run / 2 + over, edge = span / 2 + over;
  for (const s of [1, -1]) {
    const a = at(-end * s, low, edge * s), b = at(end * s, low, edge * s), c = at(end * s, top, 0), e = at(-end * s, top, 0);
    const down = (p: Point): Point => [p[0], p[1] - thick, p[2]];
    slope(shape, a, b, c, e, tiles);
    shape.face([down(b), down(a), down(e), down(c)], trim);
    shape.face([down(a), down(b), b, a], trim);
    shape.face([down(b), down(c), c, b], trim);
    shape.face([down(e), down(a), a, e], trim);
  }
  const ridge = alongX ? [x - end, z - 0.11, x + end, z + 0.11] : [x - 0.11, z - end, x + 0.11, z + end];
  shape.box(ridge[0], top - 0.05, ridge[1], ridge[2], top + 0.07, ridge[3], { ...tiles, wall: "plain", colour: tiles.colour.clone().multiplyScalar(0.8) });
  return low;
}

export function hipRoof(shape: Shape, { x, z, w, d, eave, rise, over }: Pitch, tiles: Paint, trim: Paint) {
  const hw = w / 2 + over, hd = d / 2 + over, keep = Math.max(0, hw - hd), keepZ = Math.max(0, hd - hw), low = eave - over * rise / Math.min(w / 2, d / 2), top = eave + rise, thick = 0.16;
  const corner: Point[] = [[x - hw, low, z + hd], [x + hw, low, z + hd], [x + hw, low, z - hd], [x - hw, low, z - hd]];
  const peakA: Point = [x - keep, top, z + keepZ], peakB: Point = [x + keep, top, z - keepZ];
  const frontPeaks: [Point, Point] = keepZ ? [peakA, peakA] : [peakB, peakA], backPeaks: [Point, Point] = keepZ ? [peakB, peakB] : [peakA, peakB];
  slope(shape, corner[0], corner[1], ...frontPeaks, tiles);
  slope(shape, corner[2], corner[3], ...backPeaks, tiles);
  slope(shape, corner[1], corner[2], ...(keepZ ? [peakB, peakA] as const : [peakB, peakB] as const), tiles);
  slope(shape, corner[3], corner[0], ...(keepZ ? [peakA, peakB] as const : [peakA, peakA] as const), tiles);
  for (let i = 0; i < 4; i++) {
    const a = corner[i], b = corner[(i + 1) % 4], down = (p: Point): Point => [p[0], p[1] - thick, p[2]];
    shape.face([down(a), down(b), b, a], trim);
  }
  // Closed from below as far as the walls. Further in it would hang under the ceiling of the rooms.
  const inner: Array<[number, number]> = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => [x + sx * (w / 2 - 0.12), z + sz * (d / 2 - 0.12)]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, [a, b] = [corner[i], corner[j]], y = low - thick;
    shape.face([[b[0], y, b[2]], [a[0], y, a[2]], [inner[i][0], y, inner[i][1]], [inner[j][0], y, inner[j][1]]], trim);
  }
  return low;
}

/** A little gabled window that stands on a slope facing `side`'s way. */
export function dormer(shape: Shape, x: number, z: number, y: number, front: 1 | -1, look: { wall: Paint; tiles: Paint; frame: Paint; trim: Paint }, roll: Dice, fine: number, makeSide: (x: number, y: number, z: number, w: number, d: number) => readonly Side[]) {
  const w = 1.5, d = 2.6, h = 1.5, centre = z - front * d / 2, sides = makeSide(x, y, centre, w, d), face = sides[front > 0 ? 0 : 2];
  const hole = { u0: 0.3, v0: 0.35, u1: w - 0.3, v1: h - 0.1 };
  wall(face, 0, 0, w, h, [hole], look.wall, 0.1);
  windowIn(face, hole, { frame: look.frame, panes: [2, 1], deep: 0.1, sill: look.trim }, homeRoom(hole, -0.3, 2.2, roll), fine);
  for (const index of front > 0 ? [1, 3] : [1, 3]) sides[index].quad(0, 0, d, h, look.wall);
  face.gable(h, 0.62, look.wall);
  gableRoof(shape, { x, z: centre, w, d, eave: y + h, rise: 0.62, over: 0.16 }, false, look.tiles, look.trim);
}

export function chimney(shape: Shape, x: number, z: number, from: number, to: number, look: Paint) {
  shape.box(x - 0.36, from, z - 0.28, x + 0.36, to, z + 0.28, look);
  shape.box(x - 0.42, to - 0.14, z - 0.34, x + 0.42, to, z + 0.34, look, { bottom: true });
  for (const side of [-0.16, 0.16]) shape.post(x + side, to, to + 0.32, z, 0.10, paint("plain", "#a5674a"), 8, 0.085);
}

/** What is left of a rectangle with a hole in it. */
export function around(whole: Rect, hole: Rect | null): Rect[] {
  if (!hole) return [whole];
  const middle = { ...whole, z0: Math.max(whole.z0, hole.z0), z1: Math.min(whole.z1, hole.z1) };
  return [{ ...whole, z1: middle.z0 }, { ...whole, z0: middle.z1 }, { ...middle, x1: hole.x0 }, { ...middle, x0: hole.x1 }].filter(({ x0, x1, z0, z1 }) => x1 - x0 > 0.001 && z1 - z0 > 0.001);
}

/** A flat roof with a low wall around it. */
export function flatRoof(shape: Shape, x: number, z: number, w: number, d: number, y: number, parapet: number, look: Paint, cap: Paint, hole: Rect | null = null) {
  const t = 0.24, hw = w / 2, hd = d / 2, gravel = paint("gravel", "#a7a49b");
  for (const { x0, x1, z0, z1 } of around({ x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd }, hole)) shape.face([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], gravel, [[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]]);
  if (parapet <= 0) return;
  const top = y + parapet;
  shape.box(x - hw, y, z + hd - t, x + hw, top, z + hd, look, { top: false });
  shape.box(x - hw, y, z - hd, x + hw, top, z - hd + t, look, { top: false });
  shape.box(x - hw, y, z - hd + t, x - hw + t, top, z + hd - t, look, { top: false });
  shape.box(x + hw - t, y, z - hd + t, x + hw, top, z + hd - t, look, { top: false });
  const e = 0.05, high = top + 0.07;
  shape.box(x - hw - e, top, z + hd - t - e, x + hw + e, high, z + hd + e, cap, { bottom: true });
  shape.box(x - hw - e, top, z - hd - e, x + hw + e, high, z - hd + t + e, cap, { bottom: true });
  shape.box(x - hw - e, top, z - hd + t + e, x - hw + t + e, high, z + hd - t - e, cap, { bottom: true });
  shape.box(x + hw - t - e, top, z - hd + t + e, x + hw + e, high, z + hd - t - e, cap, { bottom: true });
}

/** Machines that cool a building, on a roof that people walk on. */
export function coolers(shape: Shape, { units }: { units: Rect[] }, y: number, fine: number, high = 0.98) {
  for (const { x0, x1, z0, z1 } of units) {
    shape.box(x0, y + 0.12, z0, x1, y + high, z1, paint("seam", "#c3c7c9"), { bottom: true });
    if (fine > 0) shape.post((x0 + x1) / 2, y + high, y + high + 0.06, (z0 + z1) / 2, 0.34, DARK, 10);
  }
}

/** Air conditioning, a stair head and panels, so a roof seen from above isn't empty. */
export function roofGear(shape: Shape, x: number, z: number, w: number, d: number, y: number, roll: Dice, fine: number, room: number) {
  const metal = paint("seam", "#c3c7c9"), grey = paint("plain", "#8b9094");
  if (w > 7 && d > 7) {
    const tall = Math.min(2.4, room), px = x + (w / 2 - 2.4) * (roll.chance(0.5) ? 1 : -1) * 0.7, pz = z - d * 0.12;
    if (tall > 1.2) {
      shape.box(px - 1.4, y, pz - 1.7, px + 1.4, y + tall, pz + 1.7, paint("plaster", "#cfcac0"));
      shape.box(px - 1.55, y + tall, pz - 1.85, px + 1.55, y + tall + 0.1, pz + 1.85, grey, { bottom: true });
      // Slats that let the lift's warm air out. A door here would only make you want to open it.
      for (let i = 0; i < 6; i++) shape.box(px - 0.6, y + 0.5 + i * 0.15, pz + 1.7, px + 0.6, y + 0.58 + i * 0.15, pz + 1.75, DARK);
    }
  }
  const units = Math.min(6, Math.max(1, Math.round(w * d / 90)));
  for (let i = 0; i < units; i++) {
    const ux = x + (roll.roll() - 0.5) * (w - 3), uz = z + (roll.roll() * 0.4 + 0.08) * (d - 3), h = Math.min(0.95, room);
    if (h < 0.3) break;
    shape.box(ux - 0.6, y + 0.12, uz - 0.45, ux + 0.6, y + h, uz + 0.45, metal, { bottom: true });
    if (fine > 0) shape.post(ux, y + h, y + h + 0.06, uz, 0.34, DARK, 10);
  }
}

/** Leaves on a wall or in a box, each a small flat blade turned its own way. */
export function leaves(shape: Shape, count: number, where: () => [Point, Point], size: number, tones: THREE.Color[], roll: Dice) {
  for (let i = 0; i < count; i++) {
    const [[x, y, z], [nx, ny, nz]] = where(), s = size * roll.range(0.7, 1.3), turn = roll.range(0, Math.PI * 2);
    const n = new THREE.Vector3(nx + roll.range(-0.5, 0.5), ny + roll.range(-0.2, 0.6), nz + roll.range(-0.5, 0.5)).normalize();
    const a = new THREE.Vector3(Math.cos(turn), Math.sin(turn), 0.3).cross(n).normalize().multiplyScalar(s), b = n.clone().cross(a);
    const p = (u: number, v: number): Point => [x + a.x * u + b.x * v, y + a.y * u + b.y * v, z + a.z * u + b.z * v];
    shape.face([p(-0.2, -1), p(0.9, 0), p(0.2, 1), p(-0.9, 0)], { wall: "plain", colour: roll.pick(tones) }, undefined, [n.x, n.y, n.z]);
  }
}

/** A clipped bush about two metres across: leaves over a dark middle. */
export function bush(count: number): THREE.BufferGeometry {
  const shape = new Shape(), roll = dice(5), tones = ["#3f5f2c", "#4f7336", "#628742", "#375427"].map((tone) => new THREE.Color(tone)), core = paint("plain", "#1f2c18");
  const on = (theta: number, height: number, r: number): Point => [Math.cos(theta) * Math.sqrt(1 - height * height) * r, height * r, Math.sin(theta) * Math.sqrt(1 - height * height) * r];
  for (let i = 0; i < 10; i++) for (let j = 0; j < 4; j++) {
    const a = i / 10 * Math.PI * 2, b = (i + 1) / 10 * Math.PI * 2, low = j / 4 * 1.2 - 0.2, high = Math.min(0.999, (j + 1) / 4 * 1.2 - 0.2);
    shape.face([on(b, low, 0.86), on(a, low, 0.86), on(a, high, 0.86), on(b, high, 0.86)], core);
  }
  leaves(shape, count, () => {
    const theta = roll.range(0, Math.PI * 2), height = roll.range(-0.2, 1), lump = 0.9 + 0.1 * Math.sin(theta * 3 + height * 5);
    return [on(theta, height, lump), on(theta, height, 1)];
  }, 2.6 / Math.sqrt(count), tones, roll);
  const { walls } = shape.build(), geometry = walls!, look = geometry.getAttribute("paint");
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: look.count }, (_, i) => [look.getX(i), look.getY(i), look.getZ(i)]).flat(), 3));
  geometry.deleteAttribute("paint");
  return geometry;
}
