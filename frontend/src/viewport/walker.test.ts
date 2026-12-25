import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { groundHeight } from "./playWorld";
import { advance, JOG, SPRINT, standing, type Walker } from "./walker";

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
});
