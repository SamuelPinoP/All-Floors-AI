import type { Preview, SceneObject } from "../types";

export interface PlayPosition {
  x: number;
  z: number;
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
}

export function initialTime(timeOfDay: string): number {
  return timeOfDay === "night" ? 0 : timeOfDay === "dusk" ? 0.75 : 0.5;
}

export function daylight(time: number): number {
  const sun = Math.sin((time - 0.25) * Math.PI * 2);
  const t = Math.max(0, Math.min(1, (sun + 0.18) / 0.6));
  return t * t * (3 - 2 * t);
}

export function nearbyObject(objects: SceneObject[], x: number, z: number): SceneObject | null {
  let nearest: SceneObject | null = null;
  let distance = 5;
  for (const object of objects) {
    if (object.kind === "tree" || object.kind === "streetlight") continue;
    const dx = x - object.position[0], dz = z - object.position[2];
    const c = Math.cos(object.rotation_y), s = Math.sin(object.rotation_y);
    const localX = c * dx - s * dz, localZ = s * dx + c * dz;
    const gapX = Math.max(0, Math.abs(localX) - object.size[0] / 2);
    const gapZ = Math.max(0, Math.abs(localZ) - object.size[2] / 2);
    const gap = Math.hypot(gapX, gapZ);
    if (gap < distance) { distance = gap; nearest = object; }
  }
  return nearest;
}

export function validPlaySave(value: unknown, preview: Preview): value is PlaySave {
  if (!value || typeof value !== "object") return false;
  const save = value as Partial<PlaySave>;
  const p = save.position;
  if (save.version !== 1 || save.seed !== preview.terrain.seed || !p) return false;
  if (![p.x, p.z, p.yaw, p.pitch, p.time].every(Number.isFinite)) return false;
  if (Math.abs(p.x) > preview.terrain.size_m / 2 || Math.abs(p.z) > preview.terrain.size_m / 2 ||
      p.time < 0 || p.time >= 1 || p.pitch < -0.18 || p.pitch > 0.9 ||
      typeof p.firstPerson !== "boolean" || typeof p.cycle !== "boolean") return false;
  const q = save.quest;
  return q === null || Boolean(q && typeof q.title === "string" && typeof q.description === "string" &&
    typeof q.completed === "boolean" && ["local AI", "fallback"].includes(q.source) &&
    preview.objects.some((object) => object.id === q.targetId));
}
