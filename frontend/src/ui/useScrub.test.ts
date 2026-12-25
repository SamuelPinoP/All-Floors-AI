import { expect, it } from "vitest";
import { pulled } from "./useScrub";

it("goes slower with Shift, faster with Ctrl, and stops at the smallest value", () => {
  expect(pulled(10, 20, 0.05)).toBeCloseTo(11);
  expect(pulled(10, 20, 0.05, { shiftKey: true })).toBeCloseTo(10.1);
  expect(pulled(10, 20, 0.05, { ctrlKey: true })).toBeCloseTo(20);
  expect(pulled(1, -100, 0.05, {}, 0.1)).toBe(0.1);
});
