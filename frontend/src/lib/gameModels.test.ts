import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { modelFiles } from "./gameModels";

const thing = (prop_kind: string, x: number) =>
  ({ id: `${prop_kind}${x}`, label: prop_kind, kind: prop_kind === "streetlight" ? "streetlight" : "prop", prop_kind, position: [x, 0, 0], size: [1, 1, 1], rotation_y: 0, color: "#444444", accent: "#ffd9a1" }) as unknown as SceneObject;
const world = (objects: SceneObject[], theme = "city", neon = false) => ({
  theme, lighting: { neon }, objects, roads: [], rivers: [], terrain: { size_m: 100, resolution: 3, heights: Array(9).fill(0), water_level_m: -5, relief_m: 0, preset: "flat", seed: 1 },
  water: { visible: false, kind: "none", level_m: -5 },
}) as unknown as Preview;

const { readFile, readdir } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array>; readdir: (path: string, options?: object) => Promise<string[]> };

describe("the models a game takes along", () => {
  it("are the ones its world shows, each once", () => {
    expect(modelFiles(world([thing("bench", 0), thing("bench", 20), thing("billboard", 40)])).filter((file) => file === "props/bench.glb")).toHaveLength(1);
    expect(modelFiles(world([]))).toEqual([]);
  });
  it("have the lamps of their own time", () => {
    expect(modelFiles(world([thing("streetlight", 0)]))).toEqual(["props/streetlight_old.glb"]);
    expect(modelFiles(world([thing("streetlight", 0)], "cyberpunk", true))).toEqual(["props/streetlight_modern.glb"]);
  });
  it("have the golem that a spell calls, though none stands in the world", () => {
    const calls = (kind: string) => ({ ...world([]), spells: [{ id: "s", name: "Call", key: "q", element: "stone", way: "throw", count: 6, damage: 0, aim: "look", reach: 45, cooldown: 5, does: [{ what: "summon", whom: "you", much: 90, lasts: 20, helper: { look: { kind } } }] }] }) as unknown as Preview;
    expect(modelFiles(calls("golem"))).toEqual(["props/stone_golem.glb"]);
    expect(modelFiles(calls("wolf"))).toEqual([]);
  });
  it("have what a spell sends, though it doesn't stand in the world", () => {
    const sends = (prop_kind: string, archetype: string, params = {}) => ({ ...world([]), spells: [{ id: "s", name: "Send", key: "q", element: "thing", way: "fall", count: 1, damage: 50, aim: "enemy", reach: 45, cooldown: 5, thing: { label: "It", size: [1, 1, 1], goes: "fall", shown: "itself", body: { kind: "prop", prop_kind, color: "#444444", accent: "#444444", asset: { archetype, params, materials: {} } } } }] }) as unknown as Preview;
    expect(modelFiles(sends("bench", "bench"))).toEqual(["props/bench.glb"]);
    expect(modelFiles(sends("car", "vehicle", { seed: 1 }))[0]).toMatch(/^cars\//);
    expect(modelFiles(sends("own", "own_model", { model: `m${"0a".repeat(12)}` }))).toEqual([`own/m${"0a".repeat(12)}.glb`]);
    expect(modelFiles(sends("golem", "golem"))).toEqual(["props/stone_golem.glb"]);
    // The studio makes these itself.
    expect(modelFiles(sends("anvil", "anvil"))).toEqual([]);
    expect(modelFiles(sends("creature", "creature", { kind: "wolf" }))).toEqual([]);
  });
  it("are the rocks that stand in the mountains, too", async () => {
    const side = 65, heights = Array.from({ length: side * side }, (_, i) => Math.max(10, ((i % side) - 40) * 5));
    const mountain = { theme: "natural", objects: [], lighting: { neon: false }, roads: [], rivers: [], paths: [], water: { visible: false, kind: "none", level_m: 0 },
      terrain: { size_m: 400, resolution: side, heights, water_level_m: 0, relief_m: 130, preset: "mountains", seed: 7 } } as unknown as Preview;
    const models = modelFiles(mountain), there = await readdir("public/models/rocks");
    expect(models.length).toBeGreaterThan(0);
    expect(new Set(models).size).toBe(models.length);
    expect(models.every((file) => there.some((name) => file === `rocks/${name}`))).toBe(true);
  });
});

describe("what a world fetches", () => {
  it("is in every game too, because a page from the disk can't fetch", async () => {
    const config = new TextDecoder().decode(await readFile("vite.game.config.js"));
    const sources = (await Promise.all(["src/viewport", "src/sound"].map(async (folder) => (await readdir(folder, { recursive: true })).map((file) => `${folder}/${file.split("\\").join("/")}`))))
      .flat().filter((file) => /(?<!\.test)\.ts$/.test(file));
    expect(sources.length).toBeGreaterThan(50);
    for (const file of sources) {
      const text = new TextDecoder().decode(await readFile(file));
      if (/(?<![.\w]|async )fetch\(|\.loadAsync\(/.test(text)) expect(config, `${file} fetches something that games don't have`).toContain(`"/${file}"`);
    }
  });
});
