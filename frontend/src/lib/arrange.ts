import type { SceneObject } from "../types";
import { poseEdits, poseOf, type Pose } from "../viewport/poses";
import type { EditCommand } from "./edits";

type Ground = (x: number, z: number) => number;
export type Axis = "x" | "z";
export type Where = "low" | "middle" | "high";
const AT = { x: 0, z: 2 } as const;

/** How far an object reaches from its middle along an axis, the way it is turned. */
function reach({ size, rotation_y }: Pose, axis: Axis): number {
  const cos = Math.abs(Math.cos(rotation_y)), sin = Math.abs(Math.sin(rotation_y)), [width, , depth] = size;
  return (axis === "x" ? cos * width + sin * depth : sin * width + cos * depth) / 2;
}

/** Puts poses somewhere else along an axis, as high above the ground as they were, and inside the world. */
function placed(objects: SceneObject[], axis: Axis, to: (pose: Pose, index: number) => number, ground: Ground, half: number): EditCommand[] {
  const from = objects.map(poseOf);
  return poseEdits(from, from.map((pose, index) => {
    const position = [...pose.position] as Pose["position"], [x, y, z] = position, room = half - reach(pose, axis);
    position[AT[axis]] = Math.min(room, Math.max(-room, to(pose, index)));
    position[1] = ground(position[0], position[2]) + y - ground(x, z);
    return { ...pose, position };
  }));
}

/** Lines objects up at their low side, their middle or their high side along an axis. */
export function lineUp(objects: SceneObject[], axis: Axis, where: Where, ground: Ground, half: number): EditCommand[] {
  const side = where === "low" ? -1 : where === "high" ? 1 : 0, at = AT[axis];
  const edges = objects.map(poseOf).map((pose) => pose.position[at] + side * reach(pose, axis));
  const line = side < 0 ? Math.min(...edges) : side > 0 ? Math.max(...edges) : (Math.min(...edges) + Math.max(...edges)) / 2;
  return placed(objects, axis, (pose) => line - side * reach(pose, axis), ground, half);
}

/** Leaves the same room between objects along an axis. The first and the last stay where they are. */
export function spaceOut(objects: SceneObject[], axis: Axis, ground: Ground, half: number): EditCommand[] {
  const at = AT[axis], order = [...objects].sort((a, b) => a.position[at] - b.position[at]), poses = order.map(poseOf);
  if (order.length < 3) return [];
  const first = poses[0], last = poses.at(-1)!;
  const inner = poses.slice(1, -1).reduce((sum, pose) => sum + 2 * reach(pose, axis), 0);
  const gap = (last.position[at] - reach(last, axis) - first.position[at] - reach(first, axis) - inner) / (order.length - 1);
  let edge = first.position[at] + reach(first, axis);
  const to = poses.map((pose, index) => {
    if (!index || index === poses.length - 1) return pose.position[at];
    const middle = edge + gap + reach(pose, axis);
    edge = middle + reach(pose, axis);
    return middle;
  });
  return placed(order, axis, (_, index) => to[index], ground, half);
}

/** Turns every object to the same angle. */
export const turnAll = (objects: SceneObject[], angle: number): EditCommand[] =>
  poseEdits(objects.map(poseOf), objects.map((object) => ({ ...poseOf(object), rotation_y: angle })));
