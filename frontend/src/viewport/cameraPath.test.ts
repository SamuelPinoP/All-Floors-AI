import { describe, expect, it } from "vitest";
import { between, clearView, crosses, obstacle, type Box, type View } from "./cameraPath";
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

  it("sees a lamp that stands beside a big tree", () => {
    const tree = obstacle({ kind: "tree", position: [3, 0, 3], size: [9, 13, 9] })!, lamp: Box = { min: [-0.2, 0, -0.2], max: [0.2, 8, 0.2] };
    expect(obstacle({ kind: "building", position: [0, 0, 0], size: [9, 13, 9] })).toBeNull();
    expect(crosses([-4, 4, 4], [4, 4, -4], tree)).toBe(false); // past its crown, through the corner of its box
    expect(sees(clearView(lamp, [0.4, 0.4, 0.8], 22, [tree], flat), tree)).toBe(true);
  });

  it("keeps the picture clear, not only the line to the thing", () => {
    const trees = [-9, -4, 4, 9].map((x) => obstacle({ kind: "tree", position: [x, 0, 14], size: [8, 9, 8] })!), pole: Box = { min: [-0.2, 0, -0.2], max: [0.2, 5, 0.2] };
    const [camera, target] = clearView(pole, [0, 0.2, 1], 24, trees, flat), beside = (x: number): Point => [target[0] + x, target[1], target[2]];
    expect(trees.some((tree) => [-4, 0, 4].some((x) => crosses(camera, beside(x), tree)))).toBe(false);
  });

  it("finds a side from where all of several things are in sight", () => {
    const spots: Point[] = [[-15, 7, 0], [0, 7, 0], [15, 7, 0]], all: Box = { min: [-15, 0, 0], max: [15, 8, 0.4] };
    const trees = [-15, 15].map((x) => obstacle({ kind: "tree", position: [x, 0, 7], size: [8, 12, 8] })!);
    const [camera] = clearView(all, [0, 0.4, 1], 45, trees, flat, spots);
    for (const spot of spots) expect(trees.some((tree) => crosses(camera, spot, tree))).toBe(false);
  });
});
