import type { SceneObject } from "../types";
import type { Motion } from "./parts";

export interface Pose {
  position: [number, number, number];
  turn: number;
}

/** How far somebody's middle is from an object that stands like this. Less than nothing is inside, and nobody is near something over or under them. */
export function roomFor({ position: [x, y, z], turn }: Pose, [w, h, d]: readonly number[], body: { x: number; y: number; z: number }): number {
  if (body.y > y + h - 0.05 || body.y + TALL < y) return Infinity;
  const dx = body.x - x, dz = body.z - z, cos = Math.cos(turn), sin = Math.sin(turn);
  const across = Math.abs(cos * dx - sin * dz) - w / 2, along = Math.abs(sin * dx + cos * dz) - d / 2;
  return across > 0 && along > 0 ? Math.hypot(across, along) : Math.max(across, along);
}
const TALL = 1.8;

/** Starts and stops softly. */
export const eased = (t: number) => t * t * (3 - 2 * t);

/**
 * Where an object is on its way: 0 is where it was placed, 1 is its other end. A spin goes on past 1.
 */
export function poseAt(object: SceneObject, motion: Motion, progress: number): Pose {
  const [x, y, z] = object.position, turn = object.rotation_y;
  if (motion.way === "spin") return { position: [x, y, z], turn: turn + progress * Math.PI * 2 };
  const share = eased(Math.min(1, Math.max(0, progress)));
  const cos = Math.cos(turn), sin = Math.sin(turn);
  if (motion.way === "slide") {
    const [right, up, front] = motion.by ?? [0, 0, 0];
    return { position: [x + (cos * right + sin * front) * share, y + up * share, z + (-sin * right + cos * front) * share], turn };
  }
  // A swing goes round an upright edge, so its middle moves along an arc.
  const swung = turn + ((motion.angle ?? 100) * Math.PI / 180) * share, half = object.size[0] / 2 * (motion.hinge === "right" ? 1 : -1);
  const edge = [x + cos * half, z - sin * half];
  return { position: [edge[0] - Math.cos(swung) * half, y, edge[1] + Math.sin(swung) * half], turn: swung };
}
