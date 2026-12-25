import { expect, test } from "vitest";
import type { Place, Preview } from "../types";
import { across, freePlace, overlaps, sideBySide, snapped, within } from "./maps";

const at = (x: number, z: number, size_m = 200): Place => ({ x, z, size_m, turn: 0 });

/** A level square of land, 1 km across, with a tall ridge along its west side. */
function land(): Pick<Preview, "terrain" | "water"> {
  const n = 21, heights = Array.from({ length: n * n }, (_, i) => (i % n < 8 ? (i % 2) * 90 : 5));
  return { terrain: { resolution: n, size_m: 1000, heights }, water: { visible: false, kind: "none", level_m: 0 } } as unknown as Pick<Preview, "terrain" | "water">;
}

test("floors may touch, and may not lie on each other", () => {
  expect(overlaps(at(0, 0), at(200, 0))).toBe(false);
  expect(overlaps(at(0, 0), at(190, 0))).toBe(true);
  expect(overlaps(at(0, 0, 100), at(150, 150, 200))).toBe(false);
});

test("a floor stays on the master", () => {
  expect(within(at(480, -900), 1000)).toEqual(at(400, -400));
  expect(within(at(30, 10, 1000), 1000)).toEqual(at(0, 0, 1000));
});

test("a floor that is dragged goes to round places, and to the edge of its neighbour when it is near", () => {
  expect(snapped(at(123.4, -87), [], 2000, 12)).toEqual(at(120, -90));
  expect(snapped(at(208, 96), [at(0, 100)], 2000, 12)).toEqual(at(200, 100));
  expect(snapped(at(395, 3), [], 1000, 12)).toEqual(at(400, 0));
});

test("a new floor starts on level ground that no other floor has", () => {
  const first = freePlace(land(), [])!;
  expect(first.size_m).toBe(350);
  expect(first.x - first.size_m / 2).toBeGreaterThan(-170);
  const second = freePlace(land(), [first])!;
  expect(overlaps(first, second)).toBe(false);
  expect(freePlace(land(), [at(0, 0, 1000)])).toBeNull();
  expect(freePlace(land(), [first], 900)).toBeNull();
});

test("a size reads as people say it", () => {
  expect([across(600), across(1500), across(2000)]).toEqual(["600 m", "1.5 km", "2 km"]);
});

test("worlds lie side by side with land between them, on no more than they need", () => {
  const two = sideBySide([800, 800])!;
  expect(two.size).toBe(2000);
  expect(two.places.map(({ x, z }) => [x, z])).toEqual([[-465, 0], [465, 0]]);
  for (const sizes of [[300, 200], [600, 400, 400], [800, 800, 800, 800], [2000 / 3, 500, 500, 300, 200]]) {
    const { size, places } = sideBySide(sizes)!;
    places.forEach((place, i) => {
      expect(place.size_m).toBe(sizes[i]);
      expect(within(place, size)).toEqual(place);
      expect(places.some((other, k) => k !== i && overlaps(place, other))).toBe(false);
    });
  }
  expect(sideBySide([1200, 1200])).toBeNull();
});
