import { describe, expect, it } from "vitest";
import type { LibraryAsset, SceneObject } from "../types";
import { addables, addCommand, copiesOf, PERSON } from "./starters";

const entry = (id: string, label: string, kind: string, size: number, group?: string, custom_mesh?: object) =>
  ({ id, label, kind, size: [size, size, size], group, license: "", source: "", category: "", recipe: { materials: { body: "#fff", trim: "#fff" }, params: { id }, custom_mesh } }) as unknown as LibraryAsset;
const standing = (asset: LibraryAsset) => ({ asset: asset.recipe, size: asset.size, kind: asset.kind }) as SceneObject;

describe("what the Add panel shows", () => {
  it("says which things AI made, and by which model", () => {
    const own = { ...entry("own", "Axe", "prop", 1), source: "Made by AI on this PC (Pixal3D)" };
    own.recipe.archetype = "own_model";
    const [shown] = addables([], [own], []);
    expect([shown.label, shown.group, shown.ai]).toEqual(["Axe", "Your models", "Made by AI on this PC (Pixal3D)"]);
  });
  it("leaves out the versions of a model that was changed in its place", () => {
    const versions = ["Your own model", "Changed by you"].map((source, i) => ({ ...entry(`own${i}`, `Boat ${i}`, "prop", 1), source }));
    for (const one of versions) one.recipe.archetype = "own_model";
    expect(addables([], versions, []).map(({ label }) => label)).toEqual(["Boat 0", "Somebody new"]);
    expect(copiesOf(standing(versions[0]), [standing(versions[0]), standing(entry("t", "Tree", "tree", 3))])).toBe(1);
  });
  const starters = [entry("car", "Red car", "vehicle", 4, "Cars"), entry("home", "Cottage", "building", 8, "Homes")];
  const trees = [entry("t1", "Broadleaf 001", "tree", 5), entry("t2", "Broadleaf 002", "tree", 6)];
  const houses = [entry("h1", "Residence 01", "building", 9), entry("h2", "Residence 02", "building", 10)];
  const gone = entry("old", "Block 01", "building", 50), mine = entry("obj", "My chair", "prop", 1, undefined, {});

  it("starts with models someone brought, then things for any world, then one of each that stands here", () => {
    const list = addables(starters, [...trees, ...houses, gone, mine], [...trees, ...houses].map(standing));
    expect(list.map(({ label, group }) => `${group}: ${label}`)).toEqual([
      "Your models: My chair", "Homes: Cottage", "People: Somebody new", "Cars: Red car",
      "In this world: Broadleaf", "In this world: Residence 01", "In this world: Residence 02",
    ]);
  });

  it("makes somebody new instead of copying a person", () => {
    expect(addCommand(PERSON, [1, 2, 3])).toMatchObject({ type: "add_object", kind: "person", position: [1, 2, 3] });
    expect(addCommand("starter_bench", [1, 2, 3])).toMatchObject({ type: "add_asset_instance", asset_id: "starter_bench" });
  });
});
