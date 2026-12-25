import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BLOOM_COLOUR, BLOOMS } from "./flowers";
import { PLANTS } from "./places";

const kinds = Object.keys(BLOOMS) as (keyof typeof BLOOMS)[];
const size = (shape: THREE.BufferGeometry) => { shape.computeBoundingBox(); return shape.boundingBox!; };

describe("flowers", () => {
  it.each(kinds)("draws a %s from the ground up, without a broken corner", (kind) => {
    const shape = BLOOMS[kind](), box = size(shape), corners = shape.getAttribute("position").count;
    for (const name of Object.keys(shape.attributes)) {
      const values = shape.getAttribute(name);
      expect(values.count, name).toBe(corners);
      expect(Array.from(values.array).every(Number.isFinite), name).toBe(true);
    }
    expect(Math.abs(box.min.y)).toBeLessThan(0.2);
    expect(box.max.y).toBeGreaterThan(0.3);
    // Thousands of them stand close by, so none may cost much.
    expect(shape.index!.count / 3).toBeLessThan(2000);
  });

  it("gives every kind a place and a colour of its own", () => {
    expect(kinds.map((kind) => PLANTS[kind])).toEqual([10, 11, 12, 13, 14]);
    expect(kinds.every((kind) => BLOOM_COLOUR[kind] >= 0)).toBe(true);
  });

  it("draws the same flower every time", () => {
    for (const kind of kinds) expect(BLOOMS[kind]().getAttribute("position").array).toEqual(BLOOMS[kind]().getAttribute("position").array);
  });
});
