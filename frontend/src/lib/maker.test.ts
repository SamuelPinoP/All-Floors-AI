import { describe, expect, it } from "vitest";
import { nameFor, pictureProblem, spent } from "./maker";

describe("making objects", () => {
  it("names something after its picture or its words", () => {
    expect(nameFor("viking_axe-01.PNG")).toBe("Viking axe 01");
    expect(nameFor("a viking axe with runes, glowing blue, on a table")).toBe("Viking axe with runes");
    expect(nameFor("  ")).toBe("");
  });
  it("refuses a picture that the model can't read, before it is sent", () => {
    expect(pictureProblem({ type: "image/png", size: 5_000 })).toBeNull();
    expect(pictureProblem({ type: "image/gif", size: 5_000 })).toContain("PNG");
    expect(pictureProblem({ type: "image/jpeg", size: 30_000_000 })).toContain("20 MB");
  });
  it("says how long it has taken", () => {
    expect([spent(8), spent(60), spent(135)]).toEqual(["8 s", "1 min 0 s", "2 min 15 s"]);
  });
});
