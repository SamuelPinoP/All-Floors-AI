import { describe, expect, it } from "vitest";
import { GRASS_LOOKS, grassPicture, OWN_GRASS, withGrass, type GrassLook } from "../lib/grass";
import { drawGrass, GrassPaint } from "./grassPaint";

const red: GrassLook = { ...OWN_GRASS, color: "#b0302a", height: 1.5 }, SIDE = 128, SIZE = 128;
/** The four numbers of one picture at a spot of the land. */
const at = (data: Uint8Array, layer: number, x: number, z: number) => {
  const start = (layer * SIDE * SIDE + Math.floor(z + SIZE / 2) * SIDE + Math.floor(x + SIZE / 2)) * 4;
  return [...data.subarray(start, start + 4)];
};

describe("the grass that somebody chose", () => {
  it("covers all of the land with one look", () => {
    const data = drawGrass(withGrass(null, red), SIZE, SIDE);
    for (const [x, z] of [[0, 0], [-60, 60], [63, -63]]) {
      expect(at(data, 0, x, z)).toEqual([0xb0, 0x30, 0x2a, 255]);
      expect(at(data, 1, x, z)[0]).toBe(Math.round(1.5 / 3 * 255));
    }
  });

  it("is painted along a stroke, with a soft rim, and not at the land's edge", () => {
    const data = drawGrass(withGrass(null, red, [[-30, 0], [70, 0]], 8), SIZE, SIDE);
    expect(at(data, 0, 0, 2)[3]).toBe(255);
    expect(at(data, 0, 0, 7)[3]).toBeGreaterThan(20);
    expect(at(data, 0, 0, 7)[3]).toBeLessThan(200);
    expect(at(data, 0, 0, 12)).toEqual([0, 0, 0, 0]);
    // What lies outside of the world takes the colour of its edge.
    expect(at(data, 0, 63, 0)).toEqual([0, 0, 0, 0]);
  });

  it("is rubbed out again", () => {
    const painted = withGrass(withGrass(null, red, [[0, 0]], 12), null, [[0, 0]], 5), data = drawGrass(painted, SIZE, SIDE);
    expect(at(data, 0, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(at(data, 0, 6, 0)[3]).toBe(255);
  });

  it("costs one point for a look everywhere, and nothing without a choice", () => {
    const paint = new GrassPaint(600);
    paint.set(null);
    expect(paint.groundGrown.value).toBe(0);
    paint.set({ look: red, strokes: [] });
    expect(paint.groundGrown.value).toBe(1);
    expect(paint.groundGrass.value.image.width).toBe(1);
    paint.set(withGrass({ look: red, strokes: [] }, OWN_GRASS, [[0, 0]], 5));
    expect(paint.groundGrass.value.image.width).toBe(1024);
    paint.set(null);
    expect(paint.groundGrown.value).toBe(0);
  });

  it("has a different drawing for every ready look", () => {
    expect(new Set(GRASS_LOOKS.map(({ look, shown }) => grassPicture(look, shown))).size).toBe(GRASS_LOOKS.length);
  });
});
