import type { Preview } from "../types";
import { shapeOf } from "./ground/shape";
import { drawnLevel } from "./ground/waterbeds";
import { riverLevelAt, standingAt } from "./waters/standing";

export { hasSeaSurface, inBody } from "./waters/standing";

/** The deepest water that somebody wades through, in metres. Nobody swims yet. */
export const WADE = 1.25;

/** The water surface a walker at this spot would be under, or null where there is only ground. */
export function waterLevelAt(preview: Preview, x: number, z: number): number | null {
  const standing = standingAt(preview, x, z), shape = preview.water_features?.length ? shapeOf(preview.terrain) : undefined, drawn = shape?.drawn ? drawnLevel(shape, x, z) : null;
  return standing === null ? drawn : drawn === null ? standing : Math.max(standing, drawn);
}

/** Whether this spot is in a river that the world was made with. They are shallow enough to wade, so they don't stop a walker. */
export const inRiver = (preview: Preview, x: number, z: number): boolean => riverLevelAt(preview, x, z) !== null;

/** How deep somebody whose feet are at a height stands in water, in metres: 0 on dry land. */
export function wadingAt(preview: Preview, x: number, z: number, feet: number): number {
  return Math.max(0, (waterLevelAt(preview, x, z) ?? -Infinity) - feet, (riverLevelAt(preview, x, z) ?? -Infinity) - feet);
}
