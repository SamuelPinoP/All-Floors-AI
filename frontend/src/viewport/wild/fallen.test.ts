import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { Preview, SceneObject } from "../../types";
import catalog from "../models/catalog.json";
import { fallenCopy, fallenFiles, fallenModel } from "./fallen";
import type { WildThing } from "./places";

const thing = (kind: WildThing["kind"], size: number, more: Partial<WildThing> = {}) => ({ kind, size, shape: 3, tone: 0.5, tree: "pine", ...more }) as WildThing;
const { readdir } = await import("node:fs/promises" as string) as { readdir: (path: string) => Promise<string[]> };

describe("sculpted logs, stumps and branches", () => {
  it("are as long as the thing they stand for, and about as thick as a real one", () => {
    for (const kind of ["log", "branch"] as const) for (const size of [1.2, 3.3, 4.2, 5.5, 7.6]) for (const shape of [0, 1, 2]) {
      const { model, scale } = fallenModel(thing(kind, size, { shape }))!;
      expect(scale[0] * catalog.wood[model].size[0]).toBeCloseTo(size);
      if (kind === "log" && size > 3) for (const part of scale) expect(part).toBeGreaterThan(0.7);
      // Bark that is stretched too far one way looks like rubber.
      if (size > 3) expect(scale[0] / scale[1]).toBeLessThan(2);
    }
  });
  it("leave palms, driftwood and cacti to their own shapes", () => {
    expect(fallenModel(thing("log", 5, { tree: "palm" }))).toBeNull();
    for (const kind of ["driftwood", "cactus", "bush"] as const) expect(fallenModel(thing(kind, 2))).toBeNull();
  });
  it("are never mirrored, because that turns them inside out", () => {
    for (let shape = 0; shape < 6; shape++) for (const kind of ["log", "stump", "branch"] as const) {
      const { scale } = fallenModel(thing(kind, 0.7, { shape }))!;
      expect(fallenCopy(scale, new THREE.Vector3(), new THREE.Quaternion()).matrix.determinant()).toBeGreaterThan(0);
    }
  });
  it("go along with a game that has woods, and with no other", async () => {
    const tree = { kind: "tree" } as SceneObject, world = (objects: SceneObject[], theme = "natural") => ({ objects, theme }) as unknown as Preview;
    const files = fallenFiles(world([tree, tree, tree]));
    expect(files.map((file) => file.replace("wood/", "")).sort()).toEqual((await readdir("public/models/wood")).sort());
    expect(fallenFiles(world([]))).toEqual([]);
    expect(fallenFiles(world([tree, tree, tree], "cyberpunk"))).toEqual([]);
  });
});
