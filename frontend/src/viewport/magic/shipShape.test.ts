import { expect, it } from "vitest";
import { shipShape } from "./shipShape";

it("draws a ship as tall as one, longer than it is wide, and the same on both sides", () => {
  const shape = shipShape();
  shape.computeBoundingBox();
  const { min, max } = shape.boundingBox!;
  expect(min.y).toBeGreaterThan(-0.02);
  expect(max.y).toBeCloseTo(1, 1);
  expect(max.z - min.z).toBeGreaterThan(3 * (max.x - min.x) * 0.6);
  expect(max.x + min.x).toBeCloseTo(0, 2);
  expect([...shape.getAttribute("position").array].every(Number.isFinite)).toBe(true);
});
