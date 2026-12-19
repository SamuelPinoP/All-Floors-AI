import { describe, expect, it } from "vitest";
import { buildAssetGeometry } from "./assets";
import type { SceneObject } from "../types";

describe("imported asset geometry", () => {
  it("scales normalized vertices to the instance dimensions", () => {
    const object: SceneObject = {
      id: "triangle", label: "Triangle", kind: "prop", category: "Props",
      position: [0, 0, 0], size: [4, 6, 8], rotation_y: 0,
      color: "#aab3c2", accent: "#78879b", emissive: 0,
      asset: {
        engine: "p2w-imported-obj", archetype: "imported_mesh", label: "Triangle",
        group: "prop", category: "Imported", variant: 0, params: {}, triangles: 1,
        materials: { body: "#aab3c2", trim: "#78879b", glass: "#34485e", glow: "#ffffff" },
        custom_mesh: { vertices: [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0, 1, 0.5]], faces: [[0, 1, 2]] },
      },
    };
    const mesh = buildAssetGeometry(object);
    expect(mesh.triangles).toBe(1);
    expect(Array.from(mesh.solid!.getAttribute("position").array)).toEqual([-2, 0, -4, 2, 0, -4, 0, 6, 4]);
    mesh.solid?.dispose();
    mesh.glow?.dispose();
  });
});
