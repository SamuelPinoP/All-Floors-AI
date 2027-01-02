import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { shapeGround } from "./ground/shape";
import { groundHeight } from "./playWorld";
import { advance, JOG, SPRINT, standing, tooSteep, type Walker } from "./walker";

const SIDE = 81;
const world = (height: (x: number) => number, objects: SceneObject[] = []) => ({
  terrain: { size_m: 80, resolution: SIDE, heights: Array.from({ length: SIDE * SIDE }, (_, i) => height(i % SIDE - 40)),
    water_level_m: -100, relief_m: 10, preset: "flat", seed: 1 },
  water: { visible: false, kind: "none", level_m: 0 }, objects, roads: [], rivers: [],
}) as unknown as Preview;
const run = (walker: Walker, seconds: number, vx: number, vz: number, preview: Preview, fps = 60) => {
  for (let i = 0; i < seconds * fps; i++) walker = advance(walker, vx, vz, false, 1 / fps, preview);
  return walker;
};

describe("walking", () => {
  it("speeds up and slows down instead of starting at full speed", () => {
    const flat = world(() => 0), first = advance(standing(0, 0), JOG, 0, false, 1 / 60, flat);
    expect(first.vx).toBeGreaterThan(0);
    expect(first.vx).toBeLessThan(JOG / 3);
    const going = run(first, 1, JOG, 0, flat);
    expect(going.vx).toBeCloseTo(JOG, 1);
    const stopping = advance(going, 0, 0, false, 1 / 60, flat);
    expect(stopping.vx).toBeGreaterThan(JOG / 2);
    expect(run(stopping, 1, 0, 0, flat).vx).toBe(0);
  });

  it("covers the same ground at any frame rate", () => {
    const flat = world(() => 0), slow = run(standing(-20, 0), 2, SPRINT, 0, flat, 20), fast = run(standing(-20, 0), 2, SPRINT, 0, flat, 144);
    expect(Math.abs(slow.x - fast.x)).toBeLessThan(0.35);
  });

  it("goes on where the land does, past the edge of the world, to all four sides", () => {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const flat = world(() => 0);
      expect(Math.hypot(run(standing(0, 0), 8, x * SPRINT, z * SPRINT, flat).x, 0)).toBeLessThan(40);
      shapeGround(flat).beyond = { height: (px, pz) => Math.max(0, Math.max(Math.abs(px), Math.abs(pz)) - 40) * 0.3, reach: 60 };
      const out = run(standing(0, 0), 8, x * SPRINT, z * SPRINT, flat), away = Math.abs(out.x * x + out.z * z);
      expect(away).toBeGreaterThan(55);
      expect(out.floor).toBeCloseTo((away - 40) * 0.3, 1);
      const end = run(out, 12, x * SPRINT, z * SPRINT, flat);
      expect(Math.abs(end.x * x + end.z * z)).toBeLessThanOrEqual(100);
      // A hill too steep to climb stops them as it does inside.
      shapeGround(flat).beyond = { height: (px) => Math.max(0, Math.abs(px) - 45) * 3, reach: 60 };
      if (x) expect(Math.abs(run(standing(0, 0), 10, x * SPRINT, 0, flat).x)).toBeLessThan(46);
    }
  });

  it("slides along a wall", () => {
    const wall = { id: "w", label: "w", kind: "building", category: "", position: [5, 0, 0], size: [2, 5, 60], rotation_y: 0, color: "", accent: "", emissive: 0 } as SceneObject;
    const end = run(standing(0, 0), 3, 3, 3, world(() => 0, [wall]));
    expect(end.x).toBeLessThan(3.7);
    expect(end.x).toBeGreaterThan(3.2);
    expect(end.z).toBeGreaterThan(7);
  });

  it("walks up a hill, but stops below a cliff", () => {
    const hill = world((x) => Math.max(0, x) * 0.6), cliff = world((x) => Math.max(0, x - 5) * 2.5);
    expect(run(standing(0, 0), 4, JOG, 0, hill).x).toBeGreaterThan(12);
    expect(run(standing(0, 0), 4, JOG, 0, cliff).x).toBeLessThan(5.1);
  });

  it("knows when a slope is what stops somebody, and not a wall or nothing at all", () => {
    const hill = world((x) => Math.max(0, x) * 0.6), cliff = world((x) => Math.max(0, x - 5) * 2.5), below = run(standing(0, 0), 4, JOG, 0, cliff);
    expect(tooSteep(below, JOG, 0, cliff)).toBe(true);
    expect(tooSteep(below, -JOG, 0, cliff)).toBe(false);
    expect(tooSteep(below, 0, 0, cliff)).toBe(false);
    expect(tooSteep(run(standing(0, 0), 4, JOG, 0, hill), JOG, 0, hill)).toBe(false);
    expect(tooSteep(standing(0, 0), JOG, 0, world(() => 0))).toBe(false);
  });

  it("falls off an edge instead of snapping down", () => {
    const edge = world((x) => x > 0 ? 0 : 8), heights: number[] = [];
    let walker = standing(-3, 0);
    for (let i = 0; i < 180; i++) {
      const before = groundHeight(edge.terrain, walker.x, 0) + walker.jump.height;
      walker = advance(walker, JOG, 0, false, 1 / 60, edge);
      heights.push(before - groundHeight(edge.terrain, walker.x, 0) - walker.jump.height);
    }
    expect(walker.x).toBeGreaterThan(3);
    expect(walker.jump.height).toBe(0);
    expect(Math.max(...heights)).toBeLessThan(0.35);
  });

  it("jumps, and carries its speed through the air", () => {
    const flat = world(() => 0);
    let walker = advance(run(standing(0, 0), 1, JOG, 0, flat), JOG, 0, true, 1 / 60, flat);
    const from = walker.x;
    walker = run(walker, 0.25, 0, 0, flat);
    expect(walker.jump.height).toBeGreaterThan(0.3);
    expect(walker.x - from).toBeGreaterThan(0.7);
  });

  const box = (id: string, x: number, height: number, size = 4, y = 0) => ({ id, label: id, kind: "prop", category: "", asset: { archetype: "block", params: {}, materials: {} },
    position: [x, y, 0], size: [size, height, 8], rotation_y: 0, color: "", accent: "", emissive: 0 }) as unknown as SceneObject;
  const feet = (walker: Walker) => walker.floor! + walker.jump.height;

  it("steps up onto something low and down again, without falling", () => {
    const step = world(() => 0, [box("step", 5, 0.4)]);
    let walker = run(standing(0, 0), 1, JOG, 0, step), highest = 0, fell = false;
    for (let i = 0; i < 120; i++) {
      walker = advance(walker, JOG, 0, false, 1 / 60, step);
      highest = Math.max(highest, feet(walker));
      fell ||= walker.jump.height > 0;
    }
    expect(highest).toBeCloseTo(0.4);
    expect(walker.x).toBeGreaterThan(8);
    expect([feet(walker), fell]).toEqual([0, false]);
  });

  it("stops at a crate, but can jump onto it and fall off the other side", () => {
    const crate = world(() => 0, [box("crate", 5, 1.2)]);
    expect(run(standing(0, 0), 2, JOG, 0, crate).x).toBeLessThan(2.7);
    let walker = run(standing(0, 0), 0.45, JOG, 0, crate), stood = false, fell = false;
    for (let i = 0; i < 180; i++) {
      walker = advance(walker, JOG, 0, i === 0, 1 / 60, crate);
      stood ||= walker.on === "crate" && walker.jump.height === 0;
      fell ||= stood && walker.on === null && walker.jump.height > 0.5;
    }
    expect([stood, fell]).toEqual([true, true]);
    expect(walker.x).toBeGreaterThan(8);
    expect(feet(walker)).toBe(0);
  });

  it("walks under something that hangs high enough", () => {
    expect(run(standing(0, 0), 3, JOG, 0, world(() => 0, [box("arch", 5, 1, 4, 2)])).x).toBeGreaterThan(9);
    expect(run(standing(0, 0), 3, JOG, 0, world(() => 0, [box("beam", 5, 1, 4, 1)])).x).toBeLessThan(2.7);
  });

  it("rides a lift up and down", () => {
    let walker = standing(5, 0);
    const heights: number[] = [];
    for (let i = 0; i < 240; i++) {
      const y = 3 * (1 - Math.abs(i / 120 - 1));
      walker = advance(walker, 0, 0, false, 1 / 60, world(() => 0, [box("lift", 5, 0.2, 4, y)]));
      heights.push(feet(walker) - y - 0.2);
      expect(walker.on).toBe("lift");
    }
    expect(Math.max(...heights.map(Math.abs))).toBeLessThan(0.001);
  });

  it("can walk away from a door that closed on it", () => {
    expect(run(standing(5, 0), 2, JOG, 0, world(() => 0, [box("door", 5, 3, 1)])).x).toBeGreaterThan(9);
  });
});
