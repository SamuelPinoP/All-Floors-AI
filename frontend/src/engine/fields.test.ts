import { describe, expect, it } from "vitest";
import { fallen, FALLS, reached, RISES, runs, stands, within, type Field, type FieldShape } from "./fields";

const shape: FieldShape = { long: 60, wide: 8, high: 5, darkness: 0.7, stays: 10, blinds: true };
const field = (age: number): Field => ({ id: 1, shape, x: 0, z: 0, ahead: { x: 0, z: -1 }, age });
const full = RISES + runs(shape);

describe("a field of dark glass", () => {
  it("runs ahead of the player, stands, and falls", () => {
    expect(reached(field(0))).toBe(0);
    expect(reached(field(full))).toBe(60);
    expect(stands(field(full + 9.9))).toBe(true);
    expect(stands(field(full + 10.1))).toBe(false);
    expect(fallen(field(full + 10 + FALLS))).toBe(1);
  });

  it("holds who stands between its walls, as far as it has come", () => {
    const there = field(full + 1);
    expect(within(there, 0, -30)).toBe(true);
    expect(within(there, 3.9, -30)).toBe(true);
    expect(within(there, 4.1, -30)).toBe(false);
    expect(within(there, 0, 1)).toBe(false);
    expect(within(there, 0, -61)).toBe(false);
    expect(within(field(RISES + 0.05), 0, -50)).toBe(false);
  });

  it("takes longer to run further, but never long", () => {
    expect(runs({ long: 200 })).toBeGreaterThan(runs({ long: 60 }));
    expect(runs({ long: 300 })).toBeLessThanOrEqual(1.9);
  });
});
