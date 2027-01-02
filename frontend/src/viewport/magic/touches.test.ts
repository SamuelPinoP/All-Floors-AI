import * as THREE from "three";
import { expect, it } from "vitest";
import type { Foe } from "../../engine/foes";
import { PLAIN } from "./dye";
import { around } from "./light";
import type { Stage } from "./magic";
import { Touches } from "./touches";

function stage() {
  const motes: { at: THREE.Vector3; speed: THREE.Vector3 }[] = [], group = new THREE.Group();
  const made = { group, around: around(), pictured: true, share: 1, motes: { put: (mote: never) => motes.push(mote) }, lights: { set: () => {} }, height: () => 0, shake: () => {}, dye: PLAIN } as unknown as Stage;
  return { touches: new Touches(made), motes, group };
}
const nobody = { player: { health: 100, full: 100, calm: 0, shield: 0, shielded: 0 }, allies: [], foes: [], feet: { x: 3, y: 1, z: -4 } };
const EYE = new THREE.Vector3(0, 2, 5);

it("lets health wind up around whoever is healed, and ends", () => {
  const { touches, motes } = stage();
  touches.happen({ what: "touches", effect: "heal", who: null, way: [0, 0, -1] }, nobody.feet);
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

it("blows the way of a push, and the gust is gone soon after", () => {
  const { touches, motes, group } = stage(), bands = group.children[1] as THREE.Mesh<THREE.InstancedBufferGeometry>;
  touches.happen({ what: "touches", effect: "push", who: null, way: [1, 0, 0] }, nobody.feet);
  expect(motes.length).toBeGreaterThan(10);
  expect(motes.every(({ speed }) => speed.x > 1)).toBe(true);
  for (let i = 0; i < 15; i++) touches.update(1 / 60, nobody, EYE);
  expect(bands.geometry.instanceCount).toBeGreaterThan(2);
  for (let i = 0; i < 90; i++) touches.update(1 / 60, nobody, EYE);
  expect(bands.visible).toBe(false);
  expect(touches.busy).toBe(false);
});

it("draws threads from whoever is pulled to the player, and lets light circle over a sleeper until they wake", () => {
  const { touches, group } = stage(), bands = group.children[1] as THREE.Mesh<THREE.InstancedBufferGeometry>;
  const foe = { x: 8, y: 1, z: -4, tall: 3, turn: 0, sleeps: 5, beaten: false, home: { kind: "prop" } } as unknown as Foe;
  touches.happen({ what: "touches", effect: "pull", who: foe, way: [-1, 0, 0] }, nobody.feet);
  for (let i = 0; i < 12; i++) touches.update(1 / 60, nobody, EYE);
  const start = bands.geometry.getAttribute("start"), goal = bands.geometry.getAttribute("goal");
  expect(bands.geometry.instanceCount).toBeGreaterThan(0);
  expect([start.getX(0), start.getZ(0), goal.getX(0), goal.getZ(0)]).toEqual([8, -4, 3, -4]);
  for (let i = 0; i < 90; i++) touches.update(1 / 60, nobody, EYE);
  expect(touches.busy).toBe(false);
  const fight = { ...nobody, foes: [{ foe }] } as unknown as Parameters<Touches["update"]>[1];
  for (let i = 0; i < 60; i++) touches.update(1 / 60, fight, EYE);
  expect(bands.visible).toBe(true);
  foe.sleeps = 0;
  for (let i = 0; i < 60; i++) touches.update(1 / 60, fight, EYE);
  expect(bands.visible).toBe(false);
  expect(touches.busy).toBe(false);
});
