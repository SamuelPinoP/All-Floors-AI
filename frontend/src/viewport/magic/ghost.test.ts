import { expect, it } from "vitest";
import { SHIP_COLOR } from "../../engine/spells";
import { tonesOf } from "./ghost";

it("glows in its own colour, pale green when nobody chose one", () => {
  const { pale, mist } = tonesOf(), red = tonesOf("#ff0000");
  expect(tonesOf(SHIP_COLOR).pale).toEqual(pale);
  expect(pale.g).toBeGreaterThan(pale.b);
  expect(pale.b).toBeGreaterThan(pale.r * 2);
  expect(red.pale.r).toBeGreaterThan(1);
  expect(red.pale.g).toBeLessThan(0.05);
  // The mist around it only leans towards that colour.
  expect(Math.min(mist.r, mist.g, mist.b)).toBeGreaterThan(0.9);
  expect(red.mist.g).toBeGreaterThan(0.7);
});

it("keeps a black ship dark, with cloth that can still be seen", () => {
  const black = tonesOf("#000000");
  expect(black.pale.r + black.pale.g + black.pale.b).toBe(0);
  expect(black.cloth.r).toBeGreaterThan(0.3);
});
