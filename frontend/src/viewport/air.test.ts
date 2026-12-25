import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { mistField, mistiness } from "./air";

const clear = { fog: 0.2, rain: 0, cloud: 0.2 };
const world = (preset = "valley", sea: number | null = null) => ({
  terrain: { size_m: 800, preset, water_level_m: sea ?? -50 }, water: { visible: sea !== null, kind: "sea", level_m: sea ?? -50 }, rivers: [], lighting: { neon: false },
}) as unknown as Preview;
/** A valley along x, 90 metres deep. */
const valley = (_: number, z: number) => Math.min(90, Math.abs(z) * 0.4);

describe("mist", () => {
  it("comes at dawn and after rain, and is gone on a dry afternoon", () => {
    const at = (hour: number, more = {}) => mistiness({ hour, ...clear, ...more });
    expect(at(6.5)).toBeGreaterThan(0.8);
    expect(at(14)).toBeLessThan(0.2);
    expect(at(14, { rain: 1 })).toBeGreaterThan(at(14) + 0.4);
    expect(at(23)).toBeGreaterThan(at(14));
    for (let hour = 0; hour < 24; hour += 0.25) expect(Math.abs(at(hour + 0.25) - at(hour))).toBeLessThan(0.2);
  });

  it("lies in the valley and not on the ridge", () => {
    const { level, amount, size } = mistField(world(), valley), side = Math.sqrt(level.length);
    const at = (x: number, z: number) => Math.floor((z / size + 0.5) * side) * side + Math.floor((x / size + 0.5) * side);
    expect(amount[at(0, 0)]).toBeGreaterThan(amount[at(0, 500)] * 3);
    expect(level[at(0, 0)]).toBeLessThan(15);
    // Its top follows the low ground, so halfway up a slope you stand above it.
    expect(valley(0, 120) - level[at(0, 120)]).toBeGreaterThan(8);
  });

  it("gathers over water, and hardly at all in a desert", () => {
    const lake = mistField(world("lake", 5), (x) => x < 0 ? 0 : 6), dry = mistField(world("canyon"), valley), damp = mistField(world(), valley);
    const row = lake.level.length / 2;
    expect(lake.amount[row + 20]).toBeGreaterThan(lake.amount[row + 80] * 3);
    expect(lake.level[row + 20]).toBeCloseTo(5, 0);
    expect(Math.max(...dry.amount)).toBeLessThan(Math.max(...damp.amount) * 0.2);
  });
});
