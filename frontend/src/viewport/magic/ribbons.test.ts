import * as THREE from "three";
import { expect, it } from "vitest";
import { around } from "./light";
import { GUST, HALO, Ribbons, type Band } from "./ribbons";

const band = (more: Partial<Band> = {}): Band => ({ kind: GUST, from: new THREE.Vector3(1, 2, 3), to: new THREE.Vector3(0, 0, -1), age: 0.5, seed: 0.3, wide: 2, power: 1, colour: new THREE.Color(1, 1, 1), ...more });

it("draws as many bands as there are, and nothing when there are none", () => {
  const ribbons = new Ribbons(around(), true);
  ribbons.show([band(), band({ kind: HALO, to: new THREE.Vector3(0.6, 0.2, 0) })]);
  expect(ribbons.visible).toBe(true);
  expect(ribbons.geometry.instanceCount).toBe(2);
  expect([...ribbons.geometry.getAttribute("start").array].slice(0, 8)).toEqual([1, 2, 3, GUST, 1, 2, 3, HALO]);
  ribbons.show([]);
  expect(ribbons.visible).toBe(false);
  ribbons.show(Array.from({ length: 500 }, () => band()));
  expect(ribbons.geometry.instanceCount).toBeLessThan(200);
});
