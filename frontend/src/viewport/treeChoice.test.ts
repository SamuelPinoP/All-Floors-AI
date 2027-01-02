import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { treeModel } from "./forest";
import { markOf, shapeOf, sizeAt, treeChoice } from "./treeChoice";

const tree = (id: string, kind = "oak", size = [13, 12, 13], params: object = {}) =>
  ({ id, kind: "tree", label: "Tree", position: [0, 0, 0], size, rotation_y: 0, asset: { archetype: `${kind}_tree`, params, materials: {} } }) as unknown as SceneObject;

describe("what can be picked for a tree (#458)", () => {
  it("is the shape its id comes to, until somebody picks another", () => {
    // `shape_of` in the backend gives the same numbers, and its own test checks them.
    expect(["edit_0a1b2c3d4e5f", "tree_12", "oak 0"].map((id) => shapeOf(tree(id)))).toEqual([37, 56, 35]);
    expect(shapeOf(tree("tree_12", "oak", undefined, { shape: 4 }))).toBe(4);
    for (const wrong of ["4", -1, 1.5, null]) expect(shapeOf(tree("tree_12", "oak", undefined, { shape: wrong }))).toBe(markOf("tree_12") % 60);
  });

  it("is drawn: each shape and each age is another model", () => {
    const shapes = [0, 1, 2].map((shape) => treeModel(tree("a", "oak", undefined, { shape }), "oak"));
    expect(new Set(shapes).size).toBe(3);
    const grown = tree("a", "oak", undefined, { shape: 0 }), ages = (["young", "grown", "old"] as const).map((age) => ({ ...grown, size: sizeAt(grown, age) }));
    expect(new Set(ages.map((each) => treeModel(each, "oak"))).size).toBe(3);
    expect(ages.map((each) => treeChoice(each)!.age)).toEqual(["young", "grown", "old"]);
  });

  it("has ages only where a kind looks different at each", () => {
    expect(treeChoice(tree("a"))).toMatchObject({ shapes: 3, age: "grown" });
    expect(treeChoice(tree("a", "pine"))).toMatchObject({ shapes: 5, age: null });
    expect(treeChoice({ ...tree("a"), kind: "prop" })).toBeNull();
    expect(treeChoice({ ...tree("a"), asset: undefined })).toBeNull();
  });

  it("keeps one that is large for its age large at another", () => {
    const large = tree("a", "birch", [6.2 * 1.05, 14 * 1.05, 6.2 * 1.05]);
    expect(sizeAt(large, "old")[1]).toBeCloseTo(17 * 1.05, 1);
    expect(sizeAt(large, "grown")[1]).toBeCloseTo(14 * 1.05, 1);
  });
});
