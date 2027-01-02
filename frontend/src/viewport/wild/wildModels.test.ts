import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TreeLooks, type Growing } from "../forest";
import { stemOf, WildModels, wildNodes, type WildItem } from "./wildModels";

const item = (body: WildItem["body"], skin: string, shape: number, x = 0): WildItem => ({
  body, skin, shape, tint: new THREE.Color("#6d7f4e"),
  matrix: new THREE.Matrix4().compose(new THREE.Vector3(x, 3, -x), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.8), new THREE.Vector3(1.4, 2, 1.4)),
});
const bush = (x: number, shape = 1): Growing => ({ kind: "bush", shape, at: new THREE.Vector3(x, 1, 0), height: 1.2, width: 1.7, turn: 0.4, leaf: new THREE.Color("#5f7f3a"), bark: new THREE.Color("#4a3a2c") });
const meshes = (group: THREE.Object3D) => group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];

describe("wild things in a model file", () => {
  // Leaves are drawn on a canvas, and these tests look at shapes.
  beforeEach(() => {
    const pen = new Proxy({} as Record<string, unknown>, { get: (_, key) => key === "getImageData" ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => {}, set: () => true });
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => pen }) });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("stand where the studio draws them, and alike ones share one model", () => {
    const made = new WildModels(new TreeLooks()), things = [item("cactus", "cactus", 2), item("cactus", "cactus", 7, 20), item("driftwood", "drift", 1, 5)];
    const nodes = wildNodes([...things.map((thing) => made.thing(thing)), made.bush(bush(8)), made.bush(bush(9))]);
    expect(nodes.map(({ name }) => name)).toEqual(["Cactus 1", "Cactus 2", "Driftwood 1", "Bush 1", "Bush 2"]);
    things.forEach((thing, i) => {
      nodes[i].updateMatrix();
      nodes[i].matrix.elements.forEach((value, k) => expect(value).toBeCloseTo(thing.matrix.elements[k], 5));
    });
    expect(meshes(nodes[0])[0].geometry).toBe(meshes(nodes[1])[0].geometry);
    expect(meshes(nodes[0])[0].material).toBe(meshes(nodes[1])[0].material);
    expect(meshes(nodes[3]).map(({ geometry }) => geometry)).toEqual(meshes(nodes[4]).map(({ geometry }) => geometry));
    expect(nodes[3].scale.toArray()).toEqual([1.7, 1.2, 1.7]);
  });

  it("have only what every program reads, and a picture where the studio has a shader", () => {
    const made = new WildModels(new TreeLooks());
    for (const [body, skin, names] of [["palm", "palm", ["Bark", "Cut wood"]], ["stump", "palm", ["Bark", "Cut wood"]], ["driftwood", "drift", ["Bark"]], ["cactus", "cactus", ["Cactus"]], ["barrel", "cactus", ["Cactus"]]] as const) {
      const levels = ([0, 1, 2] as const).map((detail) => made.thing(item(body, skin, 0)).parts(detail));
      expect(levels[0].map(({ name }) => name), body).toEqual(names);
      for (const { geometry } of levels.flat()) {
        expect(Object.keys(geometry.attributes)).toEqual(["position", "normal", "uv"]);
        expect(Math.max(...geometry.index!.array)).toBeLessThan(geometry.getAttribute("position").count);
      }
      const sizes = levels.map((parts) => parts.reduce((sum, { geometry }) => sum + geometry.index!.count, 0));
      expect(sizes[0]).toBeGreaterThan(sizes[1]);
      expect(sizes[1]).toBeGreaterThan(sizes[2]);
    }
    const [skin] = made.thing(item("cactus", "cactus", 0)).parts(0), at = skin.geometry.getAttribute("uv");
    // The picture holds one rib and goes round the body once for each.
    expect(Math.max(...Array.from({ length: at.count }, (_, i) => at.getX(i)))).toBeCloseTo(14);
    expect((skin.material as THREE.MeshStandardMaterial).map).toBeInstanceOf(THREE.DataTexture);
  });

  it("say which of them a player walks through", () => {
    const made = new WildModels(new TreeLooks());
    expect([made.thing(item("stump", "palm", 0)).solid, made.bush(bush(0)).solid, made.bush({ ...bush(0), kind: "birch" }).solid]).toEqual([true, false, "stem"]);
    // A young tree is as thin to a game as it is in Play, whatever its crown does.
    const stem = stemOf(3);
    stem.computeBoundingBox();
    expect(stem.boundingBox!.max.toArray().map((value) => Math.round(value * 100) / 100)).toEqual([0.05, 3, 0.05]);
  });
});
