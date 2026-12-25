import type { SceneObject } from "../types";
import type { Point } from "./keyView";

/** A camera and the point it looks at. */
export type View = [camera: Point, target: Point];
/** A box, or the round thing that fills it. */
export interface Box { min: Point; max: Point; round?: boolean }

const { atan2, acos, cos, sin, hypot, min, max, PI } = Math;
const around = ([camera, target]: View) => {
  const [x, y, z] = camera.map((value, i) => value - target[i]);
  const far = max(1e-6, hypot(x, y, z));
  return { far, turn: atan2(x, z), tilt: acos(min(1, max(-1, y / far))) };
};

/** The view part of the way from one to another. It swings around instead of cutting through the middle. */
export function between(from: View, to: View, part: number): View {
  const t = part * part * (3 - 2 * part), a = around(from), b = around(to);
  // From straight above there is no direction, so take the other one's.
  const start = a.tilt < 0.02 ? b.turn : a.turn, end = b.tilt < 0.02 ? start : b.turn;
  const turn = start + (((end - start + PI) % (2 * PI) + 2 * PI) % (2 * PI) - PI) * t;
  const tilt = a.tilt + (b.tilt - a.tilt) * t, far = a.far * (b.far / a.far) ** t;
  const target = from[1].map((value, i) => value + (to[1][i] - value) * t) as Point;
  return [[target[0] + far * sin(tilt) * sin(turn), target[1] + far * cos(tilt), target[2] + far * sin(tilt) * cos(turn)], target];
}

/** Whether the line between two points touches a box, or the round thing in it. */
export function crosses(from: Point, to: Point, { min: low, max: high, round }: Box): boolean {
  if (round) {
    // Measured in the thing's own halves it is a ball, so what counts is how close the line comes to its middle.
    const [start, end] = [from, to].map((point) => point.map((value, axis) => (value - (low[axis] + high[axis]) / 2) / max(1e-6, (high[axis] - low[axis]) / 2)));
    const way = end.map((value, axis) => value - start[axis]), long = way.reduce((sum, value) => sum + value * value, 0);
    const t = long ? min(1, max(0, -way.reduce((sum, value, axis) => sum + value * start[axis], 0) / long)) : 0;
    return hypot(...start.map((value, axis) => value + way[axis] * t)) < 1;
  }
  let enter = 0, leave = 1;
  for (let axis = 0; axis < 3; axis++) {
    const way = to[axis] - from[axis];
    if (Math.abs(way) < 1e-9) {
      if (from[axis] < low[axis] || from[axis] > high[axis]) return false;
      continue;
    }
    const one = (low[axis] - from[axis]) / way, other = (high[axis] - from[axis]) / way;
    enter = max(enter, min(one, other));
    leave = min(leave, max(one, other));
    if (enter > leave) return false;
  }
  return true;
}

/** What a tree hides: its round crown. Null for anything else. */
export function obstacle({ kind, position: [x, y, z], size: [w, h, d] }: Pick<SceneObject, "kind" | "position" | "size">): Box | null {
  return kind === "tree" ? { min: [x - w / 2, y + h * 0.2, z - d / 2], max: [x + w / 2, y + h, z + d / 2], round: true } : null;
}

const TURNS = [0, 25, -25, 50, -50, 80, -80, 115, -115, 150, -150, 180].map((degrees) => (degrees * PI) / 180);
const RISES = [0, 0.3, 0.6, 0.9];
/** Places across the picture that are looked through, from the middle to near its edges. */
const ACROSS = [-0.42, -0.21, 0, 0.21, 0.42].flatMap((x) => [-0.16, 0, 0.16].map((y) => [x, y]));

/**
 * Where to stand to see a thing with nothing in front of it.
 *
 * Tries the wanted side first, then turns and climbs away from it as little as it can. `spots` are
 * what has to be in sight, by default the corners of the box. What fills much of the picture counts
 * too, also when the thing itself peeks out beside it.
 */
export function clearView(box: Box, wanted: Point, far: number, others: Box[], ground: (x: number, z: number) => number, spots?: Point[]): View {
  const target = box.min.map((low, i) => (low + box.max[i]) / 2) as Point;
  const [cx, , cz] = target, top = box.max[1] - (box.max[1] - box.min[1]) * 0.1;
  const seen: Point[] = spots ?? [target, [cx, top, cz], [box.min[0], top, box.min[2]], [box.max[0], top, box.min[2]],
    [box.min[0], top, box.max[2]], [box.max[0], top, box.max[2]]];
  const size = hypot(...wanted), tilt = acos(wanted[1] / size), turn = atan2(wanted[0], wanted[2]);
  const close = others.filter(({ min: low, max: high }) =>
    hypot(max(low[0] - cx, 0, cx - high[0]), max(low[2] - cz, 0, cz - high[2])) < far + 5);
  let best: View = [target, target], least = Infinity;
  for (const rise of RISES) for (const away of TURNS) {
    const up = max(0.12, tilt - rise), side = turn + away;
    const camera: Point = [cx + far * sin(up) * sin(side), target[1] + far * cos(up), cz + far * sin(up) * cos(side)];
    let cost = Math.abs(away) * 0.25 + rise * 1.6;
    for (const point of seen) {
      if (close.some((other) => crosses(camera, point, other))) cost += 9 / seen.length;
      for (let i = 0; i < 8; i++) {
        const [x, y, z] = camera.map((value, axis) => value + ((point[axis] - value) * i) / 8);
        if (y < ground(x, z) + 0.1) { cost += 9 / seen.length; break; }
      }
    }
    for (const [x, y] of ACROSS) {
      // A point beside the target, as the camera sees it, and most of the way there.
      const beside: Point = [target[0] + far * (x * cos(side) - y * cos(up) * sin(side)), target[1] + far * y * sin(up), target[2] + far * (-x * sin(side) - y * cos(up) * cos(side))];
      const short = beside.map((value, axis) => camera[axis] + (value - camera[axis]) * 0.8) as Point;
      if (close.some((other) => crosses(camera, short, other))) cost += 2.4 / ACROSS.length;
    }
    if (cost < least) { least = cost; best = [camera, target]; }
  }
  return best;
}
