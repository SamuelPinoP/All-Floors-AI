import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FieldShape, Outline } from "../../engine/fields";
import type { Element } from "../../engine/spells";
import { usualField } from "../../lib/fieldWords";
import { FieldEditor } from "./FieldEditor";

const never = () => { throw new Error("nothing was pressed"); };
const shown = (of: Element, outline: Outline, more: Partial<FieldShape> = {}) => renderToStaticMarkup(
  <FieldEditor shape={{ ...usualField(of, outline), ...more }} of={of} onChange={never} onCommit={never} onChoose={never} onField={never} drawViews={never} blinds />);

describe("the field of a spell, changed by hand", () => {
  it("can be any outline, and has the sizes of the one it is", () => {
    const ring = shown("fire", "ring");
    for (const name of ["A line ahead", "A wall across", "A ring", "A dome", "A cone ahead", "A path where you walk"]) expect(ring).toContain(name);
    for (const label of ["From side to side", "Thickness", "Height", "Stays", "Around you", "Where you aim"]) expect(ring).toContain(label);
    expect(shown("fire", "dome")).not.toContain("Thickness");
    expect(shown("fire", "cone")).toContain("Width at its end");
    expect(shown("fire", "cone")).not.toContain("Where you aim");
  });

  it("shows what each side sees only where enemies lose their sight", () => {
    for (const of of ["dark", "mist"] as const) expect(shown(of, "dome")).toContain("What an enemy inside sees");
    for (const of of ["ice", "fire", "lightning"] as const) expect(shown(of, "dome")).not.toContain("What an enemy inside sees");
    expect(shown("dark", "dome")).toContain("Darkness intensity");
    expect(shown("mist", "dome")).toContain("How thick it is");
  });

  it("offers forms of glass for a line and a wall of it, and for nothing else", () => {
    for (const outline of ["line", "wall"] as const) expect(shown("dark", outline)).toContain("A hall with a high middle");
    expect(shown("dark", "ring")).not.toContain("A hall with a high middle");
    expect(shown("ice", "wall")).not.toContain("A hall with a high middle");
  });
});
