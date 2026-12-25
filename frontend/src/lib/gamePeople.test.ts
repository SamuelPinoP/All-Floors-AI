import { describe, expect, it } from "vitest";
import type { Preview, SceneObject } from "../types";
import { EXPLORER } from "../viewport/character/look";
import { peopleFiles } from "./gamePeople";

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
