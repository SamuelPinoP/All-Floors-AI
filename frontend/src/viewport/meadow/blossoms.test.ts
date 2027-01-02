import { describe, expect, it } from "vitest";
import { blossoms } from "./blossoms";
import { BLOOMS, HEADS } from "./flowers";

describe("blossoms", () => {
  it("lie on an open flower of every kind", () => {
    Object.entries(BLOOMS).forEach(([name, make], kind) => {
      const { position } = make().attributes, [x, y, z] = HEADS[kind];
      let nearest = Infinity, above = 0;
      for (let i = 0; i < position.count; i++) {
        nearest = Math.min(nearest, Math.hypot(position.getX(i) - x, position.getY(i) - y, position.getZ(i) - z));
        if (Math.hypot(position.getX(i) - x, position.getZ(i) - z) < 0.01) above = Math.max(above, position.getY(i) - y);
      }
      expect(nearest, name).toBeLessThan(0.02);
      expect(above, name).toBeLessThan(0.02);
    });
  });

  it("turn and grow with their plant, and leave out what is far away or hasn't grown", () => {
    const roots = new Float32Array([2, 5, 3, 0.1, 2.5, 5, 3, 0.9, 40, 5, 3, 0.1]), kinds = new Float32Array([2, 0, 16.5, 1, 2, 0, 16.5, 1, 2, 0, 16.5, 1]);
    const found = blossoms(roots, kinds, 0, 0, 10);
    expect(found).toHaveLength(1);
    // A quarter turn: what stood to the east of the foot stands to the south of it.
    expect(found[0].x).toBeCloseTo(2, 2);
    expect(found[0].z).toBeCloseTo(3.03, 2);
    expect(found[0].y).toBeCloseTo(5.56, 2);
    expect(found[0].foot).toEqual([2, 3]);
  });
});
