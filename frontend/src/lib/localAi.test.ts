import { describe, expect, it } from "vitest";
import { progressText, supportsLocalAi, type LocalAi } from "./localAi";

const base: LocalAi = {
  state: "downloading", message: "Downloading local AI", done: 0, total: null, step: 0, steps: 4, space_gb: 10,
};

describe("local AI download", () => {
  it("says which part it is on and how far", () => {
    expect(progressText({ ...base, step: 3, done: 1.5 * 1024 ** 3, total: 4.7 * 1024 ** 3 }))
      .toBe("Downloading local AI · part 3 of 4 · 1.5 GB of 4.7 GB");
    expect(progressText({ ...base, step: 1, done: 0, total: 200 * 1024 ** 2 }))
      .toBe("Downloading local AI · part 1 of 4 · 0 MB of 200 MB");
  });

  it("leaves out what it doesn't know yet", () => {
    expect(progressText(base)).toBe("Downloading local AI");
    expect(progressText({ ...base, state: "pausing" })).toContain("kept");
  });

  it("is offered to PCs with an 8 GB card", () => {
    expect(supportsLocalAi(8188)).toBe(true);
    expect(supportsLocalAi(6144)).toBe(false);
    expect(supportsLocalAi(null)).toBe(false);
  });
});
