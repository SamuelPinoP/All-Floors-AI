import * as THREE from "three";
import type { SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import { surpriseOf, type Surprise } from "./surprises";
import type { Wall } from "./wallSurfaces";

export type Look = "house" | "villa" | "apartments" | "office" | "tower" | "hall";
export type Roof = "flat" | "gable" | "hip" | "shed";

/** What to build: read from the recipe the backend sends, in metres. */
export interface Plan {
  look: Look;
  width: number;
  depth: number;
  height: number;
  floors: number;
  /** Windows side by side on the front, and rows of them. */
  columns: number;
  rows: number;
  door: boolean;
  roof: Roof;
  /** A wall material someone asked for, or null to let the look decide. */
  wall: Wall | null;
  body: THREE.Color;
  trim: THREE.Color;
  glow: THREE.Color;
  neon: boolean;
  /** Somebody chose how it looks, so an office or a tower wears its color as it is. */
  chosen: boolean;
  seed: number;
  /** An old house that nobody has cared for: dark walls, boarded windows, cobwebs. */
  spooky: boolean;
  /** What waits in the front room (surprises.ts), or null. */
  surprise: Surprise | null;
}

/** The colour the backend gives walls nobody chose a colour for. */
const UNPAINTED = "#d8d6d1";
const NATURAL: Partial<Record<Wall, string>> = { brick: "#a65b42", planks: "#a87b50", siding: "#b98f63", concrete: "#b4b3ae", stone: "#a89f90", seam: "#8d979d" };

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function planOf(object: SceneObject): Plan {
  const { archetype, params, materials } = resolveAsset(object), [width, height, depth] = object.size;
  const number = (key: string, fallback: number) => typeof params[key] === "number" ? params[key] as number : fallback;
  const word = (key: string) => typeof params[key] === "string" ? params[key] as string : "";
  const floors = between(Math.round(number("floors", Math.max(1, height / 3.2))), 1, 80);
  const roof = (["flat", "gable", "hip", "shed"].includes(word("roof")) ? word("roof") : archetype === "hall_industrial" || archetype === "pavilion" ? "gable" : "flat") as Roof;
  const style = word("style"), homely = style === "classic" || roof === "gable" || roof === "hip";
  // A mansion with a high roof is taller than its floors say, and still a house.
  const low = floors <= 4 && (height <= 12.6 || (roof === "gable" || roof === "hip") && height / floors > 3.7);
  const look: Look = archetype === "hall_industrial" || style === "industrial" ? "hall"
    : archetype === "tower_glass" || style === "futuristic" ? "office"
      : archetype === "tower_setback" || style === "stepped" ? "tower"
        : low ? (homely || archetype === "pavilion" ? "house" : "villa") : "apartments";
  const asked = word("wall_material"), body = (materials.body || object.color).toLowerCase();
  let wall: Wall | null = asked === "brick" ? "brick" : asked === "timber" ? "siding" : asked === "metal" ? "seam" : null;
  if (asked === "concrete" && body === UNPAINTED && look !== "house") wall = "concrete";
  return {
    look, width, depth, height, floors, roof, wall,
    columns: between(Math.round(number("window_columns", width / 3.6)), 1, 16),
    rows: between(Math.round(number("window_rows", look === "hall" ? 1 : floors)), 1, 80),
    door: params.door !== false,
    body: new THREE.Color(body === UNPAINTED ? NATURAL[wall ?? "plain"] ?? "#e9e5dc" : body),
    trim: new THREE.Color(materials.trim || object.accent),
    glow: new THREE.Color(materials.glow || object.accent),
    neon: object.emissive > 0.6, chosen: archetype === "parametric_building",
    seed: Math.trunc(number("seed", 1)) + 1,
    spooky: word("mood") === "spooky", surprise: surpriseOf(word("surprise")),
  };
}

/** Repeatable random numbers. */
export function dice(seed: number) {
  let state = Math.imul(seed, 2654435761) >>> 0;
  const roll = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  roll();
  return { roll, chance: (share: number) => roll() < share, pick: <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)], range: (low: number, high: number) => low + (high - low) * roll() };
}
export type Dice = ReturnType<typeof dice>;
