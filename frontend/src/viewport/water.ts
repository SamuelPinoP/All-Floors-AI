import type { Preview, WaterBody } from "../types";

export function hasSeaSurface(water: { visible: boolean; kind: string }): boolean {
  return water.visible && (water.kind === "sea" || water.kind === "sea_and_lake");
}

/** Whether a lake reaches a place, by its shape alone. Its level says whether the ground there is under water. */
export function inBody({ center, radius_m, area, apart }: WaterBody, x: number, z: number, more = 1): boolean {
  return Math.hypot(x - center[0], z - center[1]) <= radius_m * more
    && (!area || (x >= area[0] && z >= area[1] && x <= area[2] && z <= area[3]))
    && !apart?.some(([west, north, east, south]) => x > west && x < east && z > north && z < south);
}

/** The water surface a walker at this spot would be under, or null where there is only ground. */
export function waterLevelAt(preview: Preview, x: number, z: number): number | null {
  if (!preview.water.visible) return null;
  let level = hasSeaSurface(preview.water) ? preview.terrain.water_level_m : null;
  for (const body of preview.water.bodies ?? []) {
    if (inBody(body, x, z)) {
      level = Math.max(level ?? -Infinity, body.level_m);
    }
  }
  return level;
}

/** Whether this spot is in a river. Rivers are shallow enough to wade, so they don't stop a walker. */
export function inRiver(preview: Preview, x: number, z: number): boolean {
  return (preview.rivers ?? []).some((river) => !preview.hidden_water_ids?.includes(river.id) &&
    river.points.some((b, i) => {
      if (i === 0) return false;
      const a = river.points[i - 1], dx = b[0] - a[0], dz = b[2] - a[2];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / Math.max(1e-9, dx * dx + dz * dz)));
      return Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz) < (river.widths_m?.[i] ?? river.width_m) / 2;
    }));
}
