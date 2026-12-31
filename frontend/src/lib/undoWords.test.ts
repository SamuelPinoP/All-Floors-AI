import { describe, expect, it } from "vitest";
import { stepAsked } from "./undoWords";

describe("undo in the chat", () => {
  it("steps back and on", () => {
    for (const said of ["undo", "Undo that.", "please undo the last change", "Go back", "take that back!", "no, undo it"]) expect(stepAsked(said)).toBe(-1);
    for (const said of ["redo", "Redo that, please"]) expect(stepAsked(said)).toBe(1);
  });

  it("leaves every other sentence to the chat", () => {
    for (const said of ["go back to the lake", "make it red", "undo the red color on the bench", "move it back", ""]) expect(stepAsked(said)).toBe(0);
  });
});
