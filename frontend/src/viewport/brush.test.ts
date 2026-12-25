import { expect, it } from "vitest";
import { extendStroke, type GroundSpot } from "./brush";

it("spaces touches evenly along a quick stroke", () => {
  const stroke = extendStroke([[0, 0]], [30, 40], 10);
  expect(stroke).toHaveLength(5);
  stroke.slice(1).forEach(([x, z], i) => expect(Math.hypot(x - stroke[i][0], z - stroke[i][1])).toBeCloseTo(12));
});

it("adds nothing for a small wobble, and stops growing on a very long stroke", () => {
  const start: GroundSpot[] = [[0, 0]];
  expect(extendStroke(start, [3, 0], 10)).toEqual(start);
  expect(extendStroke(start, [100_000, 0], 10)).toHaveLength(40);
});
