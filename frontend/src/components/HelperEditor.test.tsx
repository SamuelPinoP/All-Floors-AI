import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Effect, Helper, SpellPart } from "../engine/spells";
import { canDo, doing, EFFECTS, whomFor } from "../lib/spellParts";
import { HelperEditor } from "./HelperEditor";
import { SpellEffects } from "./panels/SpellEffects";

const never = () => { throw new Error("nothing was pressed"); };
const helper: Helper = {
  label: "Wolf", look: { kind: "wolf", horns: "curved", belly: "#d6cbb8", marks: "#3d342c", iris: "#c99a35" }, color: "#9c9184", size: [0.45, 0.95, 1.6], count: 2, strength: 18, speed: 5.5, moves: "walk", voice: "beast", fights: "close",
};
const effect: Effect = { what: "summon", whom: "you", much: 90, lasts: 20, helper };
const editor = (who: Helper) => renderToStaticMarkup(<HelperEditor effect={effect} helper={who} busy={false} onChange={never} onCommit={never} onChoose={never} />);
const panel = (part: Partial<SpellPart>) => renderToStaticMarkup(<SpellEffects part={{ element: "stone", way: "throw", count: 5, damage: 6, ...part }} busy={false} onChange={never} onCommit={never} onChoose={never} />);

describe("who a spell calls", () => {
  it("can be changed in everything that a creature in the world can, and in how they help", () => {
    const shown = editor(helper);
    for (const label of ["How many", "Height", "Fights", "Health each blow takes", "Speed", "Kind", "Covered in", "Horns", "Belly", "Eyes"]) expect(shown).toContain(label);
    expect(shown).toMatch(/<option[^>]*value="curved"[^>]*selected/);
  });

  it("is a stone golem or a wraith as well, which take a size and colors", () => {
    const shown = editor({ ...helper, look: { kind: "golem", belly: "#ff8a3c", marks: "#101722", iris: "#ff8a3c" } });
    expect(shown).toMatch(/<option[^>]*value="golem"[^>]*selected/);
    expect(shown).toContain("What glows in it");
    expect(shown).not.toContain("Covered in");
  });

  it("opens under its effect, which says how long they stay", () => {
    const shown = panel({ does: [effect] });
    expect(shown).toContain("Calls a helper");
    expect(shown).toContain("Stays");
    expect(shown).toContain("Who comes");
    expect(panel({ does: [{ what: "jump", whom: "you", much: 15, lasts: 0 }] })).toContain("How far at most");
  });

  it("is for the player alone, once in each part, and never in dark glass", () => {
    expect(whomFor("summon")).toEqual(["you"]);
    expect(doing({ what: "burn", whom: "enemies", much: 5, lasts: 4 }, "jump").whom).toBe("you");
    expect(canDo("summon", { field: { long: 30, wide: 8, high: 5, darkness: 0.7, stays: 12, blinds: true } })).toBe(false);
    expect(panel({ does: [effect, EFFECTS.heal.starts] }).match(/<option[^>]*value="summon"/g)).toHaveLength(1);
  });
});
