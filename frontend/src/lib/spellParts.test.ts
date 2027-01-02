import { expect, it } from "vitest";
import { partsOf, PLAIN_LOOK, type Spell, type SpellPart } from "../engine/spells";
import { doing, EFFECTS, usualEffects, whomFor, withoutPart, withPart } from "./spellParts";

const fire: SpellPart = { element: "fire", way: "throw", count: 5, damage: 24 }, bolt: SpellPart = { element: "lightning", way: "fall", count: 3, damage: 40, after: 1.5 };
const ice: Spell = { id: "a", name: "Storm", key: "q", element: "ice", way: "throw", aim: "enemy", count: 12, damage: 10, reach: 45, cooldown: 5, look: { ...PLAIN_LOOK, color: "#5dff8a" }, more: [fire, bolt] };

it("changes one of the things that a spell sends out and leaves the others", () => {
  expect(withPart(ice, 0, { count: 30 })).toEqual({ ...ice, count: 30 });
  const more = withPart(ice, 2, { damage: 5 });
  expect(more.more).toEqual([fire, { ...bolt, damage: 5 }]);
  expect(more.count).toBe(12);
});

it("takes one out, and the next one takes the place of the first", () => {
  expect(partsOf(withoutPart(ice, 1)).map(({ element }) => element)).toEqual(["ice", "lightning"]);
  const left = withoutPart(ice, 0);
  expect(left).toMatchObject({ id: "a", name: "Storm", key: "q", element: "fire", count: 5, damage: 24, more: [bolt] });
  // The green of the ice goes with it, and what comes first begins at once.
  expect(left.look).toEqual(PLAIN_LOOK);
  expect(withoutPart(left, 0)).toMatchObject({ element: "lightning", after: 0, more: [] });
});

it("offers for each effect only those whom it can touch", () => {
  expect(whomFor("freeze")).not.toContain("you");
  expect(whomFor("shield")).not.toContain("enemies");
  expect(doing({ what: "heal", whom: "you", much: 20, lasts: 0 }, "freeze")).toEqual(EFFECTS.freeze.starts);
  expect(doing({ what: "damage", whom: "you", much: 20, lasts: 0 }, "push").whom).toBe("you");
});

it("begins with what a kind does by itself", () => {
  expect(usualEffects(fire)).toEqual([{ what: "damage", whom: "enemies", much: 24, lasts: 0 }, { what: "burn", whom: "enemies", much: 1.92, lasts: 4 }]);
  expect(usualEffects({ element: "dark", damage: 0, field: { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 12, blinds: false } })).toEqual([]);
  // A model does what it's made of does, and as it is it hits like a rock.
  const thing = { label: "Anvil", body: { kind: "prop", color: "#555555", accent: "#555555" }, size: [1, 1, 1.8], goes: "fall" } as const, does = (shown: "itself" | "ghost" | "ice" | "fire" | "stone") => usualEffects({ element: "thing", damage: 50, thing: { ...thing, size: [1, 1, 1.8], shown } }).map(({ what }) => what);
  expect([does("itself"), does("stone"), does("ice"), does("fire"), does("ghost")]).toEqual([["damage", "push"], ["damage", "push"], ["damage", "slow"], ["damage", "burn"], ["damage"]]);
});
