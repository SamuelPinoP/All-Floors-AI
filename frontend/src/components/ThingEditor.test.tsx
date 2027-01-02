import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Thing } from "../engine/things";
import { ThingEditor } from "./ThingEditor";

const never = () => { throw new Error("nothing was pressed"); };
const anvil: Thing = { label: "Anvil", body: { kind: "prop", prop_kind: "anvil", color: "#555a60", accent: "#333333", asset: { archetype: "anvil", params: {}, materials: { body: "#555a60" } } }, size: [1, 1, 1.8], goes: "fall", shown: "itself" };
const wolf: Thing = { ...anvil, label: "Wolf", goes: "drive", body: { kind: "prop", prop_kind: "creature", color: "#9c9184", accent: "#d6cbb8", asset: { archetype: "creature", params: { kind: "wolf" }, materials: { body: "#9c9184", trim: "#d6cbb8", glass: "#3d342c", glow: "#c99a35" } } } };
const editor = (thing: Thing) => renderToStaticMarkup(<ThingEditor thing={thing} objects={[]} busy={false} draw={() => null} onChange={never} onCommit={never} onChoose={never} />);

describe("the model that a spell sends", () => {
  it("can be changed by hand in everything that a sentence can change", () => {
    const shown = editor(anvil);
    for (const label of ["Anvil", "Choose another model", "Longest side", "Comes", "Made of", "Color"]) expect(shown).toContain(label);
    expect(shown).toContain('type="color"');
    expect(shown).toMatch(/<option[^>]*value="fall"[^>]*selected/);
  });

  it("takes no colour when it's made of something that has its own", () => {
    expect(editor({ ...anvil, shown: "ice" })).not.toContain('type="color"');
  });

  it("has the looks of a creature when it is one, but not another kind: that is another model", () => {
    const shown = editor(wolf);
    expect(shown).toContain("Horns");
    expect(shown).toContain("Belly");
    expect(shown).not.toMatch(/<option[^>]*value="bear"/);
  });
});
