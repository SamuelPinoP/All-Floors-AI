import type { Preview, SceneObject } from "../../types";
import { resolveAsset } from "../assets";
import type { PropModel } from "./props";

/** A small thing that streets and yards collect: nobody asked for it by name, and it goes when what it belongs to goes. */
export interface Clutter {
  model: PropModel;
  x: number;
  z: number;
  /** Metres above the ground, for things that lie on others. */
  up: number;
  turn: number;
  /** How far its middle is from its edge. */
  radius: number;
  tint?: string;
}

const HYDRANTS = ["#b0281f", "#c79a1c", "#b0281f"], BARRELS = ["#2b5c88", "#8c2f24", "#3d6638", "#c08a22", "#4a5057"];

/** The same number from 0 to 1 every time for one object and one question. */
function chance(id: string, question: number): number {
  let h = Math.imul(question + 1, 0x9e3779b1);
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

function find(preview: Pick<Preview, "objects" | "roads" | "terrain">): Clutter[] {
  const { objects, roads } = preview, half = preview.terrain.size_m / 2 - 2, out: Clutter[] = [];
  const small = (object: SceneObject) => object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species);
  const solid = objects.filter((object) => !small(object));
  const free = (x: number, z: number, radius: number) => Math.abs(x) < half && Math.abs(z) < half
    && !out.some((other) => Math.hypot(other.x - x, other.z - z) < other.radius + radius)
    && !solid.some(({ kind, position: [ox, , oz], size: [w, , d], rotation_y }) => {
      const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), dx = x - ox, dz = z - oz, wide = kind === "tree" ? 0.35 : w / 2, deep = kind === "tree" ? 0.35 : d / 2;
      return Math.hypot(Math.max(0, Math.abs(cos * dx - sin * dz) - wide), Math.max(0, Math.abs(sin * dx + cos * dz) - deep)) < radius;
    });
  /** `right` and `ahead` are metres from the middle of an object, as it looks. */
  const put = (by: SceneObject, right: number, ahead: number, thing: Omit<Clutter, "x" | "z" | "up"> & { up?: number }): boolean => {
    const cos = Math.cos(by.rotation_y), sin = Math.sin(by.rotation_y), x = by.position[0] + cos * right + sin * ahead, z = by.position[2] - sin * right + cos * ahead;
    if (!free(x, z, thing.radius)) return false;
    out.push({ up: 0, ...thing, x, z, turn: by.rotation_y + thing.turn });
    return true;
  };
  let lamps = 0;
  for (const object of solid) {
    const roll = (question: number) => chance(object.id, question), [w, , d] = object.size, { archetype } = object.kind === "building" || object.kind === "tree" || object.kind === "person" ? { archetype: "" } : resolveAsset(object);
    if (archetype === "streetlight") {
      lamps += 1;
      if (lamps % 5 === 2) put(object, 2.4, 0.05, { model: "hydrant", turn: 0, radius: 0.35, tint: HYDRANTS[preview.terrain.seed % HYDRANTS.length] });
      if (lamps % 4 === 0) put(object, -1.1, -0.1, { model: "litter_bin", turn: roll(1), radius: 0.4 });
    } else if (object.parts) {
      // Something that moves, opens or can be picked up in Play needs room.
      continue;
    } else if (archetype === "bench") {
      if (roll(1) < 0.55) put(object, (roll(2) < 0.5 ? -1 : 1) * (w / 2 + 0.55), 0, { model: "litter_bin", turn: roll(3) * 6, radius: 0.35 });
    } else if (archetype === "dumpster" || archetype === "crate") {
      const side = roll(1) < 0.5 ? -1 : 1, lean = (roll(3) - 0.5) * 0.3;
      if (roll(2) < (archetype === "dumpster" ? 0.8 : 0.3) && put(object, side * (w / 2 + 0.95), 0, { model: "pallet", turn: lean, radius: 0.75 })) {
        const pile = out[out.length - 1];
        for (let i = 1; i < 1 + Math.floor(roll(4) * 5); i++) out.push({ ...pile, up: i * 0.142, turn: pile.turn + (roll(5 + i) - 0.5) * 0.16 });
      }
      for (let i = 0; i < Math.floor(roll(20) * 3.2); i++) {
        put(object, -side * (w / 2 + 0.45 + i * 0.66), (roll(21 + i) - 0.5) * d * 0.5, { model: "barrel", turn: roll(24 + i) * 6, radius: 0.32, tint: BARRELS[Math.floor(roll(27 + i) * BARRELS.length)] });
      }
    }
  }
  // Roads that stop in the open are closed off.
  for (const road of roads ?? []) for (const [end, before] of [[0, 1], [road.points.length - 1, road.points.length - 2]]) {
    if (road.points.length < 2 || /trail|track|lane|path/i.test(road.label)) continue;
    const [x, , z] = road.points[end], [bx, , bz] = road.points[before], long = Math.hypot(x - bx, z - bz) || 1, way = [(x - bx) / long, (z - bz) / long];
    if (Math.max(Math.abs(x), Math.abs(z)) > half - 6) continue;
    if (roads.some((other) => other !== road && other.points.some(([ox, , oz], i) => {
      const [nx, , nz] = other.points[Math.min(i + 1, other.points.length - 1)], ex = nx - ox, ez = nz - oz, t = Math.min(1, Math.max(0, ((x - ox) * ex + (z - oz) * ez) / (ex * ex + ez * ez || 1)));
      return Math.hypot(ox + ex * t - x, oz + ez * t - z) < other.width_m / 2 + road.width_m;
    }))) continue;
    const turn = Math.atan2(way[0], way[1]) + Math.PI, count = Math.max(1, Math.floor(road.width_m / 3.4));
    for (let i = 0; i < count; i++) {
      const across = (i - (count - 1) / 2) * 3.4;
      out.push({ model: "road_barrier", x: x - way[0] * 1.2 - way[1] * across, z: z - way[1] * 1.2 + way[0] * across, up: 0, turn, radius: 1.5 });
    }
    for (const across of [-0.42, 0, 0.42]) out.push({ model: "traffic_cone", x: x - way[0] * 3.4 - way[1] * across * road.width_m, z: z - way[1] * 3.4 + way[0] * across * road.width_m, up: 0, turn: across * 5, radius: 0.22 });
  }
  return out;
}

const kept = new WeakMap<Preview["objects"], { roads: unknown; found: Clutter[] }>();

/** Bins, hydrants, pallets, barrels and barriers around what stands in a world. The same world always has the same ones. */
export function clutterOf(preview: Pick<Preview, "objects" | "roads" | "terrain" | "drawn">): Clutter[] {
  if (preview.drawn) return clutterOf(preview.drawn);
  const old = kept.get(preview.objects);
  if (old && old.roads === preview.roads) return old.found;
  const found = find(preview);
  kept.set(preview.objects, { roads: preview.roads, found });
  return found;
}

/** Whether a body of this radius would be inside one of those things. */
export const hitsClutter = ({ x, z }: { x: number; z: number }, preview: Pick<Preview, "objects" | "roads" | "terrain" | "drawn">, radius = 0.3) =>
  clutterOf(preview).some((thing) => Math.abs(thing.x - x) < 2 && Math.hypot(thing.x - x, thing.z - z) < Math.min(thing.radius, 0.8) + radius);
