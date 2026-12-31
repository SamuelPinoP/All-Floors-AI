import { describe, expect, it } from "vitest";
import page from "../../../docs/HELP.md?raw";
import { DEFAULTS, readSettings, saveSettings } from "./settings";
import { SHORTCUTS } from "./shortcuts";

function box(start: Record<string, string> = {}) {
  const items = new Map(Object.entries(start));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
}

describe("the studio's settings", () => {
  it("come back as they were saved", () => {
    const storage = box(), mine = { field: 70, mouse: 0.5, look: 0.7, sound: 0, music: 30, moveStep: 0.25, turnStep: 45 };
    saveSettings(storage, mine);
    expect(readSettings(storage)).toEqual(mine);
  });

  it("keep the turn in Play that somebody had set before Play had a speed of its own", () => {
    const from = (saved: object) => readSettings(box({ "p2w-settings": JSON.stringify({ ...DEFAULTS, look: undefined, ...saved }) })).look;
    expect(from({ mouse: 1 })).toBe(1);
    expect(from({ mouse: 0.5 })).toBe(0.8);
    expect(from({ mouse: 3 })).toBe(3);
    expect(from({ mouse: 0.5, look: 1.2 })).toBe(1.2);
  });

  it("fall back to the usual when something else was saved", () => {
    expect(readSettings(box())).toEqual(DEFAULTS);
    expect(readSettings(box({ "p2w-settings": "{oops" }))).toEqual(DEFAULTS);
    expect(readSettings(box({ "p2w-settings": '{"field":900,"mouse":"fast","sound":-4,"music":"loud","moveStep":3}' }))).toEqual(DEFAULTS);
  });
});

it("the help page has every shortcut", () => {
  const help = page.replaceAll("*", "").toLowerCase();
  const names: Record<string, string> = { Del: "delete", "Shift drag": "drag with shift", "Ctrl click": "click with ctrl", "Alt click": "click with alt", "+ -": "+, -", "Q E": "q goes down, e up", "Left Right": "left, right",
    "Right button W A S D": "right button with w a s d" };
  for (const { rows } of SHORTCUTS) for (const { keys } of rows) expect(help).toContain((names[keys] ?? keys).toLowerCase());
});
