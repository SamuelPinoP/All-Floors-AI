import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { torn } from "../../engine/spells";
import { boulder } from "./stone";

describe("a rock", () => {
  it("is a closed body about a metre across with edges that are worn", () => {
    for (const seed of [3, 10, 17]) {
      const shape = boulder(seed, 6), box = new THREE.Box3().setFromBufferAttribute(shape.getAttribute("position") as THREE.BufferAttribute), size = box.getSize(new THREE.Vector3());
      for (const side of size.toArray()) { expect(side).toBeGreaterThan(0.6); expect(side).toBeLessThan(1.5); }
      // Every edge of a closed body belongs to two sides.
      const edges = new Map<string, number>(), index = shape.index!;
      for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) { const pair = [index.getX(i + k), index.getX(i + (k + 1) % 3)].sort((a, b) => a - b).join(); edges.set(pair, (edges.get(pair) ?? 0) + 1); }
      expect([...edges.values()].every((sides) => sides === 2)).toBe(true);
      const worn = Array.from(shape.getAttribute("worn").array);
      expect(Math.max(...worn)).toBeGreaterThan(0.8);
      expect(worn.filter((each) => each < 0.1).length).toBeGreaterThan(worn.length * 0.3);
    }
  });

  it("strains against the ground, comes free and ends where it hangs", () => {
    expect(torn(-1)).toBe(0);
    expect(torn(0.3)).toBeLessThan(0.17);
    expect(torn(1)).toBeCloseTo(1);
    expect(torn(2)).toBeCloseTo(1);
    // It swings a little too high before it comes to rest.
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => torn(i / 49)))).toBeGreaterThan(1.02);
  });
});
