import { describe, expect, it } from "vitest";
import { faster, heading } from "./steering";

describe("flying", () => {
  it("goes the way the keys point, never faster on a slant", () => {
    expect(heading(new Set(["w"]))).toEqual([0, 0, 1]);
    expect(heading(new Set(["a", "e"])).map((value) => value.toFixed(2))).toEqual(["-0.71", "0.71", "0.00"]);
    expect(heading(new Set(["w", "s"]))).toEqual([0, 0, 0]);
    expect(Math.hypot(...heading(new Set(["w", "d", "e", "shift"])))).toBeCloseTo(1);
  });

  it("changes speed with the wheel, from a walk to a jet", () => {
    expect(faster(20, -100)).toBeGreaterThan(20);
    expect(faster(20, 100)).toBeLessThan(20);
    let slow = 20, fast = 20;
    for (let i = 0; i < 60; i++) { slow = faster(slow, 1); fast = faster(fast, -1); }
    expect([slow, fast]).toEqual([1, 400]);
  });
});
