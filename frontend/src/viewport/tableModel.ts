import * as THREE from "three";
import type { Preview } from "../types";

type Land = Pick<Preview["terrain"], "resolution" | "size_m" | "heights">;

/** Where to stand so that the whole land fits, looking down on it at an angle from where the camera is now. */
export function overlook({ resolution: n, size_m: size, heights }: Land, from: { x: number; z: number }, fov: number, aspect: number): [[number, number, number], [number, number, number]] {
  let low = Infinity, high = -Infinity;
  for (const height of heights) { low = Math.min(low, height); high = Math.max(high, height); }
  const middle: [number, number, number] = [0, low + (high - low) * 0.3, 0], turn = Math.hypot(from.x, from.z) > size * 0.02 ? Math.atan2(from.x, from.z) : 0.6;
  const up = THREE.MathUtils.degToRad(38), camera = new THREE.PerspectiveCamera(fov, aspect, 1, size * 100), last = n - 1, at = new THREE.Vector3();
  // What reaches furthest out: points along the land's edges, and the highest and lowest ground in its middle.
  const rim = Array.from({ length: 4 * 9 }, (_, i) => {
    const along = Math.round(i % 9 / 8 * last), [ix, iz] = [[along, 0], [last, along], [along, last], [0, along]][Math.floor(i / 9)];
    return [ix / last * size - size / 2, heights[iz * n + ix], iz / last * size - size / 2] as const;
  });
  const fits = (away: number) => {
    camera.position.set(Math.sin(turn) * Math.cos(up) * away, middle[1] + Math.sin(up) * away, Math.cos(turn) * Math.cos(up) * away);
    camera.lookAt(...middle);
    camera.updateMatrixWorld();
    return [...rim, [0, high, 0] as const].every((point) => {
      at.set(...point).project(camera);
      return at.z < 1 && Math.abs(at.x) < 0.92 && Math.abs(at.y) < 0.86;
    });
  };
  let away = size * 0.7;
  while (!fits(away) && away < size * 12) away *= 1.05;
  return [camera.position.toArray(), middle];
}
