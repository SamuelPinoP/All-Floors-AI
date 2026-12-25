import { expect, it } from "vitest";
import type { Preview } from "../types";
import type { GroundTextures } from "./groundTextures";
import type { Quality } from "./quality";
import { createTerrainSurface } from "./terrainSurface";

const water = (kind: string) => {
  const preview = {
    theme: "natural", objects: [], roads: [], paths: [], rivers: [],
    terrain: { size_m: 100, resolution: 2, relief_m: 30, preset: "hills", heights: [0, 0, 20, 20] },
    water: { visible: true, kind, level_m: 12, coverage: 0.4, bodies: [{ kind: "lake", level_m: 12, center: [10, 20], radius_m: 15 }] },
  } as unknown as Preview;
  const masks = { grass: null, sand: null, rock: null, snow: null };
  const surface = createTerrainSurface(preview, masks, {} as GroundTextures, {} as Quality);
  return surface.uniforms;
};

it("wets the ground at a lake, and not every place below the lake's level", () => {
  const { groundWater, groundLakes } = water("lake");
  expect(groundWater.value).toBeLessThan(-1000);
  expect(groundLakes.value[0].toArray()).toEqual([10, 20, 15, 12]);
});

it("wets all ground below the sea", () => {
  expect(water("sea").groundWater.value).toBe(12);
});
