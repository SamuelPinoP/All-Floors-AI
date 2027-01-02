import type { Preview } from "../../types";
import { hasSeaSurface, inBody } from "../water";
import { landsOf, type Land } from "../lands";
import { groundHeight } from "../playWorld";
import { BANK_REACH } from "../groundUse";
import type { TreeKind } from "../treeShapes";
import { NAMED_TREES } from "../treeHabits";

export type WildKind = "log" | "stump" | "driftwood" | "cactus" | "bush" | "branch" | "sapling";

/** One thing that lies or grows in the wild. It is scenery, like grass: it follows the ground and can't be picked. */
export interface WildThing {
  kind: WildKind;
  /** Which of the kind's shapes, and a number from 0 to 1 that varies its colour. */
  shape: number;
  tone: number;
  x: number; y: number; z: number;
  turn: number;
  /** Metres: how long a log or a branch is, anything else's height. */
  size: number;
  /** Which tree a log, stump or bush comes from, and a young tree is. */
  tree: TreeKind;
  /** The way the ground faces here. */
  up: [number, number, number];
}

/** What the ground is like, spot by spot. */
export interface Ground {
  /** Grass, sand, rock and snow from 0 to 255, one spot per terrain point. */
  cover: Uint8Array;
  /** Fallen leaves, bare soil, taken ground and river banks from groundUse(). */
  use: Uint8Array;
}

/** Metres between tries for each kind, before chance decides. */
const GAP: Record<WildKind, number> = { log: 13, stump: 15, driftwood: 11, cactus: 13, bush: 6.5, branch: 6, sapling: 5 };
const KINDS = Object.keys(GAP) as WildKind[];
const DRY = ["canyon", "plateau"];
/** What lies along the ground. */
export const LYING: WildKind[] = ["log", "driftwood", "branch"];

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, value: number) => { const t = clamp((value - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };

/** Four numbers from 0 to 1 that always belong to the same square of the same world. */
function dice(ix: number, iz: number, salt: number): number[] {
  let state = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(salt, 1274126177)) | 0;
  return Array.from({ length: 6 }, () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}

/** Slow noise from 0 to 1, so things come in groups with open ground between them. */
function patch(x: number, z: number, scale: number, salt: number) {
  const gx = x / scale, gz = z / scale, ix = Math.floor(gx), iz = Math.floor(gz), fx = ease(0, 1, gx - ix), fz = ease(0, 1, gz - iz);
  const at = (dx: number, dz: number) => {
    let t = (Math.imul(ix + dx, 374761393) + Math.imul(iz + dz, 668265263) + Math.imul(salt, 1274126177)) | 0;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fz) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fz;
}

const TREES: Record<string, TreeKind> = { palm_tree: "palm", broadleaf_tree: "broadleaf", dead_tree: "dead", palm: "palm", broadleaf: "broadleaf", dead: "dead" };
for (const kind of NAMED_TREES) TREES[kind] = TREES[`${kind}_tree`] = kind;

/**
 * Where fallen trunks, stumps, bushes, driftwood and cacti belong in this world.
 *
 * The land decides: woods drop trunks and have young trees at their rim, bushes keep to the edges of
 * woods and to damp ground, driftwood lies along a beach. Nothing lands on a road, in a river
 * inside a building or in one of the rocks of scenery/rockPlaces.ts, and the same world always gets the same things.
 */
export function wildThings(preview: Pick<Preview, "terrain" | "objects" | "water" | "theme" | "floors">, ground: Ground): WildThing[] {
  // A floor has what lay and grew on it as a world of its own, at the same places.
  return landsOf(preview).flatMap((land) => wildOn(preview, ground, land));
}

/** The highest chance that each kind has anywhere, by the sums in `wildOn`. */
const MOST: Record<WildKind, number> = { log: 0.42 * 1.4, stump: 0.24 * 1.4, branch: 0.5 * 1.35, driftwood: 0.42 * 1.3, cactus: 0.30 * 1.5, bush: Infinity, sapling: 0.46 * 1.25 };

function wildOn(preview: Pick<Preview, "terrain" | "objects" | "water">, ground: Ground, land: Land): WildThing[] {
  const { terrain } = preview, { theme, preset } = land;
  if (theme === "cyberpunk" || theme === "industrial") return [];
  const { size_m: size, resolution: n } = terrain, dry = DRY.includes(preset);
  const sea = hasSeaSurface(preview.water) ? preview.water.level_m : -Infinity, side = Math.round(Math.sqrt(ground.use.length / 4));
  const lakes = preview.water.visible ? (preview.water.bodies ?? []).filter((body) => body.kind === "lake") : [];
  const height = (x: number, z: number) => groundHeight(terrain, x, z), half = size / 2 - 2;
  const read = (map: Uint8Array, points: number, x: number, z: number) => {
    const at = (value: number) => clamp(Math.round((value / size + 0.5) * (points - 1)), 0, points - 1), i = (at(z) * points + at(x)) * 4;
    return [map[i] / 255, map[i + 1] / 255, map[i + 2] / 255, map[i + 3] / 255];
  };
  const trees = preview.objects.filter((object) => object.kind === "tree" && !(object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species)))
    .map((object) => ({ x: object.position[0], z: object.position[2], kind: TREES[object.asset?.archetype ?? object.species ?? ""] ?? "pine" as TreeKind }));
  const block = 14, woods = new Map<number, typeof trees>(), blockAt = (bx: number, bz: number) => bx * 65536 + bz;
  for (const tree of trees) {
    const key = blockAt(Math.floor(tree.x / block), Math.floor(tree.z / block)), others = woods.get(key);
    if (others) others.push(tree); else woods.set(key, [tree]);
  }
  /** The trees around a spot, the nearest first. */
  const treesNear = (x: number, z: number) => {
    const list: ((typeof trees)[number] & { away: number })[] = [], bx = Math.floor(x / block), bz = Math.floor(z / block);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const tree of woods.get(blockAt(bx + dx, bz + dz)) ?? []) {
      const away = Math.hypot(tree.x - x, tree.z - z);
      if (away < block) list.push({ ...tree, away });
    }
    return list.length > 1 ? list.sort((a, b) => a.away - b.away) : list;
  };

  const things: WildThing[] = [];
  const place = (kind: WildKind, x: number, z: number, big: number, shape: number, tone: number, turn: number, tree: TreeKind) => {
    // Long things rest on the ground at their ends, so the slope is read that far out.
    const reach = LYING.includes(kind) ? big * 0.4 : Math.max(0.5, big * 0.4);
    const up = [height(x - reach, z) - height(x + reach, z), reach * 2, height(x, z - reach) - height(x, z + reach)], long = Math.hypot(...up);
    const cos = Math.cos(turn) * reach, sin = -Math.sin(turn) * reach;
    const y = LYING.includes(kind) ? Math.min(height(x, z), (height(x + cos, z + sin) + height(x - cos, z - sin)) / 2) : height(x, z);
    things.push({ kind, shape: Math.floor(shape * 60), tone, x, y, z, turn, size: big, tree, up: [up[0] / long, up[1] / long, up[2] / long] });
  };
  const free = (x: number, z: number, reach: number) => {
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    const y = height(x, z);
    if (y < sea + 0.25 || lakes.some((lake) => inBody(lake, x, z) && y < lake.level_m + 0.15)) return false;
    return [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].every(([dx, dz]) => read(ground.use, side, x + dx, z + dz)[2] < 0.1);
  };

  KINDS.forEach((kind, salt) => {
    if (kind === "cactus" && !dry) return;
    if (kind === "driftwood" && sea === -Infinity) return;
    const gap = GAP[kind], count = Math.floor((land.size / 2 - 2) / gap);
    for (let iz = -count; iz <= count; iz++) for (let ix = -count; ix <= count; ix++) {
      const [a, b, chance, c, d, e] = dice(ix, iz, salt * 131 + land.seed % 9973 + 7), u = (ix + a - 0.5) * gap, v = (iz + b - 0.5) * gap;
      // Most spots stay bare. What is quick to work out decides that first, because a world has tens of thousands of them.
      if (chance > MOST[kind]) continue;
      const [x, z] = land.out(u, v);
      if (!land.holds(x, z)) continue;
      const near = kind === "driftwood" || kind === "cactus" ? [] : treesNear(x, z);
      if (!near.length && (kind === "log" || kind === "stump" || kind === "branch" || kind === "sapling")) continue;
      const [litter, , taken, mark] = read(ground.use, side, x, z);
      if (taken > 0.1) continue;
      const [grass, sand, rock, snow] = read(ground.cover, n, x, z), bank = (mark - 0.5) * BANK_REACH * 2;
      const edge = ease(0, 2, near.length) * (1 - ease(5, 11, near.length)), damp = bank < 7.5 ? 0.35 : 0;
      const bushy = kind === "bush" ? (dry ? 0.30 : grass * 0.045) + (dry ? 0 : grass * edge * 0.42 + damp + litter * 0.12) : 0;
      if (kind === "bush" && chance > bushy * 1.85) continue;
      const y = height(x, z);
      const slope = Math.hypot(height(x + 1.5, z) - height(x - 1.5, z), height(x, z + 1.5) - height(x, z - 1.5)) / 3;
      const grouped = patch(u, v, 34, salt + 40);
      if (kind === "log" || kind === "stump") {
        const wooded = ease(1, 5, near.length);
        if (chance > (kind === "log" ? 0.42 : 0.24) * wooded * (0.4 + grouped) || slope > 0.5 || y < sea + 1.2 || bank < 2) continue;
        const tree = near[0].kind, length = kind === "log" ? 3.2 + c * 4.4 : 0.35 + c * 0.45;
        // A trunk comes to rest across the slope.
        const fall = Math.atan2(height(x + 1, z) - height(x - 1, z), height(x, z + 1) - height(x, z - 1)), turn = slope > 0.12 ? fall + (d - 0.5) * 0.7 : d * 6.28;
        const dx = Math.cos(turn) * length / 2, dz = -Math.sin(turn) * length / 2;
        if (kind === "log" && ![-1, -0.5, 0.5, 1].every((t) => free(x + dx * t, z + dz * t, 0.4)
          && near.every((other) => Math.hypot(other.x - x - dx * t, other.z - z - dz * t) > 0.75))) continue;
        if (kind === "stump" && (!free(x, z, 0.5) || near[0].away < 1.6)) continue;
        place(kind, x, z, length, e, a, turn, tree);
      } else if (kind === "branch") {
        // A palm has no branches to lose.
        if (near[0]?.kind === "palm" || chance > 0.5 * ease(0, 4, near.length) * (0.35 + grouped) || slope > 0.7 || y < sea + 1.2 || bank < 1 || !free(x, z, 0.8) || near[0]?.away < 0.7) continue;
        place(kind, x, z, 1.1 + c * 1.5, d, e, b * 6.28, near[0].kind);
      } else if (kind === "sapling") {
        // Young trees come up where a wood ends and light gets in, in groups, and each is a child of one of the trees around it.
        const parents = near.filter((tree) => tree.kind !== "palm" && tree.kind !== "dead");
        if (!parents.length || chance > 0.46 * edge * (0.05 + 1.2 * ease(0.40, 0.75, grouped)) * grass * (1 - snow) || slope > 0.6 || y < sea + 1.6 || bank < 2 || near[0].away < 2.2 || !free(x, z, 0.9)) continue;
        place(kind, x, z, 1.1 + c * c * 2.6, d, e, a * 6.28, parents[Math.floor(b * parents.length) % parents.length].kind);
      } else if (kind === "driftwood") {
        const rise = y - sea;
        if (rise < 0.45 || rise > 2.1 || sand < 0.45 || slope > 0.4 || chance > 0.42 * (0.3 + grouped) || !free(x, z, 1.2)) continue;
        const along = Math.atan2(height(x + 1.5, z) - height(x - 1.5, z), height(x, z + 1.5) - height(x, z - 1.5));
        place(kind, x, z, 1.4 + 2.8 * c * c, d, e, along + (b - 0.5) * 0.9, "dead");
      } else if (kind === "cactus") {
        if (chance > 0.30 * (0.3 + 1.2 * grouped) * (1 - rock) || slope > 0.4 || !free(x, z, 0.8)) continue;
        place(kind, x, z, c < 0.35 ? 0.5 + d * 0.5 : 1.8 + d * 3.0, c < 0.35 ? 0.99 : e * 0.8, a, b * 6.28, "dead");
      } else {
        const wanted = bushy * (0.15 + 1.7 * ease(0.35, 0.75, grouped));
        if (chance > wanted || slope > 0.85 || snow > 0.3 || (!dry && rock > 0.5) || bank < 0.6 || y < sea + 1.6) continue;
        const tall = (dry ? 0.45 : 0.7) + c * (dry ? 0.55 : 1.25);
        if (!free(x, z, tall * 0.5) || near[0]?.away < 0.9) continue;
        place(kind, x, z, tall, d, e, a * 6.28, near[0]?.kind ?? "broadleaf");
      }
    }
  });
  return things;
}

export interface Post { x: number; z: number; reach: number; /** Metres from the ground to its top. */ tall: number }

/** Tells where trunks and cacti stand in a walker's way. Low bushes and branches don't. `posts` stand there as well. */
export class WildBlocks {
  private cells = new Map<string, Post[]>();
  private static CELL = 6;

  constructor(things: WildThing[], posts: Post[] = []) {
    for (const post of posts) this.add(post);
    for (const { kind, x, z, size, turn } of things) {
      if (kind === "bush" || kind === "branch") continue;
      if (kind === "stump") { this.add({ x, z, reach: 0.32, tall: size }); continue; }
      if (kind === "cactus") { this.add({ x, z, reach: 0.22, tall: size }); continue; }
      if (kind === "sapling") { if (size > 1.8) this.add({ x, z, reach: 0.05, tall: size }); continue; }
      // A trunk is a row of posts closer together than a person is wide.
      const thick = kind === "log" ? 0.26 : 0.12, posts = Math.ceil(size / 0.45);
      if (kind === "driftwood" && size < 2.4) continue;
      for (let i = 0; i <= posts; i++) {
        const t = (i / posts - 0.5) * (size - thick * 2);
        this.add({ x: x + Math.cos(turn) * t, z: z - Math.sin(turn) * t, reach: thick, tall: thick * 2 });
      }
    }
  }

  private add(post: Post) {
    const cell = WildBlocks.CELL, key = `${Math.floor(post.x / cell)},${Math.floor(post.z / cell)}`;
    const there = this.cells.get(key);
    if (there) there.push(post); else this.cells.set(key, [post]);
  }

  /** Every post there is. */
  posts(): Post[] { return [...this.cells.values()].flat(); }

  /** Whether someone `radius` metres wide can't stand here, with their feet `over` metres above the ground. */
  at(point: { x: number; z: number }, radius = 0.38, over = -Infinity): boolean {
    return this.top(point, radius) > Math.max(0, over);
  }

  /** How high above the ground the highest thing here is that somebody could stand on, or 0. */
  top({ x, z }: { x: number; z: number }, radius = 0.16): number {
    let top = 0;
    const cell = WildBlocks.CELL, cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      for (const post of this.cells.get(`${cx + dx},${cz + dz}`) ?? []) if (post.tall > top && Math.hypot(x - post.x, z - post.z) < post.reach + radius) top = post.tall;
    }
    return top;
  }
}
