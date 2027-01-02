import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Preview, SceneObject } from "../../types";
import { groundUse } from "../groundUse";
import { advance, standing } from "../walker";
import { WildBlocks, wildThings, type WildKind, type WildThing } from "./places";
import { cactus, wildShape } from "./shapes";

const SIZE = 200, N = 101;
type Land = { height?: (x: number, z: number) => number; objects?: SceneObject[]; preset?: string; theme?: string; sea?: number; cover?: number[]; roads?: Preview["roads"]; rivers?: Preview["rivers"] };

function world({ height = () => 5, objects = [], preset = "hills", theme = "natural", sea, cover = [255, 0, 0, 0], roads = [], rivers = [] }: Land = {}) {
  const heights = Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2));
  const preview = {
    theme, objects, roads, rivers, terrain: { size_m: SIZE, resolution: N, heights, preset, seed: 7, water_level_m: sea ?? 0 },
    water: sea === undefined ? { visible: false, kind: "none", level_m: 0 } : { visible: true, kind: "sea", level_m: sea },
  } as unknown as Preview;
  const map = new Uint8Array(N * N * 4).map((_, i) => cover[i % 4]);
  return { preview, things: wildThings(preview, { cover: map, use: groundUse(preview) }) };
}
const tree = (x: number, z: number) => ({ id: `${x} ${z}`, kind: "tree", species: "pine", position: [x, 5, z], size: [4, 12, 4], rotation_y: 0 }) as unknown as SceneObject;
const wood = Array.from({ length: 150 }, (_, i) => tree(-70 + (i % 15) * 6 + (i * 7 % 5), -40 + Math.floor(i / 15) * 7 + (i * 3 % 4)));
const of = (things: WildThing[], kind: WildKind) => things.filter((thing) => thing.kind === kind);

describe("where wild things lie", () => {
  it("puts the same things in the same world", () => {
    expect(world({ objects: wood }).things).toEqual(world({ objects: wood }).things);
    expect(world({ objects: wood }).things.length).toBeGreaterThan(20);
  });

  it("drops trunks and stumps in woods and nowhere else", () => {
    const { things } = world({ objects: wood }), fallen = [...of(things, "log"), ...of(things, "stump"), ...of(things, "branch")];
    expect(fallen.length).toBeGreaterThan(3);
    for (const thing of fallen) expect(wood.filter((other) => Math.hypot(other.position[0] - thing.x, other.position[2] - thing.z) < 14).length).toBeGreaterThan(1);
    expect(of(world().things, "log")).toHaveLength(0);
  });

  it("has young trees at the rim of a wood, children of the trees around them (#382)", () => {
    const mixed = wood.map((object, i) => ({ ...object, species: undefined, asset: { archetype: i % 2 ? "oak_tree" : "birch_tree", materials: {} } })) as unknown as SceneObject[];
    const young = of(world({ objects: mixed }).things, "sapling"), around = ({ x, z }: WildThing, metres: number) => mixed.filter((other) => Math.hypot(other.position[0] - x, other.position[2] - z) < metres).length;
    expect(young.length).toBeGreaterThan(3);
    for (const thing of young) {
      expect(["oak", "birch"]).toContain(thing.tree);
      expect(thing.size).toBeGreaterThan(1);
      expect(thing.size).toBeLessThan(3.8);
      expect(around(thing, 14)).toBeGreaterThan(0);
      expect(around(thing, 2.1)).toBe(0);
    }
    // In the heart of a wood it is too dark for them.
    const heart = mixed.reduce((most, { position: [x, , z] }) => Math.max(most, around({ x, z } as WildThing, 14)), 0);
    expect(young.reduce((sum, thing) => sum + around(thing, 14), 0) / young.length).toBeLessThan(heart * 0.7);
    expect(of(world().things, "sapling")).toHaveLength(0);
  });

  it("leaves no broken branches under palms, which have none to lose", () => {
    const palms = wood.map((object) => ({ ...object, species: "palm" })) as SceneObject[];
    expect(of(world({ objects: wood }).things, "branch").length).toBeGreaterThan(3);
    expect(of(world({ objects: palms }).things, "branch")).toHaveLength(0);
  });

  it("leaves roads, buildings and river beds free", () => {
    const house = { id: "h", kind: "building", position: [0, 5, 0], size: [40, 8, 30], rotation_y: 0.4 } as unknown as SceneObject;
    const roads = [{ id: "r", width_m: 8, points: [[-100, 5, 50], [100, 5, 50]] }] as unknown as Preview["roads"];
    const rivers = [{ id: "w", width_m: 12, points: [[-100, 5, -60], [100, 5, -60]] }] as unknown as Preview["rivers"];
    const { things } = world({ objects: [house], roads, rivers, cover: [255, 0, 0, 0] });
    expect(things.length).toBeGreaterThan(40);
    for (const { x, z } of things) {
      expect(Math.abs(z - 50)).toBeGreaterThan(4);
      expect(Math.abs(z + 60)).toBeGreaterThan(6);
      expect(Math.hypot(x, z)).toBeGreaterThan(15);
    }
  });

  it("follows the country: cacti in canyons, driftwood on beaches, nothing in paved cities", () => {
    const dry = world({ preset: "canyon", cover: [0, 255, 0, 0] }).things;
    expect(of(dry, "cactus").length).toBeGreaterThan(5);
    const beach = world({ height: (x) => x * 0.1, sea: 0, cover: [0, 255, 0, 0] }).things, drift = of(beach, "driftwood");
    expect(drift.length).toBeGreaterThan(0);
    for (const { y } of drift) { expect(y).toBeGreaterThan(0.3); expect(y).toBeLessThan(2.3); }
    for (const { y } of beach) expect(y).toBeGreaterThan(0);
    expect(of(beach, "cactus")).toHaveLength(0);
    expect(world({ theme: "cyberpunk", objects: wood }).things).toHaveLength(0);
  });
});

describe("walking among them", () => {
  const thing = (kind: WildKind, more: Partial<WildThing>) => ({ kind, shape: 0, tone: 0.5, x: 0, y: 5, z: 0, turn: 0, size: 2, tree: "pine", up: [0, 1, 0], ...more }) as WildThing;

  it("stops at a trunk along its whole length, but not beyond it", () => {
    const blocks = new WildBlocks([thing("log", { size: 6, turn: 0.7 })]), at = (along: number, aside: number) => blocks.at({ x: Math.cos(0.7) * along + Math.sin(0.7) * aside, z: -Math.sin(0.7) * along + Math.cos(0.7) * aside });
    for (let along = -2.9; along <= 2.9; along += 0.1) expect(at(along, 0.2)).toBe(true);
    expect(at(3.6, 0)).toBe(false);
    expect(at(0, 0.9)).toBe(false);
  });

  it("lets somebody jump onto a trunk, walk along it, jump over it, and step over a thin one", () => {
    const { preview } = world(), go = (kind: WildKind, jumpAt: number, seconds = 4) => {
      const blocks = new WildBlocks([thing(kind, { x: 3, size: 6, turn: Math.PI / 2 })]);
      const blocked = Object.assign((point: { x: number; z: number }, over?: number) => blocks.at(point, undefined, over), { top: (point: { x: number; z: number }) => blocks.top(point) });
      let walker = standing(0, 0), highest = 0;
      const start = advance(walker, 0, 0, false, 1 / 60, preview, blocked).floor!;
      for (let i = 0; i < seconds * 60; i++) {
        walker = advance(walker, 4, 0, walker.x > jumpAt && walker.x < jumpAt + 0.3, 1 / 60, preview, blocked);
        highest = Math.max(highest, walker.floor! - start);
      }
      return { x: walker.x, highest, blocked, start };
    };
    expect(go("log", 99).x).toBeLessThan(2.4);
    expect(go("log", 1.6).x).toBeGreaterThan(8);
    expect(go("driftwood", 99).x).toBeGreaterThan(8);
    // Standing on it, and along it to its end.
    const { blocked, start } = go("log", 99);
    let on: ReturnType<typeof standing> = { ...standing(3, 0), floor: start + 0.52 };
    for (let i = 0; i < 40; i++) on = advance(on, 0, 3, false, 1 / 60, preview, blocked);
    expect(on.floor! - start).toBeCloseTo(0.52, 1);
    expect(on.z).toBeGreaterThan(1);
    for (let i = 0; i < 120; i++) on = advance(on, 0, 3, false, 1 / 60, preview, blocked);
    expect(on.floor! - start).toBeLessThan(0.2);
  });

  it("can't be walked through, and bushes and branches can", () => {
    const { preview } = world(), walk = (kind: WildKind) => {
      const blocks = new WildBlocks([thing(kind, { x: 3 })]);
      let walker = standing(0, 0);
      for (let i = 0; i < 120; i++) walker = advance(walker, 4, 0, false, 1 / 30, preview, (point) => blocks.at(point));
      return walker.x;
    };
    expect(walk("stump")).toBeLessThan(2.4);
    expect(walk("bush")).toBeGreaterThan(8);
    expect(walk("branch")).toBeGreaterThan(8);
    // A young tree that is taller than people has a stem that holds them.
    expect(walk("sapling")).toBeLessThan(2.7);
  });
});

describe("the shapes of wild things", () => {
  const box = (geometry: THREE.BufferGeometry) => { geometry.computeBoundingBox(); return geometry.boundingBox!.getSize(new THREE.Vector3()); };

  it("are whole, about the right size, and simpler further away", () => {
    for (const kind of ["log", "palm", "stump", "driftwood", "cactus", "barrel"] as const) for (const variant of [0, 1, 2]) {
      const counts = ([0, 1, 2] as const).map((detail) => {
        const geometry = wildShape(kind, variant, detail);
        for (const name of ["position", "normal"]) expect(Array.from(geometry.getAttribute(name).array).every(Number.isFinite), `${kind} ${name}`).toBe(true);
        expect(geometry.getAttribute("cut").count).toBe(geometry.getAttribute("position").count);
        return geometry.index!.count / 3;
      });
      expect(counts[0], kind).toBeGreaterThan(counts[1]);
      expect(counts[1], kind).toBeGreaterThan(counts[2]);
      expect(counts[2], kind).toBeLessThan(200);
      const near = box(wildShape(kind, variant, 0)), far = box(wildShape(kind, variant, 2));
      expect(near.distanceTo(far) / near.length(), `${kind} ${variant}`).toBeLessThan(0.3);
    }
  });

  it("have skin that faces outwards", () => {
    for (const geometry of [cactus(() => 0.5, 0, true)]) {
      const at = geometry.getAttribute("position"), normal = geometry.getAttribute("normal"), middle = new THREE.Vector3(0, box(geometry).y * 0.4, 0);
      let outwards = 0;
      for (let i = 0; i < at.count; i++) if (new THREE.Vector3().fromBufferAttribute(at, i).sub(middle).dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > 0) outwards += 1;
      expect(outwards / at.count).toBeGreaterThan(0.95);
    }
  });
});
