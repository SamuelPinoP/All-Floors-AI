import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { placeNames, withRoom } from "./placeNames";

/** Land 1000 m wide with two mountains, a valley and the sea in the west. */
function world(more: Partial<Preview> = {}): Preview {
  const n = 101, heights = Array.from({ length: n * n }, (_, i) => {
    const x = i % n * 10 - 500, z = Math.floor(i / n) * 10 - 500, hill = (cx: number, cz: number, h: number) => h * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / 9000);
    return x < -300 ? -20 : 5 + hill(200, -200, 180) + hill(250, 300, 120);
  });
  return { terrain: { resolution: n, size_m: 1000, heights, water_level_m: 0 }, water: { visible: true, level_m: 0, kind: "sea", coverage: 0.2, bodies: [] },
    rivers: [{ id: "river_1", label: "Old river", points: [[0, 5, 0], [50, 4, 0], [100, 3, 0]], width_m: 8 }], roads: [], objects: [], ...more } as unknown as Preview;
}
const thing = (id: string, kind: string, x: number, z: number, label = "House") => ({ id, kind, label, position: [x, 5, z], size: [10, 8, 9], rotation_y: 0 }) as unknown as SceneObject;

describe("the names of places", () => {
  it("name the highest places, the waters and what somebody made", () => {
    const names = placeNames(world({ objects: [thing("edit_1", "building", 10, 10, "Black manor"), thing("edit_2", "tree", 0, 0, "Pine")] }));
    const said = names.map(({ text }) => text);
    expect(said[0]).toBe("Highest place, 185 m");
    expect(said).toContain("125 m");
    expect(said).toEqual(expect.arrayContaining(["Sea", "Old river", "Black manor", "Lowest place, -20 m"]));
    expect(said).not.toContain("Pine");
    expect(names.find(({ id }) => id === "sea")!.at[0]).toBeLessThan(-300);
    expect(names[0].at).toEqual([200, expect.closeTo(185, 0), -200]);
  });

  it("name a town by how many homes it has, and leave out hidden rivers and flat land's peaks", () => {
    const homes = (count: number) => Array.from({ length: count }, (_, i) => thing(`building_${i}`, "building", i % 8 * 20, Math.floor(i / 8) * 20));
    const town = (count: number) => placeNames(world({ objects: homes(count) })).find(({ kind }) => kind === "town")?.text;
    expect([town(2), town(8), town(30), town(80)]).toEqual([undefined, "Village", "Town", "City"]);
    const flat = world({ hidden_water_ids: ["river_1"] });
    flat.terrain.heights = flat.terrain.heights.map(() => 3);
    expect(placeNames(flat)).toEqual([]);
  });

  it("give way to more important ones on the screen", () => {
    expect(withRoom([{ x: 100, y: 100, wide: 80 }, { x: 140, y: 110, wide: 80 }, null, { x: 300, y: 100, wide: 80 }])).toEqual([true, false, false, true]);
  });
});
