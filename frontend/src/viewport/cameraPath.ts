import type { Point } from "./keyView";

/** A camera and the point it looks at. */
export type View = [camera: Point, target: Point];
export interface Box { min: Point; max: Point }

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

/** Whether the line between two points touches a box. */
export function crosses(from: Point, to: Point, { min: low, max: high }: Box): boolean {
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

const TURNS = [0, 25, -25, 50, -50, 80, -80, 115, -115, 150, -150, 180].map((degrees) => (degrees * PI) / 180);
const RISES = [0, 0.3, 0.6];

/**
 * Where to stand to see a thing with nothing in front of it.
 *
 * Tries the wanted side first, then turns and climbs away from it as little as it can.
 */
export function clearView(box: Box, wanted: Point, far: number, others: Box[], ground: (x: number, z: number) => number): View {
  const target = box.min.map((low, i) => (low + box.max[i]) / 2) as Point;
  const [cx, , cz] = target, top = box.max[1] - (box.max[1] - box.min[1]) * 0.1;
  const seen: Point[] = [target, [cx, top, cz], [box.min[0], top, box.min[2]], [box.max[0], top, box.min[2]],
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
      if (close.some((other) => crosses(camera, point, other))) cost += 1.5;
      for (let i = 0; i < 8; i++) {
        const [x, y, z] = camera.map((value, axis) => value + ((point[axis] - value) * i) / 8);
        if (y < ground(x, z) + 0.1) { cost += 1.5; break; }
      }
    }
    if (cost < least) { least = cost; best = [camera, target]; }
  }
  return best;
}
