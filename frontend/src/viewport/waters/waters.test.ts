import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { WaterBody } from "../../types";
import { lakeMesh, riverMesh, still } from "./courses";
import { wavePicture } from "./waves";

const point = (geometry: THREE.BufferGeometry, i: number) => new THREE.Vector3().fromBufferAttribute(geometry.getAttribute("position"), i);

describe("rivers", () => {
  const points: [number, number, number][] = [[0, 20, 0], [30, 18, 6], [60, 18.6, 0], [90, 9, -8], [120, 8, 0]];
  const river = { points, width_m: 8 };

  it("never run uphill and have no gaps", () => {
    const geometry = riverMesh(river, null), course = geometry.getAttribute("course"), count = geometry.getAttribute("position").count;
    let height = Infinity, along = -1;
    for (let i = 0; i < count; i += 5) {
      const middle = point(geometry, i + 2);
      expect(middle.y).toBeLessThanOrEqual(height + 1e-4);
      expect(course.getY(i)).toBeGreaterThan(along);
      height = middle.y;
      along = course.getY(i);
    }
    // Every row is joined to the next.
    expect(geometry.index!.count).toBe((count / 5 - 1) * 4 * 6);
    const up = geometry.getAttribute("normal");
    for (let i = 0; i < count; i++) expect(up.getY(i)).toBeGreaterThan(0.5);
  });

  it("stay on top of a bump in the bed", () => {
    const bump = (x: number) => 21 - Math.abs(x - 45) * 0.2, geometry = riverMesh({ points, width_m: 8 }, bump);
    for (let i = 2; i < geometry.getAttribute("position").count; i += 5) {
      const middle = point(geometry, i);
      expect(middle.y).toBeGreaterThan(bump(middle.x));
    }
  });

  it("rush where they are steep and widen as the backend says", () => {
    const geometry = riverMesh({ ...river, widths_m: [4, 6, 8, 10, 12] }, null), rush = geometry.getAttribute("rush"), last = geometry.getAttribute("position").count - 5;
    const wide = (row: number) => point(geometry, row).distanceTo(point(geometry, row + 4));
    expect(wide(last)).toBeGreaterThan(wide(0) * 2.5);
    const steep = Math.max(...rush.array);
    expect(steep).toBeGreaterThan(0.5);
    expect(rush.getX(0)).toBeLessThan(steep / 2);
  });
});

describe("lakes", () => {
  const body: WaterBody = { kind: "lake", level_m: 10, center: [0, 0], radius_m: 40 };
  // A bowl that is longer than the backend's circle, with low ground far behind its rim.
  const bowl = (x: number, z: number) => Math.hypot(x / 1.3, z) < 42 ? 4 + Math.hypot(x / 1.3, z) * 0.16 : Math.abs(x) > 62 ? 5 : 14;

  it("fill their basin and stop at its rim", () => {
    const geometry = lakeMesh(body, bowl, 4), xs: number[] = [], position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) { xs.push(position.getX(i)); expect(position.getY(i)).toBe(10); }
    expect(Math.max(...xs)).toBeGreaterThan(44);
    expect(Math.max(...xs)).toBeLessThan(62);
    expect(geometry.getAttribute("normal").getY(0)).toBeCloseTo(1);
  });

  it("are left out where the ground is dry", () => {
    expect(lakeMesh(body, () => 20, 4).index!.count).toBe(0);
  });
});

it("still water follows the world's own directions", () => {
  const course = still(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), 5, 7).getAttribute("course");
  expect([course.getX(0), course.getY(0), course.getZ(0), course.getW(0)]).toEqual([4, 6, 0, 1]);
});

it("waves repeat without a seam", () => {
  const { data, width } = wavePicture(1).image as { data: Uint8Array; width: number };
  let across = 0, within = 0;
  for (let y = 0; y < width; y++) {
    across += Math.abs(data[y * width * 4 + 2] - data[(y * width + width - 1) * 4 + 2]);
    within += Math.abs(data[(y * width + 100) * 4 + 2] - data[(y * width + 101) * 4 + 2]);
  }
  expect(across).toBeLessThan(within * 1.8);
});
