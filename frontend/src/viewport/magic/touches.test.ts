import * as THREE from "three";
import { expect, it } from "vitest";
import { PLAIN } from "./dye";
import { around } from "./light";
import type { Stage } from "./magic";
import { Touches } from "./touches";

function stage() {
  const motes: { at: THREE.Vector3; speed: THREE.Vector3 }[] = [], group = new THREE.Group();
  const made = { group, around: around(), pictured: true, share: 1, motes: { put: (mote: never) => motes.push(mote) }, lights: { set: () => {} }, height: () => 0, dye: PLAIN } as unknown as Stage;
  return { touches: new Touches(made), motes, group };
}
const nobody = { player: { health: 100, full: 100, calm: 0, shield: 0, shielded: 0 }, allies: [], foes: [], feet: { x: 3, y: 1, z: -4 } };
const EYE = new THREE.Vector3(0, 2, 5);

it("lets health wind up around whoever is healed, and ends", () => {
  const { touches, motes } = stage();
  touches.happen({ what: "touches", effect: "heal", who: null, way: [0, 0, -1] });
  for (let t = 0; t < 1; t += 1 / 60) touches.update(1 / 60, nobody, EYE);
  expect(motes.length).toBeGreaterThan(30);
  for (const { at } of motes) { expect(Math.hypot(at.x - 3, at.z + 4)).toBeLessThan(1); expect(at.y).toBeGreaterThan(1); expect(at.y).toBeLessThan(3); }
  expect(touches.busy).toBe(true);
  for (let t = 0; t < 1; t += 1 / 60) touches.update(1 / 60, nobody, EYE);
  expect(touches.busy).toBe(false);
});

it("puts a shell around whoever has a shield, and takes it away when that is gone", () => {
  const { touches, group } = stage(), shell = group.children[0] as THREE.Mesh<THREE.InstancedBufferGeometry>, guarded = { ...nobody, player: { ...nobody.player, shield: 40 } };
  for (let i = 0; i < 60; i++) touches.update(1 / 60, guarded, EYE);
  expect(shell.visible).toBe(true);
  expect(shell.geometry.instanceCount).toBe(1);
  // From inside, it would hide everything.
  touches.update(1 / 60, guarded, new THREE.Vector3(3, 2.6, -4));
  expect(shell.visible).toBe(false);
  for (let i = 0; i < 60; i++) touches.update(1 / 60, nobody, EYE);
  expect(shell.visible).toBe(false);
  expect(touches.busy).toBe(false);
});

it("blows the way of a push", () => {
  const { touches, motes } = stage();
  touches.happen({ what: "touches", effect: "push", who: null, way: [1, 0, 0] });
  expect(motes.length).toBeGreaterThan(10);
  expect(motes.every(({ speed }) => speed.x > 3)).toBe(true);
});
