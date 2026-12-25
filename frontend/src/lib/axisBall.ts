/** Which way the camera faces: what is right, up and towards the viewer on screen, in the world's axes. */
export interface Facing { right: number[]; up: number[]; back: number[] }

export type AxisEnd = "right" | "left" | "above" | "below" | "front" | "back";
const ENDS: Array<[AxisEnd, axis: number, sign: 1 | -1]> = [
  ["right", 0, 1], ["left", 0, -1], ["above", 1, 1], ["below", 1, -1], ["front", 2, 1], ["back", 2, -1],
];

/** Where each end of the axes is on the ball, from -1 to 1 across and down, and how near it is to the viewer. */
export const axisSpots = ({ right, up, back }: Facing) => ENDS.map(([end, axis, sign]) => ({
  end, x: sign * right[axis], y: -sign * up[axis], near: sign * back[axis],
}));
