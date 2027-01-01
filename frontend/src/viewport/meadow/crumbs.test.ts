import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { awayFrom, NEAR_PATHS, PLANTS } from "./places";
import { crumbs } from "./plants";

describe("crumbs of soil and small stones", () => {
  it("come several to a spot, each told from the others by how far its points lie out", () => {
    const shape = crumbs([0, 0, 0, 0]), at = shape.getAttribute("position"), which = new Map<number, number>();
    for (let i = 0; i < at.count; i++) {
      const one = Math.floor(new THREE.Vector3().fromBufferAttribute(at, i).length() - 0.5);
      which.set(one, (which.get(one) ?? 0) + 1);
    }
    expect([...which.keys()].sort()).toEqual([0, 1, 2, 3]);
    expect(new Set(which.values())).toEqual(new Set([12]));
    expect(shape.index!.count / 3).toBe(80);
    expect(Math.max(...shape.index!.array)).toBeLessThan(at.count);
    // Close by, the large ones are rounder.
    expect(crumbs([1, 0]).index!.count / 3).toBe(100);
  });
});

describe("the edge of a path", () => {
  it("is as far away as its nearest straight part", () => {
    const part = new THREE.Vector4(0, 0, 10, 0);
    expect(awayFrom(part, 5, 3)).toBe(3);
    expect(awayFrom(part, 13, 4)).toBe(5);
    expect(awayFrom(new THREE.Vector4(2, 2, 2, 2), 2, 5)).toBe(3);
  });

  it("has room for every part near you, however the path winds", () => {
    // Paths are laid in parts of about a metre and a half, and tufts reach 13 metres at the most, and 1.2 times that on Ultra.
    expect(NEAR_PATHS * 1.5).toBeGreaterThan(2 * 13 * 1.2);
    expect(new Set(Object.values(PLANTS)).size).toBe(Object.keys(PLANTS).length);
  });
});
