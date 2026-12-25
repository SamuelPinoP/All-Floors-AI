import type { Preview } from "../types";

export function hasSeaSurface(water: { visible: boolean; kind: string }): boolean {
  return water.visible && (water.kind === "sea" || water.kind === "sea_and_lake");
}

/** The water surface a walker at this spot would be under, or null where there is only ground. */
export function waterLevelAt(preview: Preview, x: number, z: number): number | null {
  if (!preview.water.visible) return null;
  let level = hasSeaSurface(preview.water) ? preview.terrain.water_level_m : null;
  for (const body of preview.water.bodies ?? []) {
    if (Math.hypot(x - body.center[0], z - body.center[1]) <= body.radius_m) {
      level = Math.max(level ?? -Infinity, body.level_m);
    }
  }
  return level;
}
