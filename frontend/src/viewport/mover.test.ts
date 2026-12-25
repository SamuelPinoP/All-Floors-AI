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
