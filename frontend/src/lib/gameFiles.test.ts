import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { EXPLORER } from "../viewport/character/look";
import { modelFiles, peopleFiles } from "./gameFiles";

const { readFile, readdir } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array>; readdir: (path: string) => Promise<string[]> };
const read = async (file: string) => new Uint8Array(await readFile(`public/people/${file}`)).buffer as ArrayBuffer;
const world = (...objects: Partial<SceneObject>[]) => ({ objects }) as unknown as Preview;

describe("the people in a game", () => {
  it("takes along what the player and the people of the world are made from, and no more", async () => {
    const there = await readdir("public/people"), alone = await peopleFiles(world(), read);
    expect(alone).toContain("body.bin");
    expect(alone.every((file) => there.includes(file))).toBe(true);
    expect(alone.length).toBeLessThan(there.length / 3);
    const somebody = { id: "ana", kind: "person", size: [0.5, 1.7, 0.4], person: { ...EXPLORER, age: "adult", hairstyle: "ponytail" } } as unknown as SceneObject;
    const more = await peopleFiles(world(somebody, { kind: "tree" }), read);
    expect(more).toContain("hair-ponytail.bin");
    expect(alone).not.toContain("hair-ponytail.bin");
  });
});

describe("the rest of a game", () => {
  it("takes along the rocks that stand in the world, each once", async () => {
    const side = 65, heights = Array.from({ length: side * side }, (_, i) => Math.max(10, ((i % side) - 40) * 5));
    const mountain = { theme: "natural", objects: [], roads: [], rivers: [], paths: [], water: { visible: false, kind: "none", level_m: 0 },
      terrain: { size_m: 400, resolution: side, heights, water_level_m: 0, relief_m: 130, preset: "mountains", seed: 7 } } as unknown as Preview;
    const models = modelFiles(mountain), there = await readdir("public/models/rocks");
    expect(models.length).toBeGreaterThan(0);
    expect(new Set(models).size).toBe(models.length);
    expect(models.every((file) => there.some((name) => file === `rocks/${name}`))).toBe(true);
  });

  it("knows every file that the viewport fetches, because a page from the disk can't", async () => {
    const config = new TextDecoder().decode(await readFile("vite.game.config.js"));
    const sources = (await (readdir as unknown as (path: string, options: object) => Promise<string[]>)("src/viewport", { recursive: true })).filter((file) => /(?<!\.test)\.ts$/.test(file));
    expect(sources.length).toBeGreaterThan(50);
    for (const file of sources) {
      const text = new TextDecoder().decode(await readFile(`src/viewport/${file}`));
      if (/\bfetch\(|\.loadAsync\(/.test(text)) expect(config, `${file} fetches something that games don't have`).toContain(`"/src/viewport/${file.split("\\").join("/")}"`);
    }
  });
});
