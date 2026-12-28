import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PLAIN_LOOK, SHIP_COLOR, type Element, type Spell } from "../../engine/spells";
import { SpellLookEditor } from "./SpellLookEditor";

const spell = (element: Element, more: Partial<Spell> = {}): Spell => ({ id: "a", name: "x", key: "q", element, way: "throw", aim: "enemy", count: 5, damage: 6, reach: 45, cooldown: 5, ...more });
const never = () => {};
const panel = (shown: Spell) => renderToStaticMarkup(<SpellLookEditor spell={shown} busy={false} onChange={never} onCommit={never} onChoose={never} />);
const labels = (html: string) => [...html.matchAll(/<label for="[^"]*">([^<(]+?)(?: \(%\))?<\/label>/g)].map(([, label]) => label);

it("has a control for everything that a kind of spell can change", () => {
  expect(labels(panel(spell("ice")))).toEqual(["Brightness", "Size of each one", "Speed in the air", "Trail", "Light on what is around", "Loudness", "Pitch"]);
  // Lightning is there at once, and leaves no trail.
  expect(labels(panel(spell("lightning")))).toEqual(["Brightness", "Size of each one", "Light on what is around", "Loudness", "Pitch"]);
  expect(labels(panel(spell("dark")))).toEqual(["Loudness", "Pitch"]);
  expect(panel(spell("dark"))).not.toContain("type=\"color\"");
});

it("shows the color that is seen, and a way back once anything was changed", () => {
  expect(panel(spell("fire"))).not.toContain("Back to how it comes");
  const green = panel(spell("fire", { look: { ...PLAIN_LOOK, color: "#5dff8a", loud: 0.5 } }));
  expect(green).toContain("#5dff8a");
  expect(green).toContain('value="50"');
  expect(green).toContain("Back to how it comes");
  expect(panel(spell("ghost"))).toContain(SHIP_COLOR);
  expect(panel(spell("ghost", { color: "#ff0000" }))).toContain("Back to how it comes");
});
