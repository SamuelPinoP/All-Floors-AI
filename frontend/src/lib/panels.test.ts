import { describe, expect, it } from "vitest";
import { readPanels, savePanels } from "./panels";

const storage = (value: string | null) => ({ getItem: () => value });

describe("panels", () => {
  it("remembers what was open", () => {
    let saved = "";
    savePanels({ setItem: (_key, value) => { saved = value; } }, { tool: "sky", details: true, detailsTab: "speed" });
    expect(readPanels(storage(saved))).toEqual({ tool: "sky", details: true, detailsTab: "speed" });
  });

  it("starts closed with nothing saved, a panel that no longer exists, or a broken value", () => {
    const closed = { tool: null, details: false, detailsTab: "world" };
    expect(readPanels(storage(null))).toEqual(closed);
    expect(readPanels(storage('{"tool":"chat","details":"yes","detailsTab":7}'))).toEqual(closed);
    expect(readPanels(storage("{"))).toEqual(closed);
  });

  it("keeps working when storage is full", () => {
    expect(() => savePanels({ setItem: () => { throw new Error("full"); } },
      { tool: null, details: false, detailsTab: "world" })).not.toThrow();
  });
});
