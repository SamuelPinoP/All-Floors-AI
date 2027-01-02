import { describe, expect, it } from "vitest";
import { OUTLINES, SIZES } from "../engine/fields";
import { ELEMENTS } from "../engine/spells";
import { fieldInWords, fills, FILLS, onlyFills, OUTLINE_WORDS, usualField } from "./fieldWords";
import { inWords } from "./spellKeys";

describe("fields in words", () => {
  it("says what fills which outline, and how large it is", () => {
    expect(fieldInWords("dark", { long: 200 })).toBe("Dark glass, 200 m long");
    expect(fieldInWords("fire", { long: 12, outline: "ring" })).toBe("A ring of fire, 12 m across");
    expect(inWords({ element: "ice", count: 1, way: "throw", field: usualField("ice", "cone") })).toBe("A cone of ice, 14 m long");
  });

  it("knows which elements fill a space, and which do nothing else", () => {
    expect(ELEMENTS.filter(fills)).toEqual(expect.arrayContaining(Object.keys(FILLS)));
    expect(ELEMENTS.filter(onlyFills)).toEqual(["dark", "mist"]);
  });

  it("gives every outline its own size, inside what it can be, and keeps the rest of an older one", () => {
    for (const element of ["dark", "ice", "fire", "lightning", "mist"] as const) for (const outline of OUTLINES) {
      const made = usualField(element, outline);
      for (const side of ["long", "wide", "high"] as const) {
        expect(made[side]).toBeGreaterThanOrEqual(SIZES[outline][side][0]);
        expect(made[side]).toBeLessThanOrEqual(SIZES[outline][side][1]);
      }
      expect(made.outline ?? "line").toBe(outline);
    }
    const dome = usualField("dark", "dome", { ...usualField("dark", "ring"), at: "aim", stays: 40, darkness: 0.2, form: "hall" });
    expect(dome).toMatchObject({ outline: "dome", at: "aim", stays: 40, darkness: 0.2 });
    expect(dome.form).toBeUndefined();
    // As far across as it was.
    expect(usualField("fire", "dome", { ...usualField("fire", "ring"), long: 20 })).toMatchObject({ long: 20, high: 10 });
    expect(usualField("fire", "ring", { ...usualField("fire", "dome"), long: 120 })).toMatchObject({ long: 120, high: 3 });
    expect(usualField("fire", "wall", { ...usualField("fire", "ring"), long: 20 })).toMatchObject({ long: 12 });
    expect(usualField("dark", "cone", dome).at).toBeUndefined();
  });

  it("has words for every side of every outline", () => {
    for (const outline of OUTLINES) expect(OUTLINE_WORDS[outline].long && OUTLINE_WORDS[outline].name).toBeTruthy();
    expect(OUTLINE_WORDS.dome.wide).toBeNull();
  });
});
