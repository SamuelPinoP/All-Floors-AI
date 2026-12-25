import { describe, expect, it } from "vitest";
import type { Spell } from "../engine/spells";
import { castsFor, inWords, KEY_ROWS, takenBy } from "./spellKeys";

const ice: Spell = { id: "a", name: "Ice shards", key: "q", element: "ice", way: "throw", aim: "enemy", count: 20, damage: 6, reach: 45, cooldown: 5 };

describe("the keys of spells", () => {
  it("offers every letter and digit once", () => {
    const keys = KEY_ROWS.join("");
    expect(keys).toHaveLength(36);
    expect(new Set(keys).size).toBe(36);
  });

  it("says what a key does already, but not to the spell that is on it", () => {
    expect(takenBy("w", [ice], "a")).toBe("Walks forward");
    expect(takenBy("q", [ice], "b")).toBe("Ice shards");
    expect(takenBy("q", [ice], "a")).toBeNull();
    expect(takenBy("r", [ice], "a")).toBeNull();
  });
});

describe("a spell in words", () => {
  it("counts what it throws", () => {
    expect(inWords(ice)).toBe("20 ice shards from your hands");
    expect(inWords({ element: "lightning", count: 1, way: "fall" })).toBe("1 lightning bolt from the sky");
    expect(inWords({ element: "dark", count: 1, way: "throw", field: { long: 200, wide: 8, high: 5, darkness: 0.7, stays: 12, blinds: true } })).toBe("Dark glass, 200 m long");
  });

  it("counts the casts a golem takes", () => {
    expect(castsFor(ice, 300)).toBe(3);
    expect(castsFor({ count: 5, damage: 60 }, 300)).toBe(1);
    expect(castsFor({ count: 5, damage: 0 }, 300)).toBe(Infinity);
  });
});
