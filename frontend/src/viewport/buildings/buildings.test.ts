import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../../types";
import { chosen, dress, raise, raiseDetails } from "./buildings";
import { spot } from "./fittings";
import { planOf } from "./plan";
import { BRICK, paint, Shape, sidesOf } from "./shape";
import { WALLS } from "./wallSurfaces";

function building(archetype: string, size: [number, number, number], params: Record<string, number | string | boolean>, body = "#e9e5dc"): SceneObject {
  return {
    id: "b", label: "b", kind: "building", category: "", position: [0, 0, 0], size, rotation_y: 0, color: body, accent: "#a6654d", emissive: 0.2,
    asset: { engine: "p2w-assets-v1", archetype, label: "", group: "building", category: "", variant: 0, params, materials: { body, trim: "#a6654d", glass: "#537982", glow: "#ffd59a" }, triangles: 0 },
  } as SceneObject;
}
const custom = (size: [number, number, number], params: Record<string, number | string | boolean>, body?: string) =>
  building("parametric_building", size, { style: "modern", roof: "flat", wall_material: "concrete", door: true, ...params }, body);
const drawn = (object: SceneObject, fine = 2) => {
  const shape = new Shape();
  raise(shape, object, fine);
  return shape.build();
};

const EVERY: [string, SceneObject][] = [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((seed): [string, SceneObject] => [`house ${seed}`, custom([12, 7.5, 10], { style: "classic", roof: seed % 3 ? "gable" : "hip", floors: 2, window_columns: 3, window_rows: 2, seed })]),
  ...["gable", "hip"].map((roof, i): [string, SceneObject] => [`scary ${roof} manor`, custom([20, 10.5, 13], { style: "classic", roof, mood: "spooky", floors: 1, window_columns: 6, window_rows: 1, seed: 21 + i })]),
  ["narrow house", custom([8, 11, 12.5], { style: "classic", roof: "gable", floors: 4, window_columns: 2, window_rows: 4, seed: 5 })],
  ["brick house", custom([12, 7, 9], { style: "classic", roof: "gable", wall_material: "brick", floors: 2, window_columns: 3, window_rows: 2, seed: 1 })],
  ["villa", custom([14, 6.4, 11], { floors: 2, window_columns: 4, window_rows: 2, seed: 3 })],
  ["apartments", custom([18, 21, 15], { floors: 7, window_columns: 5, window_rows: 7, seed: 2 })],
  ["old apartments", custom([18, 21, 15], { style: "classic", roof: "hip", floors: 7, window_columns: 4, window_rows: 7, seed: 2 })],
  ["office", building("tower_glass", [22, 70, 20], { floors: 20, crown: "ring", seed: 1 })],
  ["tower", building("tower_setback", [24, 90, 22], { floors: 26, tiers: 3, crown: "spire", seed: 1 })],
  ["low tower", building("tower_setback", [22, 20, 22], { floors: 6, tiers: 2, crown: "flat", seed: 4 })],
  ["hall", building("hall_industrial", [34, 13, 20], { bays: 4, vents: 3, chimney: true, seed: 3 })],
  ["works", custom([18, 16, 12], { style: "industrial", roof: "shed", wall_material: "brick", floors: 4, window_columns: 5, window_rows: 3, seed: 3 })],
  ["pavilion", building("pavilion", [10, 5, 8], { chimney: true, seed: 6 })],
  ["old project", { ...building("x", [16, 40, 14], {}), asset: undefined } as SceneObject],
];

describe("buildings", () => {
  it.each(EVERY)("%s stays in its plot and faces outwards", (_name, object) => {
    for (const fine of [0, 2]) {
      const parts = drawn(object, fine), [w, h, d] = object.size;
      for (const geometry of [parts.walls, parts.panes, parts.inside, parts.stuff, parts.leaves, parts.backs]) {
        if (!geometry) continue;
        const position = geometry.getAttribute("position"), normal = geometry.getAttribute("normal"), index = geometry.index!;
        const box = new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute);
        expect(Number.isFinite(box.min.x + box.max.y + box.max.z)).toBe(true);
        expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(w / 2 + 0.75);
        expect(Math.max(-box.min.z, box.max.z)).toBeLessThan(d / 2 + 2.7);
        expect(box.max.y).toBeLessThan(h + 3.6);
        const [a, b, c, n, e] = Array.from({ length: 5 }, () => new THREE.Vector3());
        let turned = 0;
        for (let i = 0; i < index.count; i += 3) {
          a.fromBufferAttribute(position, index.getX(i)); b.fromBufferAttribute(position, index.getX(i + 1)); c.fromBufferAttribute(position, index.getX(i + 2));
          n.fromBufferAttribute(normal, index.getX(i));
          e.crossVectors(b.sub(a), c.sub(a));
          if (e.length() > 1e-6 && e.normalize().dot(n) < 0.2) turned++;
        }
        expect(turned).toBe(0);
      }
    }
  });

  it("builds the same thing every time", () => {
    const [, object] = EVERY[2];
    expect(drawn(object).walls!.getAttribute("position").array).toEqual(drawn(object).walls!.getAttribute("position").array);
  });

  it("keeps the height and the colour someone asked for", () => {
    const object = custom([10, 3.048, 8], { floors: 1, window_columns: 3, window_rows: 1, seed: 9 }, "#ffffff"), { walls } = drawn(object);
    const position = walls!.getAttribute("position"), paint = walls!.getAttribute("paint");
    expect(new THREE.Box3().setFromBufferAttribute(position as THREE.BufferAttribute).max.y).toBeCloseTo(3.048, 2);
    const plaster = Array.from({ length: paint.count }, (_, i) => i).filter((i) => paint.getW(i) === WALLS.indexOf("plaster"));
    expect(plaster.length).toBeGreaterThan(20);
    for (const i of plaster) expect([paint.getX(i), paint.getY(i), paint.getZ(i)]).toEqual([1, 1, 1]);
  });

  it("puts as many windows on the front as someone asked for", () => {
    const { panes } = drawn(custom([15, 9, 10], { floors: 3, window_columns: 5, window_rows: 3, door: false, seed: 4 }));
    const normal = panes!.getAttribute("normal");
    let front = 0;
    for (let i = 0; i < normal.count; i += 4) if (normal.getZ(i) > 0.9) front++;
    expect(front).toBe(15);
  });

  it("uses the wall material someone asked for, in its own colour unless they chose one", () => {
    const main = (wall: string, body?: string) => planOf(custom([12, 9, 10], { wall_material: wall }, body));
    expect(main("brick", "#d8d6d1").body.getHexString()).toBe("a65b42");
    expect(main("brick", "#ffffff").body.getHexString()).toBe("ffffff");
    expect(main("timber").wall).toBe("siding");
    expect(main("metal").wall).toBe("seam");
  });

  it.each(EVERY.slice(0, 13))("covers the roof of the %s and nothing else with a surface chosen for it", (_, plain) => {
    const look = { base_color: "#ffffff", roughness: 1, metalness: 0, opacity: 1, uv_scale: [10, 10] as [number, number], uv_offset: [0, 0] as [number, number], uv_rotation: 0, maps: {} };
    const object = { ...plain, roof_material: look }, painted = drawn(object).walls!, material = new THREE.MeshStandardMaterial();
    expect(Object.keys(chosen({ ...object, kind: "prop" }))).toEqual([]);
    const { dressed: [roof, ...more], rest } = dress(painted, object, { roof: material });
    expect(roof.side).toBe("roof");
    expect(more).toEqual([]);
    expect(roof.geometry.index!.count + rest.index!.count).toBe(painted.index!.count);
    const layers = new Set(Array.from(roof.geometry.index!.array, (at) => WALLS[painted.getAttribute("paint").getW(at)]));
    for (const layer of layers) expect(["tiles", "slate", "gravel", "seam"]).toContain(layer);
    // The pictures keep their size on a slope: a metre of roof is as much of the picture everywhere.
    const { position, uv } = roof.geometry.attributes, [a, b, c] = Array.from(roof.geometry.index!.array.slice(0, 3)), at = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i);
    const span = Math.max(object.size[0], object.size[2]), flat = (i: number) => new THREE.Vector2(uv.getX(i), uv.getY(i));
    for (const [from, to] of [[a, b], [b, c]]) expect(flat(from).distanceTo(flat(to))).toBeCloseTo(at(from).distanceTo(at(to)) / span * 10, 3);
  });

  it("covers walls and roof apart, and leaves the frames and doors", () => {
    const look = { base_color: "#ffffff", roughness: 1, metalness: 0, opacity: 1, uv_scale: [1, 1] as [number, number], uv_offset: [0, 0] as [number, number], uv_rotation: 0, maps: {} };
    const object = { ...EVERY[0][1], material: look, roof_material: look }, walls = new THREE.MeshStandardMaterial(), roof = new THREE.MeshStandardMaterial();
    const { dressed, rest } = dress(drawn(object).walls!, object, { walls, roof });
    expect(dressed.map(({ side, material }) => [side, material === (side === "roof" ? roof : walls)])).toEqual([["walls", true], ["roof", true]]);
    expect(rest.index!.count).toBeGreaterThan(0);
  });

  it("draws far fewer parts on slow computers", () => {
    for (const [, object] of EVERY.slice(0, 3)) expect(drawn(object, 0).walls!.index!.count).toBeLessThan(drawn(object, 2).walls!.index!.count * 0.65);
  });
});

describe("a street floor up close", () => {
  const triangles = (shape: Shape) => (shape.build().walls?.index!.count ?? 0) / 3;
  const seen = (object: SceneObject, empty: boolean) => { const shape = new Shape(); raise(shape, object, 2, false, undefined, { empty }); return shape; };

  it.each(EVERY)("of the %s has small things that wait until somebody is near, and keeps to the budget", (_, object) => {
    const far = triangles(seen(object, true)), details = triangles(raiseDetails(object, 2));
    // What docs/QUALITY.md allows a building at ten metres and at one.
    expect(far).toBeLessThan(40_000);
    expect(far + details).toBeLessThan(120_000);
    // A file for another program has both.
    expect(triangles(seen(object, false))).toBe(far + details);
  });

  it("has a bell, a number and somewhere for letters at every house", () => {
    for (const [name, object] of EVERY.slice(0, 11)) expect(triangles(raiseDetails(object, 2)), name).toBeGreaterThan(1500);
  });

  it("is made of single bricks where a brick wall ends, unless the wall wears a surface of somebody's own", () => {
    const [, object] = EVERY.find(([name]) => name === "brick house")!, look = { base_color: "#ffffff", roughness: 1, metalness: 0, opacity: 1, uv_scale: [1, 1] as [number, number], uv_offset: [0, 0] as [number, number], uv_rotation: 0, maps: {} };
    const bricks = (thing: SceneObject) => { const layer = raiseDetails(thing, 2).build().walls!.getAttribute("paint"); return Array.from({ length: layer.count }, (_, i) => layer.getW(i)).filter((wall) => wall === WALLS.indexOf("brick")).length; };
    expect(bricks(object)).toBeGreaterThan(20_000);
    expect(bricks({ ...object, material: look })).toBe(0);
  });

  it("lets the rows of a brick wall go on around its corners", () => {
    for (const width of [4.1, 7.77, 12.3]) {
      const [side] = sidesOf(new Shape(), 0, 0, 0, width, 6), ends = side.on(width, paint("brick", "#a65b42")) / BRICK[0];
      expect(ends - Math.floor(ends)).toBeCloseTo(0.5);
      expect(Math.abs(side.on(1, paint("brick", "#a65b42")) - 1)).toBeLessThan(0.03);
      expect(side.on(1, paint("plaster", "#ffffff"))).toBe(1);
    }
  });

  it("closes the corners of plaster that are rounded off", () => {
    const { walls } = drawn(EVERY[3][1]), at = walls!.getAttribute("position"), way = walls!.getAttribute("normal"), look = walls!.getAttribute("paint");
    const corner = Array.from({ length: at.count }, (_, i) => i).filter((i) => WALLS[look.getW(i)] === "plaster" && Math.abs(way.getY(i)) < 0.01 && Math.abs(way.getX(i)) > 0.1 && Math.abs(way.getZ(i)) > 0.1);
    expect(corner.length).toBeGreaterThan(15);
  });

  it("puts nothing over a window, and leaves out what has no room", () => {
    const [side] = sidesOf(new Shape(), 0, 0, 0, 6, 6), window = { u0: 1, u1: 3, v0: 1, v1: 2 };
    expect(spot(side, [window], [2, 4.5], 0.5, 1, 1.5)).toBe(4.5);
    expect(spot(side, [window], [2, 2.5], 0.5, 0.2, 0.6)).toBe(2);
    expect(spot(side, [window], [2, 0.2, 5.9], 0.5, 1, 1.5)).toBeNull();
  });
});

describe("a shape made of others", () => {
  it("holds what they held, in turn, and leaves them as they were", () => {
    const home = (x: number) => ({ id: `h${x}`, kind: "building", label: "", category: "house", position: [x, 0, 0], size: [9, 7, 8], rotation_y: 0.4, color: "#998877", accent: "#665544", emissive: 0 }) as unknown as SceneObject;
    const whole = new Shape(), joined = new Shape();
    for (const x of [0, 30]) {
      raise(whole, home(x), 1);
      const one = new Shape();
      raise(one, home(x), 1);
      const before = one.finish().counts;
      joined.take(one);
      expect(one.counts).toEqual(before);
    }
    expect(joined.counts).toEqual(whole.counts);
    const a = whole.build().walls!, b = joined.build().walls!;
    expect(b.getAttribute("position").array).toEqual(a.getAttribute("position").array);
    expect(b.index!.array).toEqual(a.index!.array);
  });
});
