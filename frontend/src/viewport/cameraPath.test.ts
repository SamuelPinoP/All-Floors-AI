import { describe, expect, it } from "vitest";
import { between, clearView, crosses, type Box, type View } from "./cameraPath";
import type { Point } from "./keyView";

const near = (a: number[], b: number[]) => a.forEach((value, i) => expect(value).toBeCloseTo(b[i], 4));
const flat = () => 0;

describe("gliding from one view to another", () => {
  const from: View = [[0, 30, 40], [0, 0, 0]], to: View = [[100, 10, -20], [100, 0, 0]];

  it("starts where it was and ends where it should", () => {
    between(from, to, 0).forEach((point, i) => near(point, from[i]));
    between(from, to, 1).forEach((point, i) => near(point, to[i]));
  });

  it("goes around the thing it looks at, never through it", () => {
    const back: View = [[0, 30, -40], [0, 0, 0]];
    for (let part = 0; part <= 1; part += 0.1) expect(Math.hypot(...between(from, back, part)[0])).toBeCloseTo(50);
  });

  it("comes down from straight above without a spin", () => {
    const [camera] = between([[0, 100, 0.001], [0, 0, 0]], [[70, 70, 0], [0, 0, 0]], 0.5);
    expect(camera[2]).toBeCloseTo(0);
  });
});

describe("standing where nothing is in the way", () => {
  const house: Box = { min: [-5, 0, -5], max: [5, 6, 5] };
  const wall = (z: number): Box => ({ min: [-30, 0, z - 1], max: [30, 20, z + 1] });
  const sees = ([camera, target]: View, box: Box) => !crosses(camera, target, box);
  const south: Point = [0, 0.3, 1];

  it("takes the side that was asked for when it is free", () => {
    const [camera, target] = clearView(house, south, 30, [], flat);
    near(target, [0, 3, 0]);
    expect(camera[0]).toBeCloseTo(0);
    expect(camera[2]).toBeGreaterThan(20);
  });

  it("looks from another side when something stands in front", () => {
    const tree = wall(15), view = clearView(house, south, 30, [tree], flat);
    expect(sees(view, tree)).toBe(true);
    expect(Math.hypot(...view[0].map((value, i) => value - view[1][i]))).toBeCloseTo(30);
  });

  it("looks over a ring of trees", () => {
    const ring = [wall(12), wall(-12), { min: [11, 0, -30], max: [13, 9, 30] }, { min: [-13, 0, -30], max: [-11, 9, 30] }] as Box[];
    ring.forEach((box) => { box.max[1] = 9; });
    const view = clearView(house, south, 30, ring, flat);
    expect(ring.every((box) => sees(view, box))).toBe(true);
  });

  it("never stands inside a hill", () => {
    const hill = (x: number, z: number) => (z > 10 ? 60 : 0);
    const [camera] = clearView(house, south, 30, [], hill);
    expect(camera[1]).toBeGreaterThan(hill(camera[0], camera[2]));
  });
});
