import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { nearestEnd, wallAs, wallEdit, wallsAlong, wallShapeOf, withOpening } from "../../lib/walls";
import type { Preview, SceneObject } from "../../types";
import { raise } from "../buildings/buildings";
import { doorObjects, hungIn } from "../buildings/doors";
import { hollowOf } from "../buildings/rooms";
import { Shape } from "../buildings/shape";
import { canWalk, floorAt, hitsObject } from "../playWorld";
import { KINDS, OPENINGS, planWall, TOPS } from "./walls";

const stone = (size: [number, number, number], params: Record<string, string | number> = {}, more: Partial<SceneObject> = {}) => ({
  id: "w", label: "Wall", kind: "prop", prop_kind: "wall", category: "Props", position: [0, 0, 0], size, rotation_y: 0, color: "#a39c8e", accent: "#a39c8e", emissive: 0,
  asset: { engine: "p2w-assets-v1", archetype: "wall", label: "Wall", group: "prop", category: "Walls", variant: 0, triangles: 0,
    params: { material: "stone", top: "cap", opening: "none", at: 0.5, seed: 4, ...params }, materials: { body: "#a39c8e", trim: "#a39c8e", glass: "#101722", glow: "#ffffff" } }, ...more,
}) as unknown as SceneObject;
const names = <T extends string>(of: Record<T, unknown>) => Object.keys(of) as T[];
const drawn = (object: SceneObject, fine = 2) => {
  const shape = new Shape();
  raise(shape, object, fine);
  const made = shape.build();
  return ["walls", "leaves", "backs"].flatMap((part) => { const geometry = made[part as "walls"]; return geometry ? [new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }))] : []; });
};

describe("a wall", () => {
  it("shows no inside from anywhere, whatever it is made of and however large it is", () => {
    const ray = new THREE.Raycaster(), sizes: [number, number, number][] = [[4, 2.5, 0.4], [9, 6, 1.6], [2.2, 1.1, 0.12], [0.8, 3, 0.8]];
    for (const material of names(KINDS)) for (const top of names(TOPS)) for (const opening of names(OPENINGS)) for (const size of sizes) {
      const meshes = drawn(stone(size, { material, top, opening })), middle = new THREE.Vector3(0, size[1] / 2, 0), far = Math.hypot(...size) + 3;
      for (let i = 0; i < 26; i++) {
        // Spread evenly around it, from below its foot to above its top.
        const up = 1 - (i + 0.5) / 13, turn = i * 2.4, from = new THREE.Vector3(Math.cos(turn) * Math.sqrt(1 - up * up), up, Math.sin(turn) * Math.sqrt(1 - up * up)).multiplyScalar(far).add(middle);
        const aim = middle.clone().add(new THREE.Vector3(Math.sin(i * 1.7) * size[0] * 0.42, Math.cos(i * 2.9) * size[1] * 0.42, 0));
        ray.set(from, aim.sub(from).normalize());
        const [hit] = ray.intersectObjects(meshes);
        if (hit) expect(hit.face!.normal.dot(ray.ray.direction), `${material} ${top} ${opening} ${size} ${i}`).toBeLessThan(1e-3);
      }
    }
  }, 60_000);

  it("is as long, high and thick as somebody made it", () => {
    for (const top of names(TOPS)) for (const material of names(KINDS)) {
      const box = new THREE.Box3();
      for (const mesh of drawn(stone([6, 3, 0.5], { top, material }))) box.expandByObject(mesh);
      expect(box.max.y, `${material} ${top}`).toBeCloseTo(3, 1);
      expect(box.max.x).toBeGreaterThan(2.99); expect(box.max.x).toBeLessThan(3.12);
      expect(box.max.z).toBeGreaterThan(0.24); expect(box.max.z).toBeLessThan(0.42);
      // It goes into the ground, so that it never hangs over a slope.
      expect(box.min.y).toBeLessThan(-1);
    }
  });

  it("keeps the size of its stones when it is pulled longer", () => {
    const spread = (long: number) => {
      const [walls] = drawn(stone([long, 2.5, 0.4], { top: "flat" }), 0), at = walls.geometry.getAttribute("position"), uv = walls.geometry.getAttribute("uv"), index = walls.geometry.index!;
      return Array.from({ length: index.count / 3 }, (_, i) => [0, 1, 2].map((k) => index.getX(i * 3 + k))).map(([a, b]) =>
        Math.hypot(uv.getX(a) - uv.getX(b), uv.getY(a) - uv.getY(b)) / Math.hypot(at.getX(a) - at.getX(b), at.getY(a) - at.getY(b), at.getZ(a) - at.getZ(b)));
    };
    for (const share of [...spread(4), ...spread(17)]) expect(share).toBeCloseTo(1, 3);
  });
});

describe("what goes through a wall", () => {
  const around = (object: SceneObject): Preview => ({ objects: [object], rivers: [], roads: [], water: { visible: false, level_m: -50 },
    terrain: { size_m: 100, resolution: 2, heights: [0, 0, 0, 0], water_level_m: -50 } }) as unknown as Preview;

  it("lets somebody walk through a door and a gate, and stops them beside it", () => {
    for (const opening of ["door", "gate"]) for (const at of [0, 0.5, 1]) {
      const wall = stone([7, 3.4, 0.5], { opening, at }), { hole } = planWall(wall.size, wall.asset!.params), x = -3.5 + (hole!.u0 + hole!.u1) / 2, world = around(wall);
      for (const z of [-0.6, -0.2, 0, 0.2, 0.6]) expect(canWalk({ x, z }, world, undefined, 0), `${opening} ${at} ${z}`).toBe(true);
      expect(canWalk({ x: -3.5 + hole!.u1 + 0.4 > 3.4 ? -3.2 : -3.5 + hole!.u1 + 0.5, z: 0 }, world, undefined, 0)).toBe(false);
    }
    expect(hitsObject({ x: 0, z: 0 }, stone([7, 3, 0.5]), undefined, 0)).toBe(true);
    // Nobody climbs through a window.
    expect(hitsObject({ x: 0, z: 0 }, stone([7, 3, 0.5], { opening: "window" }), undefined, 0)).toBe(true);
  });

  it("hangs leaves that fit into it, and gives them to Play", () => {
    for (const [opening, leaves] of [["none", 0], ["window", 0], ["door", 1], ["gate", 2]] as const) {
      const wall = stone([7, 3.4, 0.5], { opening }, { position: [10, 2, 5], rotation_y: 1 }), hung = hungIn(wall), { hole } = planWall(wall.size, wall.asset!.params);
      expect(hung).toHaveLength(leaves);
      for (const { x, y, w, h } of hung) {
        expect(x - w / 2).toBeGreaterThan(-3.5 + hole!.u0); expect(x + w / 2).toBeLessThan(-3.5 + hole!.u1);
        expect(y + h).toBeLessThan(hole!.v1);
      }
      expect(doorObjects(wall).map(({ label }) => label)).toEqual(Array(leaves).fill(leaves > 1 ? "gate" : "door"));
    }
  });

  it("lets somebody stand on a castle's wall, between its battlements", () => {
    const castle = stone([8, 6, 1.6], { top: "battlements" }), { body } = planWall(castle.size, castle.asset!.params), world = around(castle);
    expect(floorAt(world, 0, 0, body + 0.2).height).toBeCloseTo(body);
    expect(canWalk({ x: 1, z: 0 }, world, undefined, body)).toBe(true);
    expect(canWalk({ x: 1, z: 0.6 }, world, undefined, body)).toBe(false);
    expect(hollowOf(stone([8, 6, 1.6]))).toBeNull();
  });

  it("is left out where the wall is too small, and grows the wall that somebody asks it of", () => {
    expect(planWall([0.5, 0.4, 0.2], { opening: "door" }).hole).toBeNull();
    const small = wallShapeOf(stone([1, 1, 0.3]));
    for (const opening of ["door", "window", "gate"] as const) expect(planWall(withOpening(small, opening).size, { opening }).hole, opening).not.toBeNull();
    // A garden gate has nothing over it.
    expect(planWall([5, 1.1, 0.3], { opening: "gate", top: "cap" }).gap).toBe(true);
  });
});

describe("choosing and drawing walls", () => {
  it("shows what is saved", () => {
    const wall = stone([4, 2.5, 0.4]), shape = { ...wallShapeOf(wall), material: "brick" as const, at: 0.2, size: [5, 2, 0.6] as [number, number, number] };
    expect(wallShapeOf(wallAs(wall, shape))).toEqual(shape);
    expect(wallEdit(wall, shape)).toMatchObject({ type: "update_object", object_id: "w", size: [5, 2, 0.6], wall: { material: "brick", at: 0.2 } });
  });

  it("closes its corners, and goes over a hill in steps", () => {
    const shape = wallShapeOf(stone([4, 2.5, 0.4])), flat = () => 3;
    const walls = wallsAlong([[0, 0], [10, 0], [10, 8]], shape, flat, "Wall") as unknown as { position: number[]; size: number[]; rotation_y: number }[];
    expect(walls).toHaveLength(2);
    // Each goes on past the corner by half its thickness, so the outer corner is whole.
    expect(walls[0].size[0]).toBeCloseTo(10.2); expect(walls[1].size[0]).toBeCloseTo(8.2);
    expect(walls[1].position[0]).toBeCloseTo(10); expect(walls[1].position[2]).toBeCloseTo(3.9);
    const end = nearestEnd({ ...stone([walls[1].size[0], 2.5, 0.4]), position: walls[1].position as [number, number, number], rotation_y: walls[1].rotation_y }, [10, 20]);
    expect(end[0]).toBeCloseTo(10); expect(end[1]).toBeCloseTo(8);
    const uphill = wallsAlong([[0, 0], [20, 0]], shape, (x) => x * 0.2, "Wall") as unknown as { position: number[] }[];
    expect(uphill.length).toBeGreaterThan(6);
    uphill.forEach(({ position }, i) => { if (i) expect(position[1] - uphill[i - 1].position[1]).toBeLessThan(0.5); });
    expect(wallsAlong([[0, 0]], shape, flat, "Wall")).toEqual([]);
    // Around a courtyard all four corners are whole.
    const court = wallsAlong([[0, 0], [10, 0], [10, 8], [0, 8], [0, 0]], shape, flat, "Wall") as unknown as { size: number[] }[];
    expect(court.map(({ size }) => size[0])).toEqual([10.4, 8.4, 10.4, 8.4]);
  });
});
