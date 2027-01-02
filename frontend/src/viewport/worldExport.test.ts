import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SceneObject } from "../types";
import { buildAssetGeometry } from "./assets";
import { lanesOf } from "./streets/roads";
import { TreeLooks } from "./forest";
import { fileBumpScale, worldScene, type WorldParts } from "./worldExport";

function thing(id: string, x: number, archetype = "crate", more: Partial<SceneObject> = {}): SceneObject {
  return {
    id, label: `Thing ${id}`, kind: "prop", category: "Props", position: [x, 2, -x], size: [2, 3, 4], rotation_y: 0.5, color: "#907050", accent: "#705030", emissive: 0,
    asset: { archetype, params: {}, materials: { body: "#907050", trim: "#705030", glass: "#8899aa", glow: "#ffffff" } },
    ...more,
  } as unknown as SceneObject;
}

const nothing = (): WorldParts => ({
  terrain: null, ground: null, around: null, aroundGround: null, roads: [], water: new THREE.Group(), dressing: [], objects: [], surfaces: new Map(), walls: null, bark: new TreeLooks(), sky: null,
});
const meshes = (root: THREE.Object3D) => root.children.flatMap((child) => child instanceof THREE.Mesh ? [child] : []);

/** Leaf pictures are drawn on a canvas. These tests look at shapes, so an empty one will do. */
function emptyCanvas() {
  const pen = new Proxy({} as Record<string, unknown>, {
    get: (_, key) => key === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {},
    set: () => true,
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => pen }) });
}

describe("the exported world", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("holds every object as the viewport builds it, by name, and shares equal shapes", () => {
    const objects = [thing("a", 0), thing("b", 10), thing("c", 20, "rock")];
    const scene = worldScene({ ...nothing(), objects });
    const [a, b, c] = objects.map(({ label }) => scene.getObjectByName(label)!);
    expect(b.position.toArray()).toEqual([10, 2, -10]);
    expect(b.rotation.y).toBeCloseTo(0.5);
    expect(meshes(a)[0].geometry).toBe(meshes(b)[0].geometry);
    const built = buildAssetGeometry(objects[2]);
    expect(Array.from(meshes(c)[0].geometry.getAttribute("position").array)).toEqual(Array.from(built.solid!.getAttribute("position").array));
    expect(meshes(c).map((mesh) => mesh.name)).toEqual(["Thing c"]);
  });

  it("takes an animal with its bones and movements in place of its still shape", () => {
    const wolf = new THREE.Group(), clip = new THREE.AnimationClip("Wolf Walk", 1, []);
    wolf.name = "Thing wolf";
    const scene = worldScene({ ...nothing(), objects: [thing("wolf", 0, "creature", { prop_kind: "creature" }), thing("box", 9)], creatures: new Map([["wolf", { group: wolf, clips: [clip] }]]) });
    expect(scene.children.filter(({ name }) => name === "Thing wolf")).toEqual([wolf]);
    expect(scene.getObjectByName("Thing box")).toBeDefined();
    expect(scene.animations).toEqual([clip]);
  });

  it("puts a car on the road it leans with, and a bench upright beside it", () => {
    const sloping = { points: [[-40, 0, 0], [40, 8, 0]], width_m: 8, label: "Street 1", id: "s" } as unknown as Parameters<typeof lanesOf>[0][number];
    const flat = { size_m: 100, resolution: 2, heights: [0, 8, 0, 8] } as unknown as Parameters<typeof lanesOf>[1];
    const objects = [thing("car", 0, "vehicle", { kind: "vehicle", position: [0, 4, 0] }), thing("seat", 0, "bench", { position: [0, 4, 3] })];
    const scene = worldScene({ ...nothing(), roads: lanesOf([sloping], flat), objects }), [car, seat] = ["Thing car", "Thing seat"].map((name) => scene.getObjectByName(name)!);
    const up = (thing: THREE.Object3D) => new THREE.Vector3(0, 1, 0).applyQuaternion(thing.quaternion);
    expect(up(car).x).toBeCloseTo(-0.1, 1);
    expect(up(seat).y).toBeCloseTo(1);
    expect(car.position.y).toBeGreaterThan(4);
    expect(scene.getObjectByName("Road")).toBeDefined();
  });

  it("gives buildings the walls, roofs and windows they have in the studio", () => {
    const house = thing("home", 0, "house_modular", {
      kind: "building", size: [10, 8, 9],
      asset: { archetype: "house_modular", params: { floors: 2, roof: "gable", wall_material: "brick", seed: 3 }, materials: { body: "#a4553f", trim: "#eeeeee", glass: "#8899aa", glow: "#ffdd99" } },
    } as unknown as Partial<SceneObject>);
    const twin = { ...house, id: "twin", label: "Twin", position: [30, 2, 0] as [number, number, number] };
    const scene = worldScene({ ...nothing(), objects: [house, twin] }), [a, b] = ["Thing home", "Twin"].map((name) => meshes(scene.getObjectByName(name)!));
    const names = a.map((mesh) => mesh.name);
    expect(names).toEqual(expect.arrayContaining(["Brick", "Windows"]));
    expect(a[0].geometry).toBe(b[0].geometry);
    const box = new THREE.Box3();
    for (const mesh of a) {
      // Nothing that only the studio's shaders can read is left in a file.
      expect(Object.keys(mesh.geometry.attributes).filter((name) => !["position", "normal", "uv", "color"].includes(name))).toEqual([]);
      const { index } = mesh.geometry, count = mesh.geometry.getAttribute("position").count;
      expect(Math.max(...index!.array)).toBeLessThan(count);
      box.union(new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute("position") as THREE.BufferAttribute));
    }
    expect(box.max.y).toBeGreaterThan(6);
    expect(box.max.y).toBeLessThan(11);
  });

  it("uses the studio's own trees and few surfaces", () => {
    emptyCanvas();
    const colour = (green: string) => ({ archetype: "pine_tree", params: {}, materials: { body: "#4a3628", trim: green } }) as unknown as SceneObject["asset"];
    const trees = Array.from({ length: 40 }, (_, i) => thing(String(i), i * 5, "pine_tree", { kind: "tree", size: [4, 9, 4], asset: colour(i % 2 ? "#487449" : "#497549") }));
    const scene = worldScene({ ...nothing(), objects: trees });
    for (const mesh of scene.children.flatMap(meshes)) expect(Math.max(...(mesh.geometry.getAttribute("color")?.array ?? [0]))).toBeLessThanOrEqual(1);
    const shapes = new Set<THREE.BufferGeometry>(), surfaces = new Set<THREE.Material>();
    for (const tree of scene.children) {
      const [trunk, leaves] = meshes(tree);
      expect([trunk.name, leaves.name]).toEqual(["Trunk", "Leaves"]);
      shapes.add(leaves.geometry);
      surfaces.add(leaves.material as THREE.Material);
    }
    expect(scene.children).toHaveLength(40);
    expect(shapes.size).toBeLessThanOrEqual(5);
    expect(surfaces.size).toBeLessThan(20);
  });

  it("keeps water and shrubs as plain meshes, and leaves spray out", () => {
    const water = new THREE.Group(), lake = new THREE.Mesh(new THREE.CircleGeometry(5), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.7 }));
    lake.position.set(3, 1, 0);
    lake.geometry.setAttribute("rush", new THREE.Float32BufferAttribute(new Float32Array(lake.geometry.getAttribute("position").count), 1));
    water.add(lake, new THREE.Points());
    water.updateMatrixWorld(true);
    const shrubs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), 2);
    shrubs.name = "Shrubs";
    shrubs.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-10, 0, 0));
    shrubs.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0));
    const scene = worldScene({ ...nothing(), water, dressing: [shrubs] });
    expect(scene.children.map((child) => child.name)).toEqual(["Water", "Shrubs"]);
    const [lakeCopy, shrubCopy] = meshes(scene);
    expect(lakeCopy.position.toArray()).toEqual([3, 1, 0]);
    expect(Object.keys(lakeCopy.geometry.attributes)).toEqual(["position", "normal", "uv"]);
    expect((lakeCopy.material as THREE.Material).opacity).toBe(0.7);
    expect(shrubCopy).not.toBeInstanceOf(THREE.InstancedMesh);
    shrubCopy.geometry.computeBoundingBox();
    expect(shrubCopy.geometry.boundingBox!.min.x).toBeCloseTo(-10.5);
    expect(shrubCopy.geometry.boundingBox!.max.x).toBeCloseTo(10.5);
  });

  it("shines the sun from where the studio has it", () => {
    const scene = worldScene({ ...nothing(), sky: { light: [1, 0.9, 0.8], lightDirection: [0, 1, 1], lightIntensity: 3 } as unknown as WorldParts["sky"] });
    const sun = scene.getObjectByName("Sun")!;
    // A glTF light shines along its own -Z, so its +Z points at the sun.
    const back = new THREE.Vector3(0, 0, 1).applyQuaternion(sun.quaternion);
    expect(back.y).toBeCloseTo(Math.SQRT1_2);
    expect(back.z).toBeCloseTo(Math.SQRT1_2);
  });
});

describe("bumps in a file", () => {
  // three.js 0.188's exporter redraws a normal map whose green it thinks is the wrong way round, and it can't redraw every kind of picture.
  const exporterTurnsGreen = (scale: THREE.Vector2, tangents: boolean) => tangents ? scale.y < 0 : scale.y > 0;
  const exporterTurnsRed = (scale: THREE.Vector2) => scale.x < 0;

  it("leaves the exporter nothing to turn, with tangents or without, and keeps the strength", () => {
    for (const tangents of [false, true]) for (const [x, y] of [[1, 1], [0.6, 0.6], [1, -1], [-1, 1]]) {
      const scale = fileBumpScale(new THREE.Vector2(x, y), tangents);
      expect(exporterTurnsGreen(scale, tangents)).toBe(false);
      expect(exporterTurnsRed(scale)).toBe(false);
      expect(Math.abs(scale.x)).toBe(Math.abs(x));
    }
  });
});
