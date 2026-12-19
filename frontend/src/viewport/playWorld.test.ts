import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { canWalk, findSpawn, groundHeight, hitsObject, moveWalker } from "./playWorld";

const terrain: Preview["terrain"] = {
  size_m: 20, resolution: 2, heights: [0, 2, 4, 10], water_level_m: 0, relief_m: 10, preset: "flat", seed: 1,
};
const building: SceneObject = {
  id: "house", label: "House", kind: "building", category: "Buildings",
  position: [0, 0, 0], size: [4, 5, 2], rotation_y: 0, color: "#ffffff", accent: "#000000", emissive: 0,
};
const world = (objects: SceneObject[] = [], water = false) => ({
  terrain, objects, water: { visible: water },
}) as Preview;

describe("play terrain and movement", () => {
  it("interpolates both rendered terrain triangles and clamps edges", () => {
    expect(groundHeight(terrain, -5, -5)).toBe(1.5);
    expect(groundHeight(terrain, 5, 5)).toBe(6.5);
    expect(groundHeight(terrain, 50, 50)).toBe(10);
  });
  it("collides with rotated footprints and tree trunks", () => {
    expect(hitsObject({ x: 1.8, z: 0 }, building)).toBe(true);
    expect(hitsObject({ x: 1.8, z: 0 }, { ...building, rotation_y: Math.PI / 2 })).toBe(false);
    expect(hitsObject({ x: 0, z: 0 }, { ...building, kind: "tree" })).toBe(true);
  });
  it("slides along obstacles and stays inside the terrain", () => {
    expect(moveWalker({ x: 2.5, z: 0 }, -1, 2, world([building]))).toEqual({ x: 2.5, z: 2 });
    expect(canWalk({ x: 10, z: 0 }, world())).toBe(false);
    expect(canWalk({ x: -9, z: -9 }, {
      ...world([], true), terrain: { ...terrain, water_level_m: 2 },
    })).toBe(false);
  });
  it("finds a dry, unoccupied spawn near a building", () => {
    const preview = world([building], true);
    const spawn = findSpawn(preview);
    expect(spawn).not.toBeNull();
    expect(canWalk(spawn!, preview)).toBe(true);
  });
});
