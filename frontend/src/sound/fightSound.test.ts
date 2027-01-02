import { describe, expect, it } from "vitest";
import type { Field } from "../engine/fields";
import type { Happening } from "../engine/fight";
import { PLAIN_LOOK } from "../engine/spells";
import { FightSound } from "./fightSound";

describe("what a fight lets you hear", () => {
  const listen = () => {
    const heard: { name: string; volume: number; side: number }[] = [];
    const sound = new FightSound({ play: (name, volume = 1, side = 0) => { heard.push({ name, volume, side }); } });
    return { heard, sound };
  };
  const me = { x: 0, z: 0, yaw: 0 }, foe = (x: number, z: number) => ({ x, z, tall: 3.6 });

  it("is softer far away, and comes from its side", () => {
    const { heard, sound } = listen();
    sound.hear([{ what: "slams", foe: foe(4, 0) }, { what: "slams", foe: foe(-40, 0) }] as unknown as Happening[], [], me);
    expect(heard).toHaveLength(2);
    expect(heard[0].volume).toBeGreaterThan(heard[1].volume * 1.8);
    expect(heard[0].side).toBeGreaterThan(0);
    expect(heard[1].side).toBeLessThan(0);
  });

  it("doesn't pile up when many land in one frame", () => {
    const { heard, sound } = listen(), bolts = Array.from({ length: 20 }, () => ({ at: [0, 1, -5], seed: 0.5 }));
    sound.hear(bolts.map((bolt) => ({ what: "lands", bolt, cast: { bolts, spell: { element: "ice" } } })) as unknown as Happening[], [], me);
    expect(heard.length).toBeLessThanOrEqual(3);
    expect(heard.reduce((sum, { volume }) => sum + volume, 0)).toBeLessThan(2);
  });

  it.each([
    ["ice", "freezes", "thaws", ["ice-frost", "ice-form", "ice-fly", "ice-hit", "ice-frost", "ice-burst", "ice-break"]],
    ["fire", "burns", "falls", ["fire-form", "fire-fly", "fire-hit", "fire-burn", "fire-hit", "golem-fall"]],
    ["lightning", "stuns", "falls", ["bolt-charge", "bolt-hit", "bolt-charge", "golem-fall"]],
  ])("follows a cast of %s from the first moment to the last", (element, on, after, names) => {
    const { heard, sound } = listen(), bolt = { at: [0, 2, -3], seed: 0.4 }, cast = { bolts: [bolt, bolt], goal: [0, 1, -9], spell: { element } };
    for (const event of [{ what: "cast", cast }, { what: "forms", cast, bolt }, { what: "leaves", cast, bolt }, { what: "lands", cast, bolt }, { what: on, foe: foe(0, -9) }, { what: "end", cast }, { what: after, foe: foe(0, -9) }])
      sound.hear([event] as unknown as Happening[], [], me);
    expect(heard.map(({ name }) => name)).toEqual(names);
  });

  it("hears a field come, stand and go, from where it's nearest, and as loud as its spell says", () => {
    const { heard, sound } = listen(), shape = { long: 20, wide: 2, high: 3, darkness: 0.7, stays: 9, blinds: true, outline: "ring" };
    const field = (of: string, age: number, more = {}) => ({ id: 1, of, shape, x: 0, z: 0, ahead: { x: 0, z: -1 }, age, ...more }) as unknown as Field;
    for (const of of ["ice", "fire", "lightning", "mist", "dark"]) for (const what of ["opens", "closes"]) {
      heard.length = 0;
      sound.hear([{ what, field: field(of, 1) }] as unknown as Happening[], [], me);
      expect(heard.length > 0, `${of} ${what}`).toBe(of !== "mist" || what === "opens");
    }
    heard.length = 0;
    for (let age = 3; age < 7; age += 1 / 60) sound.hear([], [], { ...me, x: 9 }, [field("fire", age)]);
    expect(heard.length).toBeGreaterThan(2);
    expect(heard.length).toBeLessThan(9);
    expect(new Set(heard.map(({ name }) => name))).toEqual(new Set(["fire-burn"]));
    const loud = heard[0].volume;
    heard.length = 0;
    sound.hear([], [], { ...me, x: 9 }, [field("fire", 30.5, { id: 2, shape: { ...shape, stays: 99 }, look: { ...PLAIN_LOOK, loud: 0.5 } })]);
    expect(heard[0].volume).toBeCloseTo(loud / 2);
  });

  it("hears heavy steps and stones that fall", () => {
    const { heard, sound } = listen();
    sound.hear([], [{ at: { x: 0, z: -4 }, hard: 0.2 }, { at: { x: 0, z: -200 }, hard: 0.2 }], me);
    expect(heard.map(({ name }) => name)).toEqual(["golem-step"]);
  });
});
