import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { onSolidGround } from "./ground/pads";
import { advance, feetOf, paceOf, standing, SWIM, type Walker } from "./walker";
import { currentAt, LIFT, WADE, waterOver } from "./water";

const SIDE = 161;
/** Land by its distance along x, one height a metre, with the sea at 0. */
const world = (height: (x: number, z: number) => number, extra: object = {}) => ({
  terrain: { size_m: 160, resolution: SIDE, heights: Array.from({ length: SIDE * SIDE }, (_, i) => height(i % SIDE - 80, Math.floor(i / SIDE) - 80)),
    water_level_m: 0, relief_m: 10, preset: "flat", seed: 1 },
  water: { visible: true, kind: "sea", level_m: 0 }, objects: [], roads: [], rivers: [], ...extra,
}) as unknown as Preview;
const go = (walker: Walker, seconds: number, vx: number, vz: number, preview: Preview, down = 0, each?: (walker: Walker) => void) => {
  for (let i = 0; i < seconds * 60; i++) { walker = advance(walker, vx, vz, false, 1 / 60, preview, undefined, undefined, down); each?.(walker); }
  return walker;
};
/** Dry land on both sides of a channel that is `deep` in its middle. */
const channel = (deep: number, slope = 0.3) => world((x) => Math.max(-deep, (Math.abs(x) - 20) * slope));

describe("swimming", () => {
  it("wades in, swims across the sea and walks out on the other side, without a jerk", () => {
    const sea = channel(6), modes: string[] = [];
    let last = feetOf(standing(-30, 0)) + 3, jerk = 0;
    const end = go({ ...standing(-30, 0), floor: 3 }, 26, 3, 0, sea, 0, (walker) => {
      jerk = Math.max(jerk, Math.abs(feetOf(walker) - last));
      last = feetOf(walker);
      const mode = walker.swim ? "swims" : walker.jump.height ? "falls" : "walks";
      if (modes[modes.length - 1] !== mode) modes.push(mode);
    });
    expect(modes).toEqual(["walks", "swims", "walks"]);
    expect(end.x).toBeGreaterThan(24);
    expect(jerk).toBeLessThan(0.06);
  });

  it("keeps the head out of the water unless they dive, and comes up by itself near the surface", () => {
    const sea = channel(9, 1), swimmer = go(standing(0, 0), 4, 0, 0, sea);
    expect(swimmer.swim).toBeTruthy();
    expect(feetOf(swimmer)).toBeCloseTo(LIFT - WADE, 2);
    const under = go(swimmer, 3, 0, 0, sea, 1);
    expect(under.swim!.dive).toBeGreaterThan(3.5);
    // Deep down they stay about where they are; with Space they come up.
    expect(go(under, 2, 0, 0, sea).swim!.dive).toBeGreaterThan(3);
    expect(go(under, 5, 0, 0, sea, -1).swim!.dive).toBe(0);
    // The bed stops them, and nobody falls through it.
    const bottom = go(swimmer, 12, 0, 0, sea, 1);
    expect(feetOf(bottom)).toBeGreaterThan(-9.8);
    expect(bottom.swim!.dive).toBeCloseTo(9 + LIFT - WADE + 0.75, 1);
  });

  it("goes under when they fall in from high up, and comes up again", () => {
    const cliff = world((x) => x < 0 ? 8 : -8);
    let deepest = 0, splash = false;
    const end = go({ ...standing(-3, 0), floor: 8 }, 6, 3, 0, cliff, 0, (walker) => {
      deepest = Math.max(deepest, walker.swim?.dive ?? 0);
      splash ||= Boolean(walker.swim);
    });
    expect(splash).toBe(true);
    expect(deepest).toBeGreaterThan(0.8);
    expect(deepest).toBeLessThan(4);
    expect(end.swim!.dive).toBeLessThan(0.05);
  });

  it("can't climb a high bank from the water, but gets onto a low one and onto a raft", () => {
    const bank = (height: number) => world((x) => x < 10 ? -5 : height);
    expect(go(standing(0, 0), 10, 2, 0, bank(2.5)).x).toBeLessThan(10.5);
    const out = go(standing(0, 0), 10, 2, 0, bank(0.4));
    expect(out.x).toBeGreaterThan(11);
    expect(feetOf(out)).toBeCloseTo(0.4, 1);
    const raft = { id: "raft", label: "raft", kind: "prop", category: "", asset: { archetype: "block", params: {}, materials: {} },
      position: [8, -0.2, 0], size: [5, 0.5, 5], rotation_y: 0, color: "", accent: "", emissive: 0 } as unknown as SceneObject;
    const on = go(standing(0, 0), 4, 2, 0, world(() => -5, { objects: [raft] }));
    expect(on.on).toBe("raft");
    expect(feetOf(on)).toBeCloseTo(0.3, 1);
  });

  it("jumps out of the water, and falls back into it", () => {
    const sea = channel(6);
    let walker = advance(go(standing(0, 0), 2, 0, 0, sea), 0, 0, true, 1 / 60, sea), highest = -Infinity;
    expect(walker.swim).toBeNull();
    walker = go(walker, 3, 0, 0, sea, 0, (now) => { highest = Math.max(highest, feetOf(now)); });
    expect(highest).toBeGreaterThan(LIFT - WADE + 0.4);
    expect(walker.swim).toBeTruthy();
  });

  it("is carried along by a river that somebody drew, and gets out on its bank", () => {
    const river = { id: "r", label: "River", kind: "river", points: [[-60, 0, 0], [60, 0, 0]], width: 14, depth: 3, speed: 1, foam: 0, splash: 0, color: "#348f9d", opacity: 1, roughness: 0 };
    const land = onSolidGround(world((x) => 9 - x * 0.04, { water: { visible: false, kind: "none", level_m: 0 }, water_features: [river] }));
    expect(currentAt(land, -20, 0).x).toBeGreaterThan(0.5);
    expect(currentAt(land, -20, 5).x).toBeLessThan(currentAt(land, -20, 0).x);
    expect(currentAt(land, -20, 12)).toEqual({ x: 0, z: 0 });
    const start = { ...standing(0, 0), floor: waterOver(land, 0, 0)! - WADE }, drifted = go(start, 10, 0, 0, land);
    expect(drifted.swim).toBeTruthy();
    expect(drifted.x).toBeGreaterThan(6);
    // Against the stream they still get on, and on the bank it lets them go.
    expect(go(start, 6, -SWIM, 0, land).x).toBeLessThan(-2);
    const out = go(start, 9, 0, SWIM, land);
    expect(out.swim).toBeFalsy();
    expect(out.z).toBeGreaterThan(9);
  });

  it("goes down a waterfall and comes up in its pool", () => {
    const fall = { id: "f", label: "Waterfall", kind: "waterfall", points: [[0, 0, 0], [6, 0, 0]], width: 12, depth: 3, speed: 1, foam: 0, splash: 0, color: "#348f9d", opacity: 1, roughness: 0 };
    const river = { ...fall, id: "r", label: "River", kind: "river", points: [[-60, 0, 0], [0, 0, 0]] };
    const land = onSolidGround(world((x) => x < 2 ? 14 : 4, { water: { visible: false, kind: "none", level_m: 0 }, water_features: [river, fall] }));
    let fell = false;
    const end = go({ ...standing(-12, 0), floor: waterOver(land, -12, 0)! - WADE }, 25, SWIM, 0, land, 0, (walker) => { fell ||= walker.jump.height > 2; });
    expect(fell).toBe(true);
    expect(end.x).toBeGreaterThan(5);
    expect(feetOf(end)).toBeLessThan(6);
  });

  it("dives no deeper than the world allows, and not at all where it says so", () => {
    const sea = channel(12, 1), shallow = { ...sea, swimming: { speed: 1, depth: 3, breath: 45 } }, none = { ...sea, swimming: { speed: 1, depth: 0, breath: 45 } };
    const start = go(standing(0, 0), 2, 0, 0, sea);
    expect(go(start, 8, 0, 0, shallow, 1).swim!.dive).toBeCloseTo(3, 1);
    expect(go(start, 8, 0, 0, none, 1).swim!.dive).toBeCloseTo(0, 1);
  });

  it("swims slower than it walks, and faster with a hurry", () => {
    expect(paceOf(false, 2, true)).toBe(SWIM);
    expect(paceOf(true, 2, true)).toBeGreaterThan(SWIM);
    expect(paceOf(false, 0, false)).toBeGreaterThan(paceOf(true, 2, true));
  });
});
