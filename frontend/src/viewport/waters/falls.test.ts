import { expect, it } from "vitest";
import type { WaterFeature } from "../../types";
import { createWaterUniforms } from "./surface";
import { createMist, fallGeometry, fallPoint } from "./falls";

const fall = { id: "f", label: "Fall", kind: "waterfall", points: [[0, 20, 0], [0, 0, 6]], width: 6, depth: 1, speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18 } as WaterFeature;

it("falls ever faster over an edge, and runs evenly down a slope", () => {
  const heights = [0, 0.25, 0.5, 0.75, 1].map((t) => fallPoint([0, 20, 0], [0, 0, 6], t)[1]);
  const steps = heights.slice(1).map((y, i) => heights[i] - y);
  expect(steps.every((step, i) => !i || step > steps[i - 1])).toBe(true);
  expect([heights[0], heights[4]]).toEqual([20, 0]);
  expect(fallPoint([0, 2, 0], [0, 0, 20], 0.5)[1]).toBeCloseTo(1);
});

it("slides over rock that is in its way, and starts and ends where it was drawn", () => {
  const rock = (_x: number, z: number) => (z > 1 && z < 4 ? 15 : -5), sheet = fallGeometry(fall, rock), at = sheet.getAttribute("position");
  for (let i = 0; i < at.count; i++) if (at.getZ(i) > 1 && at.getZ(i) < 4) expect(at.getY(i)).toBeGreaterThan(15);
  sheet.computeBoundingBox();
  expect(sheet.boundingBox!.max.y).toBeCloseTo(20, 0);
  expect(sheet.boundingBox!.min.y).toBeCloseTo(0, 0);
  expect(sheet.boundingBox!.max.x - sheet.boundingBox!.min.x).toBeGreaterThan(5.5);
});

it("makes more mist with a higher splash, and none without", () => {
  const drops = (splash: number) => createMist({ ...fall, splash }, createWaterUniforms({} as Parameters<typeof createWaterUniforms>[0]))?.geometry.getAttribute("position").count ?? 0;
  expect(drops(1)).toBeGreaterThan(drops(0.3));
  expect(drops(0)).toBe(0);
});
