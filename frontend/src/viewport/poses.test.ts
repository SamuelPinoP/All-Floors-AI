import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { copyEdits, groundPoint, moved, poseEdits, resized, turned, type Pose } from "./poses";

const slope = (x: number) => x / 10;
const house: Pose = { id: "house", position: [0, 0.5, 0], size: [10, 6, 8], rotation_y: 0 };
const tree: Pose = { id: "tree", position: [20, 2, 0], size: [4, 9, 4], rotation_y: 1 };
const near = (values: number[], wanted: number[]) => values.forEach((value, i) => expect(value).toBeCloseTo(wanted[i], 6));

describe("moving", () => {
  it("follows the ground and keeps the height above it", () => {
    const [a, b] = moved([house, tree], [30, 0, 5], slope, 100);
    near(a.position, [30, 3.5, 5]);
    near(b.position, [50, 5, 5]);
  });

  it("lifts without moving sideways", () => {
    near(moved([house], [0, 4, 0], slope, 100)[0].position, [0, 4.5, 0]);
  });

  it("stops the whole group at the edge, so its shape stays", () => {
    const [a, b] = moved([house, tree], [500, 0, 0], slope, 100);
    expect(b.position[0]).toBe(98);
    expect(b.position[0] - a.position[0]).toBe(20);
  });
});

it("turns a group around its middle, the way three.js turns things", () => {
  const [a, b] = turned([house, tree], [10, 0], Math.PI / 2, () => 0, 100);
  near(a.position, [10, 0.5, 10]);
  near(b.position, [10, 2, -10]);
  expect(a.rotation_y).toBeCloseTo(Math.PI / 2);
});

it("keeps a turn in the range the backend accepts", () => {
  let pose = tree;
  for (let i = 0; i < 9; i++) [pose] = turned([pose], [0, 0], 3, () => 0, 100);
  expect(Math.abs(pose.rotation_y)).toBeLessThanOrEqual(Math.PI * 2);
});

it("resizes within the sizes the backend accepts", () => {
  expect(resized([house], [0, 0], [2, 1, 1], () => 0, 100)[0].size).toEqual([20, 6, 8]);
  expect(resized([house], [0, 0], [0.0001, 1000, 1], () => 0, 100)[0].size).toEqual([0.1, 260, 8]);
});

it("sends only what changed", () => {
  const [away] = moved([house], [5, 0, 0], () => 0, 100);
  const [tall] = resized([tree], [20, 0], [1, 2, 1], () => 0, 100);
  expect(poseEdits([house, tree], [house, tree])).toEqual([]);
  expect(poseEdits([house, tree], [away, tall])).toEqual([
    { type: "move_object", object_id: "house", position: [5, 0.5, 0], rotation_y: 0 },
    { type: "update_object", object_id: "tree", position: [20, 2, 0], rotation_y: 1, size: [4, 18, 4] },
  ]);
});

it("puts copies beside the originals, on the side that has room", () => {
  const at = (x: number) => copyEdits([{ ...house, position: [x, 0, 0] } as unknown as SceneObject], () => 0, 50)[0].position;
  expect(at(0)).toEqual([11, 0, 0]);
  expect(at(44)).toEqual([33, 0, 0]);
});

it("finds where a ray meets the ground", () => {
  const hit = groundPoint([0, 50, 0], [0.6, -0.8, 0], slope, 200)!;
  expect(hit[1]).toBeCloseTo(slope(hit[0]), 1);
  expect(groundPoint([0, 50, 0], [0, 1, 0], slope, 200)).toBeNull();
  expect(groundPoint([0, 50, 0], [-0.999, -0.04, 0], () => 0, 200)).toBeNull();
});
