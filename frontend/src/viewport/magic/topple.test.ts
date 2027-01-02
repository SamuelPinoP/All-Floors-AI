import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Topple } from "./topple";

const dropped = (size: [number, number, number], lean: number, height = (x: number, z: number) => 0 * x * z) => {
  const box = new Topple(new THREE.Vector3(0, 4, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), lean), size);
  box.speed.set(2, -6, 0);
  let hard = 0;
  for (let t = 0; t < 6 && !box.lies; t += 1 / 60) hard = Math.max(hard, box.step(1 / 60, height));
  return { box, hard };
};
/** The lowest corner of a box. */
const lowest = ({ at, turn }: Topple, [x, y, z]: [number, number, number]) => Math.min(...[-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => new THREE.Vector3(i * x / 2, j * y / 2, k * z / 2).applyQuaternion(turn).y + at.y))));

describe("something thrown that comes to lie", () => {
  it("lies on one of its sides on the ground after a few seconds", () => {
    for (const size of [[1, 1, 1], [1.8, 1, 0.6], [0.2, 2.3, 0.1], [4.6, 1.5, 2]] as [number, number, number][]) for (const lean of [0.2, 0.9]) {
      const { box, hard } = dropped(size, lean);
      expect(box.lies).toBe(true);
      expect(hard).toBeGreaterThan(4);
      expect(lowest(box, size)).toBeGreaterThan(-0.06);
      expect(lowest(box, size)).toBeLessThan(0.06);
      // A thin thing doesn't stay on its end.
      if (size[1] === 2.3) expect(box.at.y).toBeLessThan(0.3);
    }
  });
  it("lies on a slope as well, and never under it", () => {
    const { box } = dropped([1, 1, 1], 0.3, (x) => x * 0.2);
    expect(box.at.y).toBeGreaterThan(box.at.x * 0.2 + 0.3);
    expect(Number.isFinite(box.at.x)).toBe(true);
  });
});
