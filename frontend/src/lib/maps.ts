import type { FloorInfo, Place, Preview } from "../types";
import { gridHeight } from "../viewport/ground/shape";

/** The smallest floor, and the steps that sizes and places move in, in metres. */
export const SMALLEST = 100;
const STEP = 10;
const round = (value: number, step = STEP) => Math.round(value / step) * step;

/** What a floor's state means, in the words of the studio. */
export const STATES: Record<FloorInfo["state"], { says: string; tone: "" | "good" | "warn"; action?: string }> = {
  empty: { says: "Empty", tone: "", action: "Make its world" },
  new: { says: "Not in yet", tone: "", action: "Bring in" },
  in: { says: "In the master", tone: "good" },
  changed: { says: "Changed since", tone: "warn", action: "Update master" },
  kept: { says: "In the master, its own world is gone", tone: "" },
};

/** "800 m" or "1.5 km". */
export const across = (metres: number) => (metres >= 1000 ? `${Number((metres / 1000).toFixed(2))} km` : `${Math.round(metres)} m`);

export const overlaps = (a: Place, b: Place) => {
  const apart = (a.size_m + b.size_m) / 2 - 0.5;
  return Math.abs(a.x - b.x) < apart && Math.abs(a.z - b.z) < apart;
};

/** The same place, kept on the master. */
export function within(place: Place, size: number): Place {
  const most = Math.max(0, (size - place.size_m) / 2), keep = (value: number) => Math.min(most, Math.max(-most, value));
  return { ...place, x: keep(place.x), z: keep(place.z) };
}

/** A place moved by hand: on round metres, and drawn to the edges of its neighbours and of the master. */
export function snapped(place: Place, others: readonly Place[], size: number, reach: number): Place {
  const pull = (value: number, lines: number[]) => {
    const near = lines.map((line) => ({ line, gap: Math.abs(line - value) })).sort((a, b) => a.gap - b.gap)[0];
    return near && near.gap < reach ? near.line : round(value);
  };
  const lines = (axis: "x" | "z") => [(place.size_m - size) / 2, 0, (size - place.size_m) / 2, ...others.flatMap((other) => {
    const beside = (other.size_m + place.size_m) / 2, level = (other.size_m - place.size_m) / 2;
    return [other[axis] - beside, other[axis] + beside, other[axis] - level, other[axis] + level, other[axis]];
  })];
  return within({ ...place, x: pull(place.x, lines("x")), z: pull(place.z, lines("z")) }, size);
}

/** The largest world there is, in metres. */
export const LARGEST = 2000;

/** Worlds of these sizes in rows beside each other, with land between and around them, and the size of what holds them. Null when they need more than there is. */
export function sideBySide(sizes: readonly number[]): { size: number; places: Place[] } | null {
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a]);
  const sum = (row: number[]) => row.reduce((all, i) => all + sizes[i], 0);
  for (const gap of [120, 60, 0]) for (let size = SMALLEST; size <= LARGEST; size += 100) {
    const rows: number[][] = [];
    for (const i of order) {
      const row = rows.find((some) => sum(some) + sizes[i] + (some.length + 2) * gap <= size);
      if (row) row.push(i); else rows.push([i]);
    }
    const deep = rows.map((row) => Math.max(...row.map((i) => sizes[i]))), wide = Math.max(...rows.map((row) => sum(row) + (row.length + 1) * gap));
    const tall = deep.reduce((all, one) => all + one, 0);
    if (wide > size || tall + (rows.length + 1) * gap > size) continue;
    // What room is left goes between the worlds and around them.
    const places = sizes.map((across): Place => ({ x: 0, z: 0, size_m: across, turn: 0 })), down = (size - tall) / (rows.length + 1);
    let z = -size / 2;
    rows.forEach((row, r) => {
      const apart = (size - sum(row)) / (row.length + 1);
      let x = -size / 2;
      z += down + deep[r] / 2;
      for (const i of row) {
        places[i] = { ...places[i], x: round(x + apart + sizes[i] / 2, 5), z: round(z, 5) };
        x += apart + sizes[i];
      }
      z += deep[r] / 2;
    });
    return { size, places: places.map((place) => within(place, size)) };
  }
  return null;
}

/** Where a new floor goes first: the most level, dry ground that no floor has, near the middle. */
export function freePlace(world: Pick<Preview, "terrain" | "water">, others: readonly Place[], wanted?: number): Place | null {
  const { terrain, water } = world, size = terrain.size_m;
  const wet = water.visible && water.kind.startsWith("sea") ? water.level_m : -Infinity;
  for (let across = wanted ?? Math.max(SMALLEST, round(size * 0.35, 50)); across >= SMALLEST; across = wanted ? 0 : across - 50) {
    const most = (size - across) / 2, steps = Math.max(1, Math.ceil((2 * most) / Math.max(20, size / 24)));
    let best: Place | null = null, least = Infinity;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const place = within({ x: round(-most + (2 * most * i) / steps), z: round(-most + (2 * most * j) / steps), size_m: across, turn: 0 }, size);
      if (others.some((other) => overlaps(place, other))) continue;
      let low = Infinity, high = -Infinity, sea = 0;
      for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) {
        const height = gridHeight(terrain.heights, terrain.resolution, size, place.x + (u * across) / 4.2, place.z + (v * across) / 4.2);
        low = Math.min(low, height); high = Math.max(high, height); sea += height < wet ? 1 : 0;
      }
      const cost = (high - low) / across + sea * 0.06 + Math.hypot(place.x, place.z) / size * 0.25;
      if (cost < least) { least = cost; best = place; }
    }
    if (best) return best;
  }
  return null;
}
