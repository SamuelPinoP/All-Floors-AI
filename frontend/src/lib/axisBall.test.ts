import * as THREE from "three";
import { expect, it } from "vitest";
import { axisSpots, type AxisEnd } from "./axisBall";

function from(x: number, y: number, z: number) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const [right, up, back] = [0, 1, 2].map((column) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, column).toArray());
  const spots = axisSpots({ right, up, back });
  return (end: AxisEnd) => spots.find((spot) => spot.end === end)!;
}

it("shows the axes as they lie on screen", () => {
  const front = from(0, 0, 10);
  expect(front("right").x).toBeCloseTo(1);
  expect(front("left").x).toBeCloseTo(-1);
  expect(front("above").y).toBeCloseTo(-1); // up the screen
  expect(front("front").near).toBeCloseTo(1);
  expect(front("back").near).toBeCloseTo(-1);
});

it("turns with the camera", () => {
  const right = from(10, 0, 0);
  expect(right("right").near).toBeCloseTo(1);
  expect(right("front").x).toBeCloseTo(-1);
  const high = from(0, 10, 0.001);
  expect(high("above").near).toBeCloseTo(1);
  expect(high("front").y).toBeCloseTo(1);
});

it("says which end lies under another", () => {
  const front = from(0, 0, 10);
  expect([front("back").covered, front("front").covered, front("left").covered]).toEqual([true, false, false]);
  expect(from(6, 5, 8)("back").covered).toBe(false);
});
