import { expect, it } from "vitest";
import type { Road } from "../../types";
import { surroundings } from "../surroundings";
import { roadsBeyond } from "./beyond";

const road = (id: string, points: Road["points"]) => ({ id, label: "Country road", width_m: 6, points }) as Road;
const hills = (x: number, z: number) => Math.sin(x / 70) * 9 + Math.cos(z / 90) * 7;

it("leads a road on from the edge of the world, over the ground and outwards", () => {
  const [lane, ...more] = roadsBeyond([road("a", [[0, 3, 0], [150, 3, 10], [300, hills(300, 20), 20]])], 600, hills);
  expect(more).toEqual([]);
  const { sections } = lane, last = sections[sections.length - 1];
  expect([sections[0].x, sections[0].z]).toEqual([300, 20]);
  expect(sections[0].y).toBeCloseTo(hills(300, 20), 3);
  expect(last.x).toBeGreaterThan(600);
  // Never under the ground once it has left the edge, and never floating high over it.
  for (const s of sections.slice(8)) {
    expect(s.y).toBeGreaterThan(hills(s.x, s.z));
    expect(s.y - hills(s.x, s.z)).toBeLessThan(2.5);
  }
});

it("leaves roads alone that end inside the world, and lets two that leave at one place go on as one", () => {
  const inside = road("a", [[0, 0, 0], [200, 0, 0]]), one = road("b", [[0, 0, 50], [0, 0, 299]]), two = road("c", [[80, 0, 90], [4, 0, 298]]);
  expect(roadsBeyond([inside], 600, hills)).toEqual([]);
  expect(roadsBeyond([inside, one, two], 600, hills)).toHaveLength(1);
});

it("knows the height of the triangles that the scenery is drawn with", () => {
  const n = 33, heights = Array.from({ length: n * n }, (_, i) => Math.sin(i % n / 5) * 8 + Math.cos(Math.floor(i / n) / 4) * 6);
  const land = surroundings({ resolution: n, size_m: 400, heights, relief_m: 30, preset: "hills", seed: 4 }, null, 0.06), { positions, indices, drawnAt } = land;
  let checked = 0;
  for (let i = 0; i < indices.length && i < 90000; i += 303) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[i - i % 3 + k] * 3), mean = (axis: number) => (positions[a + axis] + positions[b + axis] + positions[c + axis]) / 3;
    if (Math.max(Math.abs(mean(0)), Math.abs(mean(2))) > 900) continue;
    expect(Math.abs(drawnAt(mean(0), mean(2)) - mean(1))).toBeLessThan(0.35);
    checked++;
  }
  expect(checked).toBeGreaterThan(20);
});
