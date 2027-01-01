import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { designsOf, madeHow, neighbour, roundAfter, shownOf, spellOf, type Design } from "../lib/designs";
import type { Project, SceneObject } from "../types";
import { DesignPicker } from "./DesignPicker";

const design = (id: string, change: Partial<Design> = {}): Design => ({ id, name: `Lean ${id}`, differs: "Long coat, a bob", state: "ready", preview: { kind: "picture", url: `/${id}.png` }, ...change });
const never = () => {};
const panel = (props: Partial<Parameters<typeof DesignPicker>[0]> = {}) => renderToStaticMarkup(
  <DesignPicker request="A tired archer" rounds={[{ title: "First designs", designs: [design("a"), design("b"), design("c"), design("d")] }]} busy={false}
    question={{ text: "Which style?", answers: [{ id: "real", label: "More realistic" }, { id: "drawn", label: "More drawn" }] }}
    onPick={never} onMoreLike={never} onOthers={never} onAnswer={never} onClose={never} {...props} />);

describe("picking a design", () => {
  it("says that people are stand-ins, and says nothing of the kind for other designs", () => {
    expect(panel({ tall: true })).toContain("These people are simple stand-ins, not finished characters.");
    expect(panel()).not.toContain("stand-ins");
  });

  it("asks nothing where there is no question, and swaps the one in the world where only one can stand", () => {
    const html = panel({ question: null, swap: true, picked: ["b"] });
    expect(html).not.toContain("designs__question");
    expect(html).toContain('aria-label="Pick Lean b" aria-disabled="true">In the world');
    expect(html).not.toContain("Add again");
  });

  it("shows a house where nothing else stands, facing the front", () => {
    const thing = { id: "x", kind: "building", label: "Black manor", position: [40, 3, 9], rotation_y: 1.2, size: [20, 10, 13] } as unknown as SceneObject;
    expect(shownOf({ id: "a", name: "Black manor", differs: "", thing })).toMatchObject({ id: "design-a", kind: "building", position: [0, 0, 0], rotation_y: 0, size: [20, 10, 13] });
    expect(shownOf({ id: "b", name: "Lean one", differs: "", height: 1.8 })).toMatchObject({ kind: "person", size: [0.55, 1.8, 0.4] });
  });

  it("shows every design with its name, how it differs, and its two buttons, and asks only after them", () => {
    const html = panel();
    expect(html.match(/<img/g)).toHaveLength(4);
    for (const id of "abcd") for (const what of [`Pick Lean ${id}`, `More like Lean ${id}`]) expect(html).toContain(`aria-label="${what}"`);
    expect(html).toContain("A tired archer");
    expect(html.indexOf("Which style?")).toBeGreaterThan(html.lastIndexOf("More like this"));
    expect(html).toContain("More drawn");
    expect(html).not.toContain("Earlier designs");
  });

  it("casts a spell on a page of its own for every design, and says who made them", () => {
    const html = panel({ rounds: [{ title: "First designs", designs: [design("a", { preview: { kind: "moving", play: () => never } }), design("b", { preview: { kind: "moving", play: () => never } })] }] });
    expect(html.match(/<canvas[^>]*design__moving/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Lean a, cast again and again"');
    const spell = { name: "Hail", element: "ice", way: "fall", aim: "enemy", count: 9, damage: 5, reach: 45, cooldown: 5 } as const;
    expect(spellOf({ id: "x1", name: "Hail", differs: "", spell })).toMatchObject({ id: "design-x1", key: "q", count: 9 });
    expect(spellOf({ id: "x1", name: "Hail", differs: "" })).toBeNull();
    const kept = { kind: "spell" as const, rounds: [], question: null, picked: [] };
    expect(madeHow({ ...kept, by: "ai" })).toContain("The local AI read your words");
    expect(madeHow({ ...kept, by: "rules" })).toContain("not drawn by the local AI");
  });

  it("shows the newest round and keeps the earlier ones in reach", () => {
    const html = panel({ rounds: [{ title: "First designs", designs: [design("a")] }, { title: "More drawn", designs: [design("z")] }], picked: ["z"] });
    expect(html).toContain("Earlier designs");
    expect(html).toMatch(/aria-pressed="false"[^>]*>1\. First designs/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>2\. More drawn/);
    expect(html).toContain("Lean z");
    expect(html).not.toContain("Lean a");
    expect(html).toContain("Add again");
  });

  it("holds a place for one that is still being made, and says when one failed", () => {
    const html = panel({ rounds: [{ title: "First designs", designs: [design("a", { state: "making", preview: undefined }), design("b", { state: "failed" })] }] });
    expect(html).toContain("This one didn&#x27;t work.");
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(4);
    expect(html).not.toContain("<img");
  });

  it("plays sounds and shows spells", () => {
    const html = panel({ rounds: [{ title: "First designs", designs: [design("a", { preview: { kind: "sound", url: "/a.wav" } }), design("b", { preview: { kind: "loop", url: "/b.webm" } })] }] });
    expect(html).toContain("<audio");
    expect(html).toContain("<video");
  });

  it("moves between designs with the arrows and stays inside", () => {
    expect([neighbour("ArrowRight", 0, 4, 2), neighbour("ArrowDown", 0, 4, 2), neighbour("ArrowLeft", 0, 4, 2), neighbour("ArrowDown", 3, 4, 2), neighbour("a", 0, 4, 2)]).toEqual([1, 2, null, null, null]);
    expect([roundAfter(0, 1, 2), roundAfter(0, 2, 2)]).toEqual([1, 0]);
  });

  it("finds the message whose designs are open", () => {
    const project = { chat_messages: [{ id: "1" }, { id: "2", designs: { rounds: [] } }] } as unknown as Project;
    expect(designsOf(project, "2")?.id).toBe("2");
    expect([designsOf(project, "1"), designsOf(project, null), designsOf(null, "2")]).toEqual([null, null, null]);
  });
});
