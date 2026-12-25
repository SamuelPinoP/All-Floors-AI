import { describe, expect, it } from "vitest";
import { EXPLORER } from "../character/look";
import { DESIGNS } from "./designs";
import { make } from "./make";
import { library } from "./people.testing";

const files = library();
const order = (design: string, build = 1) => ({ look: { ...EXPLORER, carries: "nothing" as const, design, build }, height: 1.8, face: "a", detail: "near" as const });

describe("designed characters", () => {
  it("wears every costume on the right body, dressed underneath, near and far", async () => {
    for (const design of Object.keys(DESIGNS)) {
      expect((await files.costume(design)).meta.body, design).toBe((await files.body()).meta.count);
      const sizes: number[] = [];
      for (const detail of ["near", "middle", "far"] as const) {
        const { portions } = await make(files, { ...order(design), detail });
        for (const { position, index, skinWeight } of portions) {
          expect(position.every(Number.isFinite)).toBe(true);
          expect(index.every((v) => v < position.length / 3)).toBe(true);
          for (let v = 0; v < skinWeight.length; v += 4) if (skinWeight[v] + skinWeight[v + 1] + skinWeight[v + 2] + skinWeight[v + 3] !== 255) throw new Error(`${design}: a point is not held`);
          for (let v = 0; v < position.length; v += 3) if (Math.abs(position[v]) > 1.2 || position[v + 1] < -0.05 || position[v + 1] > 2.4 || Math.abs(position[v + 2]) > 1) throw new Error(`${design}: a point flew away`);
        }
        if (detail !== "far") expect(portions.some(({ picture }) => picture.startsWith("outfit-")), design).toBe(true);
        sizes.push(portions.reduce((sum, { index }) => sum + index.length / 3, 0));
      }
      expect(sizes[1]).toBeLessThan(sizes[0] / 2);
      expect(sizes[2]).toBeLessThan(9_000);
    }
  });

  it("fits a costume to a heavier body", async () => {
    const wide = async (build: number) => { const { portions } = await make(files, order("warden", build)); return Math.max(...portions.filter(({ picture }) => picture === "costume-wool").flatMap(({ position }) => Array.from(position).filter((_, i) => i % 3 === 0))); };
    expect(await wide(1.12)).toBeGreaterThan(await wide(0.88));
  });

  it("has no skin in the files where every outfit covers it", async () => {
    const { arrays } = await files.body(), outfits = Object.keys(arrays).filter((name) => name.endsWith(".gone")).map((name) => new Set(Array.from(arrays[name])));
    for (let t = 0; t < arrays.near.length; t += 3) {
      const corners = [0, 1, 2].map((c) => arrays.from[arrays.near[t + c]]);
      if (outfits.every((gone) => corners.some((v) => gone.has(v)))) throw new Error("skin that nobody shows");
    }
  });

  it("leaves everybody else as they were", async () => {
    const { portions } = await make(files, { ...order(""), look: { ...EXPLORER } });
    expect(portions.some(({ picture }) => picture.startsWith("costume-"))).toBe(false);
  });
});
