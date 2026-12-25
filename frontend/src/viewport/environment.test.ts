import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { changedParts } from "./environment";
import { defaultMaterial } from "../lib/surfaces";
import { atmosphereFromLighting } from "./atmosphere";

function preview(): Preview {
  return {
    terrain: { size_m: 800, resolution: 2, water_level_m: 0, relief_m: 10, seed: 1,
      heights: [0, 1, 2, 3], masks: { grass: "AA==" } },
    water: { visible: true, level_m: 0, kind: "sea", coverage: 0.2 },
    roads: [], rivers: [], lighting: { time_of_day: "day", direction: [0.4, 0.8, 0.3] }, objects: [],
  } as unknown as Preview;
}
const changed = (change: (next: Preview) => void) => {
  const next = preview();
  change(next);
  return [...changedParts(preview(), next)];
};

describe("what has to be drawn again", () => {
  it("is nothing when only timings change", () => {
    expect(changed((next) => { next.total_ms = 42; })).toEqual([]);
  });

  it("is the whole world for the terrain, roads or lighting", () => {
    expect(changed((next) => { next.terrain.heights[0] = 5; })).toEqual(["world"]);
    expect(changed((next) => { next.lighting.time_of_day = "night"; })).toEqual(["world"]);
  });

  it("is one part for the ground, water, sky or objects", () => {
    expect(changed((next) => { next.terrain_material = { ...defaultMaterial(), roughness: 0.1 }; })).toEqual(["ground"]);
    expect(changed((next) => { next.hidden_water_ids = ["river-1"]; })).toEqual(["water"]);
    expect(changed((next) => { next.objects = [{ id: "new" } as Preview["objects"][number]]; })).toEqual(["objects"]);
    expect(changed((next) => {
      next.atmosphere = { settings: atmosphereFromLighting(next.lighting), keyframes: [], duration: 60, cursor: 0, playing: false };
    })).toEqual(["sky"]);
  });

  it("treats a missing setting and an empty one as the same", () => {
    expect(changed((next) => { next.terrain_material = null; next.water_features = []; })).toEqual([]);
  });
});
