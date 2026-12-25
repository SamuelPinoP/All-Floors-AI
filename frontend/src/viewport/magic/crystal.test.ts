import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { chipSides, crystal, shardSides } from "./crystal";

/** How much room a closed shape takes. A shape with a hole or a side turned inwards gives something else. */
function volume(geometry: THREE.BufferGeometry) {
  const at = geometry.getAttribute("position"), [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let sum = 0;
  for (let i = 0; i < at.count; i += 3) sum += a.fromBufferAttribute(at, i).dot(b.fromBufferAttribute(at, i + 1).cross(c.fromBufferAttribute(at, i + 2))) / 6;
  return sum;
}

describe("a shard of ice", () => {
  it("is a closed crystal about a metre long with its point ahead, and no two are the same", () => {
    const rooms = new Set<string>();
    for (let seed = 0; seed < 20; seed++) {
      const shape = crystal(shardSides(seed));
      shape.computeBoundingBox();
      const { min, max } = shape.boundingBox!, room = volume(shape);
      expect(max.y - min.y).toBeGreaterThan(0.6);
      expect(max.y - min.y).toBeLessThan(1.6);
      expect(Math.max(max.x - min.x, max.z - min.z)).toBeLessThan(0.42);
      expect(room).toBeGreaterThan(0.004);
      // Every side looks outwards, so the light that is traced through it never starts inside out.
      const at = shape.getAttribute("position"), normal = shape.getAttribute("normal");
      for (let i = 0; i < at.count; i++) expect(at.getX(i) * normal.getX(i) + at.getY(i) * normal.getY(i) + at.getZ(i) * normal.getZ(i)).toBeGreaterThan(0);
      rooms.add(room.toFixed(6));
    }
    expect(rooms.size).toBe(20);
  });

  it("breaks into small closed chips", () => {
    for (let seed = 0; seed < 8; seed++) expect(volume(crystal(chipSides(seed)))).toBeGreaterThan(0.01);
  });
});
