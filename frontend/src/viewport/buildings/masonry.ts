import type { Hole } from "./frames";
import { BRICK, paint, type Paint, type Point, type Side } from "./shape";

/** Stone that a mason has cut to size: sills, lintels, steps and the corners of a wall. */
export const dressed = (colour: string) => paint("dressed", colour);

/** How far single bricks stand out of the picture of them, and how thick mortar is. */
const PROUD = 0.004, BED = 0.01;
const [LONG, HIGH] = BRICK, FACE = LONG - BED, END = 0.1025, TALL = HIGH - BED;

/**
 * One brick as a shape of its own. It wears the brick of the picture that begins at `cell`, on all its sides, so a brick at
 * a corner has one colour. `long` is the way it lies: along the wall, upright, or into the wall.
 */
function brick(side: Side, [u0, v0, o0]: Point, [u1, v1, o1]: Point, look: Paint, cell: [number, number], long: "u" | "v" | "o") {
  const a = side.at(u0, v0, o0), b = side.at(u1, v1, o1), low = a.map((value, i) => Math.min(value, b[i])), size = a.map((value, i) => Math.abs(value - b[i])), out = side.normal[0] ? 0 : 2;
  const lies = long === "v" ? 1 : long === "o" ? out : 2 - out;
  side.soft(u0, v0, o0, u1, v1, o1, look, 0.004, "u", true, (at, axis) => {
    const [p, q] = axis === lies ? (lies === 1 ? [0, 2] : [2 - lies, 1]) : [lies, 3 - axis - lies], share = (i: number) => (at[i] - low[i]) / size[i];
    return [cell[0] + 0.012 + share(p) * Math.min(size[p], LONG - 0.024), cell[1] + 0.012 + share(q) * (HIGH - 0.024)];
  });
}

/** The rows of bricks that lie between two heights. */
function rows(v0: number, v1: number, draw: (row: number, low: number) => void) {
  for (let row = Math.ceil(v0 / HIGH - 0.02); (row + 1) * HIGH <= v1 + 0.004; row++) draw(row, row * HIGH + BED / 2);
}

/** Single bricks at the corner where a side begins, whole ones and halves in turn, going around it. */
export function cornerBricks(side: Side, v0: number, v1: number, look: Paint) {
  if (look.wall !== "brick" || side.shape.covered) return;
  side.shape.near(() => rows(v0, v1, (row, low) => {
    const whole = row % 2 === 0;
    brick(side, [-PROUD, low, whole ? -END : -FACE], [whole ? FACE : END, low + TALL, PROUD], look, [whole ? 0 : -LONG / 2, row * HIGH], whole ? "u" : "o");
  }));
}

/** Single bricks beside an opening, reaching into it. */
export function jambBricks(side: Side, { u0, u1, v0, v1 }: Hole, look: Paint) {
  if (look.wall !== "brick" || side.shape.covered) return;
  side.shape.near(() => rows(v0, v1, (row, low) => {
    const whole = row % 2 === 0, wide = whole ? FACE : END, deep = whole ? END : 0.13;
    for (const [a, b] of [[u0 - wide, u0 + PROUD], [u1 - PROUD, u1 + wide]]) {
      brick(side, [a, low, -deep], [b, low + TALL, PROUD], look, [(Math.round(a / LONG) + (whole ? 0 : 0.5)) * LONG, row * HIGH], whole ? "u" : "o");
    }
  }));
}

/** Bricks that stand over an opening and carry the wall above it. */
export function soldiers(side: Side, { u0, u1, v1 }: Hole, look: Paint) {
  if (look.wall !== "brick" || side.shape.covered) return;
  const from = u0 - LONG / 2, wide = u1 - u0 + LONG, count = Math.max(3, Math.round(wide / HIGH)), step = wide / count, low = v1 + BED / 2, high = low + FACE, mortar = paint("plain", "#857c6d");
  side.box(from, v1, 0, from + wide, high + BED / 2, 0.003, mortar, { bottom: false });
  // The pictures of rows in between begin with half a brick, so only every other one is worn.
  const cell = (i: number): [number, number] => [(i * 3 % 8) * LONG, (Math.round(v1 / HIGH / 2) + i % 5) * 2 * HIGH];
  for (let i = 0; i < count; i++) {
    const a = from + step * i + BED / 2, b = from + step * (i + 1) - BED / 2, [u, v] = cell(i);
    side.shape.face([side.at(a, low, 0.006), side.at(b, low, 0.006), side.at(b, high, 0.006), side.at(a, high, 0.006)], look,
      [[u + 0.012, v + 0.063], [u + 0.012, v + 0.012], [u + LONG - 0.012, v + 0.012], [u + LONG - 0.012, v + 0.063]], side.normal);
  }
  side.shape.near(() => {
    for (let i = 0; i < count; i++) brick(side, [from + step * i + BED / 2, low, -END], [from + step * (i + 1) - BED / 2, high, 0.006 + PROUD], look, cell(i), "v");
  });
}

/** Blocks of cut stone at the corner where a side begins, long and short in turn, going around it. */
export function quoins(side: Side, v0: number, v1: number, look: Paint, high = 0.3) {
  const count = Math.max(1, Math.round((v1 - v0) / high)), tall = (v1 - v0) / count;
  for (let i = 0; i < count; i++) {
    const long = i % 2 === 0, v = v0 + tall * i;
    side.soft(-0.025, v + 0.004, long ? -0.2 : -0.42, long ? 0.42 : 0.2, v + tall - 0.004, 0.025, look, 0.014, "v", true);
  }
}

/** An opening with cut stone around it: one long stone over it, a sill that leans out, and blocks beside it. */
export function stoneFrame(side: Side, { u0, u1, v0, v1 }: Hole, look: Paint, sill = true) {
  side.soft(u0 - 0.24, v1, -0.12, u1 + 0.24, v1 + 0.24, 0.03, look, 0.014, "v");
  if (sill) side.soft(u0 - 0.14, v0 - 0.1, -0.16, u1 + 0.14, v0, 0.09, look, 0.02, "v");
  const count = Math.max(2, Math.round((v1 - v0) / 0.28)), tall = (v1 - v0) / count;
  for (let i = 0; i < count; i++) for (const [edge, way] of [[u0, -1], [u1, 1]]) {
    const wide = (i % 2 ? 0.14 : 0.25) * way, v = v0 + tall * i;
    side.soft(Math.min(edge, edge + wide), v + 0.003, -0.12, Math.max(edge, edge + wide), v + tall - 0.003, 0.025, look, 0.012, "v");
  }
}

/** Large slabs of stone on a pier, with a gap between one and the next. */
export function slabs(side: Side, u0: number, v0: number, u1: number, v1: number, look: Paint, high = 0.9) {
  const count = Math.max(1, Math.round((v1 - v0) / high)), tall = (v1 - v0) / count;
  for (let i = 0; i < count; i++) side.soft(u0, v0 + tall * i + 0.004, 0, u1, v0 + tall * (i + 1) - 0.004, 0.03, look, 0.006, "v");
}

/** What is left of a wall between two heights, from left to right, beside the openings that reach into it. */
export function stretches(side: Side, holes: readonly Hole[], v0: number, v1: number): [number, number][] {
  const found: [number, number][] = [];
  let from = 0;
  for (const hole of holes.filter((item) => item.v0 < v1 && item.v1 > v0).sort((a, b) => a.u0 - b.u0)) {
    if (hole.u0 - from > 0.05) found.push([from, hole.u0]);
    from = Math.max(from, hole.u1);
  }
  if (side.width - from > 0.05) found.push([from, side.width]);
  return found;
}

/** A course of hard stone along the foot of a wall, going around its corners. */
export function skirting(side: Side, holes: readonly Hole[], look: Paint, high = 0.35, out = 0.05) {
  for (const [a, b] of stretches(side, holes, 0, high)) {
    const u0 = a === 0 ? -out : a, u1 = b, count = Math.max(1, Math.round((u1 - u0) / 1.2)), step = (u1 - u0) / count;
    for (let i = 0; i < count; i++) side.soft(u0 + step * i + (i ? 0.002 : 0), -0.02, 0, u0 + step * (i + 1) - 0.002, high, out, look, 0.01, "v");
  }
}
