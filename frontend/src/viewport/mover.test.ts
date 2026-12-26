import * as THREE from "three";
import { expect, it } from "vitest";
import type { SceneObject } from "../types";
import { Mover, type PickRange } from "./mover";
import { poseOf } from "./poses";

function scene() {
  const geometry = new THREE.BufferGeometry();
  // One triangle for each of two objects, in the same mesh.
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 10, 0, 0, 11, 0, 0, 10, 1, 0], 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3));
  const mesh = new THREE.Mesh(geometry), ranges: PickRange[] = [{ id: "a", start: 0, count: 1 }, { id: "b", start: 1, count: 1 }];
  const object = (id: string, x: number) => ({ id, position: [x, 0, 0], size: [1, 1, 1], rotation_y: 0 }) as unknown as SceneObject;
  const objects = new Map([["a", object("a", 0)], ["b", object("b", 10)]]);
  const at = () => [...geometry.getAttribute("position").array].map((value) => Math.round(value * 1000) / 1000 + 0);
  return { mesh, objects, at, mover: new Mover(new Map([[mesh, ranges]]), objects) };
}

it("moves, turns and stretches one object and leaves its neighbours alone", () => {
  const { mover, objects, at } = scene(), before = at();
  mover.show([{ ...poseOf(objects.get("b")!), position: [20, 5, 0], size: [2, 3, 1], rotation_y: Math.PI }]);
  expect(at()).toEqual([...before.slice(0, 9), 20, 5, 0, 18, 5, 0, 20, 8, 0]);
});

it("shows each step from where the object is saved, and can put it back", () => {
  const { mover, objects, at } = scene(), before = at(), saved = poseOf(objects.get("a")!);
  for (const x of [1, 2, 3]) mover.show([{ ...saved, position: [x, 0, 0] }]);
  expect(at().slice(0, 3)).toEqual([3, 0, 0]);
  mover.reset();
  expect(at()).toEqual(before);
});

it("takes one object out and puts it back, and leaves the others where they moved to", () => {
  const { mover, objects, at } = scene(), before = at();
  mover.show([{ ...poseOf(objects.get("a")!), position: [3, 0, 0] }]);
  mover.hide("b");
  expect(at().slice(9)).toEqual(Array(9).fill(0));
  mover.bring("b");
  expect(at()).toEqual([3, 0, 0, 4, 0, 0, 3, 1, 0, ...before.slice(9)]);
});

it("moves an object in a mesh whose faces share corners, and lights that have no normals", () => {
  const geometry = new THREE.BufferGeometry(), square = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([...square, ...square.map((value, i) => i % 3 ? value : value + 10)], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const mesh = new THREE.Mesh(geometry), object = { id: "b", position: [10, 0, 0], size: [1, 1, 1], rotation_y: 0 } as unknown as SceneObject;
  const mover = new Mover(new Map([[mesh, [{ id: "a", start: 0, count: 2 }, { id: "b", start: 2, count: 2 }]]]), new Map([["b", object]]));
  mover.show([{ ...poseOf(object), position: [20, 0, 0] }]);
  expect([...geometry.getAttribute("position").array].filter((_, i) => i % 3 === 0)).toEqual([0, 1, 1, 0, 20, 21, 21, 20]);
});
