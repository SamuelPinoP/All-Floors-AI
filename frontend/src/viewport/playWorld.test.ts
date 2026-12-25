import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { canWalk, findSpawn, groundHeight, hitsObject } from "./playWorld";

const terrain: Preview["terrain"] = {
  size_m: 20, resolution: 2, heights: [0, 2, 4, 10], water_level_m: 0, relief_m: 10, preset: "flat", seed: 1,
};
const building: SceneObject = {
  id: "house", label: "House", kind: "building", category: "Buildings",
  position: [0, 0, 0], size: [4, 5, 2], rotation_y: 0, color: "#ffffff", accent: "#000000", emissive: 0,
};
const world = (objects: SceneObject[] = [], water = false) => ({
  terrain, objects, water: { visible: water, kind: "sea", level_m: 0 },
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
  it("lets the player through where somebody who walks about was put, and not through who stays", () => {
    const person = (doing: string) => ({ ...building, id: "ana", kind: "person", size: [0.5, 1.7, 0.4], person: { doing } }) as unknown as SceneObject;
    expect(hitsObject({ x: 0, z: 0 }, person("stand"))).toBe(true);
    expect(hitsObject({ x: 0, z: 0 }, person("stroll"))).toBe(false);
  });
  it("stays inside the terrain and out of the sea", () => {
    expect(canWalk({ x: 10, z: 0 }, world())).toBe(false);
    expect(canWalk({ x: -9, z: -9 }, {
      ...world([], true), terrain: { ...terrain, water_level_m: 2 },
    })).toBe(false);
  });
  it("keeps the walker out of a lake above the sea, and lets them past low ground beside it", () => {
    const lake = { kind: "lake", level_m: 3, center: [-8, -8] as [number, number], radius_m: 3 };
    const island = { ...world([], true), water: { visible: true, kind: "sea_and_lake", level_m: -5, coverage: 0, bodies: [lake] } };
    expect(canWalk({ x: -8, z: -8 }, { ...island, terrain: { ...terrain, water_level_m: -5 } })).toBe(false);
    const valley = { ...island, water: { ...island.water, kind: "lake" }, terrain: { ...terrain, water_level_m: 3 } };
    expect(canWalk({ x: -8, z: -8 }, valley)).toBe(false);
    expect(canWalk({ x: 5, z: -8 }, valley)).toBe(true);
  });
  it("wades a river but never starts in one", () => {
    const river = { id: "river_1", label: "River", width_m: 6, widths_m: [4, 6], points: [[0, 3, -10], [0, 2, 10]] };
    const preview = { ...world(), rivers: [river] } as unknown as Preview;
    expect(canWalk({ x: 0, z: 0 }, preview)).toBe(true);
    const spawn = findSpawn(preview);
    expect(spawn).not.toBeNull();
    expect(Math.abs(spawn!.x)).toBeGreaterThanOrEqual(3);
  });
  it("finds the shore when the middle of the world is a wide lake", () => {
    // 800 m of land with a 200 m lake in the middle, like the tropical island prompt.
    const lake = { kind: "lake", level_m: 5, center: [0, 0] as [number, number], radius_m: 200 };
    const flat = { ...terrain, size_m: 800, heights: [0, 0, 0, 0], water_level_m: 5 };
    const preview = { ...world(), terrain: flat,
      water: { visible: true, kind: "lake", level_m: 5, coverage: 0, bodies: [lake] } } as Preview;
    const spawn = findSpawn(preview);
    expect(spawn).not.toBeNull();
    expect(Math.hypot(spawn!.x, spawn!.z)).toBeGreaterThan(200);
    expect(Math.hypot(spawn!.x, spawn!.z)).toBeLessThan(260);
  });
  it("finds a dry, unoccupied spawn near a building", () => {
    const preview = world([building], true);
    const spawn = findSpawn(preview);
    expect(spawn).not.toBeNull();
    expect(canWalk(spawn!, preview)).toBe(true);
  });
});
