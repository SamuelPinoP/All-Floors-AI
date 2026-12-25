import { describe, expect, it } from "vitest";
import { find, type Findable } from "./find";

const thing = (name: string, kind: string, words = ""): Findable => ({ name, kind, words, run: () => {} });
const things = [
  thing("Play world", "Action", "walk explore game"), thing("Export", "Action", "download glb godot save"), thing("Dusk", "Sky", "evening sunset"),
  thing("Residence 03", "Object"), thing("Bench 01", "Object"), thing("Bench", "Add"), thing("Look from above", "View", "top"),
];
const names = (typed: string) => find(things, typed).map((item) => item.name);

describe("finding anything by typing", () => {
  it("puts the closest name first", () => {
    expect(names("bench")).toEqual(["Bench", "Bench 01"]);
    expect(names("res 03")).toEqual(["Residence 03"]);
    expect(names("abo")).toEqual(["Look from above"]);
  });

  it("knows other words for the same thing", () => {
    expect(names("sunset")).toEqual(["Dusk"]);
    expect(names("download")).toEqual(["Export"]);
    expect(names("sky")).toEqual(["Dusk"]);
  });

  it("wants every word, and starts with everything", () => {
    expect(names("bench castle")).toEqual([]);
    expect(names("  ")).toHaveLength(things.length);
  });

  it("is quick in a big world", () => {
    const many = Array.from({ length: 5000 }, (_, i) => thing(`Pine ${i}`, "Object")), start = performance.now();
    expect(find(many, "pine 4999")[0].name).toBe("Pine 4999");
    expect(performance.now() - start).toBeLessThan(100);
  });
});
