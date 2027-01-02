import type { Shown, Thing } from "../engine/things";
import type { SceneObject } from "../types";

/** Metres of the longest side that a model is given when it is smaller: a spell has to be seen. Most and least are what a spell can send. `backend/app/services/spell_things.py` has the same. */
export const SEEN = 1.8, LEAST = 0.2, MOST = 40, MOST_THINGS = 12;
/** What says how something looks. Where it stands and what it does in Play isn't part of it. */
const LOOK = ["kind", "prop_kind", "species", "category", "color", "accent", "emissive", "neon", "asset", "material", "roof_material", "foliage", "building", "wall", "window_grid"] as const;

const longest = ({ size }: Pick<Thing, "size">) => Math.max(...size);
const near = (value: number) => Number(value.toFixed(3));

/** The same thing, this many metres long. */
export function sized(thing: Thing, long: number): Thing {
  const times = Math.min(MOST, Math.max(LEAST, long)) / longest(thing), made = thing.made ?? thing.size;
  return { ...thing, size: thing.size.map((each) => near(each * times)) as Thing["size"], made };
}

/** An object as something that a spell sends. It goes the way `like` did, and is made of the same. */
export function thingFrom(object: SceneObject, like: Pick<Thing, "goes" | "shown">): Thing {
  const look = Object.fromEntries(LOOK.flatMap((name) => { const value = (object as unknown as Record<string, unknown>)[name]; return value === undefined || value === null ? [] : [[name, value]]; }));
  const size = object.size.map(near) as Thing["size"], thing: Thing = { label: object.label.slice(0, 40), body: look as Thing["body"], size, made: size, goes: like.goes, shown: like.shown };
  return sized(thing, Math.max(SEEN, longest(thing)));
}

/** A thing in another colour. What somebody brought has pictures of its own, and keeps them. */
export function painted(thing: Thing, color: string): Thing {
  const asset = thing.body.asset as SceneObject["asset"] | undefined;
  return { ...thing, body: { ...thing.body, color, ...(asset ? { asset: { ...asset, materials: { ...asset.materials, body: color } } } : {}) } };
}
/** Whether a colour shows on it. */
export const takesColour = ({ body: { asset, material } }: Thing) => !material && !["own_model", "imported_mesh"].includes((asset as SceneObject["asset"] | undefined)?.archetype ?? "");

const OF: Record<Shown, [before: string, after: string]> = { itself: ["", ""], ghost: ["ghostly ", ""], fire: ["burning ", ""], ice: ["", " of ice"], stone: ["", " of stone"] };
/** "An anvil", "a ghostly red car" or "3 barrels of ice". */
export function called({ label, shown }: Pick<Thing, "label" | "shown">, count = 1): string {
  const [before, after] = OF[shown], low = label === label.toUpperCase() ? label : label[0].toLowerCase() + label.slice(1);
  const name = `${before}${count > 1 && !/s$/i.test(low) ? `${low}${/(?:x|ch|sh)$/i.test(low) ? "es" : "s"}` : low}${after}`;
  return count > 1 ? `${count} ${name}` : `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}
const COMES: Record<Thing["goes"], [one: string, many: string]> = { throw: ["from your hands", "from your hands"], fall: ["from the sky", "from the sky"], rise: ["out of the ground", "out of the ground"], drive: ["that charges ahead", "that charge ahead"] };
/** "An anvil from the sky, 1.8 m long". */
export function sent(thing: Thing, count = 1): string {
  const words = `${called(thing, count)} ${COMES[thing.goes][count > 1 ? 1 : 0]}, ${Number(longest(thing).toFixed(1))} m`;
  return words[0].toUpperCase() + words.slice(1);
}

/** Things of a world that a spell could send, each look once. */
export function sendable(objects: readonly SceneObject[]): SceneObject[] {
  const seen = new Set<string>();
  return objects.filter((object) => {
    if (object.kind === "person") return false;
    const look = JSON.stringify([object.kind, object.prop_kind, object.asset?.archetype, object.asset?.params.model ?? object.asset?.params.kind, object.label.replace(/\s*\d+$/, "")]);
    return !seen.has(look) && Boolean(seen.add(look));
  });
}
