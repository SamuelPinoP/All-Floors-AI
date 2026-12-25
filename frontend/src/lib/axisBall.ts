/** Which way the camera faces: what is right, up and towards the viewer on screen, in the world's axes. */
export interface Facing { right: number[]; up: number[]; back: number[] }

export type AxisEnd = "right" | "left" | "above" | "below" | "front" | "back";
const ENDS: Array<[AxisEnd, axis: number, sign: 1 | -1]> = [
  ["right", 0, 1], ["left", 0, -1], ["above", 1, 1], ["below", 1, -1], ["front", 2, 1], ["back", 2, -1],
];

/** How close two ends are on the ball when the nearer one lies over the middle of the other. */
const OVER = 0.42;

/** Where each end of the axes is on the ball, from -1 to 1 across and down, how near it is to the viewer, and whether a nearer one covers it. */
export function axisSpots({ right, up, back }: Facing) {
  const spots = ENDS.map(([end, axis, sign]) => ({ end, x: sign * right[axis], y: -sign * up[axis], near: sign * back[axis] }));
  return spots.map((spot) => ({ ...spot, covered: spots.some((other) => other.near > spot.near && Math.hypot(other.x - spot.x, other.y - spot.y) < OVER) }));
}
