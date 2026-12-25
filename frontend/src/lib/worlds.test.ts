import { describe, expect, it } from "vitest";
import type { ProjectSummary } from "../types";
import { arranged } from "./worlds";

const world = (name: string, prompt: string, day: number, object_count: number) =>
  ({ id: name, name, prompt, updated_at: `2026-12-0${day}T00:00:00Z`, object_count }) as ProjectSummary;
const worlds = [
  world("Valley 10", "a river village", 1, 40), world("Valley 2", "a desert road", 3, 90), world("Jardín", "flowers by a river", 2, 40),
];
const names = (typed: string, order: Parameters<typeof arranged>[2] = "changed") => arranged(worlds, typed, order).map(({ name }) => name);

describe("finding a saved world", () => {
  it("looks for every word in the name and in the text it was made from", () => {
    expect(names("river")).toEqual(["Jardín", "Valley 10"]);
    expect(names("  VALLEY river ")).toEqual(["Valley 10"]);
    expect(names("jardin")).toEqual(["Jardín"]);
    expect(names("castle")).toEqual([]);
  });

  it("sorts by the last change, by name with numbers in order, and by size", () => {
    expect(names("")).toEqual(["Valley 2", "Jardín", "Valley 10"]);
    expect(names("", "name")).toEqual(["Jardín", "Valley 2", "Valley 10"]);
    expect(names("", "size")).toEqual(["Valley 2", "Jardín", "Valley 10"]);
  });
});
