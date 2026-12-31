import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { FollowCamera } from "./followCamera";

const wall = (x: number, z: number, size: [number, number, number], rotation_y = 0, kind: SceneObject["kind"] = "building"): SceneObject => ({
  id: "w", label: "w", kind, category: "", position: [x, 0, z], size, rotation_y, color: "", accent: "", emissive: 0,
});
const look = (objects: SceneObject[], ground: (x: number, z: number) => number = () => 0, pitch = 0.15, first = false) => {
  const follow = new FollowCamera(), camera = new THREE.PerspectiveCamera(58, 1.6);
  follow.setWalls(objects);
  follow.update(camera, 0.016, new THREE.Vector3(0, ground(0, 0), 0), 0, pitch, 0, first, ground);
  return { follow, camera };
};

describe("the camera of Play", () => {
  it("stands behind the player in the open", () => {
    const { camera } = look([]);
    expect(camera.position.z).toBeGreaterThan(4);
    expect(camera.position.y).toBeGreaterThan(1.5);
  });

  it("comes closer instead of going through a wall, at any angle of the wall", () => {
    for (const turn of [0, 0.4, 1.2]) {
      const { camera } = look([wall(0, 4, [12, 8, 2], 0), wall(30, 30, [4, 4, 4], turn)]);
      expect(camera.position.z).toBeLessThan(3);
      expect(camera.position.z).toBeGreaterThan(0.5);
    }
    expect(look([wall(0, 4, [2, 8, 12], Math.PI / 2)]).camera.position.z).toBeLessThan(3);
  });

  it("looks past trees", () => {
    expect(look([wall(0, 3, [6, 12, 6], 0, "tree")]).camera.position.z).toBeGreaterThan(4);
  });

  it("stays above the ground on a slope and when looking up", () => {
    const hill = (x: number, z: number) => x * 0 + z * 0.7;
    for (const pitch of [-0.35, 0, 0.3]) {
      const { camera } = look([], hill, pitch);
      expect(camera.position.y).toBeGreaterThan(hill(0, camera.position.z) + 0.29);
    }
  });

  it("goes back out gently once the wall is gone", () => {
    const { follow, camera } = look([wall(0, 4, [12, 8, 2])]), away = new THREE.Vector3(0, 0, -40);
    const step = () => { follow.update(camera, 0.016, away, 0, 0.15, 0, false, () => 0); return camera.position.z + 40; };
    expect(step()).toBeLessThan(3.3);
    for (let i = 0; i < 180; i++) step();
    expect(step()).toBeGreaterThan(4.2);
  });

  it("widens the view a little in a sprint", () => {
    const { follow, camera } = look([]);
    for (let i = 0; i < 120; i++) follow.update(camera, 0.016, new THREE.Vector3(), 0, 0.15, 7.5, false, () => 0);
    expect(camera.fov).toBeGreaterThan(61);
    expect(camera.fov).toBeLessThan(65);
  });

  it("stays over the water behind a swimmer, and under it behind a diver", () => {
    const at = (feet: number, under: boolean, pitch: number) => {
      const follow = new FollowCamera(), camera = new THREE.PerspectiveCamera(58, 1.6);
      for (let i = 0; i < 90; i++) follow.update(camera, 0.016, new THREE.Vector3(0, feet, 0), 0, pitch, 1, false, () => -9, () => -9, { at: () => 0, under });
      return camera.position.y;
    };
    for (const pitch of [-0.35, 0.1, 1]) {
      expect(at(-1.25, false, pitch)).toBeGreaterThanOrEqual(0.25);
      expect(at(-2.6, true, pitch)).toBeLessThanOrEqual(-0.2);
    }
  });
});
