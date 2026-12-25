import { describe, expect, it } from "vitest";
import captureSource from "../../../scripts/capture_look.py?raw";
import { PRESETS } from "./presets";

// The studio asks for at least 8 characters before it generates; the API accepts up to 2,000.
const MIN_PROMPT = 8;
const MAX_PROMPT = 2000;

describe("PRESETS", () => {
  it("has prompts the studio and the API accept", () => {
    expect(PRESETS.length).toBeGreaterThan(0);
    for (const preset of PRESETS) {
      expect(preset.title.trim(), preset.title).not.toBe("");
      expect(preset.tag.trim(), preset.title).not.toBe("");
      expect(preset.text.trim().length, preset.title).toBeGreaterThanOrEqual(MIN_PROMPT);
      expect(preset.text.length, preset.title).toBeLessThanOrEqual(MAX_PROMPT);
    }
  });

  it("has a unique title for each preset", () => {
    const titles = PRESETS.map((preset) => preset.title);
    expect(new Set(titles).size).toBe(titles.length);
  });

  // The pictures come from GitHub's own look at these worlds, so the words have to be the same.
  it("shows what the same words make", () => {
    const worlds = captureSource.replace(/"\s*\n\s*"/g, "");
    for (const preset of PRESETS) expect(worlds, preset.title).toContain(`"${preset.text}"`);
  });
});
