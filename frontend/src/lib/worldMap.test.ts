import { expect, test } from "vitest";
import type { Preview } from "../types";
import { cornersOf, landColors, reliefOf, type MapWorld } from "./worldMap";

const n = 11, size = 400;
const world = (more: object = {}, heights = Array<number>(n * n).fill(10)) => ({
  theme: "natural", terrain: { preset: "hills", resolution: n, size_m: size, heights, masks: { grass: btoa("\xff".repeat(n * n)) } }, water: { visible: false, kind: "none", level_m: 0 },
  rivers: [], roads: [], objects: [], ...more,
}) as unknown as MapWorld;
const pixel = (map: MapWorld, x: number, z: number, px = 81) => {
  const at = (metres: number) => Math.round(((metres + size / 2) / size) * (px - 1)), from = (at(z) * px + at(x)) * 4;
  return [...reliefOf(map, px).slice(from, from + 3)];
};
const floor = (more: object = {}) => ({ number: 1, name: "Canyon", x: 80, z: 0, size_m: 200, turn: 0, theme: "natural", preset: "canyon", seed: 1, ...more }) as NonNullable<Preview["floors"]>[number];

test("a floor has its own colors on the map of the master, and they run into the master's", () => {
  const joined = world({ floors: [floor()] }), green = pixel(joined, -150, 0), red = pixel(joined, 80, 0), seam = pixel(joined, -34, 0);
  expect(green[1]).toBeGreaterThan(green[0]);
  expect(red[0]).toBeGreaterThan(red[1]);
  expect(seam[0]).toBeGreaterThan(green[0]);
  expect(seam[0]).toBeLessThan(red[0]);
  expect(landColors("natural", "canyon").grass).not.toEqual(landColors("natural", "hills").grass);
});

test("a lake is blue where the ground is under it, and only on its own land", () => {
  const lake = { id: "l", kind: "lake", center: [0, 0], radius_m: 150, level_m: 14, area: [-60, -200, 200, 200], apart: [[100, -40, 140, 40]] };
  const wet = world({ water: { visible: true, kind: "lake", level_m: 14, bodies: [lake] } });
  const blue = ([r, , b]: number[]) => b > r * 1.2;
  expect(blue(pixel(wet, 0, 0))).toBe(true);
  expect(blue(pixel(wet, -100, 0))).toBe(false);
  expect(blue(pixel(wet, 120, 0))).toBe(false);
  expect(blue(pixel(wet, 180, 100))).toBe(false);
});

test("slopes are lit from the north west", () => {
  const ramp = (toward: number) => world({}, Array.from({ length: n * n }, (_, i) => (i % n) * 8 * toward));
  // Rising to the east, the ground faces west.
  expect(pixel(ramp(1), 0, 0)[1]).toBeGreaterThan(pixel(ramp(-1), 0, 0)[1] + 20);
});

test("a turned house has turned corners", () => {
  const [first] = cornersOf({ position: [10, 0, 20], size: [8, 6, 4], rotation_y: Math.PI / 2 });
  expect(first.map((value) => Number(value.toFixed(3)))).toEqual([8, 24]);
});
