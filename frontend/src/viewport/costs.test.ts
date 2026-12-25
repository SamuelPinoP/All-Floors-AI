import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { CostProbe, heaviest, partTip, verdictOf, withTips, type Costs, type DrawCost, type Part, type PartName, type Weight } from "./costs";

/** A picture whose parts take a known time. */
function picture(times: Partial<Record<PartName, number>>, sky = 1) {
  const off = new Set<string>(), on = new Set<string>();
  let draws = 0;
  const draw = (): DrawCost => {
    const shown = Object.entries(times).filter(([name]) => !off.has(name) && (name !== "shadows" || on.has(name)));
    // Every seventh picture is held up by something else on the PC.
    const held = ++draws % 7 === 0 ? 40 : 0;
    return { ms: sky + held + shown.reduce((sum, [, ms]) => sum + ms, 0), triangles: shown.length * 100, calls: shown.length };
  };
  const parts = (Object.keys(times) as PartName[]).map((name): Part => name === "shadows"
    ? { name, adds: true, change: () => { on.add(name); return () => { on.delete(name); }; } }
    : { name, change: () => { off.add(name); return () => { off.delete(name); }; } });
  return { draw, parts, untouched: () => !off.size && !on.size };
}

function measured(times: Partial<Record<PartName, number>>, work = 0.5) {
  const { draw, parts, untouched } = picture(times);
  let result: Omit<Costs, "things" | "level"> | null = null, frames = 0;
  const probe = new CostProbe(parts, draw, (found) => { result = found; });
  while (probe.step(work)) { frames += 1; expect(untouched()).toBe(true); }
  return { result: result! as Omit<Costs, "things" | "level">, frames };
}

const thing = (id: string, label: string) => [id, { id, label }] as unknown as [string, SceneObject];

describe("what makes a world slow", () => {
  it("finds what each part costs, though the PC is busy with something else now and then", () => {
    const { result: { frame, parts } } = measured({ ground: 3, trees: 9, people: 2, shadows: 4 });
    expect(parts.map(({ name, ms }) => [name, ms])).toEqual([["trees", 9], ["shadows", 4], ["ground", 3], ["people", 2], ["rest", 1], ["work", 0.5]]);
    expect(frame).toBe(19.5);
  });

  it("names the part that a world was slowed down with", () => {
    const usual = { ground: 3, grass: 2, trees: 2, buildings: 2, people: 1, shadows: 2 };
    for (const slow of ["trees", "buildings", "people", "grass"] as const) {
      const { result } = measured({ ...usual, [slow]: 30 });
      expect(result.parts[0].name).toBe(slow);
      expect(withTips(result.parts, result.frame, "high")[0].tip).not.toContain("Light");
    }
  });

  it("stops early on a slow PC, but tries every part", () => {
    const { result, frames } = measured({ ground: 900, trees: 700, people: 300 });
    expect(frames).toBe(9);
    expect(result.parts.map(({ name }) => name)).toEqual(expect.arrayContaining(["ground", "trees", "people"]));
  });

  it("puts a part back even when drawing fails", () => {
    const { parts, untouched } = picture({ trees: 1 });
    let calls = 0;
    const probe = new CostProbe(parts, () => { if (++calls === 3) throw new Error("the graphics card is gone"); return { ms: 1, triangles: 0, calls: 0 }; }, () => {});
    probe.step(0);
    expect(() => probe.step(0)).toThrow("graphics card");
    expect(untouched()).toBe(true);
  });

  it("lists the ten heaviest things, copies together, with what to do about each", () => {
    const parts = [{ name: "trees" as const, ms: 10, triangles: 0, calls: 0, tip: "" }, { name: "things" as const, ms: 6, triangles: 0, calls: 0, tip: "" }];
    const weights: Weight[] = [
      ...Array.from({ length: 50 }, (_, i): Weight => ({ id: `pine-${i}`, part: "trees", triangles: 2000 })),
      { id: "statue", part: "things", triangles: 90_000 }, { id: "statue", part: "things", triangles: 10_000 },
      ...Array.from({ length: 12 }, (_, i): Weight => ({ id: `thing-${i}`, part: "things", triangles: 100 + i })),
      { id: "gone", part: "things", triangles: 500 },
    ];
    const objects = new Map([...Array.from({ length: 50 }, (_, i) => thing(`pine-${i}`, "Pine")), thing("statue", "Statue"), ...Array.from({ length: 12 }, (_, i) => thing(`thing-${i}`, `${"abcdefghijkl"[i]} thing`))]);
    const things = heaviest(weights, objects, parts, 20);
    expect(things).toHaveLength(10);
    expect(things[0]).toMatchObject({ label: "Pine", ms: 10, triangles: 100_000, tip: "One is light, but there are many. Take some away." });
    expect(things[0].ids).toHaveLength(50);
    expect(things[1]).toMatchObject({ label: "Statue", ids: ["statue"], triangles: 100_000 });
    expect(things[1].tip).toContain("simpler model");
    expect(things.slice(2).every(({ tip }) => tip.includes("Light"))).toBe(true);
    expect(verdictOf({ frame: 20, parts, things })).toContain("The heaviest thing is Pine × 50.");
  });

  it("puts numbered copies and people together, and calls a single one by its name", () => {
    const weights: Weight[] = [["a", "things"], ["b", "things"], ["c", "things"], ["ada", "people"], ["bo", "people"]].map(([id, part]) => ({ id, part: part as PartName, triangles: 100 }));
    const objects = new Map([thing("a", "Residence 01"), thing("b", "Residence 02"), thing("c", "Bench 1"), thing("ada", "Ada"), thing("bo", "Bo")]);
    expect(heaviest(weights, objects, [], 20).map(({ label, ids }) => [label, ids])).toEqual([["Residence", ["a", "b"]], ["People", ["ada", "bo"]], ["Bench 1", ["c"]]]);
    expect(heaviest(weights.slice(3, 4), objects, [], 20)[0].label).toBe("Ada");
  });

  it("has something to say about every part, and doesn't send the lowest quality lower", () => {
    for (const name of ["shadows", "ground", "rocks", "wild", "grass", "trees", "buildings", "streets", "things", "people", "water", "mirror", "finish", "work", "rest"] as const) {
      expect(partTip(name, 0.5, "high")).toBeTruthy();
      expect(partTip(name, 0.5, "low")).not.toContain("lower picture quality");
      expect(partTip(name, 0.01, "high")).toContain("Light");
    }
  });

  it("says it in a sentence", () => {
    const { result } = measured({ ground: 3, trees: 20 });
    expect(verdictOf(result)).toBe("One picture takes 24.5 ms here, room for about 41 a second. Trees take the most: 20 ms.");
    expect(verdictOf({ frame: 10, parts: [{ name: "grass", ms: 6, triangles: 0, calls: 0, tip: "" }] })).toContain("Grass and stones take the most");
    expect(verdictOf({ frame: 10, parts: [{ name: "ground", ms: 6, triangles: 0, calls: 0, tip: "" }] })).toContain("Ground and hills take the most");
    expect(verdictOf({ frame: 10, parts: [{ name: "water", ms: 6, triangles: 0, calls: 0, tip: "" }] })).toContain("Water takes the most");
  });
});
