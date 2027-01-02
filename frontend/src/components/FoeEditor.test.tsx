import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { FoePart } from "../engine/parts";
import { feeling, FoeEditor, withAttack } from "./FoeEditor";

const panel = (foe: FoePart) => renderToStaticMarkup(<FoeEditor foe={foe} busy={false} onChange={() => {}} />);

it("adds and takes away what an enemy does, but never the last thing", () => {
  expect(withAttack([], "throw", true)).toEqual([{ how: "strike" }, { how: "throw" }]);
  expect(withAttack([{ how: "strike" }], "cast", true)).toEqual([{ how: "strike" }, { how: "cast", element: "fire" }]);
  expect(withAttack([{ how: "throw" }], "throw", true)).toEqual([{ how: "throw" }]);
  expect(withAttack([{ how: "strike" }, { how: "throw" }], "strike", false)).toEqual([{ how: "throw" }]);
  expect(withAttack([{ how: "throw" }], "throw", false)).toEqual([{ how: "throw" }]);
});

it("keeps weak and tough apart", () => {
  expect(feeling({ weak: ["ice"] }, "ice", "tough")).toEqual({ weak: undefined, tough: ["ice"] });
  expect(feeling({ weak: ["ice"], tough: ["fire"] }, "ice", "usual")).toEqual({ weak: undefined, tough: ["fire"] });
  expect(feeling({}, "fire", "weak")).toEqual({ weak: ["fire"], tough: undefined });
});

it("shows what an enemy does", () => {
  const own = panel({ moves: "fly", attacks: [{ how: "throw" }, { how: "cast", element: "ice", moves: "lob" }], weak: ["fire"] });
  for (const label of ["Gets about", "Strikes close by", "Runs at you", "Throws or shoots from afar", "Casts a spell", "Its spell", "Ghost ship"]) expect(own).toContain(label);
  expect(own).toMatch(/<option value="fly" selected=""/);
  expect(own).toMatch(/<option value="ice" selected=""/);
  expect(own).toMatch(/<option value="weak" selected=""/);
  expect(own.match(/checked=""/g)).toHaveLength(2);
});

it("has a voice, which is silent when it makes no sound", () => {
  expect(panel({})).toMatch(/<option value="stone" selected=""/);
  expect(renderToStaticMarkup(<FoeEditor foe={{}} sounds="glass" busy={false} onChange={() => {}} />)).toMatch(/<option value="glass" selected=""/);
  // A number from the chat shows as the nearest of the steps.
  expect(panel({ pitch: 0.75 })).toMatch(/<option value="0.8" selected=""/);
  expect(panel({ voice: "none" })).not.toContain("Its voice");
});

it("can't take the last attack away, and only asks for a spell where one is cast", () => {
  const own = panel({});
  expect(own).not.toContain("Its spell");
  expect(own.match(/<input[^>]*checked=""[^>]*>/g)).toHaveLength(1);
  expect(own.match(/<input[^>]*checked=""[^>]*>/)![0]).toContain('aria-disabled="true"');
});
