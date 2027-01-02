import type { SceneObject } from "../types";
import { ageOf, AGES, EACH, HABITS, isNamed, type Age, type NamedTree } from "./treeHabits";

/** Different trees of each kind without ages, the same ones close by and far away. */
export const SHAPES = 5;

/** A number that is always the same for the same words. */
export function markOf(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value ^ (value >>> 15)) >>> 0;
}

/** Which shape a tree grows in: the one that somebody picked, or the one its id comes to. `shape_of` in the backend gives the same. */
export const shapeOf = ({ id, asset }: Pick<SceneObject, "id" | "asset">): number => {
  const picked = asset?.params?.shape;
  return typeof picked === "number" && Number.isInteger(picked) && picked >= 0 ? picked : markOf(id) % 60;
};

export interface TreeChoice {
  /** The shape it has, from 0, and how many its kind has at this age. */
  shape: number; shapes: number;
  /** How old it is, for the kinds that look different at each age. */
  age: Age | null;
}

/** What can be picked for a tree, or null for what isn't one or has no shapes. */
export function treeChoice(object: SceneObject): TreeChoice | null {
  const kind = /^(.+)_tree$/.exec(object.asset?.archetype ?? "")?.[1];
  if (object.kind !== "tree" || !kind || object.foliage || object.material || object.asset?.custom_mesh) return null;
  const shapes = isNamed(kind) ? EACH : SHAPES;
  return { shape: shapeOf(object) % shapes, shapes, age: isNamed(kind) ? ageOf(kind, object.size[1], Math.max(object.size[0], object.size[2])) : null };
}

/** How large a tree is at an age, from how it stands now: one that is large for its age stays large. */
export function sizeAt(object: SceneObject, age: Age): [number, number, number] {
  const habits = HABITS[object.asset!.archetype.replace(/_tree$/, "") as NamedTree], { age: now } = treeChoice(object)!, from = habits[now ?? "grown"], to = habits[age];
  const grown = (size: number, was: number, next: number) => Math.round(size / was * next * 100) / 100;
  return [grown(object.size[0], from.width, to.width), grown(object.size[1], from.height, to.height), grown(object.size[2], from.width, to.width)];
}

export const AGE_NAMES: ReadonlyArray<{ value: Age; label: string }> = AGES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));
