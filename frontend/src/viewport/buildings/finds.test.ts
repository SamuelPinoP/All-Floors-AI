import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../../types";
import { raise } from "./buildings";
import { findObjects } from "./finds";
import { insideOf } from "./rooms";
import { Shape } from "./shape";
import { SURPRISES, type Surprise } from "./surprises";

const house = (params: Record<string, number | string | boolean> = {}, more: Partial<SceneObject> = {}) => ({
  id: "home", label: "Home", kind: "building", category: "", position: [30, 4, -12], size: [12, 6.2, 9.5], rotation_y: 0.7, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
  asset: { engine: "p2w-assets-v1", archetype: "parametric_building", label: "", group: "building", category: "", variant: 0, triangles: 0, materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" },
    params: { style: "classic", roof: "gable", floors: 1, window_columns: 3, window_rows: 1, wall_material: "concrete", door: true, seed: 7, ...params } }, ...more,
}) as SceneObject;
const KINDS = Object.keys(SURPRISES) as Surprise[];

describe("what waits in a house", () => {
  it("stands in the front room and can be used, whichever it is", () => {
    for (const surprise of KINDS) for (const seed of [1, 2, 3, 4, 5, 6]) for (const mood of ["plain", "spooky"]) {
      const object = house({ surprise, seed, mood }), piece = insideOf(object)!.rooms[0].pieces.find(({ kind }) => kind === surprise), [found, ...others] = findObjects(object);
      expect(piece, `${surprise} ${seed} ${mood}`).toBeTruthy();
      expect(others).toEqual([]);
      expect(found).toMatchObject({ kind: "prop", label: SURPRISES[surprise].offer, parts: { rules: [{ when: "use", do: [{ act: "say" }, { act: "play", sound: SURPRISES[surprise].noise }] }] } });
      const said = found.parts!.rules![0].do[0] as { text: string };
      expect(SURPRISES[surprise].says[mood as "plain" | "spooky"]).toContain(said.text);
      // Turned with the house: at the place where the piece is drawn.
      const at = new THREE.Vector3(piece!.x, 0, piece!.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), object.rotation_y).add(new THREE.Vector3(30, 0, -12));
      expect(Math.hypot(found.position[0] - at.x, found.position[2] - at.z)).toBeLessThan(1e-6);
    }
  });

  it("is only there when somebody asked for it, and only where there are rooms", () => {
    expect(findObjects(house())).toEqual([]);
    expect(findObjects(house({ surprise: "elephant" }))).toEqual([]);
    expect(findObjects(house({ surprise: "chest", door: false }, { size: [2.4, 2.6, 2.4] }))).toEqual([]);
    expect(findObjects({ ...house({ surprise: "chest" }), kind: "prop" } as SceneObject)).toEqual([]);
  });
});

describe("the ceiling of a room", () => {
  // The roof of a house with four slopes used to be closed by one flat lid, which hung below the ceiling.
  it("is the lowest thing over somebody's head, whatever the roof", () => {
    for (const roof of ["gable", "hip"]) for (const mood of ["plain", "spooky"]) for (const seed of [1, 2, 3, 4]) {
      const object = house({ roof, mood, seed, window_columns: 5 }, { position: [0, 0, 0], rotation_y: 0, size: [18, mood === "spooky" ? 10 : 6.4, 12] }), inside = insideOf(object)!, shape = new Shape();
      raise(shape, object, 2);
      const built = shape.build(), room = inside.rooms[0], ray = new THREE.Raycaster();
      const walls = [new THREE.Mesh(built.walls!, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))];
      for (let i = 1; i < 12; i++) for (let j = 1; j < 8; j++) {
        const from = new THREE.Vector3(THREE.MathUtils.lerp(room.x0, room.x1, i / 12), inside.floor + 1.2, THREE.MathUtils.lerp(room.z0, room.z1, j / 8));
        ray.set(from, new THREE.Vector3(0, 1, 0));
        const [over] = ray.intersectObjects(walls);
        expect(over?.point.y ?? Infinity, `${roof} ${mood} ${seed}`).toBeGreaterThan(inside.ceiling - 0.02);
      }
    }
  }, 20_000); // Sixteen whole houses, which a busy machine doesn't build in the usual five seconds.
});
