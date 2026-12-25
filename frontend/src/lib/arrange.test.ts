import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { lineUp, spaceOut, turnAll } from "./arrange";

const box = (id: string, x: number, z: number, width = 2, rotation_y = 0) =>
  ({ id, position: [x, 0, z], size: [width, 1, 2], rotation_y }) as unknown as SceneObject;
const flat = () => 0;
const at = (edits: ReturnType<typeof lineUp>) => Object.fromEntries(edits.map((edit) => [edit.object_id, edit.position]));

describe("arranging several things", () => {
  it("lines them up by their sides, whatever their width", () => {
    const three = [box("a", 0, 0), box("b", 5, 4, 6), box("c", 9, 8)];
    expect(at(lineUp(three, "x", "low", flat, 100))).toEqual({ a: undefined, b: [2, 0, 4], c: [0, 0, 8] });
    expect(at(lineUp(three, "x", "high", flat, 100))).toEqual({ a: [9, 0, 0], b: [7, 0, 4] });
    expect(at(lineUp(three, "z", "middle", flat, 100))).toEqual({ a: [0, 0, 4], c: [9, 0, 4] });
  });

  it("knows how far a turned thing reaches", () => {
    const [turned] = lineUp([box("a", 0, 0), box("b", 10, 0, 8, Math.PI / 2)], "x", "low", flat, 100);
    expect(turned.position).toEqual([0, 0, 0]);
  });

  it("leaves the same room between them, not the same distance", () => {
    const row = [box("c", 20, 0), box("a", 0, 0), box("b", 3, 0, 6)];
    expect(at(spaceOut(row, "x", flat, 100))).toEqual({ b: [10, 0, 0] });
    expect(spaceOut(row.slice(0, 2), "x", flat, 100)).toEqual([]);
  });

  it("follows the ground and stays inside the world", () => {
    const [moved] = lineUp([box("a", 0, 0), box("b", 40, 0)], "x", "high", (x) => x / 10, 100);
    expect(moved.position).toEqual([40, 4, 0]);
    expect(lineUp([box("a", 0, 0), box("b", 500, 0)], "x", "high", flat, 100)[0].position).toEqual([99, 0, 0]);
  });

  it("turns them all the same way", () => {
    expect(turnAll([box("a", 0, 0, 2, 1), box("b", 0, 0, 2, 0.5)], 0.5)).toHaveLength(1);
  });
});
