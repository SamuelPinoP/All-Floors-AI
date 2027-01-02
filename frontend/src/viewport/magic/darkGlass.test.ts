import { describe, expect, it } from "vitest";
import { blocksAt } from "./darkGlass";

describe("how dark glass stands", () => {
  it("is one block for a wall, and gets higher towards the end when it rises", () => {
    expect(blocksAt(undefined, 3, 0.5)).toEqual(blocksAt("wall", 3, 0.5));
    expect(blocksAt("wall", 3, 0.5)).toMatchObject([{ wide: 1, high: 1, turn: 0 }]);
    const highs = [0, 0.25, 0.5, 1].map((t) => blocksAt("rising", 0, t)[0].high);
    expect(highs).toEqual([...highs].sort((a, b) => a - b));
    expect(highs.at(-1)).toBe(1);
  });

  it("fills its width with a hall, and leaves room between shards", () => {
    const hall = blocksAt("hall", 0, 0).map(({ across, wide }) => [across - wide / 2, across + wide / 2]).sort(([a], [b]) => a - b);
    expect(hall[0][0]).toBeCloseTo(-0.5);
    expect(hall.at(-1)![1]).toBeCloseTo(0.5);
    for (let i = 1; i < hall.length; i++) expect(hall[i][0]).toBeCloseTo(hall[i - 1][1]);
    for (let step = 0; step < 40; step++) {
      const [haze, ...blades] = blocksAt("shards", step, 0);
      expect(haze).toMatchObject({ wide: 1, long: 1 });
      expect(blades.reduce((sum, { wide }) => sum + wide, 0)).toBeLessThan(0.6);
      for (const { across, wide } of blades) expect(Math.abs(across) + wide / 2).toBeLessThan(0.56);
    }
  });
});
