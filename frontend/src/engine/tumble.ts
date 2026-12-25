import type { SceneObject } from "../types";

/** Where a thing that fell is: its middle, and which way it is turned, as a quaternion. */
export interface Pose {
  middle: [number, number, number];
  turned: [number, number, number, number];
}

/** How an object stands when nothing has touched it. */
export const poseOf = ({ position: [x, y, z], size, rotation_y }: Pick<SceneObject, "position" | "size" | "rotation_y">): Pose =>
  ({ middle: [x, y + size[1] / 2, z], turned: [0, Math.sin(rotation_y / 2), 0, Math.cos(rotation_y / 2)] });

/** Which way one of its own sides points: 0 for its right, 1 for its top, 2 for its front. */
export function sideOf([x, y, z, w]: Pose["turned"], side: 0 | 1 | 2): [number, number, number] {
  return side === 0 ? [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)]
    : side === 1 ? [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)]
      : [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
}

/** The upright box nearest to a thing that lies on its side: what the player walks around and stands on. */
export function uprightBox({ middle: [x, y, z], turned }: Pose, size: readonly number[]): Pick<SceneObject, "position" | "size" | "rotation_y"> {
  const sides = [sideOf(turned, 0), sideOf(turned, 1), sideOf(turned, 2)];
  const up = [0, 1, 2].reduce((most, i) => (Math.abs(sides[i][1]) > Math.abs(sides[most][1]) + 1e-6 ? i : most), 1);
  const across = up === 0 ? 1 : 0, deep = 3 - up - across, high = size[up];
  return { position: [x, y - high / 2, z], size: [size[across], high, size[deep]], rotation_y: Math.atan2(-sides[across][2], sides[across][0]) };
}

/** Halfway between two poses, by the shorter way round. */
export function between(a: Pose, b: Pose, share: number): Pose {
  const same = a.turned.reduce((sum, value, i) => sum + value * b.turned[i], 0) < 0 ? -1 : 1;
  const turned = a.turned.map((value, i) => value + (b.turned[i] * same - value) * share), long = Math.hypot(...turned) || 1;
  return { middle: a.middle.map((value, i) => value + (b.middle[i] - value) * share) as Pose["middle"], turned: turned.map((value) => value / long) as Pose["turned"] };
}

/** Whether something is no longer where it was put, by more than the last bit of settling. */
export const moved = (from: Pose, to: Pose) =>
  Math.hypot(...from.middle.map((value, i) => value - to.middle[i])) > 0.03 || Math.abs(from.turned.reduce((sum, value, i) => sum + value * to.turned[i], 0)) < 0.9998;
