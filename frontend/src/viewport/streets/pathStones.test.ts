import { expect, it } from "vitest";
import { pathStones } from "./pathStones";

const path = { width_m: 1.4, points: [[0, 0, 0], [0, 0, 6], [3, 0, 10]] as [number, number, number][] };

it("lays stones that keep to the path and stand a little above the ground", () => {
  const shape = pathStones(path, () => 2), at = shape.getAttribute("position");
  expect(shape.index!.count / 3).toBeGreaterThan(2000);
  expect(shape.index!.count / 3).toBeLessThan(16000);
  for (let i = 0; i < at.count; i++) {
    expect(Number.isFinite(at.getX(i) + at.getY(i) + at.getZ(i))).toBe(true);
    expect(at.getY(i)).toBeGreaterThan(1.9);
    expect(at.getY(i)).toBeLessThan(2.08);
    if (at.getZ(i) > 0.5 && at.getZ(i) < 5) expect(Math.abs(at.getX(i))).toBeLessThan(1.15);
  }
});

it("lays the same path every time, and follows the ground", () => {
  const flat = pathStones(path, () => 0).getAttribute("position").array;
  expect(pathStones(path, () => 0).getAttribute("position").array).toEqual(flat);
  const slope = pathStones(path, (_, z) => z).getAttribute("position");
  for (let i = 0; i < slope.count; i += 7) expect(Math.abs(slope.getY(i) - slope.getZ(i))).toBeLessThan(0.12);
});
