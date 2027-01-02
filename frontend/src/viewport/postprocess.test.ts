import { describe, expect, it } from "vitest";
import { wholePixels } from "./postprocess";

/** The row of the depth picture that a step gets for each row it counts, when it counts `counted` of them and there are `rows` (#552). */
const rowsRead = (counted: number, rows: number) => Array.from({ length: rows }, (_, row) => Math.floor((row + 0.5) / counted * rows));
const twice = (read: number[]) => read.filter((row, i) => row === read[i - 1]).length;

describe("the size of the drawn picture", () => {
  it("is a whole number of pixels, as the drawing buffer is", () => {
    expect(wholePixels(1536, 757, 1.25)).toEqual([1920, 946]);
    expect(wholePixels(1911, 617.6, 1.5)).toEqual([2866, 926]);
    expect(wholePixels(0, 0, 1)).toEqual([1, 1]);
  });

  it("lets no step read a row twice, which drew a dark line through the middle", () => {
    // What it was: a height of 453.75 pixels for a picture of 453 rows.
    expect(twice(rowsRead(363 * 1.25, 453))).toBeGreaterThan(0);
    for (const ratio of [0.7, 0.85, 1, 1.1, 1.25, 1.5, 1.75, 2]) for (let height = 600; height < 640; height++) {
      const [, rows] = wholePixels(900, height, ratio);
      expect(twice(rowsRead(rows, Math.floor(height * ratio))), `${height} at ${ratio}`).toBe(0);
    }
  });
});
