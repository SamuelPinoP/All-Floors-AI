import { describe, expect, it } from "vitest";
import type { Project, SceneObject } from "../types";
import { copyOf, groundEdits, pasteEdits } from "./clipboard";

const thing = (id: string, position: [number, number, number]) => ({ id, position, size: [2, 2, 2] }) as SceneObject;
const home = { id: "p_home" } as Project, slope = (x: number) => x / 10, flat = () => 3;
const pair = [thing("a", [10, 1, 0]), thing("b", [20, 7, 4])];

describe("copy and paste", () => {
  it("keeps the things together and as high above the ground as they were", () => {
    const edits = pasteEdits(copyOf(home, pair, slope), "p_home", [50, 0], flat, 100);
    expect(edits).toEqual([
      { type: "duplicate_object", object_id: "a", position: [45, 3, -2] },
      { type: "duplicate_object", object_id: "b", position: [55, 8, 2] },
    ]);
  });

  it("says which world a copy comes from when it goes into another", () => {
    expect(pasteEdits(copyOf(home, pair, slope), "p_other", [0, 0], flat, 100)[0]).toMatchObject({ from_project: "p_home" });
  });

  it("never pastes over the edge of the world", () => {
    const [, far] = pasteEdits(copyOf(home, pair, slope), "p_home", [99, 0], flat, 100);
    expect(far.position).toEqual([99, 8, 2]);
  });

  it("puts only what floats or is buried on the ground", () => {
    expect(groundEdits([thing("a", [10, 1, 0]), thing("b", [20, 7, 4])], slope)).toEqual([
      { type: "move_object", object_id: "b", position: [20, 2, 4] }]);
  });
});
