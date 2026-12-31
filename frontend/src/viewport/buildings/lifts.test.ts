import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { PlayStage } from "../playStage";
import { canWalk, floorAt, lidOver } from "../playWorld";
import { advance, standing, type Walker } from "../walker";
import { raise } from "./buildings";
import { liftObjects, SHAFT } from "./lifts";
import { insideOf } from "./rooms";
import { Shape } from "./shape";

const building = (archetype: string, size: [number, number, number], params: Record<string, number | string | boolean>, turn = 0) => ({
  id: "b", label: "b", kind: "building", category: "", position: [3, 0, -4], size, rotation_y: turn, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
  asset: { engine: "p2w-assets-v1", archetype, label: "", group: "building", category: "", variant: 0, params, materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" }, triangles: 0 },
}) as unknown as SceneObject;
const flats = (floors: number, seed: number) => building("parametric_building", [18, floors * 3.1, 15], { style: "modern", roof: "flat", wall_material: "concrete", door: true, floors, window_columns: 4, window_rows: floors, seed });
const around = (object: SceneObject) => ({ objects: [object], roads: [], rivers: [], paths: [], water: { visible: false, kind: "none", level_m: 0 }, terrain: { size_m: 160, resolution: 2, heights: [0, 0, 0, 0], water_level_m: -50 } }) as unknown as Preview;

const TALL: [string, SceneObject][] = [
  ...[1, 2, 3, 4].map((seed): [string, SceneObject] => [`office ${seed}`, building("tower_glass", [18 + seed * 2, 30 + seed * 14, 16 + seed * 2], { floors: 9 + seed * 4, crown: "ring", seed }, seed * 0.8)]),
  ["small office", building("tower_glass", [13, 22, 12], { floors: 6, crown: "flat", seed: 9 })],
  ...[1, 2, 3].map((seed): [string, SceneObject] => [`tower ${seed}`, building("tower_setback", [22, 45 + seed * 20, 20], { floors: 13 + seed * 5, tiers: 3, crown: "spire", seed }, -0.6)]),
  // What the chat offers (block_chat.py), at its smallest and its widest.
  ...([["futuristic", 13.6, 14.7, 12.8, 4], ["stepped", 16, 24, 14.4, 6], ["futuristic", 46, 90, 30, 25], ["stepped", 42, 170, 39, 48]] as const).map(([style, w, h, d, floors]): [string, SceneObject] =>
    [`${style} ${w} m wide`, building("parametric_building", [w, h, d], { style, roof: "flat", wall_material: "concrete", door: true, floors, window_columns: 5, window_rows: Math.min(16, floors), seed: floors })]),
  ...[8, 12, 16].map((floors): [string, SceneObject] => [`flats of ${floors} floors`, flats(floors, floors)]),
];

const LOOK = { from: [0, 1.6, 0], way: [0, 0, -1] } as const satisfies Parameters<PlayStage["update"]>[4];
/** Somebody in Play who is sent to other places like in the studio. */
function visitor(object: SceneObject) {
  const preview = around(object);
  let walk: Walker = standing(0, 0), yaw = 0, sent = 0;
  const stage: PlayStage = new PlayStage(preview, {
    say() {}, items() {}, win() {}, trouble(text: string) { throw new Error(text); },
    sendPlayer(to) {
      const [x, y, z, way] = to!, { height, object: on } = floorAt(stage.world, x, z, y + 0.3);
      expect(on, "a floor to stand on").not.toBeNull();
      expect(canWalk({ x, z }, stage.world, undefined, height), "space to stand").toBe(true);
      [walk, yaw] = [{ ...standing(x, z), floor: height, on: on!.id }, way!];
      sent++;
    },
  }, { at: () => null, shape: () => null }, () => false, () => ({ meshes: [], glows: [] }), () => new THREE.Texture(), { draw: () => [], hide() {} }, () => ({ height: () => 0, open: () => true, way: () => null }) as never);
  const { position: [x, y, z], rotation_y } = object, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  const step = (wish: { x: number; z: number }) => { walk = stage.update(1 / 30, walk, (walk.floor ?? 0) + walk.jump.height, wish, LOOK); walk = advance(walk, wish.x, wish.z, false, 1 / 30, stage.world); };
  return {
    stage, get yaw() { return yaw; }, get sent() { return sent; }, get feet() { return (walk.floor ?? 0) - y; },
    stand(u: number, v: number, floor: number) { walk = { ...standing(x + cos * u + sin * v, z - sin * u + cos * v), floor: y + floor, on: object.id }; },
    wait(seconds: number) { for (let t = 0; t < seconds; t += 1 / 30) step({ x: 0, z: 0 }); },
    /** Walks to a place in the building's own metres. */
    go(u: number, v: number, seconds = 6) {
      const to = { x: x + cos * u + sin * v, z: z - sin * u + cos * v };
      for (let t = 0; t < seconds; t += 1 / 30) {
        const dx = to.x - walk.x, dz = to.z - walk.z, far = Math.hypot(dx, dz);
        if (far < 0.12) return true;
        step({ x: dx / far * 2.5, z: dz / far * 2.5 });
      }
      return false;
    },
  };
}

describe("lifts", () => {
  it.each(TALL)("take somebody to every stop of %s and back to the street", (_name, object) => {
    const inside = insideOf(object)!, { stops } = inside, one = visitor(object);
    expect(stops.length).toBeGreaterThan(1);
    expect(stops[stops.length - 1].roof).toBe(true);
    one.stand(stops[0].x, stops[0].z + SHAFT.d / 2 + 0.7, stops[0].floor);
    one.wait(1.2);
    expect(one.go(stops[0].x, stops[0].z), "into the lift").toBe(true);
    for (let i = 0; i < stops.length; i++) {
      const next = stops[(i + 1) % stops.length];
      one.wait(0.1);
      expect(one.stage.offer).toBe(next.name);
      expect(one.stage.use()).toBe(true);
      one.wait(1.5);
      expect(one.sent).toBe(i + 1);
      expect(one.feet).toBeCloseTo(next.floor, 1);
      // Its door opens, and whoever came up walks out and in again.
      expect(one.go(next.x, next.z + SHAFT.d / 2 + 0.7), `out at ${next.floor}`).toBe(true);
      expect(one.feet).toBeCloseTo(next.floor, 1);
      expect(one.go(next.x, next.z), "in again").toBe(true);
    }
    // They look out of the door when they get there.
    expect(Math.cos(one.yaw - object.rotation_y - Math.PI)).toBeCloseTo(1, 5);
    one.stage.dispose();
  });

  it("stop on a floor with desks and light in offices and towers", () => {
    for (const [name, object] of TALL) {
      const inside = insideOf(object)!, office = inside.storeys.flatMap(({ rooms }) => rooms).find(({ use }) => use === "office");
      expect(!!office, name).toBe(!name.startsWith("flats"));
      if (!office) continue;
      expect(office.pieces.filter(({ kind }) => kind === "desk").length).toBeGreaterThan(5);
      expect(office.lamps.length).toBeGreaterThan(1);
      expect(office.openings.filter(({ sort }) => sort === "window").length).toBeGreaterThan(7);
      // Its floor is one that the building has, high over the street and under the roof.
      const floor = inside.storeys.find(({ rooms }) => rooms.includes(office))!.floor;
      expect(floor).toBeGreaterThan(5);
      expect(floor).toBeLessThan(object.size[1] - 5);
    }
  });

  it("lead onto a roof with an edge around it, where nobody falls off and nothing is over their heads", () => {
    for (const [name, object] of TALL) {
      const inside = insideOf(object)!, stop = inside.stops[inside.stops.length - 1], { whole, y } = inside.roof!, preview = around({ ...object, position: [0, 0, 0], rotation_y: 0 }), cell = 0.25;
      const seen = new Set<string>(), list: [number, number][] = [[Math.round(stop.x / cell), Math.round((stop.z + SHAFT.d / 2 + 0.7) / cell)]];
      while (list.length) {
        const [i, j] = list.pop()!, key = `${i},${j}`, floor = floorAt(preview, i * cell, j * cell, y + 0.1).height;
        if (seen.has(key) || floor < y - 0.1 || !canWalk({ x: i * cell, z: j * cell }, preview, undefined, floor)) continue;
        seen.add(key);
        expect(i * cell > whole.x0 && i * cell < whole.x1 && j * cell > whole.z0 && j * cell < whole.z1, `${name}: on the roof`).toBe(true);
        list.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
      }
      expect(seen.size * cell * cell, name).toBeGreaterThan(40);
      expect(lidOver(preview, stop.x, stop.z + SHAFT.d / 2 + 1, y)).toBe(Infinity);
    }
  });

  it("are drawn at every stop, and are only where somebody needs one", () => {
    const shape = new Shape(), [, office] = TALL[0];
    raise(shape, office, 2);
    expect(shape.counts.inside).toBeGreaterThan(500);
    expect(liftObjects(office, insideOf(office)).map(({ label }) => label)).toEqual(expect.arrayContaining(["Take the lift up to the roof", "Take the lift down to the street"]));
    // Stairs go all the way up here.
    expect(insideOf(flats(5, 2))!.stops).toEqual([]);
    expect(insideOf(building("hall_industrial", [34, 13, 20], { bays: 4, vents: 3, chimney: true, seed: 3 }))!.stops).toEqual([]);
  });
});
