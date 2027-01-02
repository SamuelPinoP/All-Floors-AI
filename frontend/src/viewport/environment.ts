import type { Preview } from "../types";

/** The parts of the scene that are drawn apart from each other. "world" is everything they stand on. */
export type ScenePart = "world" | "ground" | "grass" | "water" | "sky" | "objects";

const world = ({ terrain: t, water, roads, rivers, lighting }: Preview) => [
  t.size_m, t.resolution, t.water_level_m, t.relief_m, t.seed, t.min_height_m, t.max_height_m, t.heights, t.masks, water, roads, rivers, lighting,
];

const PARTS: Record<ScenePart, (preview: Preview) => unknown[]> = {
  world,
  ground: (preview) => [preview.terrain_material ?? null],
  grass: (preview) => [preview.grass ?? null],
  water: (preview) => [preview.water_features ?? [], preview.hidden_water_ids ?? []],
  sky: (preview) => [preview.atmosphere ?? null, preview.wind ?? null],
  objects: (preview) => [preview.objects],
};

/** What has to be drawn again to get from one preview to another. Timings and statistics don't count. */
export function changedParts(a: Preview, b: Preview): Set<ScenePart> {
  const differs = (part: ScenePart) => {
    const [before, after] = [PARTS[part](a), PARTS[part](b)];
    // Trying a change out keeps everything else as it was, so most parts are the very same value.
    return before.some((value, i) => value !== after[i] && JSON.stringify(value) !== JSON.stringify(after[i]));
  };
  return new Set((Object.keys(PARTS) as ScenePart[]).filter(differs));
}
