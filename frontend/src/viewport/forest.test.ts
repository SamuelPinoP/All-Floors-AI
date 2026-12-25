import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { Forest, treeKind } from "./forest";
import { quality } from "./quality";
import { treeShape, type TreeDetail, type TreeKind } from "./treeShapes";

const KINDS: TreeKind[] = ["pine", "broadleaf", "palm", "dead"];

function tree(id: string, x: number, z: number, archetype = "dead_tree"): SceneObject {
  return {
    id, label: id, kind: "tree", category: "Vegetation", position: [x, 0, z], size: [6, 12, 6], rotation_y: 0, color: "#487449", accent: "#487449", emissive: 0,
    asset: { archetype, materials: { body: "#4a3628", trim: "#487449" } },
  } as unknown as SceneObject;
}

const faces = (geometry: THREE.BufferGeometry | null) => (geometry?.index?.count ?? 0) / 3;

describe("tree shapes", () => {
  it("stand on the ground and fill about one metre by one metre", () => {
    for (const kind of KINDS) for (let variant = 0; variant < 5; variant++) for (const detail of [0, 1, 2] as TreeDetail[]) {
      const { wood, leaves } = treeShape(kind, variant, detail), box = new THREE.Box3();
      for (const part of [wood, leaves]) if (part) {
        part.computeBoundingBox();
        box.union(part.boundingBox as THREE.Box3);
      }
      expect(box.min.y).toBeGreaterThan(-0.05);
      expect(box.min.y).toBeLessThan(0.01);
      expect(box.max.y).toBeGreaterThan(0.85);
      expect(box.max.y).toBeLessThan(1.2);
      expect(Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z)).toBeLessThan(1.35);
    }
  });

  it("are the same every time, differ from each other and get lighter with distance", () => {
    for (const kind of KINDS) {
      const points = (variant: number) => Array.from(treeShape(kind, variant, 1).wood.getAttribute("position").array);
      expect(points(2)).toEqual(points(2));
      expect(points(2)).not.toEqual(points(3));
      const [near, middle, far] = ([0, 1, 2] as TreeDetail[]).map((detail) => {
        const shape = treeShape(kind, 1, detail);
        return faces(shape.wood) + faces(shape.leaves);
      });
      expect(middle).toBeLessThan(near * 0.65);
      expect(far).toBeLessThan(190);
    }
  });
});

describe("forest", () => {
  const wind = { time: { value: 0 }, strength: { value: 0 }, direction: { value: new THREE.Vector2(1, 0) } };
  const preview = { terrain: { size_m: 200, preset: "hills", relief_m: 20 }, water: { visible: false, kind: "none" } } as unknown as Preview;

  it("tells which tree a click hits, and forgets trees that are gone", () => {
    const forest = new Forest(quality("low"), wind);
    const drawn = forest.plant([tree("near", 0, 0), tree("behind", 0, -30), tree("side", 40, 0)], preview, null);
    expect([...drawn]).toEqual(["near", "behind", "side"]);
    const pick = (x: number, y: number) => {
      const hits = new THREE.Raycaster(new THREE.Vector3(x, y, 60), new THREE.Vector3(0, 0, -1)).intersectObject(forest, false);
      return forest.idOf(hits[0]?.instanceId);
    };
    expect(pick(0, 8)).toBe("near");
    expect(pick(40, 8)).toBe("side");
    expect(pick(20, 8)).toBeNull();
    forest.plant([tree("behind", 0, -30)], preview, null);
    expect(pick(0, 8)).toBe("behind");
    forest.dispose();
  });

  it("gives planted shrubs and moss real leaves, and leaves grass, other props and trees with a material of their own to the usual builder", () => {
    expect(treeKind(tree("a", 0, 0, "palm_tree"))).toBe("palm");
    expect([treeKind(tree("a", 0, 0, "shrub")), treeKind(tree("a", 0, 0, "moss_patch"))]).toEqual(["bush", "bush"]);
    expect(treeKind(tree("a", 0, 0, "grass_tuft"))).toBeNull();
    expect(treeKind({ ...tree("a", 0, 0), kind: "prop" })).toBeNull();
    expect(treeKind({ ...tree("a", 0, 0), material: {} as SceneObject["material"] })).toBeNull();
  });
});
