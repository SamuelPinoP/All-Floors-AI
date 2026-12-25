import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { canReach } from "./walkable";

/** 60 m of land, 31 points a side, with the height of each point from a rule. */
function land(height: (x: number, z: number) => number, objects: SceneObject[] = [], level = -5): Preview {
  const n = 31, size = 60, heights = Array.from({ length: n * n }, (_, i) => height((i % n) * 2 - 30, Math.floor(i / n) * 2 - 30));
  return {
    terrain: { size_m: size, resolution: n, heights, water_level_m: level },
    water: { visible: true, kind: "sea", level_m: level }, rivers: [], objects,
  } as unknown as Preview;
}
const thing = (id: string, x: number, z: number, size: [number, number, number] = [2, 2, 2]) =>
  ({ id, kind: "building", position: [x, 0, z], size, rotation_y: 0 }) as unknown as SceneObject;
const chest = thing("chest", 20, 0);

describe("whether a player can get somewhere", () => {
  it("finds the way over open land", () => {
    expect(canReach(land(() => 0, [chest]), { x: -20, z: 0 }, chest, 3)).toBe(true);
  });
  it("finds the way round a wall", () => {
    const wall = thing("wall", 0, -8, [1, 4, 40]);
    expect(canReach(land(() => 0, [chest, wall]), { x: -20, z: 0 }, chest, 3)).toBe(true);
  });
  it("says no when water lies between", () => {
    expect(canReach(land((x) => (Math.abs(x) < 6 ? -10 : 0), [chest]), { x: -20, z: 0 }, chest, 3)).toBe(false);
  });
  it("says no when a cliff is in the way, but lets the player fall off it", () => {
    const cliff = land((x) => (x > 0 ? 20 : 0), [chest]);
    expect(canReach(cliff, { x: -20, z: 0 }, chest, 3)).toBe(false);
    const low = thing("low", -20, 0);
    expect(canReach(land((x) => (x > 0 ? 20 : 0), [low]), { x: 20, z: 0 }, low, 3)).toBe(true);
  });
  it("says no when walls stand all around", () => {
    const walls = [thing("n", 20, -8, [18, 3, 1]), thing("s", 20, 8, [18, 3, 1]), thing("w", 11, 0, [1, 3, 17]), thing("e", 29, 0, [1, 3, 17])];
    expect(canReach(land(() => 0, [chest, ...walls]), { x: -20, z: 0 }, chest, 3)).toBe(false);
  });
});
