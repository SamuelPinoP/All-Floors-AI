import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { filterSceneObjects } from "./sceneObjects";

const object = (label: string, category: string, kind: SceneObject["kind"]): SceneObject => ({
  id: label, label, category, kind, position: [0, 0, 0], size: [1, 1, 1],
  rotation_y: 0, color: "#ffffff", accent: "#000000", emissive: 0,
});

describe("filterSceneObjects", () => {
  const objects = [object("Harbor Tower", "Buildings", "building"), object("Pine", "Vegetation", "tree")];
  it("matches names, categories and kinds without regard to case or surrounding spaces", () => {
    expect(filterSceneObjects(objects, "  TOWER ")).toEqual([objects[0]]);
    expect(filterSceneObjects(objects, "vegetation")).toEqual([objects[1]]);
    expect(filterSceneObjects(objects, "BUILDING")).toEqual([objects[0]]);
  });
  it("preserves order and returns all objects for an empty query", () => {
    expect(filterSceneObjects(objects, " ")).toEqual(objects);
    expect(filterSceneObjects(objects, "missing")).toEqual([]);
  });
});
