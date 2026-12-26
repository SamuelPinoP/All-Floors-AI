import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, Road, SceneObject } from "../../types";
import { raise } from "../buildings/buildings";
import { Shape } from "../buildings/shape";
import { groundHeight } from "../playWorld";
import { carPaint } from "./carPaint";
import { isStreetThing, wheelsOf } from "./furniture";
import { LampLight } from "./lampLight";
import { PlainWalls } from "../buildings/models";
import { markings, roadModels } from "./roadModels";
import { KERB, lanesOf, RoadHeights, roadGeometry } from "./roads";

const size = 200, resolution = 41;
/** Rolling ground, so a road laid from point to point would cut through it. */
const hills = Array.from({ length: resolution * resolution }, (_, i) => Math.sin(i % resolution * 0.9) * 0.7 + Math.cos(Math.floor(i / resolution) * 0.7) * 0.6);
const terrain = { size_m: size, resolution, heights: hills } as unknown as Preview["terrain"];
const road = (label: string, from: [number, number], to: [number, number], width = 8): Road => ({
  id: label, label, width_m: width,
  points: Array.from({ length: 11 }, (_, i) => {
    const x = from[0] + (to[0] - from[0]) * i / 10, z = from[1] + (to[1] - from[1]) * i / 10;
    return [x, groundHeight(terrain, x, z) + 0.1, z] as [number, number, number];
  }),
});
const town = [road("Street 1", [-80, 0], [80, 0]), road("Street 2", [0, -80], [0, 80])];
const thing = (archetype: string, over: Partial<SceneObject> = {}): SceneObject => ({
  id: archetype, label: archetype, kind: archetype === "vehicle" ? "vehicle" : archetype === "streetlight" ? "streetlight" : "prop", prop_kind: archetype, category: "Props",
  position: [0, 0, 0], size: archetype === "vehicle" ? [2.2, 1.7, 4.8] : archetype === "streetlight" ? [0.45, 8, 0.45] : [2, 1.6, 1], rotation_y: 0, color: "#3a6ea5", accent: "#ffd9a1", emissive: 0,
  asset: { archetype, group: "prop", params: { seed: 7, type: "car" }, materials: { body: "#3a6ea5", trim: "#ffd9a1", glass: "#101722", glow: "#ffd9a1" } } as unknown as SceneObject["asset"], ...over,
});
const extent = (geometry: THREE.BufferGeometry) => { geometry.computeBoundingBox(); return geometry.boundingBox!; };

describe("roads", () => {
  it("stay above the ground all the way across", () => {
    for (const lane of lanesOf(town, terrain)) for (const s of lane.sections) for (let across = -1; across <= 1; across += 0.2) {
      expect(s.y - groundHeight(terrain, s.x + s.rx * lane.half * across, s.z + s.rz * lane.half * across)).toBeGreaterThan(0);
    }
  });

  it("cross at one height, and have no pavement on the crossing", () => {
    const [one, other] = lanesOf(town, terrain), at = (lane: typeof one) => lane.sections.reduce((best, s) => Math.hypot(s.x, s.z) < Math.hypot(best.x, best.z) ? s : best).y;
    expect(Math.abs(at(one) - at(other))).toBeLessThan(0.01);
    const geometry = roadGeometry(lanesOf(town, terrain)), position = geometry.getAttribute("position"), look = geometry.getAttribute("look");
    const used = new Set(geometry.index!.array);
    for (let i = 0; i < position.count; i++) {
      if (used.has(i) && look.getX(i) >= 2) expect(Math.min(Math.abs(position.getX(i)), Math.abs(position.getZ(i)))).toBeGreaterThan(3.9);
    }
  });

  it("carry a walker over the road, up the kerb and off it again", () => {
    const heights = new RoadHeights(lanesOf(town, terrain));
    const middle = heights.at(40, 0)!, edge = heights.at(40, 3.95)!, walk = heights.at(40, 5)!;
    expect(middle.y).toBeGreaterThan(edge.y);
    expect(walk.y - edge.y).toBeCloseTo(KERB, 1);
    expect(heights.at(40, 12)).toBeNull();
    // A country road has no pavement.
    expect(new RoadHeights(lanesOf([road("Trail 1", [-80, 0], [80, 0])], terrain)).at(40, 5)).toBeNull();
  });
});

describe("roads in an exported world", () => {
  it("have their lines and zebra crossings as real shapes on the asphalt", () => {
    const lanes = lanesOf(town, terrain), lines = markings(lanes)!, position = lines.getAttribute("position"), heights = new RoadHeights(lanes);
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const above = y - heights.at(x, z)!.y;
      expect(above).toBeGreaterThan(-0.005);
      expect(above).toBeLessThan(0.035);
      // Nothing is painted where the two roads meet.
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThan(4.9);
    }
    // They face up, or a program that hides backs would hide them.
    const [a, b, c] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(position as THREE.BufferAttribute, lines.index!.getX(i)));
    expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    // Two crossings on each side of the other road, on both roads.
    const zebra = Array.from({ length: position.count }, (_, i) => i).filter((i) => Math.abs(position.getZ(i)) < 3.5 && Math.abs(position.getX(i)) > 4.9 && Math.abs(position.getX(i)) < 8);
    expect(new Set(zebra.map((i) => Math.sign(position.getX(i)))).size).toBe(2);
  });

  it("are one mesh for each surface, with nothing only the studio can read", () => {
    const meshes = roadModels(lanesOf([...town, road("Trail 1", [-80, 60], [-20, 60])], terrain), new PlainWalls(null));
    expect(meshes.map(({ name }) => name).sort()).toEqual(["Country road", "Kerb", "Pavement", "Road", "Road lines", "Verge"]);
    for (const { geometry } of meshes) {
      expect(Object.keys(geometry.attributes).every((name) => ["position", "normal", "uv", "color"].includes(name))).toBe(true);
      expect(Math.max(...geometry.index!.array)).toBeLessThan(geometry.getAttribute("position").count);
    }
  });
});

describe("street things", () => {
  it("never takes a person for a crate", () => {
    const person = { id: "a", kind: "person", category: "People", label: "Ada", position: [0, 0, 0], size: [0.5, 1.7, 0.4], rotation_y: 0, color: "#445566", accent: "#ffffff", emissive: 0 } as SceneObject;
    expect(isStreetThing(person)).toBe(false);
  });

  it("are drawn within the size they are given, with fewer parts on slow computers", () => {
    for (const archetype of ["vehicle", "bench", "planter", "crate", "dumpster", "vending_machine", "neon_sign", "billboard", "fence"]) {
      const object = thing(archetype), counts = [0, 1, 2].map((fine) => {
        const shape = new Shape();
        raise(shape, object, fine);
        const { walls } = shape.build(), box = extent(walls!), [w, h, d] = object.size;
        expect(isStreetThing(object)).toBe(true);
        expect(box.min.y).toBeGreaterThan(-0.05);
        expect(box.max.y).toBeLessThan(h * 1.18 + 0.1);
        expect(box.max.x - box.min.x).toBeLessThan(w * 1.1 + 0.1);
        expect(box.max.z - box.min.z).toBeLessThan(Math.max(d * 1.3, 1.6));
        expect([...walls!.getAttribute("position").array].every(Number.isFinite)).toBe(true);
        return walls!.index!.count;
      });
      expect(counts[0]).toBeLessThanOrEqual(counts[2]);
    }
  });

  it("stand a car on its wheels, whatever its kind", () => {
    for (let seed = 1; seed < 9; seed++) for (const type of ["car", "van"]) {
      const object = thing("vehicle"), shape = new Shape();
      object.asset!.params = { seed, type };
      raise(shape, object, 2);
      expect(extent(shape.build().walls!).min.y).toBeCloseTo(0, 1);
    }
  });

  it("take a car apart into a body and four wheels that touch the ground", () => {
    const object = thing("vehicle"), count = (build: (shape: Shape) => void) => { const shape = new Shape(); build(shape); return shape.build().walls!.index!.count; };
    const wheels = wheelsOf(object, 2), whole = count((shape) => raise(shape, object, 2)), body = count((shape) => raise(shape, object, 2, false, undefined, { modelled: "wheels" }));
    expect(wheels.map(({ name }) => name)).toEqual(["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"]);
    expect(whole).toBe(wheels.reduce((sum, { build }) => sum + count(build), body));
    for (const { hub, build } of wheels) {
      const shape = new Shape();
      build(shape);
      expect(extent(shape.build().walls!).min.y).toBeCloseTo(-hub[1], 2);
    }
    expect(wheels[0].hub[0]).toBeGreaterThan(0);
    expect(wheels[0].hub[2]).toBeGreaterThan(wheels[2].hub[2]);
    expect(wheelsOf(thing("bench"), 2)).toEqual([]);
  });

  it("lean a car with the road and leave a lamp upright on it", () => {
    const slope = () => ({ y: 0.3, up: [-0.2, 1, 0] as [number, number, number] });
    const tilt = (archetype: string) => { const shape = new Shape(); raise(shape, thing(archetype, { rotation_y: Math.PI / 2 }), 1, true, slope); return extent(shape.build().walls!); };
    expect(tilt("vehicle").min.y).toBeLessThan(0);
    expect(tilt("streetlight").min.y).toBeCloseTo(0.3, 2);
  });

  it("paint cars in deep colours and leave greys alone", () => {
    const light = (colour: string) => { const hsl = { h: 0, s: 0, l: 0 }; carPaint(new THREE.Color(colour)).getHSL(hsl); return hsl.l; };
    expect(light("#40f1c3")).toBeLessThan(0.41);
    expect(light("#f2f2f2")).toBeGreaterThan(0.8);
  });
});

describe("lamp light", () => {
  it("is brightest under the lamp, ends at its reach and knows where it comes from", () => {
    const lamps = new LampLight(), cells = 100;
    lamps.set([{ at: [10, 7, -20], colour: new THREE.Color(1, 0.5, 0.25), power: 50, reach: 12 }], size, () => 0, cells);
    const data = (lamps.light.map!.image as { data: Uint16Array }).data, read = THREE.DataUtils.fromHalfFloat;
    const at = (x: number, z: number, side = 0) => { const i = (Math.floor((z / size + 0.5) * cells) * cells * 2 + Math.floor((x / size + 0.5) * cells) + side * cells) * 4; return [...data.slice(i, i + 4)].map(read); };
    expect(at(10, -20)[0]).toBeGreaterThan(at(16, -20)[0]);
    expect(at(16, -20)[0]).toBeGreaterThan(0);
    expect(at(30, -20)[3]).toBe(0);
    const [east, up] = at(16, -20, 1);
    expect(east).toBeLessThan(-4);
    expect(up).toBeCloseTo(7, 1);
    lamps.set([], size, () => 0, cells);
    expect(lamps.light.visible).toBe(false);
  });
});
