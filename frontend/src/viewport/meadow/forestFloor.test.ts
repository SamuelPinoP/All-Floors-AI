import { expect, it } from "vitest";
import * as shaders from "./forestFloor";
import { PLANTS } from "./places";

const { FLOOR } = shaders;

it("keeps what lies under trees cheap, because thousands of pieces lie close by", () => {
  const triangles = (shape: { index: { count: number } | null }) => shape.index!.count / 3;
  expect(triangles(FLOOR.leaf(true))).toBeLessThanOrEqual(20);
  expect(triangles(FLOOR.leaf(false))).toBeLessThan(triangles(FLOOR.leaf(true)));
  expect(triangles(FLOOR.needles())).toBeLessThanOrEqual(18);
  expect(triangles(FLOOR.seedling(true))).toBeLessThanOrEqual(160);
  expect(FLOOR.moss().getAttribute("position").count / 3).toBeLessThanOrEqual(80);
});

it("gives every plant and piece a number of its own", () => {
  const numbers = Object.values(PLANTS);
  expect(new Set(numbers).size).toBe(numbers.length);
});

it("uses no word that the graphics card's language keeps for itself", () => {
  for (const [name, code] of Object.entries(shaders)) {
    if (typeof code === "string") expect(code, name).not.toMatch(/\b(?:float|int|vec[234])\s[^;]*\b(?:long|short|half|input|output|sample|filter|flat|smooth|common|active)\s*=/);
  }
});
