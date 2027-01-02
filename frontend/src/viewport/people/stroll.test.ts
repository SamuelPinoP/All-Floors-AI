import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { hitsObject } from "../playWorld";
import { Ground, type Spot } from "./ground";
import { dice } from "./recipe";
import { Stroller, type Route } from "./stroll";
import { legs } from "../../lib/people";

const house = (id: string, x: number, z: number, turn = 0): SceneObject => ({
  id, label: id, kind: "building", category: "Buildings", position: [x, 0, z], size: [9, 6, 7], rotation_y: turn, color: "#ffffff", accent: "#ffffff", emissive: 0,
});
const HOUSES = [house("a", -14, -12), house("b", 0, -14, 0.4), house("c", 15, -10), house("d", -13, 12, 0.2), house("e", 2, 14), house("f", 16, 11, -0.5), house("g", 0, 0)];
const village = (change: Partial<Preview> = {}) => ({
  terrain: { size_m: 80, resolution: 3, relief_m: 0, heights: [0, 0, 0, 0, 0, 0, 0, 0, 0], water_level_m: -5 },
  water: { visible: false, level_m: -5, color: "#2c7f91", roughness: 0.1 }, rivers: [], roads: [], paths: [], objects: HOUSES, ...change,
}) as unknown as Preview;

const walker = (id: string, from: Spot, route: Route | null) => new Stroller(...from, 0, 1.3, route, dice(id));

describe("walking", () => {
  it("sends twenty people across the village and back, through nobody and nothing", () => {
    const ground = new Ground(village()), homes = Array.from({ length: 20 }, (_, i): Spot => [i % 2 ? 32 : -32, -28 + Math.floor(i / 2) * 6]);
    const people = homes.map((home, i) => walker(`p${i}`, home, { points: [home, [-home[0], -home[1]]], ends: "back" }));
    const there = new Set<number>(), back = new Set<number>();
    let closest = Infinity, walls = 0;
    for (let frame = 0; frame < 60 * 200 && back.size < 20; frame++) {
      people.forEach((person, i) => {
        person.walk(1 / 60, ground, homes[i], people);
        if (HOUSES.some((object) => hitsObject(person, object, 0.1))) walls++;
        if (Math.hypot(person.x + homes[i][0], person.z + homes[i][1]) < 0.6) there.add(i);
        if (there.has(i) && Math.hypot(person.x - homes[i][0], person.z - homes[i][1]) < 0.6) back.add(i);
        for (const other of people.slice(i + 1)) closest = Math.min(closest, Math.hypot(person.x - other.x, person.z - other.z));
      });
    }
    expect(walls).toBe(0);
    expect(there.size).toBe(20);
    expect(back.size).toBe(20);
    // Two people side by side are about this far apart.
    expect(closest).toBeGreaterThan(0.5);
  }, 20_000);

  it("goes round again, or stays at the last stop", () => {
    const ground = new Ground(village({ objects: [] })), points: Spot[] = [[0, 0], [5, 0], [5, 5]];
    const visits = (ends: Route["ends"], seconds: number) => {
      const person = walker("one", [0, 0], { points, ends }), order: number[] = [];
      for (let frame = 0; frame < 60 * seconds; frame++) {
        person.walk(1 / 60, ground, [0, 0], [person]);
        const at = points.findIndex(([x, z]) => Math.hypot(person.x - x, person.z - z) < 0.5);
        if (at >= 0 && order.at(-1) !== at) order.push(at);
      }
      return { order, person };
    };
    expect(visits("round", 60).order.slice(0, 6)).toEqual([0, 1, 2, 0, 1, 2]);
    expect(visits("back", 60).order.slice(0, 6)).toEqual([0, 1, 2, 1, 0, 1]);
    const stayed = visits("stop", 60);
    expect(stayed.order).toEqual([0, 1, 2]);
    expect(stayed.person.speed).toBe(0);
  });

  it("strolls near home, with breaks", () => {
    const ground = new Ground(village()), person = walker("s", [-30, 0], null);
    let far = 0, still = 0, moved = 0;
    for (let frame = 0; frame < 60 * 180; frame++) {
      person.walk(1 / 60, ground, [-30, 0], []);
      far = Math.max(far, Math.hypot(person.x + 30, person.z));
      if (person.speed) moved++; else still++;
    }
    expect(moved).toBeGreaterThan(60 * 30);
    expect(still).toBeGreaterThan(60 * 5);
    expect(far).toBeLessThan(80);
  });

  it("doesn't walk into somebody who stands in the way", () => {
    const ground = new Ground(village({ objects: [] })), person = walker("w", [0, 0], { points: [[0, 0], [10, 0]], ends: "stop" });
    let closest = Infinity;
    for (let frame = 0; frame < 60 * 20; frame++) {
      person.walk(1 / 60, ground, [0, 0], [{ x: 5, z: 0, vx: 0, vz: 0 }]);
      closest = Math.min(closest, Math.hypot(person.x - 5, person.z));
    }
    expect(closest).toBeGreaterThan(0.5);
    expect(person.x).toBeCloseTo(10, 0);
  });

  it("steps round a fallen trunk", () => {
    const trunk = Array.from({ length: 13 }, (_, i) => ({ x: (i - 6) * 0.45, z: 0, reach: 0.26 })), ground = new Ground(village({ objects: [] }), trunk);
    const way = ground.way([0, -4], [0, 4])!;
    expect(ground.open(0, 0)).toBe(false);
    expect(way.length).toBeGreaterThan(2);
    expect(Math.max(...way.map(([x]) => Math.abs(x)))).toBeGreaterThan(2.9);
  });

  it("knows at once when there is no way", () => {
    const wall = (id: string, x: number, z: number, w: number, d: number) => ({ ...house(id, x, z), size: [w, 3, d] }) as SceneObject;
    const yard = new Ground(village({ objects: [wall("n", 0, -15, 31, 1), wall("s", 0, 15, 31, 1), wall("w", -15, 0, 1, 31), wall("e", 15, 0, 1, 31)] }));
    expect(yard.way([30, 0], [0, 0])).toBeNull();
    // Just inside the wall still means just outside it for someone who is there.
    expect(yard.way([30, 0], [12, 0])!.at(-1)![0]).toBeGreaterThan(15);
  });

  it("stays on this side of water that has no bridge, and takes the road's edge when there is one", () => {
    const river = { points: [[-40, 0, 0], [40, 0, 0]], width_m: 6 };
    const wet = new Ground(village({ objects: [], roads: [{ points: [[-10, 0, -40], [-10, 0, 40]], width_m: 6 }], rivers: [river] } as never));
    const way = wet.way([10, -20], [10, 20])!;
    // It is quicker to go round by the road than to wade.
    expect(Math.min(...way.map(([x]) => x))).toBeLessThan(-5);
    expect(wet.paved(-6, 20)).toBe(true);
  });

  it("draws the way home only for those who go round", () => {
    const person = (route_ends: Route["ends"]) => ({ position: [1, 0, 2], person: { route: [[5, 5], [9, 2]], route_ends } }) as unknown as SceneObject;
    expect(legs(person("back"))).toEqual([[[1, 2], [5, 5]], [[5, 5], [9, 2]]]);
    expect(legs(person("round")).at(-1)).toEqual([[9, 2], [1, 2]]);
  });
});
