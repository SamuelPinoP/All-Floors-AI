import { describe, expect, it } from "vitest";
import { surroundings } from "./surroundings";

const n = 33, size = 400, cell = size / (n - 1);

function world(preset: string, height: (x: number, z: number) => number) {
  const heights = Array.from({ length: n * n }, (_, i) => height((i % n) * cell - size / 2, Math.floor(i / n) * cell - size / 2));
  return { resolution: n, size_m: size, heights, relief_m: 90, preset, seed: 7 };
}

const hilly = (x: number, z: number) => 40 + 25 * Math.sin(x / 45) + 15 * Math.cos(z / 60);

describe("surroundings", () => {
  it("starts exactly on the terrain's edge and leaves it without a step", () => {
    for (const preset of ["valley", "canyon", "hills", "flat"]) {
      const terrain = world(preset, hilly), land = surroundings(terrain, null, 0.13), count = land.edge.length;
      land.edge.forEach((point, i) => {
        expect(land.positions[i * 3 + 1]).toBeCloseTo(terrain.heights[point], 3);
        expect(Math.abs(land.positions[(count + i) * 3 + 1] - terrain.heights[point])).toBeLessThan(cell);
      });
    }
  });

  it("covers the ground around the terrain with faces that point up", () => {
    const { positions: p, indices } = surroundings(world("mountains", hilly), null, 0.3);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
      const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
      expect(up).toBeGreaterThan(0);
    }
    expect(p.every(Number.isFinite)).toBe(true);
  });

  it("raises mountains behind mountains and keeps the land beside a flat world low", () => {
    const highest = (preset: string) => {
      const { positions } = surroundings(world(preset, () => 20), null, 0.3);
      return positions.reduce((best, value, i) => i % 3 === 1 ? Math.max(best, value) : best, -Infinity);
    };
    expect(highest("mountains")).toBeGreaterThan(130);
    // An edge with no height at all is a real case: a flat world, or one the owner levelled.
    expect(highest("flat")).toBeGreaterThan(20);
    const near = surroundings(world("flat", () => 20), null, 0.3).heightAt(size * 0.7, 0);
    expect(Math.abs(near - 20)).toBeLessThan(90 * 0.35);
  });

  it("puts open sea around an island, and lets a coast run on", () => {
    const island = surroundings(world("island", (x, z) => 60 - Math.hypot(x, z) * 0.35), 10, 0.3);
    let under = 0;
    for (let angle = 0; angle < 360; angle++) {
      if (island.heightAt(Math.cos(angle) * size, Math.sin(angle) * size) < 10) under += 1;
    }
    expect(under).toBe(360);
    const coast = surroundings(world("coastal", (x) => (x > 0 ? 40 : 0)), 10, 0.3);
    expect(coast.heightAt(150, 300)).toBeGreaterThan(10);
    expect(coast.heightAt(-150, 300)).toBeLessThan(10);
  });
});
