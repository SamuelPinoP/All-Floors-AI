import type { Taste } from "./furniture";
import type { Plan } from "./plan";
import { dice } from "./plan";
import type { Inside } from "./rooms";
import { paint, type Paint, type Point, type Shape } from "./shape";
import { railsOf, stepAt, type Stairs } from "./stairs";

const WHITE = paint("plain", "#efece4"), DARK = paint("plain", "#2a2c2f");
/** How high a rail is over the front edges of the steps, and over a floor. */
const RAIL = 0.92;

/** A face with four corners that looks towards `out`, whichever way round they were given. */
function towards(shape: Shape, corners: [Point, Point, Point, Point], look: Paint, out: Point, uv: [number, number][]) {
  const [a, b, , d] = corners, p = b.map((value, i) => value - a[i]), q = d.map((value, i) => value - a[i]);
  const facing = (p[1] * q[2] - p[2] * q[1]) * out[0] + (p[2] * q[0] - p[0] * q[2]) * out[1] + (p[0] * q[1] - p[1] * q[0]) * out[2];
  if (facing >= 0) shape.face(corners, look, uv);
  else shape.face([corners[1], corners[0], corners[3], corners[2]], look, [uv[1], uv[0], uv[3], uv[2]]);
}

/** Draws the stairs from one floor to the next, with a rail on their open side. */
export function raiseFlight(shape: Shape, inside: Inside, stairs: Stairs, level: number, plan: Plan, taste: Taste, walls: Paint, fine: number) {
  const { along, up, wall, foot, well, risers } = stairs, from = inside.storeys[level].floor, rise = (inside.storeys[level + 1].floor - from) / risers, roll = dice(plan.seed * 61 + 5);
  const x = along === "x", [a0, a1, c0, c1] = x ? [foot.x0, foot.x1, foot.z0, foot.z1] : [foot.z0, foot.z1, foot.x0, foot.x1], tread = (a1 - a0) / (risers - 1);
  const wood = plan.spooky ? taste.dark : taste.wood, side = plan.spooky ? taste.dark : taste.modern ? walls : WHITE, bars = plan.spooky ? taste.dark : taste.modern ? DARK : WHITE;
  const open = wall === 1 ? c0 : c1, out = wall === 1 ? -1 : 1, first = up > 0 ? a0 : a1;
  const put = (a: number, y: number, c: number): Point => x ? [a, y, c] : [c, y, a];
  /** A box from the start of the stairs: `s` runs the way they go up, and `c` across. */
  const box = (s0: number, s1: number, y0: number, y1: number, p: number, q: number, look: Paint, faces = {}) => {
    const [a, b] = up > 0 ? [first + s0, first + s1] : [first - s1, first - s0], [low, high] = p < q ? [p, q] : [q, p];
    if (x) shape.box(a, y0, low, b, y1, high, look, faces); else shape.box(low, y0, a, high, y1, b, look, faces);
  };
  /** The line over the front edges of the steps. */
  const line = (s: number) => from + rise + s / tread * rise, long = a1 - a0, runner = !taste.modern && fine > 0 && roll.chance(0.5) ? taste.second : null;
  const near = x ? well.x0 - 0.001 : well.z0 - 0.001, far = x ? well.x1 + 0.001 : well.z1 + 0.001;
  for (let i = 0; i < risers - 1; i++) {
    const step = stepAt(stairs, i), at = x ? (step.x0 + step.x1) / 2 : (step.z0 + step.z1) / 2, top = from + rise * (i + 1), s = tread * i, closed = level === 0 || at < near || at > far;
    // Over open space only the front of a step is there, and the slanted ceiling closes it from below.
    box(s, closed ? s + tread : s + 0.02, closed ? from : top - rise, top - 0.04, c0, c1, side, { top: false, bottom: false });
    // The board that feet stand on comes out a little over the step before.
    box(s - 0.028, s + tread, top - 0.04, top, c0, c1, wood, { bottom: true });
    if (!runner) continue;
    const middle = (c0 + c1) / 2, half = (c1 - c0) * 0.3;
    box(s - 0.034, s + tread, top, top + 0.008, middle - half, middle + half, runner);
    box(s - 0.036, s - 0.028, top - 0.05, top + 0.008, middle - half, middle + half, runner, { bottom: true });
    box(s - 0.008, s, top - rise + 0.008, top - 0.05, middle - half, middle + half, runner, { top: false });
  }
  // The last step up is the edge of the floor itself.
  box(long, long + 0.012, from + rise * (risers - 1), from + rise * risers - 0.04, c0, c1, side, { top: false });
  box(long - 0.028, long + 0.03, from + rise * risers - 0.04, from + rise * risers + 0.002, c0, c1, wood, { bottom: true });

  /** Something straight that goes up with the stairs, between two heights under or over that line. */
  const slope = (s0: number, s1: number, low: number, high: number, p: number, q: number, look: Paint) => {
    const [left, right] = p < q ? [p, q] : [q, p], a = [s0, s1].map((s) => first + up * s), y = [s0, s1].map(line), lean = Math.hypot(s1 - s0, y[1] - y[0]);
    const at = (end: 0 | 1, h: number, c: number) => put(a[end], y[end] + h, c), across = (sign: number): Point => x ? [0, 0, sign] : [sign, 0, 0], ends = (sign: number): Point => x ? [sign, 0, 0] : [0, 0, sign];
    for (const [c, sign] of [[left, -1], [right, 1]] as const) towards(shape, [at(0, low, c), at(1, low, c), at(1, high, c), at(0, high, c)], look, across(sign), [[0, low], [lean, low], [lean, high], [0, high]]);
    for (const [h, sign] of [[low, -1], [high, 1]] as const) towards(shape, [at(0, h, left), at(1, h, left), at(1, h, right), at(0, h, right)], look, [0, sign, 0], [[0, left], [lean, left], [lean, right], [0, right]]);
    for (const [end, sign] of [[0, -up], [1, up]] as const) towards(shape, [at(end, low, left), at(end, low, right), at(end, high, right), at(end, high, left)], look, ends(sign), [[left, low], [right, low], [right, high], [left, high]]);
  };
  // Boards along both sides. Under a flight with space below, a slanted ceiling closes it.
  const under = -rise - 0.1;
  slope(-0.02, long, under, 0.035, open, open + out * 0.03, plan.spooky || !taste.modern ? side : wood);
  if (fine > 0) slope(-0.02, long, -0.1, 0.12, wall === 1 ? c1 : c0, wall === 1 ? c1 - 0.016 : c0 + 0.016, plan.spooky || !taste.modern ? side : wood);
  if (level > 0) slope(Math.max(0, up > 0 ? near - a0 : a1 - far), long, under, under + 0.05, c0, c1, side);

  // The rail: a post at each end, bars on every step, and a round-edged board over them.
  const c = open + out * 0.012, thick = taste.modern ? 0.013 : 0.016, post = taste.modern ? 0.028 : 0.046, n = fine > 1 ? 2 : 1;
  const stand = (s: number, y0: number, y1: number, r: number, look: Paint) => box(s - r, s + r, y0, y1, c - r, c + r, look);
  stand(tread * 0.5, from, line(tread * 0.5) + RAIL + 0.1, post, bars);
  if (!taste.modern) stand(tread * 0.5, line(tread * 0.5) + RAIL + 0.1, line(tread * 0.5) + RAIL + 0.13, post + 0.014, wood);
  slope(tread * 0.5, long - 0.02, RAIL - 0.05, RAIL, c - 0.032, c + 0.032, wood);
  for (let i = 1; i < risers - 1; i++) for (let j = 0; j < n; j++) {
    const s = tread * (i + (j + 0.5) / n);
    if (s < long - 0.08) stand(s, from + rise * (i + 1), line(s) + RAIL - 0.04, thick, bars);
  }
  if (taste.modern && fine > 0) slope(tread * 0.5, long - 0.02, 0.1, 0.125, c - 0.012, c + 0.012, bars);
}

/** The rail around the hole in a floor, so nobody falls down the stairs that come up through it. */
export function raiseRails(shape: Shape, stairs: Stairs, floor: number, goesOn: boolean, plan: Plan, taste: Taste, fine: number) {
  const wood = plan.spooky ? taste.dark : taste.wood, bars = plan.spooky ? taste.dark : taste.modern ? DARK : WHITE, thick = taste.modern ? 0.013 : 0.016, post = taste.modern ? 0.028 : 0.046, gap = fine > 1 ? 0.115 : 0.2;
  for (const { x0, x1, z0, z1 } of railsOf(stairs, goesOn)) {
    const x = x1 - x0 > z1 - z0, long = x ? x1 - x0 : z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = floor + RAIL + 0.03;
    const at = (s: number, half: number, wide: number, y0: number, y1: number, look: Paint) => x ? shape.box(x0 + s - half, y0, cz - wide, x0 + s + half, y1, cz + wide, look, { bottom: true }) : shape.box(cx - wide, y0, z0 + s - half, cx + wide, y1, z0 + s + half, look, { bottom: true });
    at(long / 2, long / 2, 0.032, top - 0.05, top, wood);
    at(long / 2, long / 2, 0.02, floor + 0.07, floor + 0.1, bars);
    for (const s of [0.02, long - 0.02]) {
      at(s, post, post, floor, top + 0.1, bars);
      if (!taste.modern) at(s, post + 0.014, post + 0.014, top + 0.1, top + 0.13, wood);
    }
    const count = Math.max(1, Math.round(long / gap));
    for (let i = 1; i < count; i++) at(long * i / count, thick, thick, floor + 0.1, top - 0.05, bars);
  }
}
