import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { freeName, MOST_VIEWS, renamed, withView } from "../lib/views";
import type { SavedView } from "../types";
import { ViewsBox } from "./Views";

const view = (name: string, x = 0): SavedView => ({ name, position: [x, 2, 10], target: [0, 1, 0] });
const box = (views: SavedView[], busy = false) => renderToStaticMarkup(
  <ViewsBox views={views} busy={busy} here={() => null} onGo={() => {}} onChange={async () => true} />);

describe("the views that a world keeps", () => {
  it("get a name of their own when nobody types one", () => {
    expect(freeName([])).toBe("View 1");
    expect(freeName([view("The tree"), view("view 3")])).toBe("View 4");
  });

  it("take the place of one with the same name, and come last otherwise", () => {
    const two = [view("The tree"), view("The door")];
    expect(withView(two, view("the tree", 5)).map(({ name, position }) => [name, position[0]])).toEqual([["the tree", 5], ["The door", 0]]);
    expect(withView(two, view("The path")).map(({ name }) => name)).toEqual(["The tree", "The door", "The path"]);
  });

  it("can be renamed, but not to nothing or to another one's name", () => {
    const two = [view("The tree"), view("The door")];
    expect(renamed(two, "The tree", " Old oak ")?.map(({ name }) => name)).toEqual(["Old oak", "The door"]);
    expect(renamed(two, "The tree", "the tree")?.[0].name).toBe("the tree");
    for (const name of ["", "  ", "The tree", "the door"]) expect(renamed(two, "The tree", name)).toBeNull();
  });

  it("are listed with what can be done with each, and say what they are for when there are none", () => {
    const shown = box([view("The tree")]);
    for (const label of ["Rename The tree", "Take The tree away", "Keep this view"]) expect(shown).toContain(label);
    expect(box([])).toContain("come back to it at any time");
  });

  it("say when the world is full", () => {
    const many = Array.from({ length: MOST_VIEWS }, (_, i) => view(`View ${i + 1}`));
    expect(box(many)).toContain("Take one away first");
    expect(box(many.slice(1))).not.toContain("Take one away first");
  });
});
