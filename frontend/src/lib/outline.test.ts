import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { foldersOf, outline, plainName } from "./outline";

const thing = (label: string, category: string, extra: Partial<SceneObject> = {}) =>
  ({ id: label, label, category, kind: "prop", ...extra }) as SceneObject;
const many = (name: string, count: number, category: string) =>
  Array.from({ length: count }, (_, i) => thing(`${name} ${String(i + 1).padStart(2, "0")}`, category));
const names = (rows: ReturnType<typeof outline>) => rows.map((row) => (row.type === "object" ? row.object.label : `${row.name} ${row.objects.length}`));

const village = [...many("Streetlight", 30, "Props"), ...many("Bench", 8, "Props"), thing("Well", "Props"), ...many("Residence", 3, "Buildings")];

describe("the rows of the Objects panel", () => {
  it("puts the same things in one row when there are many, and leaves a short list alone", () => {
    expect(names(outline(village, "", {}))).toEqual([
      "Buildings 3", "Residence 01", "Residence 02", "Residence 03", "Props 39", "Streetlight 30", "Bench 8", "Well"]);
  });

  it("keeps a thing in its place when it gets another name", () => {
    const named = village.map((object) => (object.id === "Residence 02" ? { ...object, label: "Bakery" } : object));
    expect(names(outline(named, "", {})).slice(1, 4)).toEqual(["Residence 01", "Bakery", "Residence 03"]);
  });

  it("opens and closes what a person asked for", () => {
    const rows = names(outline(village, "", { Buildings: false, "Props/same/Bench": true }));
    expect(rows.slice(0, 4)).toEqual(["Buildings 3", "Props 39", "Streetlight 30", "Bench 8"]);
    expect(rows).toHaveLength(4 + 8 + 1);
  });

  it("shows everything a search finds", () => {
    expect(names(outline(village, "bench 0", {}))).toContain("Bench 05");
    expect(outline(village, "castle", {})).toEqual([]);
  });

  it("keeps a named group together, whatever is in it", () => {
    const grouped = village.map((object) => (["Well", "Bench 01"].includes(object.id) ? { ...object, group_name: "Square" } : object));
    expect(names(outline(grouped, "", {}))).toContain("Square 2");
  });

  it("knows which rows to open for something picked in the world", () => {
    const opened = Object.fromEntries(foldersOf(village, "Streetlight 07").map((key) => [key, true]));
    expect(names(outline(village, "", opened))).toContain("Streetlight 07");
    expect(foldersOf(village, "nothing")).toEqual([]);
  });

  it("knows a thing without its number", () => {
    expect(plainName("Streetlight 07")).toBe("Streetlight");
    expect(plainName("Route 66 diner")).toBe("Route 66 diner");
  });

  it("is quick with a big forest", () => {
    const forest = many("Pine", 5000, "Vegetation"), start = performance.now();
    expect(outline(forest, "", {})).toHaveLength(2);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
