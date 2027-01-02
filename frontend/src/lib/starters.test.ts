import { describe, expect, it } from "vitest";
import type { LibraryAsset, SceneObject } from "../types";
import { addables, addCommand, copiesOf, createdThings, PERSON, wish } from "./starters";

const entry = (id: string, label: string, kind: string, size: number, group?: string, custom_mesh?: object) =>
  ({ id, label, kind, size: [size, size, size], group, license: "", source: "", category: "", recipe: { materials: { body: "#fff", trim: "#fff" }, params: { id }, custom_mesh } }) as unknown as LibraryAsset;
const standing = (asset: LibraryAsset) => ({ asset: asset.recipe, size: asset.size, kind: asset.kind }) as SceneObject;

describe("what the Add panel shows", () => {
  it("says which things AI made, and by which model", () => {
    const own = { ...entry("own", "Axe", "prop", 1), source: "Made by AI on this PC (Pixal3D)" };
    own.recipe.archetype = "own_model";
    const [shown] = createdThings([own]);
    expect([shown.label, shown.group, shown.ai]).toEqual(["Axe", "Created", "Made by AI on this PC (Pixal3D)"]);
  });
  it("leaves models that somebody brought to the list of what they made", () => {
    const versions = ["Your own model", "Changed by you"].map((source, i) => ({ ...entry(`own${i}`, `Boat ${i}`, "prop", 1), source }));
    for (const one of versions) one.recipe.archetype = "own_model";
    expect(addables([], versions, []).map(({ label }) => label)).toEqual(["Somebody new"]);
    expect(createdThings(versions).map(({ label }) => label)).toEqual(["Boat 0", "Boat 1"]);
    expect(copiesOf(standing(versions[0]), [standing(versions[0]), standing(entry("t", "Tree", "tree", 3))])).toBe(1);
  });
  const starters = [entry("car", "Red car", "vehicle", 4, "Cars"), entry("home", "Cottage", "building", 8, "Homes")];
  const trees = [entry("t1", "Broadleaf 001", "tree", 5), entry("t2", "Broadleaf 002", "tree", 6)];
  const houses = [entry("h1", "Residence 01", "building", 9), entry("h2", "Residence 02", "building", 10)];
  const gone = entry("old", "Block 01", "building", 50), mine = entry("obj", "My chair", "prop", 1, undefined, {});

  it("starts with things for any world, then one of each that stands here", () => {
    const list = addables(starters, [...trees, ...houses, gone, mine], [...trees, ...houses].map(standing));
    expect(list.map(({ label, group }) => `${group}: ${label}`)).toEqual([
      "Homes: Cottage", "People: Somebody new", "Cars: Red car",
      "In this world: Broadleaf", "In this world: Residence 01", "In this world: Residence 02",
    ]);
  });

  it("shows somebody who was made without a recipe, and draws a changed thing again", () => {
    const [person] = createdThings([{ ...entry("made_1", "Mara", "person", 1), recipe: null } as unknown as LibraryAsset]);
    expect(person).toMatchObject({ id: "made_1", label: "Mara", thing: null });
    const [low, high] = [2, 5].map((size) => createdThings([entry("made_2", "Wall", "prop", size)])[0]);
    expect(low.look).not.toBe(high.look);
  });

  it("turns what somebody wants into a sentence for the chat", () => {
    expect(wish(" small brick house. ")).toBe("Add a small brick house");
    expect(wish("An old tower")).toBe("Add an old tower");
    expect(wish("orange tent")).toBe("Add an orange tent");
    expect(wish("three benches")).toBe("Add three benches");
    expect(wish("pine trees")).toBe("Add pine trees");
    expect(wish("Make the wall taller!")).toBe("Make the wall taller");
    expect(wish("please add a lake")).toBe("please add a lake");
    expect(wish("  ")).toBe("");
  });

  it("makes somebody new instead of copying a person", () => {
    expect(addCommand(PERSON, [1, 2, 3])).toMatchObject({ type: "add_object", kind: "person", position: [1, 2, 3] });
    expect(addCommand("starter_bench", [1, 2, 3])).toMatchObject({ type: "add_asset_instance", asset_id: "starter_bench" });
  });
});
