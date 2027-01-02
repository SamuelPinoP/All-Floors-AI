import type { Preview } from "../../types";
import type { Lane } from "../streets/roads";
import { standingAt } from "../waters/standing";
import type { DrawnWater } from "./waterbeds";

type Grid = Pick<Preview["terrain"], "resolution" | "size_m" | "heights">;

/** The ground with points about a metre apart: smooth between a world's own points, with a clean bed for every river. */
export interface GroundShape {
  /** Points along one side, and how many of them make one step between a world's own points. */
  side: number;
  times: number;
  size: number;
  heights: Float32Array;
  /** The land before drawn water was dug into it (waterbeds.ts), that water, and how high and how far away it is at each point near it. */
  dry?: Float32Array;
  drawn?: { of: string; waters: DrawnWater[]; cells: Map<number, [level: number, beyond: number]> };
  /** The land before the ground under buildings was levelled (pads.ts), which points that changed, and for which buildings. */
  natural?: Float32Array;
  levelled?: number[];
  laid?: string;
  /** The land before roads were laid into it (roadbeds.ts), and the way each of them runs. */
  bare?: Float32Array;
  roads?: { of: string; lanes: Lane[] };
  /** How high the land around the world is drawn, once it is, and how many metres past the edge people may walk on it. */
  beyond?: { height: (x: number, z: number) => number; reach: number };
  /** Points that moved since whoever draws this ground last looked. */
  moved: number[];
}

const shapes = new WeakMap<object, GroundShape>();

/** The finer ground of a world, once `shapeGround` has made it. */
export const shapeOf = (terrain: Pick<Grid, "heights">): GroundShape | undefined => shapes.get(terrain.heights);

/** The height at a place on a square of points, on the same two triangles in each cell that are drawn. */
export function gridHeight(heights: ArrayLike<number>, n: number, size: number, x: number, z: number): number {
  if (n < 2 || heights?.length !== n * n || size <= 0) return 0;
  const grid = (value: number) => Math.max(0, Math.min(n - 1, (value / size + 0.5) * (n - 1)));
  const gx = grid(x), gz = grid(z);
  const ix = Math.min(n - 2, Math.floor(gx)), iz = Math.min(n - 2, Math.floor(gz));
  const fx = gx - ix, fz = gz - iz;
  const a = heights[iz * n + ix], d = heights[iz * n + ix + 1];
  const b = heights[(iz + 1) * n + ix], c = heights[(iz + 1) * n + ix + 1];
  return fx + fz <= 1
    ? a + (d - a) * fx + (b - a) * fz
    : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
}

/** An object that stands on the ground, moved with the finer ground under it. */
export const seated = <T extends { position: [number, number, number] }>(object: T, terrain: Grid): T => again(object, (saved) => seat(saved, terrain));

/** What a thing was before it was put on the ground, so that putting it there again starts from what was saved. */
const BEFORE = new WeakMap<object, object>();

/** Puts a thing in its place. One that is there already comes back as it is, however often it's asked for. */
export function again<T extends { position: [number, number, number]; feet?: number[] }>(object: T, place: (saved: T) => T): T {
  const saved = (BEFORE.get(object) ?? object) as T, placed = place(saved);
  if (placed === saved) return saved;
  if (placed.position[1] === object.position[1] && placed.feet?.join() === object.feet?.join()) return object;
  BEFORE.set(placed, saved);
  return placed;
}

function seat<T extends { position: [number, number, number] }>(object: T, terrain: Grid): T {
  const shape = shapeOf(terrain), [x, y, z] = object.position;
  if (!shape) return object;
  const before = gridHeight(terrain.heights, terrain.resolution, terrain.size_m, x, z), now = gridHeight(shape.heights, shape.side, terrain.size_m, x, z);
  // Its height was saved over the world's own points or over the ground that is drawn: whichever is closer.
  const over = Math.abs(y - before) < Math.abs(y - now) ? y - before : y - now;
  // What was lifted off the ground on purpose stays where it was put.
  return Math.abs(over) > 1 || Math.abs(now + over - y) < 1e-4 ? object : { ...object, position: [x, now + over, z] };
}

/** How a river's bank rises from its bed, as `backend/app/engines/rivers.py` lays it. */
const BANK = { under: 0.35, above: 0.9, slope: 0.55, rise: 2.4, reach: 7 };

const ease = (value: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** The slope of a curve at a point between two steps. Flat ground beside it stays flat. */
function slope(before: number, after: number): number {
  const most = Math.min(Math.abs(before), Math.abs(after)) * (before * after > 0 ? 3 : 1), middle = (before + after) / 2;
  return Math.max(-most, Math.min(most, middle));
}

/** Draw a smooth line through every `times`-th point. `gap` is the distance between two points in `line`. */
function smoothLine(line: Float32Array, start: number, gap: number, steps: number, times: number) {
  const at = (i: number) => line[start + Math.max(0, Math.min(steps, i)) * times * gap];
  let a = at(0), b = at(1), before = b - a;
  let slopeA = before;
  for (let i = 0; i < steps; i++) {
    const c = at(i + 2), after = i + 2 > steps ? before : c - b, slopeB = slope(before, after);
    for (let k = 1; k < times; k++) {
      const t = k / times, t2 = t * t, t3 = t2 * t;
      line[start + (i * times + k) * gap] = (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * slopeA + (3 * t2 - 2 * t3) * b + (t3 - t2) * slopeB;
    }
    a = b; b = c; before = after; slopeA = slopeB;
  }
}

/** The land outside a world joins its own points in straight lines, so the rim stays straight. */
function straightLine(line: Float32Array, start: number, gap: number, steps: number, times: number) {
  for (let i = 0; i < steps; i++) {
    const a = line[start + i * times * gap], b = line[start + (i + 1) * times * gap];
    for (let k = 1; k < times; k++) line[start + (i * times + k) * gap] = a + (b - a) * k / times;
  }
}

/** Give each river a bed of its own width. The world's own points are too far apart to draw one that isn't jagged. */
function layBeds(heights: Float32Array, side: number, cell: number, preview: Preview, apart: number) {
  const half = preview.terrain.size_m / 2, near = new Map<number, [reach: number, level: number, width: number, share: number]>();
  for (const { points, width_m, widths_m } of preview.rivers ?? []) {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay, az] = points[i - 1], [bx, by, bz] = points[i], dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz || 1;
      // The water's own width reaches a little way into the banks.
      const wa = Math.max(1, (widths_m?.[i - 1] ?? width_m) - apart * 0.9), wb = Math.max(1, (widths_m?.[i] ?? width_m) - apart * 0.9), reach = Math.max(wa, wb) / 2 + BANK.reach;
      const cells = (from: number, to: number) => [Math.max(1, Math.ceil((Math.min(from, to) - reach + half) / cell)), Math.min(side - 2, Math.floor((Math.max(from, to) + reach + half) / cell))];
      const [x0, x1] = cells(ax, bx), [z0, z1] = cells(az, bz);
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const x = ix * cell - half, z = iz * cell - half, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length));
        const width = wa + (wb - wa) * t, away = Math.hypot(x - ax - dx * t, z - az - dz * t), beyond = away - width / 2;
        if (beyond > BANK.reach) continue;
        const index = iz * side + ix, known = near.get(index);
        if (!known || beyond < known[0]) near.set(index, [beyond, ay + (by - ay) * t, width, away / (width / 2)]);
      }
    }
  }
  for (const [index, [beyond, level, width, share]] of near) {
    const ground = heights[index], standing = standingAt(preview, (index % side) * cell - half, Math.floor(index / side) * cell - half);
    if (beyond <= 0) {
      // Something was built across the river here.
      if (beyond < -0.7 * apart && ground > level + 0.5) continue;
      const depth = Math.min(0.75, Math.max(0.4, width * 0.04));
      heights[index] = Math.min(ground, level - BANK.under - depth * (1 - share * share));
      continue;
    }
    // A river that has reached a lake or the sea has no banks any more.
    if (standing !== null && ground < standing) continue;
    const bank = level - BANK.under + (BANK.under + BANK.above) * ease(beyond, 0, BANK.rise);
    const highest = bank + 0.1 + beyond * BANK.slope + (beyond / 3) ** 2, share2 = 1 - ease(beyond, 3, BANK.reach);
    heights[index] = ground + (Math.max(bank, Math.min(ground, highest)) - ground) * share2;
  }
}

/** How many finer steps one step of a world's own grid makes, so that points are about a metre apart. A big world has more of them. */
export function finer(n: number, size: number): number {
  const wanted = size / (n - 1) / 1.05;
  if (size <= 1100) return Math.max(1, Math.min(4, Math.round(wanted), Math.floor(1024 / (n - 1))));
  return Math.max(1, Math.min(8, 2 ** Math.round(Math.log2(wanted)), Math.floor(2048 / (n - 1))));
}

/** The land that was shaped last. After an edit it comes back from the backend as new numbers that say the same. */
let last: { source: number[]; rivers: string; size: number } | null = null;

/**
 * Work out the finer ground of a world and keep it for `groundHeight`. A world whose land didn't change
 * keeps its shape, with the level ground of the buildings it had: `onSolidGround` (pads.ts) lays it for the new ones.
 */
export function shapeGround(preview: Preview): GroundShape {
  const { terrain } = preview, { resolution: n, size_m: size, heights: source } = terrain;
  if (source?.length !== n * n) return { side: n, times: 1, size, heights: new Float32Array(n * n), moved: [] };
  const rivers = JSON.stringify([preview.rivers, preview.water]);
  const same = last && last.size === size && last.rivers === rivers && last.source.length === source.length && last.source.every((height, i) => height === source[i]);
  const known = shapes.get(source) ?? (same ? shapes.get(last!.source) : undefined);
  last = { source, rivers, size };
  if (known) { shapes.set(source, known); return known; }
  const apart = size / (n - 1), times = finer(n, size);
  const side = (n - 1) * times + 1, heights = new Float32Array(side * side);
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) heights[(z * side + x) * times] = source[z * n + x];
  if (times > 1) {
    for (let z = 0; z < n; z++) (z === 0 || z === n - 1 ? straightLine : smoothLine)(heights, z * times * side, 1, n - 1, times);
    for (let x = 0; x < side; x++) (x === 0 || x === side - 1 ? straightLine : smoothLine)(heights, x, side, n - 1, times);
    layBeds(heights, side, size / (side - 1), preview, apart);
  }
  const shape = { side, times, size, heights, moved: [] };
  shapes.set(source, shape);
  return shape;
}
