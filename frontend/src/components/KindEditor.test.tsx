import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { KindEditor } from "./KindEditor";

const thing = (kind: string, archetype: string, params: object = {}) =>
  ({ id: "a", kind, label: "A", position: [0, 0, 0], size: [13, 12, 13], rotation_y: 0, asset: { archetype, params, materials: {} } }) as unknown as SceneObject;
const shown = (object: SceneObject) => renderToStaticMarkup(<KindEditor object={object} busy={false} edit={async () => null} />);

describe("the kind of a tree and a car", () => {
  it("offers the five cars, with the one it is", () => {
    const page = shown(thing("vehicle", "vehicle", { seed: 1, car: "van" }));
    for (const name of ["Sedan", "Small car", "Off-roader", "Sports car", "Van"]) expect(page).toContain(`>${name}</option>`);
    expect(page).toContain('value="van" selected=""');
  });
  it("offers an age and a shape for an oak, and only a shape for a pine", () => {
    expect(shown(thing("tree", "oak_tree"))).toMatch(/Age.*Grown.*Shape.*1 of 3/s);
    expect(shown(thing("tree", "pine_tree"))).not.toContain("Age");
    expect(shown(thing("tree", "pine_tree"))).toContain("5 of 5");
  });
  it("is silent about anything else", () => {
    expect(shown(thing("prop", "bench"))).toBe("");
  });
});
