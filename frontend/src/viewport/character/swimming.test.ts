import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { WADE } from "../water";
import { EXPLORER } from "./look";
import { Person } from "./person";
import { swimPose } from "./swimming";
import { make } from "../people/make";
import { library } from "../people/people.testing";

/** Somebody 1.8 m tall who swims, with their joints measured from the surface: up, and ahead. */
async function swimmer() {
  const person = new Person(await make(library(), { look: EXPLORER, height: 1.8, face: "explorer", detail: "far" })), spot = new THREE.Vector3();
  const swim = (seconds: number, speed: number, climb = 0, under = 0, each = () => {}) => {
    for (let i = 0; i < seconds * 60; i++) { person.animate(1 / 60, { speed, height: 0, swim: { climb, under } }, () => 0); person.group.updateMatrixWorld(true); each(); }
  };
  const at = (name: string) => { person.joints.find((joint) => joint.name === name)!.getWorldPosition(spot); return { up: spot.y - WADE, ahead: -spot.z }; };
  return { person, swim, at };
}

describe("swimming bodies", () => {
  it("lie on the water, with the head out of it and hands that reach over it", async () => {
    const { swim, at } = await swimmer(), hands: number[] = [];
    swim(2, 2);
    let head = Infinity, reach = 0, wet = 0;
    swim(3, 2, 0, 0, () => { head = Math.min(head, at("head").up); hands.push(at("handL").up); reach = Math.max(reach, at("handL").ahead); wet = Math.max(wet, Math.abs(at("hips").up)); });
    expect(head).toBeGreaterThan(0);
    expect(wet).toBeLessThan(0.2);
    // Each hand comes out of the water on its way ahead, and pulls well under it on its way back.
    expect(Math.max(...hands)).toBeGreaterThan(0.05);
    expect(Math.min(...hands)).toBeLessThan(-0.3);
    expect(reach).toBeGreaterThan(0.9);
  });

  it("stay upright when they don't go anywhere, and go head first when they dive", async () => {
    const { swim, at } = await swimmer();
    swim(2, 0);
    expect(at("head").up - at("hips").up).toBeGreaterThan(0.55);
    swim(2, 0, -1.7, 1);
    expect(at("head").up).toBeLessThan(at("footL").up - 0.8);
    swim(2, 0, 1.7, 1);
    expect(at("head").up).toBeGreaterThan(at("footL").up + 0.8);
  });

  it("move without a jump, in the water and out of it", async () => {
    const { person, swim } = await swimmer(), hand = person.joints.find((joint) => joint.name === "handR")!, last = new THREE.Vector3(), now = new THREE.Vector3();
    let jump = 0;
    const watch = () => { hand.getWorldPosition(now); if (last.lengthSq()) jump = Math.max(jump, now.distanceTo(last)); last.copy(now); };
    swim(1.5, 0, 0, 0, watch);
    swim(3, 3.4, 0, 0, watch);
    swim(2, 1, -1.5, 1, watch);
    for (let i = 0; i < 90; i++) { person.animate(1 / 60, { speed: 0, height: 0 }, () => 0); person.group.updateMatrixWorld(true); watch(); }
    expect(jump).toBeLessThan(0.18);
  });

  it("turn their head to breathe on every second stroke", () => {
    const breath = (phase: number) => swimPose(2, 0, 0, phase, 0).breath, most = (from: number) => Math.max(...Array.from({ length: 50 }, (_, i) => breath(from + i / 50)));
    expect(most(0.5)).not.toBeCloseTo(most(1.5), 1);
  });
});
