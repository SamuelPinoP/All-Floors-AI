import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GameWorld, type Host } from "../engine/gameWorld";
import type { Parts } from "../engine/parts";
import type { SceneObject } from "../types";
import { LiveObjects, type Drawn } from "./liveObjects";

const nothing = () => {}, host: Host = { say: nothing, items: nothing, win: nothing, sendPlayer: nothing, trouble: nothing };
const thing = (id: string, x: number, parts: Parts, change: Partial<SceneObject> = {}) => ({
  id, label: id, kind: "prop", category: "Props", position: [x, 0, 0], size: [1, 1, 1], rotation_y: 0.5, color: "#fff", accent: "#fff", emissive: 0, parts, ...change,
}) as SceneObject;
const draw = (part = "walls") => (object: SceneObject): Drawn => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.userData.part = part;
  mesh.position.set(...object.position);
  mesh.rotation.y = object.rotation_y;
  return { meshes: [mesh], glows: object.kind === "streetlight" ? [{ at: [object.position[0], 4, 1], colour: new THREE.Color(), power: 1, reach: 1 }] : [] };
};
const show = (objects: SceneObject[], part?: string) => {
  const world = new GameWorld(objects, host);
  return { world, view: new LiveObjects([...world.live.values()], draw(part), new THREE.Texture()) };
};
const meshes = (view: LiveObjects) => view.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
const spinning: Parts = { motion: { way: "spin", seconds: 4, always: true } };

describe("objects that move in Play", () => {
  it("draws a hundred that look alike at once, each in its own place", () => {
    const { world, view } = show(Array.from({ length: 100 }, (_, i) => thing(`c${i}`, i * 3, { ...spinning, item: {} })));
    const [coins] = meshes(view) as THREE.InstancedMesh[], matrix = new THREE.Matrix4(), at = new THREE.Vector3(), turn = new THREE.Quaternion();
    expect([meshes(view).length, coins.count]).toEqual([1, 100]);
    world.update(1, { x: 21, y: 0, z: 0, on: null });
    view.update(new THREE.Vector3());
    coins.getMatrixAt(5, matrix);
    matrix.decompose(at, turn, new THREE.Vector3());
    expect(at.toArray()).toEqual([15, 0, 0]);
    expect(2 * Math.acos(turn.w)).toBeCloseTo(0.5 + Math.PI / 2);
    // The one that was picked up is gone.
    coins.getMatrixAt(7, matrix);
    expect(matrix.determinant()).toBe(0);
  });

  it("draws things with windows one by one, because each looks into its own rooms", () => {
    const { view } = show([0, 5, 10].map((x) => thing(`v${x}`, x, spinning)), "panes");
    expect(meshes(view).map((mesh) => mesh instanceof THREE.InstancedMesh)).toEqual([false, false, false]);
  });

  it("follows what the rules do to one object", () => {
    const { world, view } = show([thing("lift", 2, { motion: { way: "slide", by: [0, 3, 0], seconds: 1, always: true }, rules: [{ when: "signal", signal: "x", do: [{ act: "hide" }] }] })]);
    world.update(1, { x: 50, y: 0, z: 0, on: null });
    view.update(new THREE.Vector3());
    const [mesh] = meshes(view);
    expect(new THREE.Vector3().setFromMatrixPosition(mesh.matrix).toArray()).toEqual([2, 3, 0]);
    world.show(world.live.get("lift")!, false);
    expect(view.update(new THREE.Vector3())).toBe(true);
    expect(mesh.visible).toBe(false);
  });

  it("lights the nearest lamps only, always with the same number of lights", () => {
    const { view } = show(Array.from({ length: 9 }, (_, i) => thing(`l${i}`, i * 20, { light: { on: i !== 1, reach: 9, power: 2 } }, { kind: "streetlight", rotation_y: 0 })), "lights");
    view.update(new THREE.Vector3());
    const lights = view.children.filter((child): child is THREE.PointLight => child instanceof THREE.PointLight);
    expect(lights).toHaveLength(4);
    // The second lamp is off, so the third is the next. The last one is fading, because another is nearly as near.
    expect(lights.map(({ position }) => Math.round(position.x))).toEqual([0, 40, 60, 80]);
    expect(lights[0].position.toArray()).toEqual([0, 4, 1]);
    expect(lights[0].distance).toBe(9);
    expect(lights[0].intensity).toBeGreaterThan(lights[3].intensity);
    view.dispose();
    expect(view.children).toHaveLength(0);
  });
});
