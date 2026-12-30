import * as THREE from "three";
import type { Preview } from "../types";

type Land = Pick<Preview["terrain"], "resolution" | "size_m" | "heights">;

/** Where to stand so that the whole land fits, looking down on it at an angle from where the camera is now. */
export function overlook({ size_m: size, heights }: Land, from: { x: number; z: number }, fov: number, aspect: number): [[number, number, number], [number, number, number]] {
  let low = Infinity, high = -Infinity;
  for (const height of heights) { low = Math.min(low, height); high = Math.max(high, height); }
  const middle: [number, number, number] = [0, low + (high - low) * 0.3, 0], turn = Math.hypot(from.x, from.z) > size * 0.02 ? Math.atan2(from.x, from.z) : 0.6;
  // Seen towards a corner, the land is as wide as its diagonal. It is lower than that, because it lies flat.
  const up = THREE.MathUtils.degToRad(38), narrow = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.min(1, aspect * 0.8));
  const away = (size * 0.66 + (high - low) * 0.35) / Math.sin(narrow) * 0.9;
  return [[Math.sin(turn) * Math.cos(up) * away, middle[1] + Math.sin(up) * away, Math.cos(turn) * Math.cos(up) * away], middle];
}
