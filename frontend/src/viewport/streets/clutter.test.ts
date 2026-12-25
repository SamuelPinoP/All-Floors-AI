import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { canWalk } from "../playWorld";
import { clutterOf, hitsClutter } from "./clutter";

const thing = (id: string, prop_kind: string, x: number, z: number, size: [number, number, number], rotation_y = 0) =>
  ({ id, label: id, kind: prop_kind === "streetlight" ? "streetlight" : "prop", prop_kind, category: "Props", position: [x, 0, z], size, rotation_y, color: "#444444", accent: "#ffd9a1", emissive: 0 }) as unknown as SceneObject;
const N = 11;
const world = (objects: SceneObject[], roads: Preview["roads"] = []) => ({
  theme: "city", objects, roads, rivers: [], terrain: { size_m: 200, resolution: N, heights: Array(N * N).fill(0), water_level_m: -5, relief_m: 0, preset: "flat", seed: 3 },
  water: { visible: false, kind: "none", level_m: -5 },
}) as unknown as Preview;
const lamps = Array.from({ length: 12 }, (_, i) => thing(`lamp${i}`, "streetlight", -80 + i * 14, 5, [0.45, 8, 0.45]));

describe("small things around streets", () => {
  it("puts hydrants and bins beside street lamps, the same ones every time", () => {
    const found = clutterOf(world(lamps));
    expect(found.filter(({ model }) => model === "hydrant").length).toBe(3);
    expect(found.filter(({ model }) => model === "litter_bin").length).toBe(3);
    expect(clutterOf(world([...lamps]))).toEqual(found);
  });
  it("leaves nothing inside a building or another thing", () => {
    const wall = thing("wall", "crate", -66, 5, [12, 6, 12]);
    for (const { x, z, up } of clutterOf(world([...lamps, wall]))) if (!up) expect(Math.abs(x + 66) < 6 && Math.abs(z - 5) < 6).toBe(false);
  });
  it("piles pallets on top of each other", () => {
    const bins = Array.from({ length: 10 }, (_, i) => thing(`bin${i}`, "dumpster", -80 + i * 16, -30, [2, 1.4, 1.2]));
    const pallets = clutterOf(world(bins)).filter(({ model }) => model === "pallet");
    expect(pallets.length).toBeGreaterThan(4);
    for (const pallet of pallets.filter(({ up }) => up > 0)) expect(pallets.some((other) => other.x === pallet.x && other.z === pallet.z && Math.abs(other.up - pallet.up + 0.142) < 1e-6)).toBe(true);
  });
  it("closes off a road that ends in the open, but not one that meets another", () => {
    const road = (id: string, points: [number, number, number][]) => ({ id, label: "Main street", points, width_m: 8 }) as Preview["roads"][number];
    const across = road("a", [[-150, 0, 0], [150, 0, 0]]), side = road("b", [[0, 0, 0], [0, 0, 40]]), barriers = clutterOf(world([], [across, side])).filter(({ model }) => model === "road_barrier");
    expect(barriers.length).toBe(2);
    for (const { z } of barriers) expect(z).toBeGreaterThan(35);
  });
  it("leaves room around a thing that does something in Play", () => {
    const crates = Array.from({ length: 10 }, (_, i) => thing(`crate${i}`, "crate", -80 + i * 16, 30, [1, 1, 1]));
    expect(clutterOf(world(crates)).length).toBeGreaterThan(3);
    expect(clutterOf(world(crates.map((crate) => ({ ...crate, parts: { item: {} } }))))).toEqual([]);
  });
  it("stays where it was drawn while things move or go in Play", () => {
    const preview = world(lamps), [hydrant] = clutterOf(preview);
    expect(canWalk(hydrant, { ...preview, objects: [], drawn: preview })).toBe(false);
    expect(canWalk(hydrant, { ...preview, objects: [] })).toBe(true);
    expect(canWalk(hydrant, { ...preview, objects: [], drawn: preview }, undefined, 4)).toBe(true);
  });
  it("stands in a player's way", () => {
    const preview = world(lamps), [hydrant] = clutterOf(preview);
    expect(hitsClutter(hydrant, preview)).toBe(true);
    expect(canWalk(hydrant, preview)).toBe(false);
    expect(canWalk({ x: hydrant.x, z: hydrant.z + 2 }, preview)).toBe(true);
  });
});
