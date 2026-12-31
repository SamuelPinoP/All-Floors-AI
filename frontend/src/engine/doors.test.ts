import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { GameWorld, type Body } from "./gameWorld";
import { poseAt, roomFor } from "./motion";
import type { Motion, Parts } from "./parts";

const far = { x: 50, y: 0, z: 50, on: null };
const door = (motion: Motion, change: Partial<SceneObject> = {}): SceneObject => ({
  id: "door", label: "door", kind: "prop", category: "building door", position: [0, 0, 0], size: [0.9, 2.1, 0.05], rotation_y: 0.4,
  color: "#fff", accent: "#fff", emissive: 0, parts: { motion, rules: [{ when: "signal", signal: "open", do: [{ act: "open" }] }, { when: "signal", signal: "close", do: [{ act: "close" }] }] } as Parts, ...change,
});
const SWING: Motion = { way: "swing", hinge: "left", angle: 96, seconds: 0.8 };

/** A door with somebody beside it. `at` is told in the door's own metres: to the right, up and in front of it. */
function play(thing: SceneObject, people: Body[] = []) {
  const world = new GameWorld([thing], { say() {}, items() {}, win() {}, sendPlayer() {}, trouble(text) { throw new Error(text); }, people: () => people });
  const live = world.live.get("door")!, cos = Math.cos(thing.rotation_y), sin = Math.sin(thing.rotation_y);
  const at = (x: number, z: number, y = 0): Body => ({ x: cos * x + sin * z, y, z: cos * z - sin * x });
  let nearest = Infinity;
  const run = (seconds: number, player: Body = far) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
      world.update(1 / 60, { ...player, on: null });
      for (const body of [player, ...people]) nearest = Math.min(nearest, roomFor({ position: live.object.position as [number, number, number], turn: live.object.rotation_y }, live.object.size, body));
    }
  };
  const ask = (act: "open" | "close") => { for (const part of live.running.values()) if (part.act?.({ act })) return; };
  return { live, at, run, ask, open: () => Math.abs(live.object.rotation_y - thing.rotation_y), nearest: () => nearest };
}

describe("a door and somebody in its way", () => {
  it.each([["in the doorway", 0, 0], ["a step in front of it", 0.1, 0.2], ["a step behind it", 0.1, -0.35], ["where it swings", -0.1, -0.5]])("waits to close while somebody stands %s", (_, x, z) => {
    const { at, run, ask, open, nearest } = play(door(SWING));
    ask("open");
    run(1);
    expect(open()).toBeGreaterThan(1.5);
    ask("close");
    run(3, at(x, z));
    expect(open()).toBeGreaterThan(1.5);
    expect(nearest()).toBeGreaterThan(0.1);
    // Once they are gone it closes by itself.
    run(1.2);
    expect(open()).toBe(0);
  });

  it("swings back when somebody comes in while it closes, whoever it is", () => {
    const people: Body[] = [], { at, run, ask, open, nearest } = play(door(SWING), people);
    ask("open");
    run(1);
    ask("close");
    run(0.35);
    const before = open();
    expect(before).toBeLessThan(1.4);
    people.push(at(0, -0.1));
    run(1);
    expect(open()).toBeGreaterThan(before);
    expect(nearest()).toBeGreaterThan(0);
    people.length = 0;
    run(1.2);
    expect(open()).toBe(0);
  });

  it("opens away from whoever stands behind it, and to its usual side for whoever comes from the front", () => {
    const inside = play(door(SWING)), outside = play(door(SWING)), usual = Math.sign(poseAt(door(SWING), SWING, 1).turn - 0.4);
    const turned = ({ live }: typeof inside) => Math.sign(live.object.rotation_y - 0.4);
    inside.ask("open");
    inside.run(1, inside.at(0.1, -0.4));
    outside.ask("open");
    outside.run(1, outside.at(0.1, 0.4));
    expect([turned(inside), turned(outside)]).toEqual([-usual, usual]);
    expect(inside.open()).toBeGreaterThan(1.4);
    expect(Math.min(inside.nearest(), outside.nearest())).toBeGreaterThan(0.2);
    // It comes back the way it went, and the next time it opens as usual.
    inside.ask("close");
    inside.run(1);
    expect(inside.open()).toBe(0);
    inside.ask("open");
    inside.run(1);
    expect(turned(inside)).toBe(usual);
  });

  it("waits while people stand on both sides of it", () => {
    const people: Body[] = [], { at, run, ask, open, nearest } = play(door(SWING), people);
    people.push(at(0.1, -0.35), at(0.1, 0.35));
    ask("open");
    run(1);
    expect(open()).toBe(0);
    expect(nearest()).toBeGreaterThan(0.2);
    people.pop();
    run(1);
    expect(open()).toBeGreaterThan(1.4);
  });

  it("a glass door and a gate wait too, and nobody is hit by a gate from above", () => {
    const glass = play(door({ way: "slide", by: [0.85, 0, 0], seconds: 0.9 })), gate = play(door({ way: "slide", by: [0, 2.1, 0], seconds: 2 }));
    for (const { at, run, ask, live } of [glass, gate]) {
      const [x, y, z] = live.object.position, moved = () => Math.hypot(live.object.position[0] - x, live.object.position[1] - y, live.object.position[2] - z);
      ask("open");
      run(2.5);
      const wide = moved();
      expect(wide).toBeGreaterThan(0.8);
      ask("close");
      run(3, at(0, 0));
      expect(moved()).toBe(wide);
      run(2.5);
      expect(moved()).toBe(0);
    }
  });

  it("asked again, one that waits stays open", () => {
    const { live, at, run, ask, open } = play(door(SWING));
    ask("open");
    run(1);
    ask("close");
    run(0.5, at(0, 0));
    for (const part of live.running.values()) part.act?.({ act: "toggle" });
    run(2);
    expect(open()).toBeGreaterThan(1.5);
  });
});
