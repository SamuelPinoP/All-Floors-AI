import type { Preview, SceneObject } from "../types";
import { planOf } from "../viewport/buildings/plan";
import { insideOf } from "../viewport/buildings/rooms";
import { groundHeight } from "../viewport/playWorld";
import { inRiver, waterLevelAt } from "../viewport/water";
import { standingAt } from "../viewport/waters/standing";
import type { Ambient, Ground, Stuff } from "./recordings";

/** Where the player hears from, and what the weather is like there. */
export interface Ear {
  x: number;
  z: number;
  /** The way they look, in radians, as in Play. */
  yaw: number;
  /** 0 to 24. */
  hour: number;
  /** 0 is calm, 1 is a storm. */
  wind: number;
  /** 0 to 1. */
  rain: number;
  /** In a room, where little of the weather is heard. */
  indoors?: boolean;
}

/** How loud something is, from 0 to 1, and from which side: -1 is left, 1 is right. */
export interface Heard { volume: number; side: number }
export type Ambience = Record<Ambient, Heard> & { /** Birds that sing in a minute. */ birds: number };

type Water = { x: number; z: number; loop: "stream" | "shore"; reach: number };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (from: number, to: number, value: number) => { const t = clamp((value - from) / (to - from)); return t * t * (3 - 2 * t); };
/** How much of the day's light there is at an hour. */
const daylight = (hour: number) => ease(5, 7, hour) * (1 - ease(18.5, 20.5, hour));
/** Metres around the player where plants count. */
const NEAR = 60;

/** From which side something is heard: -1 is left, 1 is right, and what is at one's feet is on no side. */
export function sideOf(atX: number, atZ: number, { x, z, yaw }: Pick<Ear, "x" | "z" | "yaw">): number {
  const dx = atX - x, dz = atZ - z, away = Math.hypot(dx, dz);
  // Right of the view is (cos, -sin).
  return away ? (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / away * clamp(away / 8) * 0.8 : 0;
}

/** Where everything that can be heard in a world is. Made once when Play starts. */
export class Hearing {
  private readonly waters: Water[] = [];
  private readonly plants: { x: number; z: number }[];
  private readonly low: number;
  private readonly relief: number;

  constructor(private readonly preview: Preview) {
    const { terrain } = preview, half = terrain.size_m / 2, step = Math.max(3, terrain.size_m / 90);
    let low = Infinity, high = -Infinity;
    for (const height of terrain.heights) { low = Math.min(low, height); high = Math.max(high, height); }
    this.low = low;
    this.relief = Math.max(8, high - low);
    this.plants = preview.objects.filter(({ kind }) => kind === "tree").map(({ position }) => ({ x: position[0], z: position[2] }));
    if (preview.water.visible) {
      for (let x = -half; x <= half; x += step) for (let z = -half; z <= half; z += step) {
        const level = standingAt(preview, x, z);
        if (level !== null && groundHeight(terrain, x, z) < level) this.waters.push({ x, z, loop: "shore", reach: 14 });
      }
    }
    const hidden = new Set(preview.hidden_water_ids ?? []);
    for (const river of preview.rivers ?? []) if (!hidden.has(river.id)) this.along(river.points, "stream", 7 + river.width_m * 0.6);
    for (const feature of preview.water_features ?? []) {
      if (feature.id && hidden.has(feature.id)) continue;
      if (feature.kind === "surface") this.along(feature.points, "shore", 9);
      else this.along(feature.points, "stream", feature.kind === "waterfall" ? 26 : 7 + feature.width * 0.6);
    }
  }

  private along(points: [number, number, number][], loop: Water["loop"], reach: number) {
    points.forEach(([x, , z], i) => {
      const [fromX, , fromZ] = points[Math.max(0, i - 1)], parts = Math.max(1, Math.ceil(Math.hypot(x - fromX, z - fromZ) / 4));
      for (let n = 1; n <= parts; n++) this.waters.push({ x: fromX + (x - fromX) * n / parts, z: fromZ + (z - fromZ) * n / parts, loop, reach });
    });
  }

  /** The loudest water of a kind, and where it lies from the player. */
  private water(loop: Water["loop"], ear: Ear): Heard {
    let volume = 0, side = 0;
    for (const water of this.waters) {
      if (water.loop !== loop) continue;
      const away = Math.hypot(water.x - ear.x, water.z - ear.z);
      if (away > water.reach * 6) continue;
      const loud = 1 / (1 + (away / water.reach) ** 2) * (1 - away / (water.reach * 6));
      if (loud <= volume) continue;
      volume = loud;
      side = sideOf(water.x, water.z, ear);
    }
    return { volume, side };
  }

  /** What is heard at a place at a time. */
  at(ear: Ear): Ambience {
    const { x, z, hour, wind, rain } = ear, day = daylight(hour), dry = 1 - clamp(rain * 1.4);
    const plants = this.plants.reduce((sum, plant) => sum + (Math.hypot(plant.x - x, plant.z - z) < NEAR ? 1 : 0), 0), green = clamp(plants / 12);
    const height = clamp((groundHeight(this.preview.terrain, x, z) - this.low) / this.relief), open = 1 - green * 0.4;
    return {
      // In calm weather there is next to none of it.
      wind: { volume: clamp((0.03 + 0.75 * wind) * (0.55 + 0.45 * height) * open + height * (0.02 + 0.2 * wind)), side: 0 },
      // Leaves move in the lightest wind, long before the wind itself is heard.
      leaves: { volume: green * clamp(0.12 + 0.95 * wind) * (0.6 + 0.4 * dry), side: 0 },
      stream: this.water("stream", ear),
      shore: this.water("shore", ear),
      rain: { volume: clamp(rain), side: 0 },
      crickets: { volume: (1 - day) * green * dry * 0.6, side: 0.25 },
      birds: day * green * dry * 14,
    };
  }
}

/** What the ground is covered with, by share from 0 to 255 for each point of the terrain. */
export type Cover = Partial<Record<"grass" | "sand" | "rock" | "snow", Uint8Array | null>>;

/** What an object sounds like when it falls. */
export function stuffOf({ kind, label, prop_kind }: SceneObject): Stuff {
  const words = `${label} ${prop_kind ?? ""}`;
  if (kind === "vehicle" || /metal|steel|iron|vehicle|\bcar\b|dumpster|bin\b|hydrant|vending|lamp|coin|flag|anvil|hammer|\baxe\b|sword|spear|anchor|\bbell\b|cannonball/i.test(words)) return "metal";
  if (kind === "building" || /stone|rock|boulder|concrete|brick|block|statue/i.test(words)) return "stone";
  return kind === "tree" || /ball|hay|bush|sack|cushion|cone|plant/i.test(words) ? "soft" : "wood";
}

/** What an object sounds like under one's feet. */
export const madeOf = ({ kind, label, prop_kind }: SceneObject): Ground =>
  (kind === "building" || kind === "vehicle" || /stone|rock|metal|concrete|steel/i.test(`${label} ${prop_kind ?? ""}`) ? "stone" : "wood");

/** What a foot comes down on. */
export function underfoot(preview: Preview, cover: Cover, { x, z }: { x: number; z: number }, on: SceneObject | null, street: boolean, snowed = false): Ground {
  // Homes have floors of wood.
  if (on) return insideOf(on) && ["house", "villa"].includes(planOf(on).look) ? "wood" : madeOf(on);
  if (street) return snowed ? "snow" : "stone";
  const { resolution: n, size_m: size } = preview.terrain, level = waterLevelAt(preview, x, z);
  if (inRiver(preview, x, z) || (level !== null && groundHeight(preview.terrain, x, z) < level + 0.05)) return "water";
  if (snowed) return "snow";
  const grid = (value: number) => Math.min(n - 1, Math.max(0, Math.round((value / size + 0.5) * (n - 1)))), at = grid(z) * n + grid(x);
  const most = (["grass", "sand", "rock", "snow"] as const).reduce((best, name) => ((cover[name]?.[at] ?? 0) > (cover[best]?.[at] ?? 0) ? name : best), "grass");
  return most === "rock" ? "stone" : most;
}
