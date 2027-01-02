import type { SceneObject } from "../types";

/** How thick the foot of each tree with a name is, next to how wide its crown is. */
const FOOT: Record<string, number> = { oak: 0.046, birch: 0.033, willow: 0.046, poplar: 0.080, apple: 0.036 };

/** How far from its middle a tree's trunk stands in the way, in metres. */
export function trunkOf({ species, foliage, size: [wide] }: Pick<SceneObject, "species" | "foliage" | "size">): number {
  const foot = FOOT[foliage?.species ?? species ?? ""];
  return foot ? Math.min(1.1, Math.max(0.12, wide * foot + 0.06)) : Math.min(1.1, Math.max(0.25, wide * 0.1));
}
