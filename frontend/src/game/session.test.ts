import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { readGame } from "./gameFile";
import { bearing, duration, named, readSave, readSettings, writeSave, writeSettings, DEFAULTS, type GameSave } from "./session";

const tower = { id: "tower", kind: "building", position: [0, 0, -30], size: [10, 40, 10], rotation_y: 0 } as unknown as SceneObject;
const preview = { terrain: { seed: 7, size_m: 200, heights: [0] }, objects: [tower] } as unknown as Preview;
const save: GameSave = { version: 1, seed: 7, seconds: 75.4, found: false,
  position: { x: 3, z: 4, yaw: 1, pitch: 1.2, time: 0.5, firstPerson: true, cycle: true } };

function shelf(broken = false) {
  const kept = new Map<string, string>();
  const guard = () => { if (broken) throw new Error("storage is off"); };
  return {
    getItem: (key: string) => { guard(); return kept.get(key) ?? null; },
    setItem: (key: string, value: string) => { guard(); kept.set(key, value); },
    removeItem: (key: string) => { guard(); kept.delete(key); },
  };
}

describe("a game's saves", () => {
  it("come back as they were left, for the same game only", () => {
    const store = shelf();
    expect(readSave(store, "g1", preview)).toBeNull();
    expect(writeSave(store, "g1", save)).toBe(true);
    expect(readSave(store, "g1", preview)).toEqual(save);
    expect(readSave(store, "g2", preview)).toBeNull();
  });
  it("are left alone when the land has changed", () => {
    const store = shelf();
    writeSave(store, "g1", { ...save, seed: 8 });
    expect(readSave(store, "g1", preview)).toBeNull();
  });
  it("don't stop a browser that keeps nothing", () => {
    const store = shelf(true);
    expect(writeSave(store, "g1", save)).toBe(false);
    expect(readSave(store, "g1", preview)).toBeNull();
    expect(readSettings(store)).toEqual(DEFAULTS);
    expect(() => writeSettings(store, DEFAULTS)).not.toThrow();
  });
});

describe("a game's settings", () => {
  it("keep what was chosen and tell the viewport the quality", () => {
    const store = shelf(), chosen = { quality: "low", look: 1.6, inverted: true, sound: 0.35, music: 0.2 } as const;
    writeSettings(store, chosen);
    expect(readSettings(store)).toEqual(chosen);
    expect(store.getItem("p2w-quality")).toBe("low");
    writeSettings(store, DEFAULTS);
    expect(store.getItem("p2w-quality")).toBeNull();
  });
  it("ignore values that make no sense", () => {
    const store = shelf();
    store.setItem("all-floors-settings", JSON.stringify({ quality: "best", look: 900, inverted: "yes", sound: 7, music: -1 }));
    expect(readSettings(store)).toEqual(DEFAULTS);
  });
});

describe("the way to the goal", () => {
  it("is straight ahead when the player looks at it", () => {
    expect(bearing(tower, { x: 0, z: 0, yaw: 0 })).toEqual({ metres: 25, turn: expect.closeTo(0) });
  });
  it("points right when it lies to the right", () => {
    expect(bearing(tower, { x: -40, z: -30, yaw: 0 }).turn).toBeCloseTo(Math.PI / 2);
    expect(bearing(tower, { x: 40, z: -30, yaw: 0 }).turn).toBeCloseTo(-Math.PI / 2);
  });
});

describe("a game file", () => {
  const game = { format: "all-floors-game", version: 1, id: "g1", title: "", author: "Ana", about: "", goal: "tower", preview };
  it("is read with a name even when it has none", () => {
    expect(readGame(game)).toMatchObject({ title: "Untitled world", author: "Ana", goal: "tower" });
  });
  it("forgets a goal that isn't in the world", () => {
    expect(readGame({ ...game, goal: "gone" }).goal).toBeNull();
  });
  it("says what is wrong in plain words", () => {
    expect(() => readGame(undefined)).toThrow(/Unzip the whole game/);
    expect(() => readGame({ ...game, version: 99 })).toThrow(/newer player/);
  });
});

it("puts a name inside a sentence", () => {
  expect(["Great oak", "Cottage 3", "Neon Tower"].map(named)).toEqual(["the great oak", "Cottage 3", "Neon Tower"]);
});

it("says how long a game took", () => {
  expect([duration(8.2), duration(75.4), duration(600)]).toEqual(["8 s", "1 min 15 s", "10 min 0 s"]);
});
