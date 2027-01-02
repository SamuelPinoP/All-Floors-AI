import type { Preview } from "../../types";
import catalog from "../models/catalog.json";
import { shapeOf } from "../ground/shape";
import { flowing } from "../ground/waterbeds";
import { landsOf, type Land } from "../lands";
import { groundHeight } from "../playWorld";
import { hasSeaSurface, inBody } from "../water";

export type RockModel = keyof typeof catalog.rocks;

/** One rock in the world. */
export interface Rock {
  model: RockModel;
  x: number;
  y: number;
  z: number;
  turn: number;
  /** Which way its top leans, along x and z. */
  lean: [number, number];
  /** How many times larger than its model. */
  size: number;
}

const GRANITE: RockModel[] = ["granite_boulder_a", "granite_boulder_b", "granite_boulder_c", "granite_slab_a"];
const SANDSTONE: RockModel[] = ["sandstone_block_a", "sandstone_block_b"];
const STONES: RockModel[] = ["river_stone_a", "river_stone_b"];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The same number from 0 to 1 every time for the same place in a list. */
function chance(seed: number, index: number, salt: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35) ^ Math.imul(salt + 1, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

function patches(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const at = (dx: number, dz: number) => chance(ix + dx, iz + dz, 5);
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}

/** Things that rocks must keep clear of, found by place. */
class Taken {
  private cells = new Map<string, [number, number, number][]>();
  private static size = 24;

  add(x: number, z: number, radius: number) {
    const reach = Math.ceil(radius / Taken.size);
    for (let i = -reach; i <= reach; i++) for (let k = -reach; k <= reach; k++) {
      const key = `${Math.floor(x / Taken.size) + i},${Math.floor(z / Taken.size) + k}`, list = this.cells.get(key);
      if (list) list.push([x, z, radius]); else this.cells.set(key, [[x, z, radius]]);
    }
  }

  at(x: number, z: number, radius: number): boolean {
    const reach = Math.ceil(radius / Taken.size);
    for (let i = -reach; i <= reach; i++) for (let k = -reach; k <= reach; k++) {
      for (const [ox, oz, wide] of this.cells.get(`${Math.floor(x / Taken.size) + i},${Math.floor(z / Taken.size) + k}`) ?? []) {
        if (Math.hypot(ox - x, oz - z) < wide + radius) return true;
      }
    }
    return false;
  }
}

function takenBy(preview: Preview): Taken {
  const taken = new Taken();
  const line = (points: [number, number, number][], half: number) => {
    for (let i = 1; i < points.length; i++) {
      const [ax, , az] = points[i - 1], [bx, , bz] = points[i], steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / Math.max(2, half)));
      for (let step = 0; step <= steps; step++) taken.add(ax + (bx - ax) * step / steps, az + (bz - az) * step / steps, half * 1.15);
    }
  };
  for (const { kind, position: [x, , z], size, foliage } of preview.objects) {
    if (kind === "tree") { if (!foliage || !["grass", "moss", "shrub"].includes(foliage.species)) taken.add(x, z, Math.max(0.5, size[0] * 0.09)); }
    else taken.add(x, z, Math.hypot(size[0], size[2]) / 2 + (kind === "building" ? 3 : 0.8));
  }
  for (const road of preview.roads ?? []) line(road.points, road.width_m / 2 + 2.6);
  for (const path of preview.paths ?? []) line(path.points, path.width_m / 2 + 0.5);
  return taken;
}

function scatter(preview: Preview): Rock[] {
  const taken = takenBy(preview);
  // A floor has the rocks it had as a world of its own, at the same places.
  return landsOf(preview).flatMap((land, index) => scatterOn(preview, land, taken, index === 0));
}

/** Rocks on one kind of land. Places are its own until a rock is put down in the world. */
function scatterOn(preview: Preview, land: Land, taken: Taken, own: boolean): Rock[] {
  const { terrain } = preview, { size, seed, preset, theme } = land, cos = Math.cos(land.yaw), sin = Math.sin(land.yaw);
  if (theme === "cyberpunk" || theme === "industrial" || !terrain.heights?.length || terrain.resolution < 9) return [];
  const dry = preset === "canyon" || preset === "plateau", half = size / 2, cell = terrain.size_m / (terrain.resolution - 1);
  const height = (x: number, z: number) => groundHeight(terrain, ...land.out(x, z));
  /** Rise over run, and which way is down. */
  const fall = (x: number, z: number, reach = cell) => {
    const dx = (height(x - reach, z) - height(x + reach, z)) / (2 * reach), dz = (height(x, z - reach) - height(x, z + reach)) / (2 * reach);
    return { steep: Math.hypot(dx, dz), dx, dz };
  };
  const rocks: Rock[] = [], broken = dry ? SANDSTONE : GRANITE;
  const add = (model: RockModel, x: number, z: number, scale: number, turn: number, sunk: number, lean = 0.5): boolean => {
    const [w, h, d] = catalog.rocks[model].size, wide = Math.max(w, d) / 2 * scale, [px, pz] = land.out(x, z);
    if (Math.max(Math.abs(x), Math.abs(z)) > half - wide * 0.5 || !land.holds(px, pz) || taken.at(px, pz, wide * 0.8)) return false;
    const { dx, dz } = fall(x, z, Math.max(cell * 0.5, wide * 0.6)), here = height(x, z), turnX = Math.cos(turn), turnZ = Math.sin(turn);
    // Its lowest edge must reach the ground all round, or a rock on a slope hangs in the air.
    let gap = 0;
    for (let i = 0; i < 8; i++) {
      const u = Math.cos(i * Math.PI / 4) * w * 0.42 * scale, v = Math.sin(i * Math.PI / 4) * d * 0.42 * scale, ex = turnX * u + turnZ * v, ez = turnX * v - turnZ * u;
      gap = Math.max(gap, here - (dx * ex + dz * ez) * lean - height(x + ex, z + ez));
    }
    const deep = Math.min(h * scale * 0.62, Math.max(h * scale * sunk, gap + catalog.rocks[model].low * scale * 0.7));
    rocks.push({ model, x: px, y: here - deep, z: pz, turn: turn + land.yaw, size: scale, lean: [(dx * cos + dz * sin) * lean, (dz * cos - dx * sin) * lean] });
    return true;
  };
  /** Tries spread evenly over the world, one for each square of this many metres a side. */
  const spread = (gap: number, salt: number, each: (x: number, z: number, roll: (k: number) => number) => void) => {
    const tries = Math.min(20000, Math.round((size / gap) ** 2)), shift = [chance(seed, 1, salt), chance(seed, 2, salt)];
    for (let i = 1; i <= tries; i++) {
      each((((i * 0.7548776662 + shift[0]) % 1) - 0.5) * size, (((i * 0.5698402910 + shift[1]) % 1) - 0.5) * size, (k) => chance(seed + salt * 131, i, k));
    }
  };
  const sea = hasSeaSurface(preview.water) ? terrain.water_level_m : null, lakes = preview.water.visible ? preview.water.bodies ?? [] : [];
  const waterAt = (u: number, v: number) => {
    const [x, z] = land.out(u, v);
    let level = sea ?? -Infinity;
    for (const lake of lakes) if (inBody(lake, x, z, 1.25)) level = Math.max(level, lake.level_m);
    return level;
  };

  // Walls of rock where the ground is steepest, with their flat side out.
  spread(dry ? 34 : 27, 11, (x, z, roll) => {
    const { steep, dx, dz } = fall(x, z);
    if (roll(0) > ease(0.5, 0.95, steep) * (1 - ease(1.9, 2.8, steep)) * 0.8 || height(x, z) < waterAt(x, z) - 1) return;
    const model: RockModel = dry ? "sandstone_cliff_a" : roll(1) < 0.7 ? "granite_cliff_a" : "granite_spire_a";
    const main = 1.3 + 2.9 * roll(2) ** 1.7, face = Math.atan2(dx, dz), along = [dz / steep, -dx / steep];
    add(model, x, z, main, face + (roll(3) - 0.5) * 0.7, 0.24, dry ? 0.04 : 0.2);
    // An outcrop runs on along the slope, lower towards its ends.
    let reach = 0;
    for (let k = 0; k < 1 + Math.floor(roll(4) * 3.5); k++) {
      const next = main * (0.35 + 0.5 * roll(10 + k)), way = k % 2 ? -1 : 1;
      if (way > 0) reach += main * 1.9 + next * 1.4;
      const shift = (roll(20 + k) - 0.5) * main * 1.6;
      add(roll(30 + k) < 0.55 ? model : broken[Math.floor(roll(40 + k) * broken.length)], x + along[0] * reach * way * 0.8 + dx * shift, z + along[1] * reach * way * 0.8 + dz * shift,
        next, face + (roll(50 + k) - 0.5) * 1.1, 0.2, 0.15);
    }
  });
  // Boulders on slopes and where they came to rest below them, and a few alone in open ground.
  spread(21, 23, (x, z, roll) => {
    const { steep, dx, dz } = fall(x, z), up = steep > 0.02 ? 1 / steep : 0;
    const above = Math.max(fall(x - dx * up * 14, z - dz * up * 14).steep, fall(x - dx * up * 30, z - dz * up * 30).steep);
    const rest = ease(0.45, 0.8, above) * (1 - ease(0.35, 0.6, steep));
    const share = 0.06 + ease(0.58, 0.78, patches(x * 0.012, z * 0.012)) * 0.20 + rest * 0.5 + ease(0.28, 0.55, steep) * (1 - ease(1.1, 1.6, steep)) * 0.4;
    if (roll(0) > share || height(x, z) < waterAt(x, z) - 0.6) return;
    const main = 0.45 + 2.1 * roll(1) ** 2.6 + rest * 0.5 * roll(2);
    if (!add(broken[Math.floor(roll(3) * broken.length)], x, z, main, roll(4) * 6.283, 0.16 + roll(5) * 0.14)) return;
    const more = Math.floor(roll(6) * 3 + rest * 5);
    for (let k = 0; k < more; k++) {
      const way = roll(20 + k) * 6.283, away = main * (1.1 + 2.6 * roll(30 + k));
      add(broken[Math.floor(roll(40 + k) * broken.length)], x + Math.cos(way) * away + dx * main, z + Math.sin(way) * away + dz * main,
        main * (0.12 + 0.36 * roll(50 + k)), roll(60 + k) * 6.283, 0.15 + roll(70 + k) * 0.2);
    }
  });
  // Boulders that ice carried down into the valleys and left in the meadows, most of them near others.
  const rugged = ease(0.10, 0.22, land.relief / size);
  if (!dry) spread(40, 53, (x, z, roll) => {
    if (roll(0) > rugged * (0.14 + 0.66 * ease(0.42, 0.62, patches(x * 0.008 + 4, z * 0.008))) || fall(x, z, cell * 2).steep > 0.38 || height(x, z) < waterAt(x, z) + 0.2) return;
    const main = 1.0 + 1.7 * roll(1) ** 1.6;
    for (let k = 0; k < 1 + Math.floor(roll(2) * 6.5); k++) {
      const way = roll(10 + k) * 6.283, away = k ? main * (1.5 + 4.5 * roll(20 + k)) : 0;
      add(broken[Math.floor(roll(30 + k) * broken.length)], x + Math.cos(way) * away, z + Math.sin(way) * away, k ? main * (0.14 + 0.62 * roll(40 + k) ** 1.8) : main, roll(50 + k) * 6.283, 0.17 + roll(60 + k) * 0.12);
    }
  });
  // Pillars that the wind left standing.
  if (dry) spread(120, 37, (x, z, roll) => {
    if (roll(0) > 0.45) return;
    const main = 1.4 + 2.4 * roll(1) ** 1.4;
    for (let k = 0; k < 1 + Math.floor(roll(2) * 4.5); k++) {
      const way = roll(10 + k) * 6.283, away = k ? main * (1.8 + 3 * roll(20 + k)) : 0, px = x + Math.cos(way) * away, pz = z + Math.sin(way) * away;
      if (fall(px, pz, cell * 2).steep < 0.4) add("sandstone_hoodoo_a", px, pz, k ? main * (0.35 + 0.5 * roll(30 + k)) : main, roll(40 + k) * 6.283, 0.05, 0);
    }
  });
  // Rocky stretches of shore between the beaches.
  if (sea !== null || lakes.length) spread(8, 41, (x, z, roll) => {
    const level = waterAt(x, z), over = height(x, z) - level;
    if (level === -Infinity || over < -1.4 || over > 1.6) return;
    const rough = Math.max(ease(0.60, 0.74, patches(x * 0.021 + 9, z * 0.021)), ease(0.25, 0.5, fall(x, z).steep) * 0.8);
    if (roll(0) < rough * 0.6) add(roll(1) < 0.4 ? STONES[Math.floor(roll(2) * 2)] : broken[Math.floor(roll(2) * broken.length)], x + (roll(5) - 0.5) * 6, z + (roll(6) - 0.5) * 6, 0.3 + 1.7 * roll(3) ** 2.4, roll(4) * 6.283, 0.22);
  });
  // Stones that a river rolled along its bed and left on its banks, once for the whole world.
  if (own) for (const river of flowing(preview)) {
    let index = 0;
    for (let i = 1; i < river.points.length; i++) {
      const [ax, , az] = river.points[i - 1], [bx, , bz] = river.points[i], long = Math.hypot(bx - ax, bz - az) || 1, side = [-(bz - az) / long, (bx - ax) / long];
      for (let at = 0; at < long; at += 1.7) {
        const roll = (k: number) => chance(seed + 977, ++index, k), t = at / long, wide = (river.widths_m?.[i] ?? river.width_m) / 2;
        const crowd = 0.10 + 0.55 * ease(0.45, 0.7, patches((ax + bx) * 0.03, (az + bz) * 0.03 + at * 0.05));
        if (roll(0) > crowd) continue;
        const big = roll(1) < 0.07, across = (roll(2) < 0.5 ? -1 : 1) * wide * (big ? 0.4 + 0.7 * roll(3) : 0.72 + 0.62 * roll(3));
        add(big ? broken[Math.floor(roll(4) * broken.length)] : STONES[Math.floor(roll(4) * 2)], ax + (bx - ax) * t + side[0] * across, az + (bz - az) * t + side[1] * across,
          big ? 0.6 + 0.9 * roll(5) : 0.16 + 0.75 * roll(5) ** 2.6, roll(6) * 6.283, 0.24, 0.8);
      }
    }
  }
  return rocks;
}

interface Found { parts: unknown[]; rocks: Rock[]; near: Map<string, Rock[]> }
/** The last few answers for each terrain, because a world is also asked about without its small plants. */
const kept = new WeakMap<Preview["terrain"], Found[]>();
const NEAR = 12;

function find(preview: Preview): Found {
  if (preview.drawn) return find(preview.drawn);
  const parts = [preview.objects, preview.roads, preview.rivers, preview.paths, preview.water, preview.hidden_water_ids, preview.theme, preview.water_features?.length ? shapeOf(preview.terrain)?.drawn : undefined], known = kept.get(preview.terrain) ?? [];
  const old = known.find((found) => found.parts.every((part, i) => part === parts[i]));
  if (old) return old;
  const rocks = scatter(preview), near = new Map<string, Rock[]>();
  for (const rock of rocks) {
    const [w, h, d] = catalog.rocks[rock.model].size, reach = Math.max(w, d) / 2 * rock.size;
    // Low stones can be stepped over.
    if (rock.y + h * rock.size - groundHeight(preview.terrain, rock.x, rock.z) < 0.55) continue;
    for (let ix = Math.floor((rock.x - reach) / NEAR); ix <= Math.floor((rock.x + reach) / NEAR); ix++) for (let iz = Math.floor((rock.z - reach) / NEAR); iz <= Math.floor((rock.z + reach) / NEAR); iz++) {
      const key = `${ix},${iz}`, list = near.get(key);
      if (list) list.push(rock); else near.set(key, [rock]);
    }
  }
  const found = { parts, rocks, near };
  kept.set(preview.terrain, [found, ...known.slice(0, 2)]);
  return found;
}

/** Every rock that nature left in a world. The same world always has the same ones, and they make room for what people build. */
export const rocksOf = (preview: Preview): Rock[] => find(preview).rocks;

/** Metres from the middle of each model, at its own size, to its furthest side. */
export const ROCK_REACH = Object.fromEntries(Object.entries(catalog.rocks).map(([model, { size: [w, , d] }]) => [model, Math.hypot(w, d) * 0.43])) as Record<RockModel, number>;

/** Whether a body of this radius would be inside a rock. Feet at a height are over the rocks that are lower. */
export const hitsRock = (point: { x: number; z: number }, preview: Preview, radius = 0.38, feet = -Infinity): boolean => rockTop(point, preview, radius) > feet;

/** The share of a rock's height that feet stand at: its top is round. */
const CROWN = 0.86;

/** How high the highest rock at a spot is, or -Infinity where there is none. */
export function rockTop({ x, z }: { x: number; z: number }, preview: Preview, radius = 0.1): number {
  let top = -Infinity;
  for (const rock of find(preview).near.get(`${Math.floor(x / NEAR)},${Math.floor(z / NEAR)}`) ?? []) {
    const [w, h, d] = catalog.rocks[rock.model].size, dx = x - rock.x, dz = z - rock.z, cos = Math.cos(rock.turn), sin = Math.sin(rock.turn);
    const u = (cos * dx - sin * dz) / (w * rock.size * 0.43 + radius), v = (sin * dx + cos * dz) / (d * rock.size * 0.43 + radius);
    if (u * u + v * v < 1) top = Math.max(top, rock.y + h * rock.size * CROWN);
  }
  return top;
}
