import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { modelFiles } from "./gameModels";

const thing = (prop_kind: string, x: number) =>
  ({ id: `${prop_kind}${x}`, label: prop_kind, kind: prop_kind === "streetlight" ? "streetlight" : "prop", prop_kind, position: [x, 0, 0], size: [1, 1, 1], rotation_y: 0, color: "#444444", accent: "#ffd9a1" }) as unknown as SceneObject;
const world = (objects: SceneObject[], theme = "city", neon = false) => ({
  theme, lighting: { neon }, objects, roads: [], rivers: [], terrain: { size_m: 100, resolution: 3, heights: Array(9).fill(0), water_level_m: -5, relief_m: 0, preset: "flat", seed: 1 },
  water: { visible: false, kind: "none", level_m: -5 },
}) as unknown as Preview;

describe("the models a game takes along", () => {
  it("are the ones its world shows, each once", () => {
    expect(modelFiles(world([thing("bench", 0), thing("bench", 20), thing("billboard", 40)])).filter((file) => file === "props/bench.glb")).toHaveLength(1);
    expect(modelFiles(world([]))).toEqual([]);
  });
  it("have the lamps of their own time", () => {
    expect(modelFiles(world([thing("streetlight", 0)]))).toEqual(["props/streetlight_old.glb"]);
    expect(modelFiles(world([thing("streetlight", 0)], "cyberpunk", true))).toEqual(["props/streetlight_modern.glb"]);
  });
});
