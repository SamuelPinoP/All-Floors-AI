import * as THREE from "three";
import { expect, it } from "vitest";
import type { Stone } from "../../engine/fight";
import { Stones } from "./stones";

const stone = (landed: boolean, seed = 0.4): Stone => ({ from: [0, 2, 0], to: [0, 0, 9], at: [0, landed ? 0 : 3, landed ? 9 : 4], age: 0.4, lasts: 1, size: 0.3, seed, by: null!, landed });

it("shows the stones in the air and tells where the others came down", () => {
  const stones = new Stones();
  expect(stones.show([])).toEqual([]);
  expect(stones.visible).toBe(false);
  const thuds = stones.show([stone(false), stone(true), stone(false, 0.9)]);
  expect(stones.count).toBe(2);
  expect(stones.visible).toBe(true);
  expect(thuds).toHaveLength(1);
  expect(thuds[0].at.toArray()).toEqual([0, 0, 9]);
  const place = new THREE.Matrix4(), at = new THREE.Vector3();
  stones.getMatrixAt(0, place);
  expect(at.setFromMatrixPosition(place).toArray()).toEqual([0, 3, 4]);
  stones.show([]);
  expect(stones.count).toBe(0);
});

it("is a rough lump without holes", () => {
  const { geometry } = new Stones(), at = geometry.getAttribute("position"), corners = new Map<string, number>();
  expect(Array.from(at.array).every(Number.isFinite)).toBe(true);
  // Every corner is shared, so each place is found at least three times.
  for (let i = 0; i < at.count; i++) { const key = [at.getX(i), at.getY(i), at.getZ(i)].map((value) => value.toFixed(4)).join(); corners.set(key, (corners.get(key) ?? 0) + 1); }
  expect(Math.min(...corners.values())).toBeGreaterThanOrEqual(3);
  expect(corners.size).toBe(42);
});
