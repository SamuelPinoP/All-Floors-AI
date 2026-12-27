import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { exportTrees } from "./forest";
import { anyModel } from "./models/anyModel";
import { crowned, isTree } from "./ownTrees";

const surface = (name: string) => ({ material: new THREE.MeshStandardMaterial({ name }) });

describe("trees that were changed", () => {
  it("knows a tree by the leaves on it", () => {
    for (const name of ["Leaves", "leaves_2", "Leaves Crown", "Pine Needles".slice(5), "Foliage"]) expect(isTree({ ...surface("Bark"), also: [surface(name) as never] }), name).toBe(true);
    for (const name of ["Bark", "Leather", "Leafless", "Table leaf", ""]) expect(isTree(surface(name)), name).toBe(false);
  });
  it("still knows one of the studio's own trees after it went through a file, and lights its crown as one", () => {
    const tree = { id: "oak", label: "Oak", kind: "tree", species: "broadleaf", category: "Vegetation", position: [0, 0, 0], size: [6, 9, 6], rotation_y: 0, color: "#4a7542", accent: "#4a7542", emissive: 0, detail: "" } as unknown as SceneObject;
    const model = anyModel(exportTrees([tree])[0], "oak"), parts = [model, ...model.also!];
    expect(isTree(model)).toBe(true);
    expect(crowned(parts.find(({ material }) => material.name === "Leaves")!.levels[0])).toBe(true);
    // A leaf from another program that faces where its own card does is lit on the side the sun is on.
    expect(crowned(new THREE.PlaneGeometry(1, 1, 4, 4))).toBe(false);
  });
});
