import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { changedParts } from "../environment";
import { groundHeight } from "../playWorld";
import { lanesOf, RoadHeights } from "../streets/roads";
import { onSolidGround } from "./pads";
import { gridHeight, shapeGround } from "./shape";

const SIZE = 192, N = 49;
type Height = (x: number, z: number) => number;

function world(height: Height, objects: SceneObject[], more: Partial<Preview> = {}): Preview {
  const heights = Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2));
  return { terrain: { size_m: SIZE, resolution: N, heights, water_level_m: 0 }, water: { visible: false, kind: "none", level_m: 0 }, roads: [], rivers: [], objects, ...more } as unknown as Preview;
}

const thing = (id: string, position: [number, number, number], size: [number, number, number], more: Partial<SceneObject> = {}): SceneObject =>
  ({ id, label: id, kind: "building", category: "Buildings", position, size, rotation_y: 0.4, color: "#d8d6d1", accent: "#8899aa", emissive: 0, ...more });

/** Lands with a steep side, waves, a cliff and a beach. */
const LANDS: Record<string, Height> = {
  "a hillside": (_x, z) => z * 0.45,
  "steep hills": (x, z) => Math.sin(x / 13) * 7 + Math.cos(z / 17) * 6,
  "the foot of a cliff": (x) => x < 3 ? 1 : 1 + Math.min(14, (x - 3) * 2.2),
  "dunes": (x, z) => 2 + Math.sin(x / 5) * 0.8 + Math.sin(z / 6 + x / 9) * 0.9,
};

/** The highest and lowest ground under a building, along its walls and in front of its door, measured from its floor. */
function around(preview: Preview, { position: [x, y, z], size: [w, , d], rotation_y }: SceneObject) {
  const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), at = (u: number, v: number) => groundHeight(preview.terrain, x + u * cos + v * sin, z - u * sin + v * cos) - y;
  const under: number[] = [], front: number[] = [];
  for (let i = 0; i <= 16; i++) for (let k = 0; k <= 16; k++) under.push(at((i / 16 - 0.5) * (w + 0.4), (k / 16 - 0.5) * (d + 0.4)));
  for (const u of [-0.8, 0, 0.8]) for (const v of [0.4, 0.9, 1.5, 2]) front.push(at(u, d / 2 + v));
  return { high: Math.max(...under), low: Math.min(...under), front: [Math.min(...front), Math.max(...front)] };
}

describe("the ground under buildings", () => {
  for (const [name, height] of Object.entries(LANDS)) {
    // As the backend places one, as worlds saved before had it, and as someone drops it: on the land under its middle.
    const placed: Record<string, Height> = { "by the backend": height, "in a world saved before": (x, z) => height(x, z) - 3, "by hand": (x, z) => height(x, z) };
    for (const [how, y] of Object.entries(placed)) it(`is level on ${name}, for one placed ${how}`, () => {
      const homes = [[-40, -30, 9, 8], [0, 0, 14, 11], [38, 44, 24, 18], [-2, 60, 7, 7]].map(([x, z, w, d], i) => thing(`b${i}`, [x, y(x, z), z], [w, 9, d], { rotation_y: i * 0.7 }));
      const preview = onSolidGround(world(height, homes));
      for (const home of preview.objects) {
        const { high, low, front } = around(preview, home);
        expect(high, "land above the floor").toBeLessThan(0);
        expect(low, "a gap under the walls").toBeGreaterThan(-0.4);
        expect(front[1], "land in front of the door").toBeLessThan(0);
        expect(front[0], "a hole in front of the door").toBeGreaterThan(-0.3);
      }
    });
  }

  it("sees only a change of people when only people changed, so Play goes on", () => {
    const land = LANDS["steep hills"], mara = thing("mara", [20, land(20, 9), 9], [0.5, 1.7, 0.4], { kind: "person", category: "People" }), home = thing("b", [10, land(10, 5) - 8, 5], [12, 8, 9]), bench = thing("bench", [18, land(18, 6), 6], [1.8, 0.9, 0.6], { kind: "prop", prop_kind: "bench" });
    // The backend answers with the heights that it knows.
    const saved = world(land, [home, bench, mara]), before = onSolidGround(saved), after = onSolidGround(JSON.parse(JSON.stringify({ ...saved, objects: [home, bench, { ...mara, person: { doing: "stroll" } }] })) as Preview);
    const things = (preview: Preview) => ({ ...preview, objects: preview.objects.filter(({ kind }) => kind !== "person") });
    expect(before.objects[0]).not.toBe(home);
    expect([...changedParts(things(before), things(after))]).toEqual([]);
  });

  it("puts everything in the same place however often it's done, though heights are saved in whole centimetres", () => {
    const land = LANDS["steep hills"], saved = world(land, Array.from({ length: 400 }, (_, i) => {
      const x = (i * 37 % 170) - 85, z = (i * 59 % 170) - 85;
      return thing(`tree-${i}`, [x, Math.round(gridHeight(world(land, []).terrain.heights, N, SIZE, x, z) * 100) / 100 - (i % 5) * 0.02, z], [3, 6, 3], { kind: "tree", category: "Vegetation" });
    })), once = onSolidGround(saved), twice = onSolidGround(once);
    expect(once.objects.some((tree, i) => tree !== saved.objects[i])).toBe(true);
    expect(twice).toBe(once);
    // The studio seats a world, and so does the view that draws it. What the backend answers is seated anew.
    const answer = onSolidGround(JSON.parse(JSON.stringify(saved)) as Preview);
    expect([...changedParts(twice, answer)]).toEqual([]);
  });

  it("goes back to the land as it was when the building is moved away", () => {
    const land = LANDS["steep hills"], empty = onSolidGround(world(land, [])), plain = Array.from(shapeGround(empty).heights);
    const with1 = onSolidGround(world(land, [thing("b", [10, land(10, 5), 5], [12, 8, 9])]));
    expect(shapeGround(with1).heights.some((h, i) => Math.abs(h - plain[i]) > 0.5)).toBe(true);
    expect(shapeGround(with1).moved.length).toBeGreaterThan(50);
    onSolidGround({ ...with1, objects: [] });
    shapeGround(with1).heights.forEach((h, i) => { if (Math.abs(h - plain[i]) > 1e-3) throw new Error(`point ${i} stayed at ${h} instead of ${plain[i]}`); });
  });

  it("changes nothing the second time", () => {
    const land = LANDS["steep hills"], once = onSolidGround(world(land, [thing("b", [10, land(10, 5) - 2, 5], [12, 8, 9]), thing("c", [30, land(30, 5), 5], [8, 8, 9])]));
    shapeGround(once).moved.length = 0;
    expect(onSolidGround(once)).toBe(once);
    expect(shapeGround(once).moved).toHaveLength(0);
  });

  it("leaves a building in the air that was lifted there, and the land under it", () => {
    const land = LANDS["a hillside"], home = thing("b", [0, 20, 0], [10, 8, 9]), before = world(land, [home]), after = onSolidGround(before);
    expect(after.objects[0]).toBe(home);
    expect(groundHeight(after.terrain, 0, 0)).toBeCloseTo(0, 5);
  });

  it("keeps a floor that someone lifted a little, on a mound", () => {
    const preview = onSolidGround(world(() => 5, [thing("b", [0, 6, 0], [10, 8, 9])]));
    expect(preview.objects[0].position[1]).toBe(6);
    expect(groundHeight(preview.terrain, 0, 0)).toBeCloseTo(5.94, 4);
    expect(groundHeight(preview.terrain, 40, 0)).toBeCloseTo(5, 5);
  });

  it("takes along what stands near a building, and what hangs on it", () => {
    const land = LANDS["a hillside"], home = thing("b", [0, land(0, 0) - 2.5, 0], [12, 9, 12], { rotation_y: 0 });
    const bin = thing("bin", [0, land(0, 7), 7], [0.6, 1, 0.6], { kind: "prop", prop_kind: "dumpster" });
    const antenna = thing("antenna", [2, home.position[1] + 9, 0], [0.6, 7, 0.6], { kind: "prop", prop_kind: "antenna" });
    const preview = onSolidGround(world(land, [home, bin, antenna])), [house, put, up] = preview.objects;
    expect(put.position[1]).toBeCloseTo(groundHeight(preview.terrain, 0, 7), 5);
    expect(Math.abs(put.position[1] - bin.position[1])).toBeGreaterThan(0.5);
    expect(up.position[1] - house.position[1]).toBeCloseTo(9, 5);
  });

  it("doesn't touch a road, and opens a door beside it at its height", () => {
    const land = LANDS["a hillside"], roads = [{ id: "r", label: "Street 1", width_m: 8, points: [-90, -45, 0, 45, 90].map((x) => [x, land(x, 0) + 0.25, 0]) }] as unknown as Preview["roads"];
    const bare = onSolidGround(world(land, [], { roads })), before = [-3, 0, 3].map((z) => groundHeight(bare.terrain, 5, z));
    // Its front, at the end of its depth, is two metres from the pavement and two metres below its middle.
    const preview = onSolidGround(world(land, [thing("b", [5, land(5, -13), -13], [12, 9, 10], { rotation_y: 0 })], { roads }));
    [-3, 0, 3].forEach((z, i) => expect(groundHeight(preview.terrain, 5, z)).toBeCloseTo(before[i], 5));
    const street = new RoadHeights(lanesOf(roads, preview.terrain)).at(5, -5)!.y, floor = preview.objects[0].position[1];
    expect(floor - street).toBeGreaterThan(-0.25);
    expect(floor - street).toBeLessThan(0.6);
  });

  it("keeps a building beside a street where it is when the world is shown again, however high the street runs", () => {
    const land = LANDS["steep hills"];
    for (const up of [-6, -3, -1, 1, 3, 6]) for (const lifted of [-3, -0.3, 0, 0.5, 1.4]) {
      const roads = [{ id: "r", label: "Street 1", width_m: 8, points: [-90, -45, 0, 45, 90].map((x) => [x, land(x, 0) + up, 0]) }] as unknown as Preview["roads"];
      const saved = world(land, [thing("b", [5, land(5, -13) + lifted, -13], [12, 9, 10], { rotation_y: 0 })], { roads }), once = onSolidGround(saved);
      const ground = around(once, once.objects[0]);
      expect(ground.high).toBeLessThan(0.02);
      expect(onSolidGround(once)).toBe(once);
      expect(around(once, once.objects[0])).toEqual(ground);
    }
  });

  it("leaves a river its bed, and stands dry beside water", () => {
    const rivers = [{ id: "r", width_m: 9, points: [[-80, 0, 0], [80, 0, 0]] }] as unknown as Preview["rivers"], land: Height = (_x, z) => Math.abs(z) < 5 ? -1 : 1.2;
    const bare = onSolidGround(world(land, [], { rivers })), bed = groundHeight(bare.terrain, 0, 0);
    const preview = onSolidGround(world(land, [thing("b", [0, 1.2, 13], [12, 9, 10], { rotation_y: 0 })], { rivers }));
    expect(groundHeight(preview.terrain, 0, 0)).toBeCloseTo(bed, 5);
    const sea = { visible: true, kind: "sea", level_m: 0 } as unknown as Preview["water"], pier = onSolidGround(world((x) => x * 0.1 - 1, [thing("b", [0, -1, 0], [12, 9, 10])], { water: sea }));
    expect(pier.objects[0].position[1]).toBeGreaterThan(0.5);
    expect(around(pier, pier.objects[0]).front[0]).toBeGreaterThan(-0.3);
  });

  it("stays the world's own at its rim, where the land outside begins", () => {
    const land = LANDS["steep hills"], { terrain } = onSolidGround(world(land, [thing("b", [88, land(88, 0), 0], [12, 8, 9])]));
    for (let z = -20; z <= 20; z++) expect(groundHeight(terrain, 96, z)).toBeCloseTo(gridHeight(terrain.heights, N, SIZE, 96, z), 4);
  });
});
