import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Foe } from "../../engine/foes";
import type { SceneObject } from "../../types";
import type { Thud } from "../magic/earth";
import { Wraith } from "./wraith";
import { CAPE, CLOAK, hand, HOOD, mask, RAGS, RING, sew, shard, SLEEVE } from "./wraithShape";

const eye = new THREE.Vector3(0, 1.6, 6), flat = () => 0;

function begin() {
  const foe = new Foe({ moves: "float", attacks: [{ how: "cast" }] }, { id: "a", label: "Wraith", prop_kind: "wraith", position: [0, 0, 0], size: [1.5, 2.75, 1.4], rotation_y: 0, color: "#3b4048", accent: "#8fe6ff" } as unknown as SceneObject), wraith = new Wraith(foe), thuds: Thud[] = [];
  foe.y = 0.35;
  const run = (seconds: number, each?: () => void) => { for (let t = 0; t < seconds; t += 1 / 60) { each?.(); foe.since += 1 / 60; wraith.update(1 / 60, eye, flat, 0); wraith.group.updateMatrixWorld(true); thuds.push(...wraith.thuds); } };
  return { foe, wraith, run, thuds };
}
/** Every number that places a part of it. */
const whole = (wraith: Wraith) => { let fine = true; wraith.group.traverse((part) => { fine &&= part.matrixWorld.elements.every(Number.isFinite); if (part instanceof THREE.InstancedMesh) fine &&= Array.from(part.instanceMatrix.array).every(Number.isFinite); }); return fine; };

describe("the wraith's shape", () => {
  it.each([["cloak", CLOAK], ["rags", RAGS], ["cape", CAPE], ["hood", HOOD], ["sleeve", SLEEVE]] as const)("sews its %s without a hole or a broken normal", (_, cloth) => {
    for (const finer of [1, 0.45]) {
      const shape = sew(cloth, finer), normal = shape.getAttribute("normal"), one = new THREE.Vector3();
      for (const name of ["position", "normal", "color", "hangs"]) expect(Array.from(shape.getAttribute(name).array).every(Number.isFinite), name).toBe(true);
      let short = 0;
      for (let i = 0; i < normal.count; i++) if (one.fromBufferAttribute(normal, i).length() < 0.9) short++;
      expect(short).toBeLessThan(normal.count * 0.02);
    }
  });

  it("has a mask that looks ahead, hands and a ring with a gap", () => {
    const normal = mask().getAttribute("normal");
    let ahead = 0;
    for (let i = 0; i < normal.count; i++) ahead += normal.getZ(i);
    expect(ahead / normal.count).toBeGreaterThan(0.5);
    for (const shape of [hand(), hand(4), shard(), mask(14, 22)]) expect(Array.from(shape.getAttribute("position").array).every(Number.isFinite)).toBe(true);
    // Nothing hangs in front of its chest.
    expect(Math.min(...RING.map(({ y }) => y))).toBeGreaterThan(-0.1);
  });
});

describe("a wraith", () => {
  it("is where the fight says and never stops moving", () => {
    const { foe, wraith, run } = begin();
    Object.assign(foe, { x: 3, z: -2, turn: 1 });
    run(0.5);
    expect(wraith.group.position.toArray()).toEqual([3, 0.35, -2]);
    expect(wraith.group.rotation.y).toBe(1);
    const arms = () => { const turns: number[] = []; wraith.group.traverse((part) => { turns.push(part.rotation.x); }); return turns; }, before = arms();
    run(0.5);
    expect(arms()).not.toEqual(before);
    expect(whole(wraith)).toBe(true);
  });

  it("stays whole through everything that can happen to it", () => {
    const { foe, wraith, run } = begin();
    run(0.5, () => { foe.z += 0.05; });
    foe.begin("strike");
    run(1.8);
    foe.begin("rest");
    foe.shaken.x = -2;
    run(0.5);
    foe.frozen = 1;
    run(0.4);
    foe.frozen = 0; foe.stunned = 1;
    run(0.4);
    foe.stunned = 0; foe.charred = 1; foe.blind = 1;
    run(0.4);
    expect(whole(wraith)).toBe(true);
  });

  it("holds its pose while it's frozen", () => {
    const { foe, wraith, run } = begin();
    run(0.6);
    foe.frozen = 3;
    run(0.5);
    const ring = wraith.group.children.find((part) => part instanceof THREE.InstancedMesh) as THREE.InstancedMesh, before = Array.from(ring.instanceMatrix.array);
    run(0.5);
    expect(Array.from(ring.instanceMatrix.array)).toEqual(before);
  });

  it("comes apart: its iron falls, and nothing stays in the air", () => {
    const { foe, wraith, run, thuds } = begin();
    run(0.5);
    foe.begin("beaten");
    run(3);
    expect(thuds.length).toBeGreaterThan(3);
    const ring = wraith.group.children.find((part) => part instanceof THREE.InstancedMesh) as THREE.InstancedMesh, place = new THREE.Matrix4(), at = new THREE.Vector3();
    for (let i = 0; i < ring.count; i++) { ring.getMatrixAt(i, place); expect(at.setFromMatrixPosition(place).applyMatrix4(wraith.group.matrixWorld).y).toBeLessThan(0.2); }
    expect(wraith.nearest(new THREE.Vector3(0, 2.9, 0)).getWorldPosition(at).y).toBeLessThan(0.5);
    run(4);
    expect(whole(wraith)).toBe(true);
    wraith.dispose();
  });
});
