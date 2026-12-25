import { describe, expect, it } from "vitest";
import { PadReader, stick } from "./gamepad";

const pad = (axes: number[], down: number[] = []) => ({
  connected: true, axes, buttons: Array.from({ length: 16 }, (_, index) => ({ pressed: down.includes(index) })),
});

describe("a gamepad", () => {
  it("rests when its stick is nearly in the middle", () => {
    expect(stick(0.1, -0.08)).toEqual([0, 0]);
    expect(stick(0, -1)).toEqual([0, -1]);
    expect(Math.hypot(...stick(1, 1))).toBeCloseTo(1);
  });
  it("walks forward when the stick is pushed up, and turns with the other one", () => {
    const state = new PadReader().read([null, pad([0, -1, 1, 0])], 0.1)!;
    expect(state.forward).toBeCloseTo(1);
    expect(state.right).toBeCloseTo(0);
    expect(state.lookAcross).toBeGreaterThan(0);
  });
  it("counts a held button once", () => {
    const reader = new PadReader();
    expect([...reader.read([pad([0, 0], [0])], 0.1)!.pressed]).toEqual(["jump"]);
    expect([...reader.read([pad([0, 0], [0])], 0.1)!.pressed]).toEqual([]);
    reader.read([pad([0, 0])], 0.1);
    expect([...reader.read([pad([0, 0], [0])], 0.1)!.pressed]).toEqual(["jump"]);
  });
  it("runs while a trigger is held", () => {
    expect(new PadReader().read([pad([0, -1], [7])], 0.1)!.run).toBe(true);
  });
  it("casts and aims with the buttons above the triggers", () => {
    expect([...new PadReader().read([pad([0, 0], [4, 5])], 0.1)!.pressed]).toEqual(["aim", "cast"]);
  });
  it("is left out when there is none", () => {
    expect(new PadReader().read([null, null], 0.1)).toBeNull();
  });
});
