import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { overlook } from "./tableModel";

const land = (size_m: number, high = 100) => ({ resolution: 33, size_m, heights: Array.from({ length: 33 * 33 }, (_, i) => (i === 16 * 33 + 16 ? high : 0)) });

describe("the world from outside", () => {
  it.each([[400, 16 / 9], [2000, 16 / 9], [800, 1], [800, 0.6]])("fits a land of %d m into a picture of %d", (size, aspect) => {
    const [from, to] = overlook(land(size), { x: 100, z: -40 }, 50, aspect), camera = new THREE.PerspectiveCamera(50, aspect, 1, 20000);
    camera.position.set(...from);
    camera.lookAt(...to);
    camera.updateMatrixWorld();
    const seen = [[-1, 0, -1], [1, 0, -1], [-1, 0, 1], [1, 0, 1]].map(([x, y, z]) => new THREE.Vector3(x * size / 2, y, z * size / 2).project(camera));
    seen.push(new THREE.Vector3(0, 100, 0).project(camera));
    for (const { x, y } of seen) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThan(1);
    // And it fills much of it.
    expect(Math.max(...seen.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y))))).toBeGreaterThan(0.6);
    expect(from[1]).toBeGreaterThan(100);
  });
});
