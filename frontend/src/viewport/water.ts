import type { Preview } from "../types";
import { shapeOf } from "./ground/shape";
import { drawnLevel, flowing } from "./ground/waterbeds";
import { riverLevelAt, standingAt } from "./waters/standing";

export { hasSeaSurface, inBody } from "./waters/standing";

/** How far the sea, the lakes and the rivers that a world came with are drawn over the level the backend gives. */
export const LIFT = 0.2;

/** The deepest water that somebody wades through, in metres. From there on they swim. */
export const WADE = 1.25;

/** The water surface a walker at this spot would be under, or null where there is only ground. */
export function waterLevelAt(preview: Preview, x: number, z: number): number | null {
  const standing = standingAt(preview, x, z), shape = preview.water_features?.length ? shapeOf(preview.terrain) : undefined, drawn = shape?.drawn ? drawnLevel(shape, x, z) : null;
  return standing === null ? drawn : drawn === null ? standing : Math.max(standing, drawn);
}

/** Where the surface of whatever water is at a spot is seen: a sea, a lake, or a river that came with the world or was drawn. Null on dry land. */
export function waterOver(preview: Preview, x: number, z: number): number | null {
  const shape = preview.water_features?.length ? shapeOf(preview.terrain) : undefined;
  const surface = Math.max((standingAt(preview, x, z) ?? -Infinity) + LIFT, (riverLevelAt(preview, x, z) ?? -Infinity) + LIFT, (shape?.drawn ? drawnLevel(shape, x, z) : null) ?? -Infinity);
  return surface === -Infinity ? null : surface;
}

/** How a river pulls at a spot, in metres per second along x and z: hardest in its middle and where it is steep. */
export function currentAt(preview: Preview, x: number, z: number): { x: number; z: number } {
  const pull = { x: 0, z: 0 }, drawn = preview.water_features?.length ? shapeOf(preview.terrain)?.drawn : undefined;
  let most = 0;
  for (const { id, points, width_m: width, widths_m: widths } of flowing(preview)) {
    const speed = Math.min(1.6, drawn?.waters.find(({ streams }) => streams.some((stream) => stream.id === id))?.feature.speed ?? 1);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = points[i - 1][1] >= points[i][1] - 0.001 ? [points[i - 1], points[i]] : [points[i], points[i - 1]];
      const dx = b[0] - a[0], dz = b[2] - a[2], long = Math.hypot(dx, dz);
      if (long < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (long * long)));
      const aside = Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz) / ((widths?.[i] ?? width) / 2);
      if (aside >= 1) continue;
      const pace = Math.min(2.4, (0.45 + (a[1] - b[1]) / long * 7) * speed) * (1 - aside * aside * 0.8);
      if (pace <= most) continue;
      most = pace;
      pull.x = dx / long * pace;
      pull.z = dz / long * pace;
    }
  }
  return pull;
}

/** Whether this spot is in a river that the world was made with. They are shallow where they begin, so somebody may start a walk through them. */
export const inRiver = (preview: Preview, x: number, z: number): boolean => riverLevelAt(preview, x, z) !== null;
