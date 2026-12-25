import { beforeAll, describe, expect, it, vi } from "vitest";
import { drawSurface, GROUNDS, WALLS } from "./surfaces";

// The tests run without a page, and this is all of ImageData that drawing needs.
beforeAll(() => {
  vi.stubGlobal("ImageData", class { data; constructor(public width: number, public height: number) { this.data = new Uint8ClampedArray(width * height * 4); } });
});

describe("drawn surfaces", () => {
  it.each([...WALLS, ...GROUNDS])("$label repeats without a seam and has some texture", (surface) => {
    const side = 64, { data } = drawSurface(surface, side).colour;
    const light = (x: number, y: number) => data[(y * side + x) * 4] + data[(y * side + x) * 4 + 1] + data[(y * side + x) * 4 + 2];
    const step = (a: (i: number) => number, b: (i: number) => number) =>
      Array.from({ length: side }, (_, i) => Math.abs(a(i) - b(i))).reduce((sum, value) => sum + value, 0) / side;
    // The step over the edge is like the steps inside the picture.
    const across = Array.from({ length: side - 1 }, (_, x) => step((i) => light(x, i), (i) => light(x + 1, i)));
    const down = Array.from({ length: side - 1 }, (_, y) => step((i) => light(i, y), (i) => light(i, y + 1)));
    expect(step((i) => light(side - 1, i), (i) => light(0, i))).toBeLessThanOrEqual(Math.max(...across) * 1.5 + 6);
    expect(step((i) => light(i, side - 1), (i) => light(i, 0))).toBeLessThanOrEqual(Math.max(...down) * 1.5 + 6);
    expect(Math.max(...across, ...down)).toBeGreaterThan(1);
  });

  it("points its bumps away from the surface", () => {
    const { data } = drawSurface(WALLS[1], 32).normal;
    for (let i = 2; i < data.length; i += 4) expect(data[i]).toBeGreaterThanOrEqual(127);
  });
});
