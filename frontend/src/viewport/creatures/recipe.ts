import type { AssetRecipe } from "../../types";
import { sculpted, type Sculpted } from "./build";
import { planned } from "./kinds";

/** What a creature is made from: all that decides its shape and its colours. */
export type CreatureRecipe = Pick<AssetRecipe, "params" | "materials">;

/** The same words for the same creature. */
export function creatureKey({ params, materials }: CreatureRecipe): string {
  const { seed: _seed, detail_version: _version, ...own } = params;
  return JSON.stringify([Object.entries(own).sort(([a], [b]) => (a < b ? -1 : 1)), materials.body, materials.trim, materials.glass, materials.glow]);
}
export const recipeOf = (key: string): CreatureRecipe => { const [params, body, trim, glass, glow] = JSON.parse(key); return { params: Object.fromEntries(params), materials: { body, trim, glass, glow } }; };

/** Models it, which takes a while. */
export const sculpt = (key: string): Sculpted => { const { body, coat, paint } = planned(recipeOf(key)); return sculpted(body, coat, paint); };
