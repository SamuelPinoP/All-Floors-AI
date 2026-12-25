import { describe, expect, it } from "vitest";
import type { Happening } from "../engine/fight";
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
    sound.hear(bolts.map((bolt) => ({ what: "lands", bolt, cast: { bolts } })) as unknown as Happening[], [], me);
    expect(heard.length).toBeLessThanOrEqual(3);
    expect(heard.reduce((sum, { volume }) => sum + volume, 0)).toBeLessThan(2);
  });

  it("follows a cast from the first cold to the last splinter", () => {
    const { heard, sound } = listen(), bolt = { at: [0, 2, -3], seed: 0.4 }, cast = { bolts: [bolt], goal: [0, 1, -9] };
    for (const event of [{ what: "cast", cast }, { what: "forms", cast, bolt }, { what: "leaves", cast, bolt }, { what: "lands", cast, bolt }, { what: "freezes", foe: foe(0, -9) }, { what: "end", cast }, { what: "thaws", foe: foe(0, -9) }])
      sound.hear([event] as unknown as Happening[], [], me);
    expect(heard.map(({ name }) => name)).toEqual(["ice-frost", "ice-form", "ice-fly", "ice-hit", "ice-frost", "ice-burst", "ice-break"]);
  });

  it("hears heavy steps and stones that fall", () => {
    const { heard, sound } = listen();
    sound.hear([], [{ at: { x: 0, z: -4 }, hard: 0.2 }, { at: { x: 0, z: -200 }, hard: 0.2 }], me);
    expect(heard.map(({ name }) => name)).toEqual(["golem-step"]);
  });
});
