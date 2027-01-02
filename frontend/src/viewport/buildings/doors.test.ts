import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GameWorld } from "../../engine/gameWorld";
import type { Preview, SceneObject } from "../../types";
import { onSolidGround } from "../ground/pads";
import { FollowCamera } from "../followCamera";
import { PlayStage } from "../playStage";
import { canWalk, groundHeight, lidOver } from "../playWorld";
import { advance, standing, type Walker } from "../walker";
import { raise } from "./buildings";
import { doorObjects, doorOf, leavesOf } from "./doors";
import { frameOf, insideOf, roomAt, type Inside } from "./rooms";
import { BuildingModels, PlainWalls } from "./models";
import { planOf } from "./plan";
import { Shape } from "./shape";

function building(archetype: string, size: [number, number, number], params: Record<string, number | string | boolean>, more: Partial<SceneObject> = {}): SceneObject {
  return {
    id: "b", label: "b", kind: "building", category: "", position: [0, 0, 0], size, rotation_y: 0, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
    asset: { engine: "p2w-assets-v1", archetype, label: "", group: "building", category: "", variant: 0, params, materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" }, triangles: 0 }, ...more,
  } as SceneObject;
}
const custom = (size: [number, number, number], params: Record<string, number | string | boolean>) => building("parametric_building", size, { style: "modern", roof: "flat", wall_material: "concrete", door: true, ...params });
const classic = { style: "classic", roof: "gable" };

/** Every kind of building the app makes, each in a few sizes. */
const EVERY: [string, SceneObject][] = [
  ...[1, 2, 3, 4, 5].map((seed): [string, SceneObject] => [`house ${seed}`, custom([9 + seed * 1.5, 7.5, 8 + seed], { ...classic, roof: seed % 3 ? "gable" : "hip", floors: 2, window_columns: 3, window_rows: 2, seed })]),
  ...["gable", "hip"].map((roof, i): [string, SceneObject] => [`scary ${roof} manor`, custom([20, 10.5, 13], { style: "classic", roof, mood: "spooky", surprise: i ? "chest" : "crystal", floors: 1, window_columns: 6, window_rows: 1, seed: 21 + i })]),
  ["cottage", custom([6, 3.6, 5], { ...classic, floors: 1, window_columns: 2, window_rows: 1, seed: 8 })],
  ["shed", custom([3, 2.7, 3], { ...classic, floors: 1, window_columns: 1, window_rows: 1, seed: 4 })],
  ["garden room", custom([4, 3, 3], { floors: 1, window_columns: 1, window_rows: 1, seed: 4 })],
  ["small workshop", custom([4, 3.2, 4], { style: "industrial", roof: "flat", floors: 1, window_columns: 1, window_rows: 1, seed: 2 })],
  ["flats with low floors", custom([14, 12, 12], { floors: 6, window_columns: 3, window_rows: 6, seed: 4 })],
  ["narrow house", custom([8, 11, 12.5], { ...classic, floors: 4, window_columns: 2, window_rows: 4, seed: 5 })],
  ["10 feet tall", custom([10, 3.048, 8], { floors: 1, window_columns: 3, window_rows: 1, seed: 9 })],
  ...[3, 4].map((seed): [string, SceneObject] => [`villa ${seed}`, custom([14, 6.4, 11], { floors: 2, window_columns: 4, window_rows: 2, seed })]),
  ...[2, 6, 7].map((seed): [string, SceneObject] => [`apartments ${seed}`, custom([18, 21, 15], { floors: 7, window_columns: 3 + seed % 3, window_rows: 7, seed })]),
  ["old apartments", custom([18, 21, 15], { style: "classic", roof: "hip", floors: 7, window_columns: 4, window_rows: 7, seed: 2 })],
  ["office", building("tower_glass", [22, 70, 20], { floors: 20, crown: "ring", seed: 1 })],
  ["tower", building("tower_setback", [24, 90, 22], { floors: 26, tiers: 3, crown: "spire", seed: 1 })],
  ["slab", building("slab_residential", [24, 26, 15], { floors: 8, seed: 3 })],
  ["hall", building("hall_industrial", [34, 13, 20], { bays: 4, vents: 3, chimney: true, seed: 3 })],
  ["works", custom([18, 16, 12], { style: "industrial", roof: "shed", wall_material: "brick", floors: 4, window_columns: 5, window_rows: 3, seed: 3 })],
  ["pavilion", building("pavilion", [10, 5, 8], { chimney: true, seed: 6 })],
  ["old project", { ...building("x", [16, 40, 14], {}), asset: undefined } as SceneObject],
];

const SIZE = 160, N = 41;
const world = (objects: SceneObject[], height: (x: number, z: number) => number = () => 0) => onSolidGround({
  terrain: { size_m: SIZE, resolution: N, heights: Array.from({ length: N * N }, (_, i) => height((i % N) / (N - 1) * SIZE - SIZE / 2, Math.floor(i / N) / (N - 1) * SIZE - SIZE / 2)), water_level_m: -50 },
  water: { visible: false, kind: "none", level_m: 0 }, roads: [], rivers: [], objects,
} as unknown as Preview);
const HOST = { say() {}, items() {}, win() {}, sendPlayer() {}, trouble(text: string) { throw new Error(text); } };
const play = (preview: Preview) => new PlayStage(preview, HOST, { at: () => null, shape: () => null }, () => false, () => ({ meshes: [], glows: [] }), () => new THREE.Texture(), { draw: () => [], hide() {} }, () => ({ height: () => 0, open: () => true, way: () => null }));
const LOOK = { from: [0, 1.6, 0], way: [0, 0, -1] } as const satisfies Parameters<PlayStage["update"]>[4];

/** A place in a building's own metres. */
const spot = ({ position: [x, , z], rotation_y }: SceneObject, u: number, v: number) => ({ x: x + Math.cos(rotation_y) * u + Math.sin(rotation_y) * v, z: z - Math.sin(rotation_y) * u + Math.cos(rotation_y) * v });
/** Walks to a place, and says whether it got there. */
function go(stage: PlayStage, walk: Walker, to: { x: number; z: number }, seconds = 6): { walk: Walker; there: boolean } {
  for (let t = 0; t < seconds; t += 1 / 30) {
    const dx = to.x - walk.x, dz = to.z - walk.z, away = Math.hypot(dx, dz);
    if (away < 0.25) return { walk, there: true };
    const wish = { x: dx / away * 3, z: dz / away * 3 };
    walk = stage.update(1 / 30, walk, (walk.floor ?? 0) + walk.jump.height, wish, LOOK);
    walk = advance(walk, wish.x, wish.z, false, 1 / 30, stage.world);
  }
  return { walk, there: false };
}

describe("the doors of buildings", () => {
  it.each(EVERY)("%s: every door opens and leads into a room, and out again", (_name, object) => {
    for (const rotation_y of [0, 0.7]) {
      const home = world([{ ...object, rotation_y }]).objects[0], inside = insideOf(home)!, stage = play(world([home]));
      expect(inside.doors.length).toBeGreaterThan(0);
      expect(street(inside).length).toBe(frameOf(planOf(home)).doors.length);
      for (const door of street(inside)) {
        const start = spot(home, door.x, door.z + 3);
        let step = go(stage, standing(start.x, start.z), spot(home, door.x, door.z - 1.4));
        expect(step.there, "in").toBe(true);
        expect(step.walk.floor).toBeCloseTo(home.position[1] + inside.floor, 3);
        expect(lidOver(stage.world, step.walk.x, step.walk.z, step.walk.floor!)).toBeLessThan(home.position[1] + inside.ceiling + 0.01);
        step = go(stage, step.walk, start);
        expect(step.there, "out").toBe(true);
      }
      stage.dispose();
    }
  });

  it.each(EVERY)("%s: a door that is closed stops you, and so do the walls", (_name, object) => {
    const home = world([object]).objects[0], inside = insideOf(home)!, preview = { ...world([home]), objects: [home, ...doorObjects(home)] };
    for (const door of street(inside)) expect(canWalk(spot(home, door.x, door.z - 0.12), preview, undefined, inside.floor), "a closed door").toBe(false);
    const { x, z, w, d } = inside.frame;
    for (let i = 0; i < 40; i++) {
      const u = x + (i / 39 - 0.5) * w, open = inside.doors.some((door) => u > door.x - (door.u1 - door.u0) / 2 && u < door.x + (door.u1 - door.u0) / 2);
      if (!open) expect(canWalk(spot(home, u, z + d / 2 - 0.1), { ...preview, objects: [home] }, undefined, inside.floor)).toBe(false);
      expect(canWalk(spot(home, u, z - d / 2 + 0.1), { ...preview, objects: [home] }, undefined, inside.floor)).toBe(false);
    }
  });

  it("opens with the use key, says what the key would do, and closes behind you", () => {
    const home = world([EVERY[0][1]]).objects[0], inside = insideOf(home)!, [door] = inside.doors, stage = play(world([home])), at = spot(home, door.x, door.z + 1.2);
    const walk = { ...standing(at.x, at.z), floor: inside.floor }, wait = (seconds: number, where = walk) => { for (let t = 0; t < seconds; t += 1 / 30) stage.update(1 / 30, where, inside.floor, { x: 0, z: 0 }, LOOK); };
    wait(0.2);
    expect(stage.offer).toBe("Open the door");
    expect(stage.use()).toBe(true);
    wait(1);
    expect(stage.offer).toBe("Close the door");
    const leaf = stage.game.live.get("b/door-0")!;
    expect(Math.abs(leaf.object.rotation_y - leaf.home.rotation_y)).toBeGreaterThan(1.5);
    // Its open leaf is in the room, not over the step.
    expect(leaf.object.position[2]).toBeLessThan(leaf.home.position[2] - 0.3);
    const kept = stage.save();
    wait(2, { ...walk, z: 30 });
    expect(leaf.object.rotation_y).toBe(leaf.home.rotation_y);
    // A saved game goes on with the door as it was.
    stage.load(kept);
    expect(Math.abs(leaf.object.rotation_y - leaf.home.rotation_y)).toBeGreaterThan(1.5);
    stage.dispose();
  });

  it("opens doors of buildings on hills, however they were put there", () => {
    const lands: ((x: number, z: number) => number)[] = [(_x, z) => z * 0.3, (x, z) => Math.sin(x / 13) * 5 + Math.cos(z / 17) * 4, (x, z) => 2 + Math.sin(x / 5) * 0.8 + Math.sin(z / 6 + x / 9) * 0.9];
    for (const land of lands) for (const lift of [-2, 0]) {
      const homes = EVERY.slice(0, 4).map(([, object], i) => ({ ...object, id: `b${i}`, position: [i * 34 - 50, land(i * 34 - 50, i * 20 - 30) + lift, i * 20 - 30] as SceneObject["position"], rotation_y: i * 1.3 }));
      const preview = world(homes, land), stage = play(preview);
      for (const home of preview.objects) for (const door of insideOf(home)!.doors) {
        const start = spot(home, door.x, door.z + 2.4);
        expect(go(stage, standing(start.x, start.z), spot(home, door.x, door.z - 1.4)).there).toBe(true);
      }
      stage.dispose();
    }
  });

  it("gives a building no doors in Play when it has none, or is too small to walk into", () => {
    expect(doorObjects(custom([12, 7, 9], { ...classic, floors: 2, door: false }))).toEqual([]);
    expect(insideOf(custom([2, 1.4, 2], { ...classic, floors: 1 }))).toBeNull();
    expect(doorOf("prop_003")).toBeNull();
    expect(doorOf("house 7/door-12")).toEqual({ building: "house 7", leaf: 12 });
  });

  it("does nothing until somebody comes", () => {
    const home = world([EVERY[0][1]]).objects[0], game = new GameWorld([home, ...doorObjects(home)], HOST);
    for (let i = 0; i < 90; i++) game.update(1 / 30, { x: 30, y: 0, z: 30, on: null });
    expect(game.save().objects).toEqual({});
  });
});

const overlap = (a: { x0: number; x1: number; z0: number; z1: number }, b: typeof a) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.005 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.005;
const rooms = ({ rooms: list }: Inside) => list;
/** The doors to the street. Others lead onto a roof (stairs.test.ts) or belong to a lift (lifts.test.ts). */
const street = ({ doors }: Inside) => doors.filter(({ wall, kind }) => wall === undefined && kind !== "lift");

describe("the rooms behind them", () => {
  it.each(EVERY)("%s: rooms have light, furniture that stands on its own, and space in front of every door", (_name, object) => {
    const inside = insideOf(object)!;
    for (const room of rooms(inside)) {
      expect(room.x1 - room.x0).toBeGreaterThan(1.6);
      expect(room.z1 - room.z0).toBeGreaterThan(1.6);
      expect(room.lamps.length).toBeGreaterThan(0);
      expect(room.pieces.filter(({ solid }) => solid).length).toBeGreaterThan(0);
      const solid = room.pieces.filter((piece) => piece.solid).map(({ x, z, turn, w, d }) => ({ x0: x - (turn % 2 ? d : w) / 2, x1: x + (turn % 2 ? d : w) / 2, z0: z - (turn % 2 ? w : d) / 2, z1: z + (turn % 2 ? w : d) / 2 }));
      for (const foot of solid) expect(foot.x0 > room.x0 - 0.01 && foot.x1 < room.x1 + 0.01 && foot.z0 > room.z0 - 0.01 && foot.z1 < room.z1 + 0.01).toBe(true);
      for (const { wall, a, b, sort } of room.openings) if (sort === "door") {
        expect(wall).toBe(0);
        for (const foot of solid) expect(overlap(foot, { x0: a, x1: b, z0: room.z1 - 1.3, z1: room.z1 })).toBe(false);
      }
    }
    expect(rooms(inside).some(({ openings }) => openings.some(({ sort }) => sort === "window")), "a window").toBe(true);
    for (const one of rooms(inside)) for (const other of rooms(inside)) if (one !== other) expect(overlap(one, other)).toBe(false);
  });

  it("know what is in them, wherever the building stands and however it is turned", () => {
    for (const [, object] of EVERY) {
      const home = { ...object, position: [30, 7, -12] as SceneObject["position"], rotation_y: 1.1 }, inside = insideOf(home)!;
      for (const room of rooms(inside)) {
        const { x, z } = spot(home, (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2);
        expect(roomAt(home, x, 7 + inside.floor + 1.6, z)).toBe(room);
        expect(roomAt(home, x, 7 + inside.storeys[inside.storeys.length - 1].ceiling + 0.3, z)).toBeNull();
      }
      const out = spot(home, 0, home.size[2] / 2 + 1);
      expect(roomAt(home, out.x, 8.6, out.z)).toBeNull();
    }
  });

  it("is the same every time", () => {
    const [, object] = EVERY[1];
    expect(JSON.stringify(insideOf({ ...object }))).toBe(JSON.stringify(insideOf({ ...object })));
  });

  it.each(EVERY)("%s: draws one leaf that opens for every door, and none that doesn't", (_name, object) => {
    for (const fine of [0, 2]) {
      const shape = new Shape(), told: number[] = [];
      raise(shape, object, fine, false, undefined, { leaf: (leaf) => told.push(leaf) });
      const inside = insideOf(object)!;
      expect(told).toEqual(leavesOf(inside, planOf(object).look).map((_, i) => i));
      // A lift's own doors are steel, whatever the building looks like.
      expect(shape.hung.length).toBe(inside.doors.filter(({ kind }) => kind !== "lift").length);
      expect(shape.counts.leaves).toBeGreaterThan(0);
      expect(shape.counts.inside).toBeGreaterThan(100);
    }
  });

  it("is left out of a copy for far away, with its doors painted on", () => {
    const [, object] = EVERY[0], near = new Shape(), far = new Shape();
    raise(near, object, 2);
    raise(far, object, 0, false, undefined, { shut: true });
    expect(near.counts.stuff).toBeGreaterThan(1000);
    expect([far.counts.inside, far.counts.stuff, far.counts.leaves]).toEqual([0, 0, 0]);
    expect(far.counts.panes).toBeGreaterThan(near.counts.panes);
  });

  it("go into a model with every door as a part that turns around its hinge", () => {
    const [, home] = EVERY[0], walls = new PlainWalls(() => ({}) as never), inside = insideOf(home)!;
    const parts = (apart: boolean, shut = false) => new BuildingModels(walls, 2, false, undefined, shut).parts(home, undefined, apart);
    const doors = parts(true).filter(({ userData }) => userData.apart);
    expect(new Set(doors.map(({ userData }) => userData.apart))).toEqual(new Set(["Door_1"]));
    const [door] = inside.doors, wide = door.u1 - door.u0;
    const around = new THREE.Box3();
    for (const { position, geometry } of doors) {
      geometry.computeBoundingBox();
      around.union(geometry.boundingBox!);
      expect(Math.abs(Math.abs(position.x - door.x) - wide / 2)).toBeLessThan(0.1);
    }
    // Its edge is where it hangs, so an engine only has to turn it.
    expect(Math.min(Math.abs(around.min.x), Math.abs(around.max.x))).toBeLessThan(0.05);
    expect(parts(false).some(({ userData }) => userData.apart)).toBe(false);
    expect(parts(false).some(({ name }) => name.startsWith("Rooms") || name.startsWith("Furniture"))).toBe(true);
    expect(parts(true, true).some(({ name, userData }) => userData.apart || name.startsWith("Rooms") || name.startsWith("Furniture"))).toBe(false);
  });

  it("keeps the camera in the room with the player", () => {
    for (const [, home] of EVERY) {
      const inside = insideOf(home)!, all = rooms(inside), room = all[0], follow = new FollowCamera(), camera = new THREE.PerspectiveCamera(58, 1.6), preview = world([home]);
      follow.setWalls([home]);
      follow.setDoors(doorObjects(home));
      const door = room.openings.find(({ sort }) => sort === "door")!, body = new THREE.Vector3((door.a + door.b) / 2, inside.floor, room.z1 - 1.1);
      for (let i = 0; i < 16; i++) {
        follow.jump();
        follow.update(camera, 0, body, i * Math.PI / 8, 0.2, 0, false, (x, z) => groundHeight(preview.terrain, x, z));
        const { x, y, z } = camera.position;
        expect(y).toBeLessThan(inside.ceiling);
        for (const [lx, ly, lz] of all.flatMap(({ lamps }) => lamps)) expect(Math.hypot(x - lx, y - ly, z - lz), "a lamp in the view").toBeGreaterThan(0.3);
        expect(all.some((one) => x > one.x0 - 0.2 && x < one.x1 + 0.2 && z > one.z0 - 0.2 && z < one.z1 + 0.2)).toBe(true);
      }
    }
  });
});
