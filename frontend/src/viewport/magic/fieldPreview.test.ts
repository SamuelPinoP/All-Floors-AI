import { expect, it } from "vitest";
import { frameLines } from "./fieldPreview";

it("puts lines around the whole field, on the ground and as high as it is", () => {
  const lines = frameLines({ long: 30, wide: 6, high: 5, darkness: 0.5, stays: 8, blinds: true }, { x: 1, z: 2, ahead: { x: 0, z: 1 } }, () => 10);
  const all = (axis: number) => lines.filter((_, i) => i % 3 === axis);
  expect([Math.min(...all(0)), Math.max(...all(0))]).toEqual([-2, 4]);
  expect([Math.min(...all(2)), Math.max(...all(2))]).toEqual([2, 32]);
  expect(Math.max(...all(1))).toBe(15);
  expect(lines.length % 6).toBe(0);
});
