import type { AssetRecipe, SceneObject } from "../types";
import type { EditCommand } from "./edits";
import { planOf, type Look, type Roof } from "../viewport/buildings/plan";
import { insideOf } from "../viewport/buildings/rooms";
import { SURPRISES, type Surprise } from "../viewport/buildings/surprises";

export type BuildingStyle = "classic" | "modern" | "futuristic" | "stepped" | "industrial";
export type Mood = "plain" | "spooky";
export type WallKind = "concrete" | "brick" | "timber" | "metal" | "glass";

/** What someone can choose about a building. The studio builds everything else from it. */
export interface BuildingShape {
  style: BuildingStyle;
  floors: number;
  roof: Roof;
  walls: WallKind;
  color: string;
  /** Windows side by side on the front. */
  columns: number;
  door: boolean;
  /** Which of its many versions. */
  seed: number;
  height: number;
  mood: Mood;
  /** What waits in the front room. */
  surprise: Surprise | "none";
}

export const STYLES: ReadonlyArray<{ value: BuildingStyle; label: string }> = [
  { value: "classic", label: "Classic" }, { value: "modern", label: "Modern" },
  { value: "futuristic", label: "Futuristic" }, { value: "stepped", label: "Stepped tower" }, { value: "industrial", label: "Industrial" },
];
export const WALL_KINDS: ReadonlyArray<{ value: WallKind; label: string }> = [
  { value: "concrete", label: "Plaster" }, { value: "brick", label: "Brick" }, { value: "timber", label: "Wood" }, { value: "metal", label: "Metal" },
];
export const MOODS: ReadonlyArray<{ value: Mood; label: string }> = [{ value: "plain", label: "Friendly" }, { value: "spooky", label: "Scary" }];
export const INSIDE: ReadonlyArray<{ value: BuildingShape["surprise"]; label: string }> = [
  { value: "none", label: "Only furniture" }, ...(Object.keys(SURPRISES) as Surprise[]).map((value) => ({ value, label: SURPRISES[value].label })),
];
const FLAT = { value: "flat", label: "Flat" } as const, POINTED = { value: "gable", label: "Pointed" } as const;
/** The roofs each style is built with, its own first. A futuristic building or a stepped tower always has a flat one. */
export const ROOFS: Record<BuildingStyle, ReadonlyArray<{ value: Roof; label: string }>> = {
  classic: [POINTED, { value: "hip", label: "Sloped on all sides" }, FLAT],
  modern: [FLAT, POINTED, { value: "hip", label: "Sloped on all sides" }],
  futuristic: [FLAT],
  stepped: [FLAT],
  industrial: [{ value: "shed", label: "Pitched" }, FLAT],
};

/** How far the floors go: enough for this building, and still easy to pick one floor. */
export const mostFloors = (floors: number) => Math.min(80, Math.max(10, floors * 2));
const OWN_COLOR: Partial<Record<WallKind, string>> = { concrete: "#e9e5dc", brick: "#a65b42", timber: "#b98f63", metal: "#8d979d" };
const STOREY = 3.1, VERSIONS = 100_000;
const LOOKS_LIKE: Record<Look, BuildingStyle> = {
  house: "classic", villa: "modern", apartments: "modern", office: "futuristic", tower: "stepped", hall: "industrial",
};

/** The choices behind a building, also for one that was generated without them. */
export function shapeOf(object: SceneObject): BuildingShape {
  const plan = planOf(object), params = object.asset?.params ?? {};
  const style = STYLES.find(({ value }) => value === params.style)?.value ?? (plan.look === "apartments" && plan.roof !== "flat" ? "classic" : LOOKS_LIKE[plan.look]);
  return {
    style, floors: plan.floors, columns: plan.columns, color: object.color, door: plan.door, seed: plan.seed - 1, height: object.size[1],
    mood: plan.spooky ? "spooky" : "plain", surprise: plan.surprise ?? "none",
    roof: ROOFS[style].some(({ value }) => value === plan.roof) ? plan.roof : ROOFS[style][0].value,
    walls: ([...WALL_KINDS.map(({ value }) => value), "glass"] as WallKind[]).find((value) => value === params.wall_material) ?? "concrete",
  };
}

/** Old wood, boarded windows and webs are for houses alone. */
export const canBeScary = (object: SceneObject, shape: BuildingShape) => planOf(built(object, shape)).look === "house";
/** Only a building that can be walked into has room for something to find. */
export const hasRooms = (object: SceneObject, shape: BuildingShape) => insideOf(built(object, shape)) !== null;

/** With another number of floors. Each one is a storey more or less in height. */
export const withFloors = (shape: BuildingShape, floors: number): BuildingShape =>
  ({ ...shape, floors, height: Number(Math.max(floors * 2.4, shape.height + (floors - shape.floors) * STOREY).toFixed(2)) });

/** With other walls, in the color that material has by itself. The color can be changed after. */
export const withWalls = (shape: BuildingShape, walls: WallKind): BuildingShape => ({ ...shape, walls, color: OWN_COLOR[walls] ?? shape.color });

/** In another style, with the roof that goes with it. */
export const withStyle = (shape: BuildingShape, style: BuildingStyle): BuildingShape =>
  ({ ...shape, style, roof: ROOFS[style][0].value, mood: style === "classic" ? shape.mood : "plain" });

export const nextVersion = (shape: BuildingShape): BuildingShape => ({ ...shape, seed: (shape.seed * 7919 + 13) % VERSIONS });

/** The building as it will be, to show it before it is saved. */
export function built(object: SceneObject, shape: BuildingShape): SceneObject {
  const { style, floors, roof, walls, color, columns, door, seed, height, mood, surprise } = shape, asset = object.asset;
  const materials = asset?.materials ?? { body: color, trim: object.accent, glass: object.accent, glow: object.accent };
  return {
    ...object, color, size: [object.size[0], height, object.size[2]],
    asset: {
      ...asset, archetype: "parametric_building", materials: { ...materials, body: color },
      params: { style, floors, roof, wall_material: walls, window_columns: columns, window_rows: Math.min(floors, 16), door, seed, ...(mood === "spooky" ? { mood } : {}), ...(surprise === "none" ? {} : { surprise }) },
    } as AssetRecipe,
  };
}

/** Saves all of it, so a generated building keeps what nobody changed. */
export const shapeEdit = (object: SceneObject, { style, floors, roof, walls, color, columns, door, seed, height, mood, surprise }: BuildingShape): EditCommand => ({
  type: "update_object", object_id: object.id, style, floors, roof, wall_material: walls, window_grid: [columns, Math.min(floors, 16)], door, seed, height, color, mood, surprise,
});
