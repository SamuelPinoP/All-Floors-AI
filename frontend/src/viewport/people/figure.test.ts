import { describe, expect, it } from "vitest";
import type { PersonLook } from "../../types";
import { surprise } from "../../lib/people";
import { EXPLORER } from "../character/look";
import type { Built } from "./build";
import { CUTS, dyes, FEATURE_NAMES, FEATURES, FOOTWEAR, GLASSES, OUTFITS, type Figure } from "./figure";
import { make } from "./make";
import { library } from "./people.testing";
import { chosen, recipeOf, shapeNow } from "./recipe";

const files = library(), LOOK: PersonLook = { ...EXPLORER, age: "adult", carries: "nothing", top: "tee", hat: "none" };
const wear = (figure: Figure, change: Partial<PersonLook> = {}, face = "4211") => make(files, { look: { ...LOOK, ...change, figure }, height: 1.8, face, detail: "near" });
/** The part of somebody that is drawn with a picture. */
const part = ({ portions }: Built, picture: string) => portions.find((one) => one.picture.startsWith(picture));
const range = (values: Float32Array, axis: number) => values.reduce(([least, most], value, i) => (i % 3 === axis ? [Math.min(least, value), Math.max(most, value)] : [least, most]), [Infinity, -Infinity]);

describe("what can be set about somebody", () => {
  it("has a move of the body for both ends of every part", async () => {
    const body = await files.body(), more = await files.features();
    const known = new Set([...Object.keys(body.meta.shapes), ...Object.keys(more.meta.shapes)]);
    for (const name of FEATURE_NAMES) for (const move of FEATURES[name].move) if (move) expect(known.has(move), `${name}: ${move}`).toBe(true);
  });

  it("has a haircut, clothes and shoes behind every choice", async () => {
    for (const { value: outfit } of OUTFITS) {
      const made = await wear({ outfit }, { body: /skirt|dress|blazer/.test(outfit) ? "woman" : "man" });
      expect(part(made, `outfit-${outfit}`), outfit).toBeDefined();
      expect(dyes(outfit).length, outfit).toBeGreaterThan(0);
    }
    for (const { value: cut } of CUTS) expect(part(await wear({ cut }), `hair-${cut}`), cut).toBeDefined();
    for (const { value: footwear } of FOOTWEAR) expect(part(await wear({ footwear }), `shoes-${footwear}`), footwear).toBeDefined();
    for (const { value: glasses } of GLASSES) expect(Boolean(part(await wear({ glasses }), "glasses")), glasses).toBe(glasses !== "none");
  }, 60_000);

  it("changes only what was set, and shows what the dice chose for the rest", async () => {
    // The backend's `now` gives the same numbers, so that "a bigger nose" starts from the nose somebody has.
    const now = shapeNow(LOOK, "4211");
    expect([now.shape.fullness, now.shape.chinWidth, now.shape.noseLength].map((value) => value.toFixed(6))).toEqual(["-0.320242", "0.362579", "0.269017"]);
    expect([now.weight, now.muscle, now.years].map((value) => value.toFixed(4))).toEqual(["0.1046", "0.0878", "25.0000"]);
    const { meta } = await files.body(), before = recipeOf(LOOK, 1.8, "4211", meta.skins), after = recipeOf({ ...LOOK, figure: { shape: { noseLength: 1 } } }, 1.8, "4211", meta.skins);
    expect(after.shapes.filter(([name]) => !name.startsWith("nose-scale-vert"))).toEqual(before.shapes.filter(([name]) => !name.startsWith("nose-scale-vert")));
    expect(after.shapes).not.toEqual(before.shapes);
    // Setting everything to what it is now changes nothing.
    const { shape, weight, muscle } = now;
    expect(recipeOf({ ...LOOK, figure: { shape, weight, muscle } }, 1.8, "4211", meta.skins).shapes).toEqual(before.shapes);
  });

  it("makes somebody older, heavier and with a longer beard", async () => {
    const thin = await wear({ years: 30, weight: -1, outfit: "tee" }), heavy = await wear({ years: 30, weight: 1, outfit: "tee" });
    const wide = (made: Built) => { const [least, most] = range(part(made, "outfit-")!.position, 2); return most - least; };
    expect(wide(heavy)).toBeGreaterThan(wide(thin) * 1.05);
    expect(part(await wear({ years: 80 }), "skin-")!.picture).toContain("old");
    const low = async (beardLength: number) => range(part(await wear({ beardLength, beardColor: "#ffffff" }, { beard: "full" }), "beard")!.position, 1)[0];
    expect(await low(0) - await low(1)).toBeGreaterThan(0.2);
    expect(part(await wear({ beardColor: "#ffffff" }, { beard: "full" }), "beard")!.color[0]).toBeCloseTo(0.95, 5);
  });

  it("paints the skin of one person only", async () => {
    expect(part(await wear({}), "skin-")!.paint).toBeUndefined();
    const marked = part(await wear({ marks: { freckles: 1, scar: "cheek", lipstick: "#a3162a" } }), "skin-")!;
    expect(marked.paint).toBeDefined();
    expect(part(await wear({ marks: { freckles: 1, scar: "cheek", lipstick: "#a3162a" } }), "skin-")!.paint!.key).toBe(marked.paint!.key);
  });

  it("keeps the face and body when the clothes are a surprise", () => {
    const look = { ...LOOK, figure: { years: 50, shape: { chin: 1 }, outfit: "suit", cut: "afro" } } as PersonLook, other = surprise(look);
    expect(other.figure).toMatchObject({ years: 50, shape: { chin: 1 }, outfit: null, cut: null });
    expect(chosen(other, "a").outfit).toBe(chosen({ ...other, figure: null }, "a").outfit);
  });
});
