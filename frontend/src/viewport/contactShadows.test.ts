import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { contactShadowVertices } from "./contactShadows";

const terrain: Preview["terrain"] = {
  size_m: 20, resolution: 2, heights: [0, 2, 4, 10], water_level_m: 0, relief_m: 10, preset: "flat", seed: 1,
};
const object: SceneObject = {
  id: "house", label: "House", kind: "building", category: "Buildings", position: [0, 0, 0],
  size: [4, 5, 2], rotation_y: 0, color: "#ffffff", accent: "#000000", emissive: 0,
};

describe("contact shadows", () => {
  it("fades at the boundary and follows the terrain", () => {
    const { positions, colors, indices } = contactShadowVertices(object, terrain);
    expect(positions).toHaveLength(81 * 3);
    expect(indices).toHaveLength(8 * 8 * 6);
    expect(colors[3]).toBe(0);
    expect(colors[(4 * 9 + 4) * 4 + 3]).toBeCloseTo(0.32);
    expect(positions[1]).not.toBe(positions[positions.length - 2]);
  });
  it("rotates the footprint with the object", () => {
    const flat = { ...terrain, heights: [0, 0, 0, 0] };
    const a = contactShadowVertices(object, flat).positions;
    const b = contactShadowVertices({ ...object, rotation_y: Math.PI / 2 }, flat).positions;
    expect(b[0]).toBeCloseTo(a[2]);
    expect(b[2]).toBeCloseTo(-a[0]);
  });
});
