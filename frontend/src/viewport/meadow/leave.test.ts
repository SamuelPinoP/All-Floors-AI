import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview } from "../../types";
import { bloom, grassBunch, meadowModels } from "./leave";

const world = (theme: string, preset = "hills") => ({ theme, terrain: { preset, size_m: 200, resolution: 2, heights: [0, 0, 0, 0] }, objects: [] }) as unknown as Preview;
const boxOf = (geometry: THREE.BufferGeometry) => { geometry.computeBoundingBox(); return geometry.boundingBox!; };

describe("grass and flowers for other programs", () => {
  it("stand on the ground, as tall as in the studio, each sort with a shape of its own", () => {
    const [soft, broad, fine] = (["Grass_Soft", "Grass_Broad", "Grass_Fine"] as const).map((sort) => boxOf(grassBunch(sort, 0.42, 0, 40, 5)));
    for (const box of [soft, broad, fine]) { expect(box.min.y).toBeGreaterThan(-0.01); expect(box.min.y).toBeLessThan(0.01); }
    expect(soft.max.y).toBeGreaterThan(0.25);
    expect(soft.max.y).toBeLessThan(0.5);
    expect(fine.max.x - fine.min.x).toBeLessThan((broad.max.x - broad.min.x) * 0.6);
  });

  it("bend in the wind from a foot that stands still", () => {
    for (const geometry of [grassBunch("Grass_Soft", 0.42, 0.3, 16, 3), bloom("poppy", new THREE.Color("#e8412f"))]) {
      const { position, uv1 } = geometry.attributes;
      for (let i = 0; i < position.count; i++) if (position.getY(i) < 0.005) expect(uv1.getX(i)).toBeLessThan(0.02);
      expect(Math.max(...Array.from({ length: uv1.count }, (_, i) => uv1.getX(i)))).toBeGreaterThan(0.5);
    }
  });

  it("come lighter for further away, and only where they grow", () => {
    const green = meadowModels(world("natural")), count = (mesh: THREE.Mesh) => mesh.geometry.index!.count / 3;
    expect(green.map(({ name }) => name)).toEqual(["Grass_Soft", "Grass_Broad", "Grass_Fine", "Flower_Daisy", "Flower_Dandelion", "Flower_Poppy", "Flower_Bellflower", "Flower_Lavender"]);
    for (const { name, levels } of green) if (name.startsWith("Grass")) {
      const [near, , far] = levels.map(([mesh]) => count(mesh));
      expect(near).toBeLessThanOrEqual(400);
      expect(far).toBeLessThan(near * 0.1);
    }
    expect(meadowModels(world("cyberpunk"))).toEqual([]);
    expect(meadowModels(world("natural", "canyon")).map(({ name }) => name)).toEqual(["Grass_Soft", "Grass_Broad", "Grass_Fine"]);
  });
});
