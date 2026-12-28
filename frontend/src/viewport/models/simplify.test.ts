import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Model } from "./library";
import { lighten } from "./lighterCopies";
import { lighter } from "./simplify";

const LIKE = (shape: THREE.BufferGeometry) => Float32Array.from({ length: shape.attributes.position.count * 6 }, (_, i) => i % 6 < 3 ? shape.attributes.normal.getComponent(Math.floor(i / 6), i % 6) * 0.1 : 0);
const thin = (shape: THREE.BufferGeometry, triangles: number, error: number) => lighter(shape.attributes.position.array, LIKE(shape), shape.index!.array, [{ triangles, error }])[0].corners;
const spot = (shape: THREE.BufferGeometry, i: number) => new THREE.Vector3().fromBufferAttribute(shape.attributes.position, i);
const key = (at: THREE.Vector3) => at.toArray().map((value) => Math.round(value * 1e4)).join(" ");

/** The sides, by where they are, that only one triangle has. */
function open(shape: THREE.BufferGeometry, corners: ArrayLike<number>) {
  const sides = new Map<string, number>();
  for (let i = 0; i < corners.length; i++) {
    const [a, b] = [corners[i], corners[i % 3 === 2 ? i - 2 : i + 1]].map((at) => key(spot(shape, at))), side = a < b ? `${a}|${b}` : `${b}|${a}`;
    sides.set(side, (sides.get(side) ?? 0) + 1);
  }
  return [...sides].filter(([, times]) => times === 1);
}
/** A sheet with a hill in it. */
function hill(many: number) {
  const sheet = new THREE.PlaneGeometry(1, 1, many, many), at = sheet.attributes.position;
  for (let i = 0; i < at.count; i++) at.setZ(i, 0.2 * Math.exp(-(at.getX(i) ** 2 + at.getY(i) ** 2) * 20));
  sheet.computeVertexNormals();
  return sheet;
}
const model = (levels: THREE.BufferGeometry[], more: Partial<Model> = {}): Model => ({ name: "m", levels, material: new THREE.MeshStandardMaterial(), made: { size: new THREE.Vector3(1, 1, 1), foot: new THREE.Vector3() }, ...more });
const triangles = ({ index }: THREE.BufferGeometry) => index!.count / 3;

describe("a shape with fewer triangles", () => {
  it("lies where the full one does, and spends its triangles where the surface bends", () => {
    const full = hill(48), corners = thin(full, 576, 0.02), at = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    expect(corners.length / 3).toBeLessThanOrEqual(576);
    expect(corners.length / 3).toBeGreaterThan(500);
    let onHill = 0;
    for (let i = 0; i < corners.length; i += 3) {
      [a, b, c].forEach((corner, k) => corner.copy(spot(full, corners[i + k])));
      at.copy(a).add(b).add(c).divideScalar(3);
      const near = Math.hypot(at.x, at.y);
      expect(Math.abs(at.z - 0.2 * Math.exp(-(near ** 2) * 20))).toBeLessThan(0.012);
      // None is turned over.
      expect(b.sub(a).cross(c.sub(a)).z).toBeGreaterThan(0);
      if (near < 0.3) onHill += 1;
    }
    // A circle of 0.3 m is 28% of the sheet, and the hill is in it.
    expect(onHill / (corners.length / 3)).toBeGreaterThan(0.5);
  });

  it("keeps an open rim where it is", () => {
    const full = hill(30), rim = open(full, thin(full, 200, 0.02));
    for (const [side] of rim) {
      const [a, b] = side.split("|").map((end) => end.split(" ").map((value) => Number(value) / 1e4));
      expect([0, 1].some((k) => Math.abs(Math.abs(a[k]) - 0.5) < 1e-3 && Math.abs(a[k] - b[k]) < 1e-3), side).toBe(true);
    }
  });

  it("keeps hard edges and opens no gap at them", () => {
    // Its faces don't share points, so every edge is a border between them.
    const full = new THREE.BoxGeometry(1, 0.6, 0.8, 12, 12, 12), corners = thin(full, 24, 0.02);
    expect(corners.length / 3).toBeLessThanOrEqual(24);
    expect(open(full, corners)).toHaveLength(0);
    const box = new THREE.Box3().setFromPoints(Array.from(corners, (at) => spot(full, at)));
    expect(box.getSize(new THREE.Vector3()).toArray().map((value) => Number(value.toFixed(5)))).toEqual([1, 0.6, 0.8]);
  });

  it("stops before the shape is no longer the same", () => {
    const ball = new THREE.SphereGeometry(0.5, 40, 30), corners = thin(ball, 4, 0.004);
    expect(corners.length / 3).toBeGreaterThan(60);
    for (let i = 0; i < corners.length; i += 3) {
      const middle = [0, 1, 2].reduce((sum, k) => sum.add(spot(ball, corners[i + k])), new THREE.Vector3()).divideScalar(3);
      expect(middle.length()).toBeGreaterThan(0.45);
    }
  });
});

describe("a model that came with one level", () => {
  it("gets a half and an eighth, and keeps the full one", async () => {
    const full = hill(40), one = model([full]), before = Array.from(full.index!.array);
    expect(await lighten(one)).toBe(true);
    expect(one.levels.map(triangles)).toEqual([3200, expect.closeTo(1600, -1), expect.closeTo(400, -1)]);
    // The top of the hill still faces up, though fewer points say so.
    const { position, normal } = one.levels[2].attributes, top = Array.from({ length: position.count }, (_, i) => i).sort((a, b) => position.getZ(b) - position.getZ(a))[0];
    expect(normal.getZ(top)).toBeGreaterThan(0.95);
    expect(one.levels[0]).toBe(full);
    expect(Array.from(full.index!.array)).toEqual(before);
    // Only the points that it needs, with all that they carry.
    expect(one.levels[2].attributes.position.count).toBeLessThan(260);
    expect(Object.keys(one.levels[2].attributes)).toEqual(Object.keys(full.attributes));
    expect(await lighten(one)).toBe(true);
    expect(one.levels).toHaveLength(3);
  });

  it("is left alone when it has levels of its own, or so few triangles that it makes no difference", async () => {
    const own = model([hill(40), hill(20)]), small = model([hill(8)]);
    expect([await lighten(own), await lighten(small)]).toEqual([false, false]);
    expect([own.levels.length, small.levels.length]).toEqual([2, 1]);
  });

  it("opens no gap where two materials meet, and leaves leaves on cards whole", async () => {
    const left = hill(40), right = hill(40), leaves = new THREE.PlaneGeometry(1, 1, 30, 30);
    left.translate(-0.5, 0, 0); right.translate(0.5, 0, 0);
    const both = model([left], { also: [model([right]), model([leaves], { material: new THREE.MeshStandardMaterial({ alphaTest: 0.5 }) })] });
    expect(await lighten(both)).toBe(true);
    const seam = (shape: THREE.BufferGeometry) => new Set(Array.from({ length: shape.attributes.position.count }, (_, i) => spot(shape, i)).filter(({ x }) => Math.abs(x) < 1e-6).map(key));
    for (const level of [1, 2]) expect(seam(both.levels[level])).toEqual(seam(both.also![0].levels[level]));
    expect(seam(both.levels[2]).size).toBeLessThan(41);
    expect(both.also![1].levels).toEqual([leaves, leaves, leaves]);
  });
});
