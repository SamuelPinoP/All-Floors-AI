import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { canWalk, groundHeight, floorAt } from "../playWorld";
import { Ground } from "../people/ground";
import { hitsRock, rocksOf, rockTop } from "./rockPlaces";

const N = 65, SIZE = 400;
/** A plain that climbs to a steep mountain side in the east. */
const heights = Array.from({ length: N * N }, (_, i) => {
  const x = (i % N) / (N - 1) * SIZE - SIZE / 2;
  return x < 40 ? 10 + Math.sin(i * 0.37) * 0.2 : 10 + (x - 40) * 0.8;
});
const world = (change: Partial<Preview> = {}, preset = "mountains") => ({
  theme: "natural", objects: [], roads: [], rivers: [], paths: [],
  terrain: { size_m: SIZE, resolution: N, heights, water_level_m: 0, relief_m: 130, preset, seed: 7 },
  water: { visible: false, kind: "none", level_m: 0 }, ...change,
}) as unknown as Preview;

describe("where rocks lie", () => {
  it("puts the same rocks in the same world every time, and other ones in another", () => {
    const one = rocksOf(world()), again = rocksOf(world()), other = world();
    expect(one.length).toBeGreaterThan(50);
    expect(again).toEqual(one);
    other.terrain = { ...other.terrain, seed: 8 };
    expect(rocksOf(other)).not.toEqual(one);
  });
  it("builds cliffs only where the ground is steep", () => {
    const cliffs = rocksOf(world()).filter(({ model }) => model === "granite_cliff_a" || model === "granite_spire_a");
    expect(cliffs.length).toBeGreaterThan(3);
    for (const { x } of cliffs) expect(x).toBeGreaterThan(20);
  });
  it("uses layered desert rock in a canyon and leaves cities clear", () => {
    expect(rocksOf(world({}, "canyon")).every(({ model }) => model.startsWith("sandstone"))).toBe(true);
    expect(rocksOf(world({ theme: "cyberpunk" }))).toEqual([]);
  });
  it("keeps people who walk about out of every rock", () => {
    const place = world(), ground = new Ground(place), blocked = rocksOf(place).filter((rock) => hitsRock(rock, place));
    expect(blocked.length).toBeGreaterThan(10);
    for (const { x, z } of blocked) expect(ground.open(x, z)).toBe(false);
  });
  it("sets every rock into the ground", () => {
    for (const rock of rocksOf(world())) expect(rock.y).toBeLessThan(groundHeight(world().terrain, rock.x, rock.z));
  });
  it("makes room for a road and for what people build, and moves no other rock", () => {
    const before = rocksOf(world()), near = before.find(({ x, size }) => Math.abs(x) < 150 && size > 0.6)!;
    const house = { id: "h", kind: "building", position: [near.x, 10, near.z], size: [10, 6, 10], rotation_y: 0 } as unknown as SceneObject;
    const road = { id: "r", width_m: 8, points: [[-200, 10, -100], [200, 10, -100]] };
    const after = rocksOf(world({ objects: [house], roads: [road] as unknown as Preview["roads"] }));
    expect(after.some(({ x, z }) => Math.hypot(x - near.x, z - near.z) < 7)).toBe(false);
    expect(after.some(({ z }) => Math.abs(z + 100) < 4)).toBe(false);
    expect(before).toEqual(expect.arrayContaining(after));
  });
  it("stops a walker at a big rock and lets them step over a small one", () => {
    const preview = world(), rocks = rocksOf(preview), big = rocks.find(({ model, size, x }) => model === "granite_boulder_a" && size > 1 && x < 0)!;
    expect(hitsRock(big, preview)).toBe(true);
    // Feet that jumped higher than it are over it, and come down on it.
    const top = rockTop(big, preview);
    expect(hitsRock(big, preview, undefined, top + 0.1)).toBe(false);
    expect(hitsRock(big, preview, undefined, top - 0.1)).toBe(true);
    expect(floorAt(preview, big.x, big.z, top + 0.2).height).toBeCloseTo(top);
    expect(floorAt(preview, big.x, big.z, top - 1).height).toBeLessThan(top);
    expect(canWalk(big, preview)).toBe(false);
    const small = rocks.filter(({ size, x }) => size < 0.3 && x < 0);
    expect(small.some((rock) => canWalk(rock, preview))).toBe(true);
  });
});
