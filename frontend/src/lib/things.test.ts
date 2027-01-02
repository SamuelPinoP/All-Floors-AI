import { describe, expect, it } from "vitest";
import type { Thing } from "../engine/things";
import { objectOf } from "../engine/things";
import type { SceneObject } from "../types";
import { called, LEAST, MOST, painted, SEEN, sendable, sent, sized, takesColour, thingFrom } from "./things";

const object = (more: Partial<SceneObject> = {}) => ({
  id: "o1", label: "Red car", kind: "prop", prop_kind: "car", category: "Street", position: [30, 2, 5], rotation_y: 1, size: [2, 1.5, 4.8], color: "#aa2211", accent: "#222222", emissive: 0,
  asset: { archetype: "vehicle", params: { seed: 2 }, materials: { body: "#aa2211" } }, parts: { door: {} }, ...more,
}) as unknown as SceneObject;
const like = { goes: "drive", shown: "ghost" } as const;

describe("a model for a spell", () => {
  it("is a copy of how it looks, and not of where it stands or what it does", () => {
    const thing = thingFrom(object(), like);
    expect(thing).toMatchObject({ label: "Red car", size: [2, 1.5, 4.8], goes: "drive", shown: "ghost", body: { prop_kind: "car", color: "#aa2211" } });
    expect(JSON.stringify(thing)).not.toMatch(/position|rotation|parts|o1/);
  });

  it("is never too small to see, nor larger than a spell can be, and keeps its shape", () => {
    const small = thingFrom(object({ size: [0.1, 0.2, 0.1] }), like), large = thingFrom(object({ size: [20, 90, 20] }), like);
    expect(Math.max(...small.size)).toBeCloseTo(SEEN);
    expect(small.size[0] / small.size[1]).toBeCloseTo(0.5);
    expect(large.size[1]).toBeCloseTo(MOST);
    // A tower still has all its floors, drawn smaller.
    expect(large.made).toEqual([20, 90, 20]);
    expect(objectOf(large).size).toEqual([20, 90, 20]);
  });

  it("grows and shrinks as a whole, as far as that goes", () => {
    const thing = thingFrom(object(), like);
    expect(sized(thing, 9.6).size).toEqual([4, 3, 9.6]);
    expect(Math.max(...sized(thing, 500).size)).toBeCloseTo(MOST);
    expect(Math.max(...sized(thing, 0).size)).toBeCloseTo(LEAST);
    expect(sized(sized(thing, 20), 4.8).size).toEqual(thing.size);
  });

  it("takes another colour, unless it has pictures of its own", () => {
    const thing = thingFrom(object(), like), blue = painted(thing, "#1122aa");
    expect(blue.body).toMatchObject({ color: "#1122aa", asset: { archetype: "vehicle", materials: { body: "#1122aa" } } });
    expect(thing.body.color).toBe("#aa2211");
    expect(takesColour(thing)).toBe(true);
    expect(takesColour(thingFrom(object({ asset: { archetype: "own_model", params: {}, materials: {} } as unknown as SceneObject["asset"] }), like))).toBe(false);
  });

  it("is called what it is, in plain words", () => {
    const thing = (label: string, shown: Thing["shown"] = "itself") => ({ label, shown });
    expect(called(thing("Anvil"))).toBe("an anvil");
    expect(called(thing("Red car", "ghost"))).toBe("a ghostly red car");
    expect(called(thing("Barrel", "ice"), 3)).toBe("3 barrels of ice");
    expect(called(thing("Bench"), 2)).toBe("2 benches");
    expect(sent({ ...thingFrom(object(), { goes: "fall", shown: "itself" }) })).toBe("A red car from the sky, 4.8 m");
    expect(sent({ ...thingFrom(object(), { goes: "drive", shown: "itself" }) }, 2)).toBe("2 red cars that charge ahead, 4.8 m");
  });

  it("is offered once for each look, and people aren't", () => {
    const offered = sendable([object(), object({ id: "o2", label: "Red car 2" }), object({ id: "o3", label: "Anna", kind: "person" }), object({ id: "o4", label: "Blue car" })]);
    expect(offered.map(({ id }) => id)).toEqual(["o1", "o4"]);
  });
});
