import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { BANK_REACH, fallenUnder, groundUse, LITTER, TRUNK_REACH } from "./groundUse";
import { planting } from "./groundCover";
import { levelForRenderer } from "./quality";
import { groundLook } from "./terrainSurface";

const object = (kind: string, position: [number, number, number], size: [number, number, number]) =>
  ({ id: "a", label: "a", kind, category: kind, position, size, rotation_y: 0, color: "#fff", accent: "#fff", emissive: 0 }) as SceneObject;

function use(objects: SceneObject[], roads: Preview["roads"] = []) {
  const terrain = { size_m: 100 } as Preview["terrain"];
  const data = groundUse({ objects, roads, terrain }, 101);
  return (x: number, z: number) => Array.from(data.slice(((z + 50) * 101 + x + 50) * 4, ((z + 50) * 101 + x + 50) * 4 + 4));
}

describe("ground use", () => {
  it("puts fallen leaves under trees and nothing further out", () => {
    const at = use([object("tree", [10, 0, -5], [6, 9, 6])]);
    expect(at(10, -5)[0]).toBe(255);
    expect(at(10, 5)[0]).toBe(0);
    expect(at(10, -5)[2]).toBe(0);
  });

  it("knows whose leaves lie where, and how near the trunk is (#382)", () => {
    const grown = (archetype: string, x: number, wide = 8) => ({ ...object("tree", [x, 0, 0], [wide, 11, wide]), asset: { archetype, materials: {} } }) as unknown as SceneObject;
    const size = 400, map = (objects: SceneObject[]) => {
      const data = fallenUnder({ objects, terrain: { size_m: 100 } as Preview["terrain"] }, size);
      return (x: number, z: number) => { const i = (Math.floor((z / 100 + 0.5) * size) * size + Math.floor((x / 100 + 0.5) * size)) * 2; return [data[i] / 16, data[i + 1] / 255]; };
    };
    const at = map([grown("oak_tree", -5), grown("birch_tree", 5), grown("pine_tree", 30), grown("pine_tree", 40), grown("pine_tree", 48), { ...grown("shrub", -30), foliage: { species: "shrub" } } as unknown as SceneObject]);
    expect([at(-7, 0)[0], at(7, 0)[0], at(30, 2)[0]]).toEqual([LITTER.oak, LITTER.birch, LITTER.pine]);
    // Where no tree stands, leaves that were blown there are the commonest ones, and a bush drops none.
    expect([at(-30, 0)[0], at(0, 40)[0]]).toEqual([LITTER.pine, LITTER.pine]);
    expect(at(-5, 0)[1]).toBeGreaterThan(0.95);
    expect(at(-5, 2.4)[1]).toBeCloseTo(1 - (2.4 - 0.4) / TRUNK_REACH, 1);
    expect(at(-5, 5)[1]).toBe(0);
    // A young tree under a large one has its own around it.
    const two = map([grown("oak_tree", 0, 14), grown("birch_tree", 4, 2)]);
    expect([two(4, 0.5)[0], two(1, 0)[0]]).toEqual([LITTER.birch, LITTER.oak]);
  });

  it("covers the ground under buildings and wears the soil beside them", () => {
    const at = use([object("building", [0, 0, 0], [20, 10, 10])]);
    expect(at(9, 4)[2]).toBe(255);
    expect(at(13, 0)[1]).toBeGreaterThan(0);
    expect(at(13, 0)[2]).toBe(0);
    expect(at(20, 0)).toEqual([0, 0, 0, 255]);
  });

  it("bares the soil around a boulder and lets nothing grow under it, but not around a small stone", () => {
    const rock = (x: number, size: number) => ({ model: "granite_boulder_a" as const, x, y: 0, z: 0, turn: 0, lean: [0, 0] as [number, number], size });
    const data = groundUse({ objects: [], roads: [], terrain: { size_m: 100 } as Preview["terrain"] }, 101, [rock(-20, 2), rock(20, 0.3)]);
    const at = (x: number) => Array.from(data.slice((50 * 101 + x + 50) * 4, (50 * 101 + x + 50) * 4 + 3));
    expect(at(-20)[2]).toBe(255);
    expect(at(-18)[1]).toBeGreaterThan(60);
    expect(at(-15)).toEqual([0, 0, 0]);
    expect(at(20)).toEqual([0, 0, 0]);
  });

  it("wears a footpath into the ground", () => {
    const terrain = { size_m: 100 } as Preview["terrain"];
    const paths = [{ id: "p", kind: "path", width_m: 1.5, points: [[-20, 0, 0], [20, 0, 0]] }] as Preview["paths"];
    const data = groundUse({ objects: [], roads: [], paths, terrain }, 201);
    const soil = (x: number, z: number) => data[((z * 2 + 100) * 201 + x * 2 + 100) * 4 + 1];
    expect(soil(5, 0)).toBeGreaterThan(200);
    expect(soil(5, 4)).toBe(0);
  });

  it("wears a narrow line where somebody walks every day, with thin grass on it, and none for those who stay", () => {
    const terrain = { size_m: 100 } as Preview["terrain"];
    const someone = (doing: "walk" | "stand") => ({ id: "ann", label: "Ann", kind: "person", category: "People", position: [-20, 0, 0], size: [0.6, 1.8, 0.4], rotation_y: 0, color: "#ffffff", accent: "#ffffff", emissive: 0, person: { doing, route: [[20, 0], [20, 30]] } }) as unknown as SceneObject;
    const worn = groundUse({ objects: [someone("walk")], roads: [], terrain }, 512), at = (data: Uint8Array, x: number, z: number) => data.slice((Math.round((z / 100 + 0.5) * 511) * 512 + Math.round((x / 100 + 0.5) * 511)) * 4, (Math.round((z / 100 + 0.5) * 511) * 512 + Math.round((x / 100 + 0.5) * 511)) * 4 + 3);
    for (const [x, z] of [[-10, 0], [12, 0], [20, 15]]) {
      const [, soil, taken] = at(worn, x, z);
      expect(soil).toBeGreaterThan(120);
      // Grass gets thinner there, and doesn't go.
      expect(taken).toBeGreaterThan(50);
      expect(taken).toBeLessThan(100);
    }
    expect([...at(worn, 0, 3)]).toEqual([0, 0, 0]);
    expect([...at(groundUse({ objects: [someone("stand")], roads: [], terrain }, 512), -10, 0)]).toEqual([0, 0, 0]);
  });

  it("follows a road along its whole length", () => {
    const at = use([], [{ id: "r", width_m: 6, points: [[-30, 0, 0], [30, 0, 0]] } as Preview["roads"][number]]);
    for (const x of [-30, -7, 0, 16, 30]) expect(at(x, 0)[2]).toBe(255);
    expect(at(0, 6)[1]).toBeGreaterThan(0);
    expect(at(0, 12)[1]).toBe(0);
  });
});

describe("rivers and plants", () => {
  it("keeps plants out of a river bed but not off its banks", () => {
    const terrain = { size_m: 100 } as Preview["terrain"];
    const river = { id: "w", label: "w", width_m: 5, points: [[-40, 0, 10], [40, 0, 10]] } as Preview["rivers"][number];
    const data = groundUse({ objects: [], roads: [], rivers: [river], terrain }, 101);
    const covered = (z: number) => data[((z + 50) * 101 + 50) * 4 + 2];
    expect(covered(10)).toBe(255);
    expect(covered(12)).toBe(255);
    expect(covered(15)).toBe(0);
  });

  it("knows how far the edge of a river is, also where it widens", () => {
    const terrain = { size_m: 100 } as Preview["terrain"];
    const river = { id: "w", label: "w", width_m: 5, widths_m: [4, 12], points: [[-40, 0, 10], [40, 0, 10]] } as unknown as Preview["rivers"][number];
    const data = groundUse({ objects: [], roads: [], rivers: [river], terrain }, 101);
    const off = (x: number, z: number) => (data[((z + 50) * 101 + x + 50) * 4 + 3] / 255 - 0.5) * BANK_REACH * 2;
    expect(off(-40, 12)).toBeCloseTo(0, 0);
    expect(off(40, 16)).toBeCloseTo(0, 0);
    expect(off(0, 10)).toBeCloseTo(-4, 0);
    expect(off(0, 18)).toBeCloseTo(4, 0);
    expect(off(0, -30)).toBe(BANK_REACH);
  });

  it("plants nothing in paved cities and no flowers in dry country", () => {
    expect(planting("cyberpunk", "flat")).toBeNull();
    expect(planting("natural", "canyon")?.flowers).toHaveLength(0);
    for (const theme of ["natural", "coastal", "fantasy"]) expect(planting(theme, "hills")?.flowers).toHaveLength(4);
  });
});

describe("ground look", () => {
  it("paves cities, spreads sand in canyons and grows grass elsewhere", () => {
    expect(groundLook("cyberpunk", "flat").base).toBe(6);
    expect(groundLook("natural", "canyon").base).toBe(3);
    expect(groundLook("coastal", "island").base).toBe(0);
    for (const theme of ["natural", "fantasy", "post_apocalyptic", "industrial"]) {
      expect(groundLook(theme, "hills").tints).toHaveLength(7);
    }
  });
});

describe("quality level", () => {
  it("gives software renderers the least work and dedicated cards the most", () => {
    expect(levelForRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe("low");
    expect(levelForRenderer("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)")).toBe("low");
    expect(levelForRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU Direct3D11 vs_5_0 ps_5_0)")).toBe("high");
    expect(levelForRenderer("ANGLE (Intel, Intel(R) UHD Graphics Direct3D11)")).toBe("medium");
  });
});
