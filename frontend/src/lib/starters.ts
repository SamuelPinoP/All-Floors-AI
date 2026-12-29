import type { LibraryAsset, SceneObject } from "../types";
import type { EditCommand } from "./edits";

/** Something the Add panel can put in the world. */
export interface Addable {
  id: string;
  label: string;
  group: string;
  /** What its picture is drawn from. People have none: each one is somebody new. */
  thing: SceneObject | null;
  /** Which model made it, when AI did. */
  ai?: string;
}

export const PERSON = "person";
const YOURS = "Your models", HERE = "In this world";
/** People come after the trees. */
const GROUPS = ["Homes", "Walls", "City", "Trees and plants", "People", "For games", "Cars", "Street"];

/** How many things in a world show the same brought model as this one, itself included. */
export function copiesOf(thing: SceneObject, objects: SceneObject[]): number {
  const model = (one: SceneObject) => (one.asset?.archetype === "own_model" ? one.asset.params.model : undefined);
  return model(thing) === undefined ? 1 : objects.filter((one) => model(one) === model(thing)).length;
}

/** Whether someone brought this model or had it made, instead of the studio building it from a recipe. */
const brought = ({ recipe }: LibraryAsset) => Boolean(recipe.custom_mesh) || recipe.archetype === "own_model";

const thingOf = (entry: LibraryAsset): SceneObject => ({
  id: entry.id, label: entry.label, kind: entry.kind, category: entry.category, position: [0, 0, 0], size: entry.size, rotation_y: 0,
  color: entry.recipe.materials.body, accent: entry.recipe.materials.trim, emissive: 0.1, asset: entry.recipe,
}) as SceneObject;

const addable = (entry: LibraryAsset, group: string): Addable => ({
  id: entry.id, label: entry.label, group, thing: thingOf(entry), ...(entry.source?.startsWith("Made by AI") ? { ai: entry.source } : {}),
});

/**
 * What the Add panel shows, in order: models someone brought, things for any world, and what this world
 * was made with. Of a hundred trees that only differ in size, one is enough.
 */
export function addables(starters: LibraryAsset[], library: LibraryAsset[], objects: SceneObject[]): Addable[] {
  const seen = new Set<string>(), here: Addable[] = [];
  // The library also remembers what is long gone.
  const made = (recipe: unknown, size: unknown) => JSON.stringify([recipe, size]);
  const standing = new Set(objects.map(({ asset, size }) => made(asset, size)));
  for (const entry of library) {
    if (brought(entry) || !standing.has(made(entry.recipe, entry.size))) continue;
    const name = entry.label.replace(/\s*\d+$/, ""), key = entry.kind === "building" ? entry.label : `${entry.kind} ${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    here.push({ ...addable(entry, HERE), label: entry.kind === "building" ? entry.label : name });
  }
  const offered: Addable[] = [
    ...starters.map((entry) => addable(entry, entry.group ?? "Street")),
    { id: PERSON, label: "Somebody new", group: "People", thing: null },
  ];
  return [
    // Every version of a model that was changed in its place is kept, so that Undo works. Only what was kept on purpose is offered.
    ...library.filter((entry) => brought(entry) && entry.source !== "Changed by you").map((entry) => addable(entry, YOURS)),
    ...offered.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group)),
    ...here,
  ];
}

/** The change that puts one in the world. */
export const addCommand = (id: string, position: [number, number, number]): EditCommand => id === PERSON
  ? { type: "add_object", kind: "person", label: "Person", position }
  : { type: "add_asset_instance", asset_id: id, position };
