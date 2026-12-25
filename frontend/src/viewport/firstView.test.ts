import { expect, it } from "vitest";
import type { Preview } from "../types";
import { firstView } from "./firstView";

const N = 41, SIZE = 400;
const world = (height: (x: number, z: number) => number, landmark = { label: "Great tree", object_id: "tree_001" as string | null,
  height_m: 20, position: [0, 0, 0] as [number, number, number], reach_m: 40 }) => ({
  terrain: { size_m: SIZE, resolution: N, heights: Array.from({ length: N * N }, (_, i) =>
    height((i % N / (N - 1) - 0.5) * SIZE, (Math.floor(i / N) / (N - 1) - 0.5) * SIZE)) },
  lighting: { direction: [0.4, 0.8, 0.3] }, landmark,
}) as unknown as Preview;
const dry = () => false;

it("looks at the landmark from close by and above the ground", () => {
  const view = firstView(world(() => 0), dry)!;
  expect(view.target).toEqual([0, 20 * 0.42, 0]);
  const distance = Math.hypot(view.camera[0], view.camera[2]);
  expect(distance).toBeGreaterThan(40);
  expect(distance).toBeLessThan(130);
  expect(view.camera[1]).toBeGreaterThan(9);
});

it("does not look through a hill", () => {
  const hill = (x: number, z: number) => x > 25 && x < 60 && Math.abs(z) < 200 ? 90 : 0;
  expect(firstView(world(hill), dry)!.camera[0]).toBeLessThan(26);
});

it("puts water in the picture", () => {
  const view = firstView(world(() => 0), (x) => x < -60)!;
  expect(view.camera[0]).toBeGreaterThan(20); // from land, looking out over it
});

it("leaves summits and older projects to the usual view", () => {
  expect(firstView({ ...world(() => 0), landmark: undefined } as Preview, dry)).toBeNull();
  const summit = world(() => 0, { label: "Summit", object_id: null, height_m: 90, position: [0, 90, 0], reach_m: 90 });
  expect(firstView(summit, dry)).toBeNull();
});
