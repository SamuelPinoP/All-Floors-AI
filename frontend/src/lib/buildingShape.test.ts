import { describe, expect, it } from "vitest";
import type { SceneObject } from "../types";
import { planOf } from "../viewport/buildings/plan";
import { built, canBeScary, hasRooms, nextVersion, shapeEdit, shapeOf, withFloors, withStyle, withWalls } from "./buildingShape";

const building = (archetype: string, size: [number, number, number], params: Record<string, number | string | boolean>) => ({
  id: "b", label: "Home", kind: "building", category: "", position: [0, 0, 0], size, rotation_y: 0, color: "#e9e5dc", accent: "#a6654d", emissive: 0.2,
  asset: { engine: "p2w-assets-v1", archetype, label: "", group: "building", category: "", variant: 0, params,
    materials: { body: "#e9e5dc", trim: "#a6654d", glass: "#537982", glow: "#ffd59a" }, triangles: 0 },
}) as SceneObject;
const home = building("parametric_building", [12, 7.5, 10], { style: "classic", roof: "gable", floors: 2, window_columns: 3, window_rows: 2, wall_material: "concrete", door: true, seed: 7 });

describe("the choices behind a building", () => {
  it("are read back the way they were made", () => {
    expect(shapeOf(home)).toEqual({ style: "classic", floors: 2, roof: "gable", walls: "concrete", color: "#e9e5dc", columns: 3, door: true, seed: 7, height: 7.5, mood: "plain", surprise: "none" });
    // Showing it with nothing changed builds the same house.
    expect(planOf(built(home, shapeOf(home)))).toEqual(planOf(home));
  });

  it("are found for a building that was generated without them", () => {
    expect(shapeOf(building("hall_industrial", [34, 13, 20], { bays: 4, seed: 3 }))).toMatchObject({ style: "industrial", roof: "shed" });
    expect(shapeOf(building("tower_glass", [22, 70, 20], { floors: 20, seed: 1 }))).toMatchObject({ style: "futuristic", floors: 20 });
    expect(shapeOf(building("slab_residential", [18, 21, 15], { floors: 7, seed: 2 }))).toMatchObject({ style: "modern", floors: 7, roof: "flat" });
  });

  it("keep a tower with steps a tower when something about it is changed", () => {
    const tower = building("tower_setback", [22, 70, 20], { floors: 20, tiers: 3, seed: 1 }), shape = shapeOf(tower);
    expect(shape.style).toBe("stepped");
    const changed = planOf(built(tower, { ...shape, color: "#803030" }));
    expect([changed.look, changed.chosen, `#${changed.body.getHexString()}`]).toEqual(["tower", true, "#803030"]);
    expect(planOf(tower).chosen).toBe(false);
  });

  it("make it a storey taller for each floor, and never flat", () => {
    expect(withFloors(shapeOf(home), 3).height).toBeCloseTo(10.6);
    expect(withFloors(shapeOf(home), 1).height).toBeCloseTo(4.4);
    expect(withFloors({ ...shapeOf(home), floors: 5, height: 8 }, 1).height).toBeGreaterThan(2);
  });

  it("give each style its own roof, and what is shown is what is saved", () => {
    const works = withStyle(shapeOf(home), "industrial"), shown = built(home, works).asset!.params, saved = shapeEdit(home, works);
    expect(works.roof).toBe("shed");
    expect(planOf(built(home, works)).look).toBe("hall");
    expect(saved).toMatchObject({ type: "update_object", object_id: "b", style: "industrial", roof: "shed", seed: 7, height: 7.5 });
    expect(saved.window_grid).toEqual([shown.window_columns, shown.window_rows]);
  });

  it("make a house scary and put something into its front room, and say so when it is saved", () => {
    const scary = { ...shapeOf(home), mood: "spooky" as const, surprise: "chest" as const }, shown = built(home, scary);
    expect(planOf(shown)).toMatchObject({ spooky: true, surprise: "chest" });
    expect(shapeOf(shown)).toEqual(scary);
    expect(shapeEdit(home, scary)).toMatchObject({ mood: "spooky", surprise: "chest" });
    // Turned back, both are said, so that what was saved goes.
    expect(shapeEdit(shown, { ...scary, mood: "plain", surprise: "none" })).toMatchObject({ mood: "plain", surprise: "none" });
    expect([canBeScary(home, scary), hasRooms(home, scary)]).toEqual([true, true]);
    const villa = withStyle(scary, "modern");
    expect([villa.mood, villa.surprise, canBeScary(home, villa), hasRooms(home, villa)]).toEqual(["plain", "chest", false, true]);
  });

  it("show brick as brick, not as white paint", () => {
    const brick = withWalls(shapeOf(home), "brick");
    expect(planOf(built(home, brick)).wall).toBe("brick");
    expect(built(home, brick).asset!.materials.body).toBe(shapeEdit(home, brick).color);
    expect(brick.color).not.toBe(home.color);
  });

  it("keep everything else for another version", () => {
    const now = shapeOf(home), next = nextVersion(now);
    expect(next).toEqual({ ...now, seed: next.seed });
    expect(next.seed).not.toBe(now.seed);
  });
});
