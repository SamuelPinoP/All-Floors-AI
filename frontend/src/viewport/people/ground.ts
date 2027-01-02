import type { Preview, SceneObject } from "../../types";
import { trunkOf } from "../../lib/trees";
import { groundHeight } from "../playWorld";
import { ROCK_REACH, hitsRock, rocksOf } from "../scenery/rockPlaces";
import { WADE, waterLevelAt } from "../water";
import { standingAt } from "../waters/standing";

export type Spot = readonly [x: number, z: number];
type World = Pick<Preview, "terrain" | "objects" | "roads" | "water" | "rivers"> & { paths?: Preview["paths"] };

/** Metres kept between the middle of a body and a wall. */
const ROOM = 0.42;
/** Rise over run people avoid when they can choose their way: about 35 degrees. */
const STEEP = 0.7;
const BLOCKED = 0, LAWN = 5, PAVED = 3, ROAD = 8, RIVER = 40;

/** Steps to the eight cells around one, with how long each is. */
const AROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]] as const;

/** Where people can walk: a grid over the world that knows walls, water, slopes, roads and paths. */
export class Ground {
  readonly cell: number;
  readonly across: number;
  /** What a step on each cell costs. 0 can't be walked on. */
  private cost: Uint8Array;
  private half: number;
  // Kept between searches, so that finding a way makes no garbage.
  private reached: Float32Array;
  private from: Int32Array;
  private seen: Uint32Array;
  private search = 0;
  /** Which stretch of land each cell is part of. Nobody can walk from one to another. */
  private stretch: Int32Array;

  /** `posts` are trunks, stumps and the like that aren't objects of their own. */
  constructor(private world: World, posts: Iterable<{ x: number; z: number; reach: number }> = []) {
    const { size_m: size } = world.terrain;
    this.half = size / 2;
    this.cell = Math.max(0.6, size / 1100);
    this.across = Math.max(2, Math.floor(size / this.cell));
    this.cost = new Uint8Array(this.across ** 2);
    this.reached = new Float32Array(this.cost.length);
    this.from = new Int32Array(this.cost.length);
    this.seen = new Uint32Array(this.cost.length);
    this.land();
    // Rivers are shallow enough to wade, but nobody does while there is a bridge.
    for (const river of world.rivers ?? []) this.lay(river.points, Math.max(river.width_m, ...(river.widths_m ?? [])) / 2, RIVER);
    for (const road of world.roads) this.lay(road.points, road.width_m / 2 + 1.9, PAVED, road.width_m / 2, ROAD);
    for (const path of world.paths ?? []) this.lay(path.points, path.width_m / 2, PAVED);
    for (const object of world.objects) if (object.kind !== "person") this.block(object);
    // Something small can fall between the middles of two cells, so it gets a little more room.
    const berth = ROOM + this.cell / 2;
    for (const { x, z, model, size: scale } of rocksOf(world as Preview)) {
      const reach = scale * ROCK_REACH[model] + berth;
      this.each(x - reach, z - reach, x + reach, z + reach, (index, cx, cz) => { if (this.cost[index] && hitsRock({ x: cx, z: cz }, world as Preview, berth)) this.cost[index] = BLOCKED; });
    }
    for (const { x, z, reach } of posts) {
      const around = reach + berth;
      this.each(x - around, z - around, x + around, z + around, (index, cx, cz) => { if (Math.hypot(cx - x, cz - z) < around) this.cost[index] = BLOCKED; });
    }
    this.stretch = this.stretches();
  }

  private stretches(): Int32Array {
    const { across, cost } = this, stretch = new Int32Array(cost.length), queue = new Int32Array(cost.length);
    let name = 0;
    for (let first = 0; first < cost.length; first++) {
      if (!cost[first] || stretch[first]) continue;
      stretch[first] = ++name;
      queue[0] = first;
      // The edge of the world is never walked on, so no step here leaves the grid.
      for (let at = 0, count = 1; at < count; at++) for (const step of [1, -1, across, -across]) {
        const next = queue[at] + step;
        if (cost[next] && !stretch[next]) { stretch[next] = name; queue[count++] = next; }
      }
    }
    return stretch;
  }

  private index(x: number, z: number): number {
    const column = Math.floor((x + this.half) / this.cell), row = Math.floor((z + this.half) / this.cell);
    return column < 0 || row < 0 || column >= this.across || row >= this.across ? -1 : row * this.across + column;
  }

  private middle(index: number): Spot {
    return [((index % this.across) + 0.5) * this.cell - this.half, (Math.floor(index / this.across) + 0.5) * this.cell - this.half];
  }

  /** Dry and not too steep, looked up on the terrain's own grid. */
  private land() {
    const { terrain } = this.world, step = terrain.size_m / Math.max(1, terrain.resolution - 1), patches = Math.ceil(terrain.size_m / step), open = new Uint8Array(patches * patches);
    for (let row = 0; row < patches; row++) for (let column = 0; column < patches; column++) {
      const x = (column + 0.5) * step - this.half, z = (row + 0.5) * step - this.half, h = groundHeight(terrain, x, z), reach = step / 2;
      const slope = Math.hypot(groundHeight(terrain, x + reach, z) - groundHeight(terrain, x - reach, z), groundHeight(terrain, x, z + reach) - groundHeight(terrain, x, z - reach)) / step;
      const water = waterLevelAt(this.world as Preview, x, z), standing = water === null ? null : standingAt(this.world as Preview, x, z);
      open[row * patches + column] = slope >= STEEP ? BLOCKED : water === null || h > water + 0.15 ? Math.min(20, Math.round(LAWN * (1 + slope * 3))) : (standing === null || h > standing + 0.15) && h > water - WADE ? RIVER : BLOCKED;
    }
    const edge = Math.ceil(1.5 / this.cell);
    for (let row = edge; row < this.across - edge; row++) {
      const patchRow = Math.min(patches - 1, Math.floor(((row + 0.5) * this.cell) / step)) * patches;
      for (let column = edge; column < this.across - edge; column++) this.cost[row * this.across + column] = open[patchRow + Math.min(patches - 1, Math.floor(((column + 0.5) * this.cell) / step))];
    }
  }

  /** Sets what cells within `reach` of a line cost, and those within `inner` something else. */
  private lay(points: readonly (readonly number[])[], reach: number, cost: number, inner = 0, innerCost = cost) {
    for (let i = 1; i < points.length; i++) {
      const [ax, , az] = points[i - 1], [bx, , bz] = points[i], dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz || 1;
      this.each(Math.min(ax, bx) - reach, Math.min(az, bz) - reach, Math.max(ax, bx) + reach, Math.max(az, bz) + reach, (index, x, z) => {
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / length)), away = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (away > reach || !this.cost[index]) return;
        // A pavement never replaces the road it crosses.
        if (away < inner) this.cost[index] = innerCost;
        else if (this.cost[index] !== ROAD) this.cost[index] = cost;
      });
    }
  }

  private each(x0: number, z0: number, x1: number, z1: number, visit: (index: number, x: number, z: number) => void) {
    const clip = (value: number) => Math.min(this.across - 1, Math.max(0, Math.floor((value + this.half) / this.cell)));
    for (let row = clip(z0); row <= clip(z1); row++) for (let column = clip(x0); column <= clip(x1); column++) {
      visit(row * this.across + column, (column + 0.5) * this.cell - this.half, (row + 0.5) * this.cell - this.half);
    }
  }

  private block(object: SceneObject) {
    const [x, , z] = object.position, [w, , d] = object.size;
    if (object.kind === "tree") {
      if (object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species)) return;
      // The branches of a pine reach down to people, and other crowns are overhead.
      const pine = object.species === "pine" || object.foliage?.species === "pine", trunk = (pine ? w * 0.35 : trunkOf(object)) + ROOM;
      return this.each(x - trunk, z - trunk, x + trunk, z + trunk, (index, cx, cz) => { if (Math.hypot(cx - x, cz - z) < trunk) this.cost[index] = BLOCKED; });
    }
    const cos = Math.cos(object.rotation_y), sin = Math.sin(object.rotation_y), reach = Math.hypot(w, d) / 2 + ROOM;
    this.each(x - reach, z - reach, x + reach, z + reach, (index, cx, cz) => {
      const dx = cx - x, dz = cz - z, along = Math.abs(cos * dx - sin * dz) - w / 2, over = Math.abs(sin * dx + cos * dz) - d / 2;
      if (Math.hypot(Math.max(0, along), Math.max(0, over)) < ROOM) this.cost[index] = BLOCKED;
    });
  }

  open(x: number, z: number): boolean {
    const index = this.index(x, z);
    return index >= 0 && this.cost[index] > 0;
  }

  /** On a path or a pavement. */
  paved(x: number, z: number): boolean {
    const index = this.index(x, z);
    return index >= 0 && this.cost[index] === PAVED;
  }

  /** The nearest place to walk on, within `reach` metres. With `from`, only one that can be walked to from there. */
  near([x, z]: Spot, reach = 12, from?: Spot): Spot | null {
    const only = from ? this.stretch[this.index(...from)] : 0, fits = (index: number) => this.cost[index] > 0 && (!only || this.stretch[index] === only), here = this.index(x, z);
    if (here >= 0 && fits(here)) return [x, z];
    let best: Spot | null = null, least = reach;
    this.each(x - reach, z - reach, x + reach, z + reach, (index, cx, cz) => {
      const away = Math.hypot(cx - x, cz - z);
      if (away < least && fits(index)) { least = away; best = [cx, cz]; }
    });
    return best;
  }

  /** Whether the straight line between two places is free, and never dearer than where it starts and ends. */
  private straight(a: number, b: number): boolean {
    const [ax, az] = this.middle(a), [bx, bz] = this.middle(b), length = Math.hypot(bx - ax, bz - az), steps = Math.ceil(length / (this.cell * 0.5)), most = Math.max(this.cost[a], this.cost[b]);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, cost = this.cost[this.index(ax + (bx - ax) * t, az + (bz - az) * t)];
      if (!cost || cost > most) return false;
    }
    return true;
  }

  /** The way from one place to another round everything in between, or null when there is none. */
  way(start: Spot, end: Spot): Spot[] | null {
    const first = this.near(start), last = first && this.near(end, 12, first);
    if (!first || !last) return null;
    const { across, cost, reached, from, seen } = this, goal = this.index(...last), begin = this.index(...first), mark = ++this.search;
    const goalColumn = goal % across, goalRow = Math.floor(goal / across);
    const left = (index: number) => {
      const dx = Math.abs((index % across) - goalColumn), dz = Math.abs(Math.floor(index / across) - goalRow);
      return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * PAVED;
    };
    // A heap of places to go on from, the most promising first.
    const heap: number[] = [begin], rank: number[] = [left(begin)];
    const push = (index: number, value: number) => {
      let at = heap.length;
      heap.push(index); rank.push(value);
      while (at) {
        const up = (at - 1) >> 1;
        if (rank[up] <= value) break;
        heap[at] = heap[up]; rank[at] = rank[up]; at = up;
      }
      heap[at] = index; rank[at] = value;
    };
    const pop = () => {
      const top = heap[0], index = heap.pop()!, value = rank.pop()!, count = heap.length;
      if (!count) return top;
      let at = 0;
      for (;;) {
        let down = at * 2 + 1;
        if (down >= count) break;
        if (down + 1 < count && rank[down + 1] < rank[down]) down++;
        if (rank[down] >= value) break;
        heap[at] = heap[down]; rank[at] = rank[down]; at = down;
      }
      heap[at] = index; rank[at] = value;
      return top;
    };
    seen[begin] = mark; reached[begin] = 0; from[begin] = -1;
    while (heap.length) {
      const least = rank[0], here = pop();
      if (here === goal) return this.tidy(goal, first, last);
      // An older entry for a place that was reached more cheaply since.
      if (least > reached[here] + left(here) + 0.01) continue;
      const column = here % across, row = Math.floor(here / across);
      for (const [dx, dz, length] of AROUND) {
        const nextColumn = column + dx, nextRow = row + dz;
        if (nextColumn < 0 || nextRow < 0 || nextColumn >= across || nextRow >= across) continue;
        const next = nextRow * across + nextColumn;
        // Nobody squeezes through the corner between two walls.
        if (!cost[next] || (dx && dz && (!cost[row * across + nextColumn] || !cost[nextRow * across + column]))) continue;
        const total = reached[here] + (cost[here] + cost[next]) * 0.5 * length;
        if (seen[next] === mark && reached[next] <= total) continue;
        seen[next] = mark; reached[next] = total; from[next] = here;
        push(next, total + left(next));
      }
    }
    return null;
  }

  /** Turns a chain of cells into as few straight lines as it takes. */
  private tidy(goal: number, first: Spot, last: Spot): Spot[] {
    const chain: number[] = [];
    for (let at = goal; at >= 0; at = this.from[at]) chain.push(at);
    chain.reverse();
    const way: Spot[] = [first];
    let at = 0;
    while (at < chain.length - 1) {
      let next = at + 1, reach = 2;
      // Doubling and then halving finds the furthest place in sight without trying them all.
      while (at + reach < chain.length && this.straight(chain[at], chain[at + reach])) { next = at + reach; reach *= 2; }
      for (let more = reach >> 1; more; more >>= 1) if (next + more < chain.length && this.straight(chain[at], chain[next + more])) next += more;
      at = next;
      way.push(at === chain.length - 1 ? last : this.middle(chain[at]));
    }
    if (way.length === 1) way.push(last);
    return way;
  }
}
