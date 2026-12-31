import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../../types";
import { FollowCamera } from "../followCamera";
import { canWalk, floorAt, STEP } from "../playWorld";
import { advance, type Walker } from "../walker";
import { insideOf, type Inside } from "./rooms";

type Size = [number, number, number];
const home = (style: "classic" | "modern", size: Size, floors: number, seed: number, params: Record<string, string | number> = {}) => ({
  id: "home", label: "Home", kind: "building", category: "", position: [0, 0, 0], size, rotation_y: 0, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
  asset: {
    engine: "p2w-assets-v1", archetype: "parametric_building", label: "", group: "building", category: "", variant: 0, triangles: 0, materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" },
    params: { style, roof: style === "classic" ? (seed % 4 ? "gable" : "hip") : "flat", wall_material: "concrete", door: true, floors, window_columns: Math.max(1, Math.round(size[0] / 3.6)), window_rows: floors, seed, ...params },
  },
}) as unknown as SceneObject;
const around = (object: SceneObject) => ({
  objects: [object], roads: [], rivers: [], paths: [], water: { visible: false }, terrain: { size_m: 80, resolution: 2, heights: [0, 0, 0, 0] },
}) as unknown as Preview;

const found = new Map<SceneObject, { x: number; y: number; z: number }[]>();
/** Every spot somebody can walk to from in front of the door, without a jump, as heights by place. */
function walked(object: SceneObject, cell = 0.17) {
  const before = found.get(object);
  if (before) return before;
  const preview = around(object), [w, , d] = object.size, seen = new Map<string, [number, number, number]>(), list: [number, number, number][] = [], half = [Math.ceil((w / 2 + 1.5) / cell), Math.ceil((d / 2 + 2.5) / cell)];
  const visit = (i: number, j: number, feet: number) => {
    if (Math.abs(i) > half[0] || Math.abs(j) > half[1]) return;
    const x = i * cell, z = j * cell, floor = floorAt(preview, x, z, feet).height, key = `${i},${j},${Math.round(floor * 5)}`;
    if (seen.has(key) || floor < feet - STEP * 1.4 || !canWalk({ x, z }, preview, undefined, Math.max(floor, feet))) return;
    seen.set(key, [i, j, floor]);
    list.push([i, j, floor]);
  };
  visit(0, half[1], 0);
  while (list.length) { const [i, j, feet] = list.pop()!; visit(i + 1, j, feet); visit(i - 1, j, feet); visit(i, j + 1, feet); visit(i, j - 1, feet); }
  const spots = [...seen.values()].map(([i, j, y]) => ({ x: i * cell, z: j * cell, y }));
  found.set(object, spots);
  return spots;
}
const roomsReached = (inside: Inside, spots: ReturnType<typeof walked>) => inside.storeys.map(({ floor, rooms }) =>
  rooms.filter(({ x0, x1, z0, z1 }) => spots.some(({ x, y, z }) => Math.abs(y - floor) < 0.05 && x > x0 && x < x1 && z > z0 && z < z1)).length);

const HOMES: [string, SceneObject][] = [
  ...[1, 2, 3, 4, 5, 6].map((seed): [string, SceneObject] => [`house ${seed}`, home("classic", [12, 8, 9], 2, seed)]),
  ["small house", home("classic", [7, 8, 6], 2, 3)],
  ["tall narrow house", home("classic", [8, 11, 10], 3, 5)],
  ["manor", home("classic", [20, 11, 14], 3, 2, { mood: "spooky" })],
  ...[1, 2, 3].map((seed): [string, SceneObject] => [`villa ${seed}`, home("modern", [14, 6.4, 11], 2, seed)]),
  ["small villa", home("modern", [8, 6.4, 7], 2, 4)],
  ["three-storey villa", home("modern", [12, 9.6, 9], 3, 6)],
  ...[1, 2, 3].map((seed): [string, SceneObject] => [`block of flats ${seed}`, home("modern", [18, 15.6, 14], 4 + seed % 2, seed)]),
  ["old block of flats", home("classic", [18, 18, 14], 5, 4)],
  ["narrow block of flats", home("modern", [11, 18.5, 12], 6, 2)],
];

describe("stairs", () => {
  it.each(HOMES)("lead to every room of a %s, up and down, without a jump", (_name, object) => {
    const inside = insideOf(object)!, spots = walked(object);
    expect(inside.stairs).not.toBeNull();
    expect(inside.storeys.length).toBeGreaterThan(1);
    expect(roomsReached(inside, spots)).toEqual(inside.storeys.map(({ rooms }) => rooms.length));
    // Nobody gets through the walls, or into the space over the rooms. On a chair, yes.
    const highest = Math.max(...inside.storeys.map(({ floor }) => floor));
    expect(Math.max(...spots.map(({ y }) => y))).toBeLessThan(highest + 1);
  }, 30_000);

  it("end on a flat roof with an edge that keeps people there, and lead onto a villa's terrace", () => {
    let roofs = 0, terraces = 0;
    for (const [, object] of HOMES) {
      const inside = insideOf(object)!, { frame, head, terrace } = inside;
      if (!head && !terrace) continue;
      // Doors aren't in the way here: only what stands still is.
      const spots = walked(object), high = head ? frame.deck! : terrace!.floor, out = spots.filter(({ x, y, z }) => Math.abs(y - high) < 0.05 && (head ? Math.abs(x - head.x) > head.w / 2 || Math.abs(z - head.z) > head.d / 2 : x > terrace!.x0 && x < terrace!.x1));
      expect(out.length).toBeGreaterThan(head ? 600 : 60);
      expect(spots.every(({ x, y, z }) => y < high - 0.05 || Math.abs(x) < object.size[0] / 2 && Math.abs(z) < object.size[2] / 2), "nobody falls off").toBe(true);
      if (head) roofs++; else terraces++;
    }
    expect([roofs, terraces]).toEqual([4, 5]);
  }, 60_000);

  it("are walked up and down again by somebody who only holds a key", () => {
    for (const [, object] of HOMES) {
      const preview = around(object), inside = insideOf(object)!, { along, up, start, end } = inside.stairs!, x = along === "x";
      const middle = ({ x0, x1, z0, z1 }: typeof start) => ({ x: (x0 + x1) / 2, z: (z0 + z1) / 2 }), way = (sign: number): [number, number] => (x ? [sign * 3.2, 0] : [0, sign * 3.2]);
      let walker: Walker = { ...middle(start), vx: 0, vz: 0, floor: inside.floor, jump: { height: 0, velocity: 0 } } as Walker, highest = 0;
      const go = (sign: number, there: { x: number; z: number }) => {
        for (let i = 0; i < 240 && (x ? there.x - walker.x : there.z - walker.z) * sign > 0.1; i++) {
          walker = advance(walker, ...way(sign), false, 1 / 30, preview);
          highest = Math.max(highest, walker.jump.height);
        }
        return walker.floor!;
      };
      expect(go(up, middle(end))).toBeCloseTo(inside.storeys[1].floor, 2);
      expect(go(-up, middle(start))).toBeCloseTo(inside.floor, 2);
      // Down the steps too, feet stay on them.
      expect(highest).toBeLessThan(0.3);
    }
  });

  it("keep the camera behind whoever goes up, under the ceilings and out of the walls", () => {
    for (const [, object] of HOMES) {
      const preview = around(object), inside = insideOf(object)!, { along, up, start } = inside.stairs!, x = along === "x", follow = new FollowCamera(), camera = new THREE.PerspectiveCamera(58, 1.6);
      let walker: Walker = { x: (start.x0 + start.x1) / 2, z: (start.z0 + start.z1) / 2, vx: 0, vz: 0, floor: inside.floor, jump: { height: 0, velocity: 0 } } as Walker;
      follow.setWalls([object]);
      for (let i = 0; i < 110; i++) {
        walker = advance(walker, x ? up * 3.2 : 0, x ? 0 : up * 3.2, false, 1 / 30, preview);
        const body = new THREE.Vector3(walker.x, walker.floor!, walker.z);
        follow.update(camera, 1 / 30, body, x ? -up * Math.PI / 2 : up < 0 ? 0 : Math.PI, 0.12, 3.2, false, () => -10);
        const { x: cx, y: cy, z: cz } = camera.position;
        expect(inside.blocks.some(({ x0, x1, y0, y1, z0, z1, low }) => !low && y1 - y0 > 1.2 && cx > x0 && cx < x1 && cy > y0 && cy < y1 && cz > z0 && cz < z1), "in a wall").toBe(false);
        if (i > 12) expect(camera.position.distanceTo(body.setY(body.y + 1.46))).toBeGreaterThan(0.7);
      }
      expect(camera.position.y).toBeGreaterThan(inside.storeys[1].floor + 1);
      expect(camera.position.y).toBeLessThan(inside.storeys[1].ceiling);
    }
  });

  it("are as solid on the street for loose things, which get a building's upper floors as one block", () => {
    for (const [name, object] of HOMES) {
      const { blocks, street, ceiling, floor, frame } = insideOf(object)!, solid = (list: typeof blocks, x: number, y: number, z: number) => list.some((block) => x > block.x0 && x < block.x1 && y > block.y0 && y < block.y1 && z > block.z0 && z < block.z1);
      expect(street.length).toBeLessThan(blocks.length);
      for (let i = 0; i < 1500; i++) {
        const [x, y, z] = [frame.x + ((i * 0.618) % 1 - 0.5) * (frame.w + 1), floor + 0.03 + ((i * 0.414) % 1) * (ceiling - floor - 0.05), frame.z + ((i * 0.732) % 1 - 0.5) * (frame.d + 1)];
        expect(solid(street, x, y, z), `${name} at ${x}, ${y}, ${z}`).toBe(solid(blocks, x, y, z));
      }
    }
  });

  it("have a real window in every bedroom, and none cut by a wall", () => {
    for (const [, object] of HOMES) for (const { rooms, frame } of insideOf(object)!.storeys.slice(1)) {
      for (const room of rooms) if (room.use === "bedroom") expect(room.openings.some(({ sort }) => sort === "window")).toBe(true);
      const shown = rooms.flatMap(({ openings }) => openings.filter(({ sort }) => sort === "window")).length;
      expect(shown).toBe(frame.windows.flat().length);
    }
  });
});
