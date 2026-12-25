import type { GameState } from "../engine/gameWorld";
import type { Preview, SceneObject } from "../types";
import { OPENING_HOUR } from "./atmosphere";

export interface PlayPosition {
  x: number;
  z: number;
  /** The height of what the player stands on, when that isn't the ground. */
  y?: number;
  yaw: number;
  pitch: number;
  time: number;
  firstPerson: boolean;
  cycle: boolean;
}

export interface PlayQuest {
  title: string;
  description: string;
  targetId: string;
  completed: boolean;
  source: "local AI" | "fallback";
}

export interface PlaySave {
  version: 1;
  seed: number;
  position: PlayPosition;
  quest: PlayQuest | null;
  /** What was picked up, opened and so on. */
  world?: GameState | null;
}

/** How close a player has to come to have found something, in metres from its walls. */
export const FOUND_AT = 3;

export function initialTime(timeOfDay: string): number {
  return (OPENING_HOUR[timeOfDay] ?? OPENING_HOUR.day) / 24;
}

/** Metres over the ground between a point and the walls of an object. 0 is inside it. */
export function gapTo(object: SceneObject, x: number, z: number): number {
  const dx = x - object.position[0], dz = z - object.position[2];
  const c = Math.cos(object.rotation_y), s = Math.sin(object.rotation_y);
  return Math.hypot(Math.max(0, Math.abs(c * dx - s * dz) - object.size[0] / 2), Math.max(0, Math.abs(s * dx + c * dz) - object.size[2] / 2));
}

/** The nearest thing to look at. `under` is what the player stands on, which they don't look at. */
export function nearbyObject(objects: SceneObject[], x: number, z: number, under?: string | null): SceneObject | null {
  let nearest: SceneObject | null = null;
  let distance = 5;
  for (const object of objects) {
    if (object.kind === "tree" || object.kind === "streetlight" || object.id === under) continue;
    const gap = gapTo(object, x, z);
    if (gap < distance) { distance = gap; nearest = object; }
  }
  return nearest;
}

export function validPlaySave(value: unknown, preview: Preview): value is PlaySave {
  if (!value || typeof value !== "object") return false;
  const save = value as Partial<PlaySave>;
  const p = save.position;
  if (save.version !== 1 || save.seed !== preview.terrain.seed || !p) return false;
  if (![p.x, p.z, p.yaw, p.pitch, p.time, p.y ?? 0].every(Number.isFinite)) return false;
  if (Math.abs(p.x) > preview.terrain.size_m / 2 || Math.abs(p.z) > preview.terrain.size_m / 2 ||
      p.time < 0 || p.time >= 1 || p.pitch < -1.2 || p.pitch > 1.3 ||
      typeof p.firstPerson !== "boolean" || typeof p.cycle !== "boolean") return false;
  const q = save.quest;
  return q === null || Boolean(q && typeof q.title === "string" && typeof q.description === "string" &&
    typeof q.completed === "boolean" && ["local AI", "fallback"].includes(q.source) &&
    preview.objects.some((object) => object.id === q.targetId));
}
