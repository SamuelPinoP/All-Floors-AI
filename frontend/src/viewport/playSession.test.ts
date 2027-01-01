import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { initialTime, nearbyObject, validPlaySave } from "./playSession";

const object = { id: "building-1", kind: "building", position: [0, 0, 0], size: [4, 5, 4], rotation_y: 0 } as SceneObject;
const preview = { terrain: { seed: 42, size_m: 100 }, objects: [object] } as Preview;
const save = { version: 1, seed: 42, position: { x: 5, z: 0, yaw: 0, pitch: 0.2, time: 0.5,
  firstPerson: false, cycle: true } };

describe("play sessions", () => {
  it("opens at an hour that suits the scene", () => {
    expect(initialTime("night")).toBe(0);
    expect(initialTime("day") * 24).toBeCloseTo(10.2);
    expect(initialTime("dawn")).toBeLessThan(initialTime("day"));
    expect(initialTime("dusk")).toBeGreaterThan(0.6);
    expect(initialTime("anything else")).toBe(initialTime("day"));
  });
  it("finds nearby interactive objects and rejects distant ones", () => {
    expect(nearbyObject([object], 5, 0)?.id).toBe(object.id);
    expect(nearbyObject([object], 20, 0)).toBeNull();
  });
  it("restores a place saved while looking far up or down", () => {
    for (const pitch of [-1.2, 1.3]) expect(validPlaySave({ ...save, position: { ...save.position, pitch } }, preview)).toBe(true);
  });
  it("restores a place that was saved with a quest, which Play no longer has", () => {
    for (const quest of [null, { title: "Visit", description: "Go", targetId: "gone", completed: false, source: "fallback" }]) expect(validPlaySave({ ...save, quest }, preview)).toBe(true);
  });
  it("restores only compatible saves", () => {
    expect(validPlaySave(save, preview)).toBe(true);
    expect(validPlaySave({ ...save, seed: 43 }, preview)).toBe(false);
    expect(validPlaySave({ ...save, position: { ...save.position, x: 100 } }, preview)).toBe(false);
  });
});
