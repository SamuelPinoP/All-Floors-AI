import { expect, it } from "vitest";
import { DOCK, dockKey, readDock, saveDock } from "./dockWidth";

it("keeps each side's width, within its limits", () => {
  const kept = new Map<string, string>(), storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
  expect(readDock(storage, "left")).toBe(DOCK.usual);
  saveDock(storage, "left", 27.5);
  saveDock(storage, "right", 900);
  expect([readDock(storage, "left"), readDock(storage, "right")]).toEqual([27.5, DOCK.most]);
  kept.set("p2w-dock-left", "wide");
  expect(readDock(storage, "left")).toBe(DOCK.usual);
});

it("moves the edge the way the arrow points", () => {
  expect([dockKey("ArrowRight", "left", 20), dockKey("ArrowRight", "right", 20)]).toEqual([21, 19]);
  expect(dockKey("Enter", "left", 30)).toBe(DOCK.usual);
  expect(dockKey("a", "left", 30)).toBeNull();
});
