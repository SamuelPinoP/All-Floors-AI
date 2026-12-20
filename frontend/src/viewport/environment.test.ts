import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { sameEnvironment } from "./environment";
import { defaultMaterial } from "../components/MaterialEditor";
import { atmosphereFromLighting } from "./atmosphere";

function preview(): Preview {
  return {
    terrain: { size_m: 800, resolution: 2, water_level_m: 0, relief_m: 10, seed: 1,
      heights: [0, 1, 2, 3], masks: { grass: "AA==" } },
    water: { visible: true, level_m: 0, kind: "sea", coverage: 0.2 },
    roads: [], rivers: [], lighting: { time_of_day: "day", direction: [0.4, 0.8, 0.3] }, objects: [],
  } as unknown as Preview;
}

describe("scene environment comparison", () => {
  it("keeps the environment when only objects or timings change", () => {
    const a = preview();
    const b = preview();
    b.objects = [{ id: "new" } as Preview["objects"][number]];
    b.total_ms = 42;
    expect(sameEnvironment(a, b)).toBe(true);
  });

  it("rebuilds when terrain or lighting changes", () => {
    const a = preview();
    const b = preview();
    b.terrain.heights[0] = 5;
    expect(sameEnvironment(a, b)).toBe(false);
    b.terrain.heights[0] = 0;
    b.lighting.time_of_day = "night";
    expect(sameEnvironment(a, b)).toBe(false);
  });

  it("rebuilds when the terrain material changes", () => {
    const a = preview(), b = preview();
    b.terrain_material = { ...defaultMaterial(), roughness: 0.1 };
    expect(sameEnvironment(a, b)).toBe(false);
  });

  it("rebuilds when atmosphere settings change", () => {
    const a = preview(), b = preview();
    b.atmosphere = { settings: atmosphereFromLighting(b.lighting), keyframes: [], duration: 60, cursor: 0, playing: false };
    expect(sameEnvironment(a, b)).toBe(false);
  });
});
