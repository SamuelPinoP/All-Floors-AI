import { describe, expect, it } from "vitest";
import type { WaterFeature } from "../types";
import { waterGeometry } from "./waterFeatures";

const feature: WaterFeature = {
  kind: "river", label: "River", points: [[0, 5, 0], [8, 2, 1]], width: 4, depth: 1,
  speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18,
};
describe("water geometry", () => {
  it("builds valid surfaces, rivers and vertical falls with submerged edges", () => {
    for (const kind of ["surface", "river", "waterfall"] as const) {
      const { positions, indices } = waterGeometry({ ...feature, kind });
      expect(positions.length % 3).toBe(0);
      expect(indices.length % 3).toBe(0);
      expect(Math.max(...indices)).toBeLessThan(positions.length / 3);
      expect(Math.min(...positions.filter((_, i) => i % 3 === 1))).toBe(kind === "surface" ? 4 : 1);
    }
    expect(waterGeometry({ ...feature, kind: "waterfall", points: [[0, 5, 0], [0, 0, 0]] })
      .positions.every(Number.isFinite)).toBe(true);
  });
});
