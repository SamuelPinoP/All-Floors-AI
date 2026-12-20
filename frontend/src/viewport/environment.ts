import type { Preview } from "../types";

// Timing and object statistics can change while the rendered environment stays the same.
export function sameEnvironment(a: Preview, b: Preview): boolean {
  const terrain = (preview: Preview) => {
    const t = preview.terrain;
    return [t.size_m, t.resolution, t.water_level_m, t.relief_m, t.seed,
      t.min_height_m, t.max_height_m, t.heights, t.masks];
  };
  const environment = (preview: Preview) => JSON.stringify([
    terrain(preview), preview.terrain_material, preview.water, preview.roads, preview.rivers,
    preview.water_features, preview.hidden_water_ids, preview.lighting, preview.atmosphere,
  ]);
  return environment(a) === environment(b);
}
