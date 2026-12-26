import type { Preview, SceneObject } from "../types";
import type { GameState } from "../engine/gameWorld";
import { gapTo, validPlaySave, type PlayPosition } from "../viewport/playSession";
import { QUALITY_KEY, type QualityLevel } from "../viewport/quality";

export interface GameSave {
  version: 1;
  seed: number;
  position: PlayPosition;
  /** Seconds played. */
  seconds: number;
  /** The game is won. */
  found: boolean;
  /** What was picked up, opened and so on. */
  world?: GameState | null;
}

export interface GameSettings {
  quality: QualityLevel | "auto";
  look: number;
  inverted: boolean;
  /** How loud, from 0 to 1. */
  sound: number;
  music: number;
}

export const DEFAULTS: GameSettings = { quality: "auto", look: 1, inverted: false, sound: 0.7, music: 0.7 };

type Shelf = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const read = (shelf: Shelf, key: string): unknown => {
  try { return JSON.parse(shelf.getItem(key) ?? "null"); } catch { return null; }
};
const write = (shelf: Shelf, key: string, value: unknown) => {
  // A browser that keeps nothing still plays; the game only starts from the beginning.
  try { shelf.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};

/** The place a player left, unless the game changed so much that it no longer fits. */
export function readSave(shelf: Shelf, id: string, preview: Preview): GameSave | null {
  const save = read(shelf, `${id}-save`) as Partial<GameSave> | null;
  if (!save || !validPlaySave({ version: 1, seed: save.seed, position: save.position, quest: null }, preview)) return null;
  return { version: 1, seed: save.seed!, position: save.position!, seconds: Number(save.seconds) || 0, found: save.found === true,
    ...(save.world && typeof save.world === "object" ? { world: save.world } : {}) };
}

export const writeSave = (shelf: Shelf, id: string, save: GameSave) => write(shelf, `${id}-save`, save);

export function readSettings(shelf: Shelf): GameSettings {
  const saved = read(shelf, "all-floors-settings") as Partial<GameSettings> | null;
  const loud = (name: "sound" | "music") => { const value = saved?.[name]; return typeof value === "number" && value >= 0 && value <= 1 ? value : DEFAULTS[name]; };
  const levels = ["auto", "low", "medium", "high", "ultra"];
  return {
    quality: levels.includes(saved?.quality as string) ? saved!.quality! : DEFAULTS.quality,
    look: typeof saved?.look === "number" && saved.look >= 0.2 && saved.look <= 3 ? saved.look : DEFAULTS.look,
    inverted: saved?.inverted === true,
    sound: loud("sound"), music: loud("music"),
  };
}

/** Keeps the settings, with the picture quality where the viewport looks for it. */
export function writeSettings(shelf: Shelf, settings: GameSettings) {
  write(shelf, "all-floors-settings", settings);
  try {
    if (settings.quality === "auto") shelf.removeItem(QUALITY_KEY);
    else shelf.setItem(QUALITY_KEY, settings.quality);
  } catch {
    // The same: it plays with the quality that suits the graphics card.
  }
}

export interface Bearing {
  /** Metres left to walk. */
  metres: number;
  /** Which way it lies from where the player looks, clockwise in radians. 0 is straight ahead. */
  turn: number;
}

export function bearing(goal: SceneObject, { x, z, yaw }: Pick<PlayPosition, "x" | "z" | "yaw">): Bearing {
  const angle = yaw - Math.atan2(-(goal.position[0] - x), -(goal.position[2] - z));
  return { metres: gapTo(goal, x, z), turn: Math.atan2(Math.sin(angle), Math.cos(angle)) };
}

/** An object's name inside a sentence: "the great oak", but "Cottage 3". */
export const named = (label: string) => (/^[A-Z][a-z]+( [a-z]+)*$/.test(label) ? `the ${label[0].toLowerCase()}${label.slice(1)}` : label);

/** 75 as "1 min 15 s". */
export function duration(seconds: number): string {
  const whole = Math.round(seconds), minutes = Math.floor(whole / 60);
  return minutes ? `${minutes} min ${whole % 60} s` : `${whole} s`;
}
