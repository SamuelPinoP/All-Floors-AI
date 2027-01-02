import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { meetingView, openingView } from "./playStart";
import { canWalk, groundHeight } from "./playWorld";
import { hitsRock, rocksOf } from "./scenery/rockPlaces";

const SIDE = 41, SIZE = 400;
function world(height: (x: number, z: number) => number, objects: SceneObject[] = [], sea: number | null = null): Preview {
  const heights = Array.from({ length: SIDE * SIDE }, (_, i) => height((i % SIDE / (SIDE - 1) - 0.5) * SIZE, (Math.floor(i / SIDE) / (SIDE - 1) - 0.5) * SIZE));
  return {
    terrain: { size_m: SIZE, resolution: SIDE, heights, water_level_m: sea ?? -50, relief_m: 60, preset: "flat", seed: 1 },
    water: { visible: sea !== null, kind: "sea", level_m: sea ?? -50 }, objects, roads: [], rivers: [],
  } as unknown as Preview;
}
const thing = (id: string, kind: SceneObject["kind"], x: number, z: number, size: [number, number, number]): SceneObject => ({
  id, label: id, kind, category: "", position: [x, 0, z], size, rotation_y: 0, color: "#ffffff", accent: "#ffffff", emissive: 0,
});
const ahead = (view: { yaw: number }) => ({ x: -Math.sin(view.yaw), z: -Math.cos(view.yaw) });

describe("the first view of Play", () => {
  it("starts on dry, level, open ground", () => {
    const trees = Array.from({ length: 60 }, (_, i) => thing(`tree${i}`, "tree", Math.sin(i * 7.3) * 180, Math.cos(i * 3.1) * 180, [6, 12, 6]));
    const preview = world((x, z) => 30 * Math.sin(x / 60) * Math.cos(z / 50), trees, -4);
    const view = openingView(preview)!;
    expect(canWalk(view, preview)).toBe(true);
    const here = groundHeight(preview.terrain, view.x, view.z);
    expect(here).toBeGreaterThan(-4);
    for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]]) {
      expect(Math.abs(groundHeight(preview.terrain, view.x + dx, view.z + dz) - here)).toBeLessThan(0.9);
    }
    for (const tree of trees) expect(Math.hypot(tree.position[0] - view.x, tree.position[2] - view.z)).toBeGreaterThan(3);
  });

  it("looks toward the mountain, not away from it", () => {
    const view = openingView(world((x) => Math.max(0, x - 60) * 0.5))!;
    expect(ahead(view).x).toBeGreaterThan(0.3);
  });

  it("looks at the town when there is one", () => {
    const town = Array.from({ length: 12 }, (_, i) => thing(`house${i}`, "building", -60 + (i % 4) * 40, -40 + Math.floor(i / 4) * 40, [14, 12, 14]));
    const view = openingView(world(() => 0, town))!, way = ahead(view);
    const inView = town.filter(({ position: [x, , z] }) => ((x - view.x) * way.x + (z - view.z) * way.z) / Math.hypot(x - view.x, z - view.z) > 0.75);
    expect(inView.length).toBeGreaterThan(2);
  });

  it("starts on a street when the town has one", () => {
    const town = Array.from({ length: 12 }, (_, i) => thing(`house${i}`, "building", -75 + (i % 6) * 30, i < 6 ? -22 : 22, [14, 12, 14]));
    const street = { id: "s", label: "Street 1", width_m: 8, points: Array.from({ length: 21 }, (_, i) => [-150 + i * 15, 0.1, 0] as [number, number, number]) };
    const view = openingView({ ...world(() => 0, town), roads: [street] })!;
    expect(Math.abs(view.z)).toBeLessThan(6);
    expect(Math.abs(view.x)).toBeLessThan(130);
  });

  it("starts beside the river at the bottom of a gorge, looking along it", () => {
    // A gorge through a plateau with a table mountain on it, which is a fine view too.
    const gorge = world((x, z) => Math.min(70, Math.max(0, Math.abs(z) - 45) * 2.2) + (x > 120 && z > 130 ? 30 : 0));
    const river = { id: "r", label: "River", width_m: 20, points: Array.from({ length: 41 }, (_, i) => [-200 + i * 10, -0.4, 0] as [number, number, number]) };
    const view = openingView({ ...gorge, rivers: [river] } as unknown as Preview)!;
    expect(Math.abs(view.z)).toBeGreaterThan(10);
    expect(Math.abs(view.z)).toBeLessThan(40);
    expect(Math.abs(ahead(view).x)).toBeGreaterThan(0.8);
  });

  it("keeps the camera behind the player out of walls", () => {
    const wall = Array.from({ length: 30 }, (_, i) => thing(`wall${i}`, "building", (i % 6) * 60 - 150, Math.floor(i / 6) * 60 - 120, [40, 9, 40]));
    const view = openingView(world(() => 0, wall))!, way = ahead(view);
    expect(canWalk({ x: view.x - way.x * 4.6, z: view.z - way.z * 4.6 }, world(() => 0, wall))).toBe(true);
  });

  it("has nowhere to start under water", () => {
    expect(openingView(world(() => -10, [], 0))).toBeNull();
  });

  it("has a large rock in the picture where a mountain world has some, and none in the way", () => {
    const preview = world((x, z) => 40 * Math.sin(x / 45) * Math.cos(z / 40)), view = openingView(preview)!, way = ahead(view);
    const shown = rocksOf(preview).filter(({ x, z, size }) => {
      const away = Math.hypot(x - view.x, z - view.z);
      return size > 0.8 && away < 80 && ((x - view.x) * way.x + (z - view.z) * way.z) / away > 0.75;
    });
    expect(shown.length).toBeGreaterThan(0);
    expect(hitsRock({ x: view.x - way.x * 4.6, z: view.z - way.z * 4.6 }, preview, 0.5)).toBe(false);
  });
});

describe("the first view of an enemy that somebody wants to meet", () => {
  const wolf = (x: number, z: number, turn = 0): SceneObject => ({ ...thing("wolf", "prop", x, z, [0.45, 0.95, 1.6]), prop_kind: "creature", rotation_y: turn, parts: { foe: { health: 90 } } });
  const sees = (view: { x: number; z: number; yaw: number }, { position: [x, , z] }: SceneObject) => { const way = ahead(view), away = Math.hypot(x - view.x, z - view.z); return [away, ((x - view.x) * way.x + (z - view.z) * way.z) / away]; };

  it("is in front of it, a few steps away, and looks at it, wherever it stands", () => {
    for (const enemy of [wolf(0, 0), wolf(-120, 90, 2), wolf(60, -150, -1.1)]) {
      const view = meetingView(world(() => 0, [enemy]), enemy)!, [away, straight] = sees(view, enemy);
      expect(away).toBeGreaterThan(8);
      expect(away).toBeLessThan(22);
      expect(straight).toBeCloseTo(1, 5);
      expect(Math.sin(enemy.rotation_y) * (view.x - enemy.position[0]) + Math.cos(enemy.rotation_y) * (view.z - enemy.position[2])).toBeCloseTo(away, 3);
    }
  });

  it("goes round to another side when a house stands in front of it", () => {
    const enemy = wolf(0, 0), house = thing("house", "building", 0, 9, [14, 8, 10]), preview = world(() => 0, [enemy, house]), view = meetingView(preview, enemy)!;
    expect(canWalk(view, preview)).toBe(true);
    expect(view.z).toBeLessThan(9);
    expect(sees(view, enemy)[1]).toBeCloseTo(1, 5);
  });

  it("is nowhere when it stands in the sea, and Play begins where it always does", () => {
    const enemy = wolf(0, 0);
    expect(meetingView(world((x, z) => (Math.hypot(x, z) < 90 ? -9 : 4), [enemy], 0), enemy)).toBeNull();
  });
});
