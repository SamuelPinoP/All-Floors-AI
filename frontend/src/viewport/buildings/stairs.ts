import { clearOf, cutAt, HALF, innerOf, meets, type Rect } from "./cuts";
import type { Frame } from "./frames";

/** Stairs that go up through a building. Every flight stands over the one before. */
export interface Stairs {
  /** The strip they stand on, the same on every floor. */
  foot: Rect;
  along: "x" | "z";
  /** Whether they go up towards more of that, or towards less. */
  up: 1 | -1;
  /** The wall they stand against: right, back or left. The other side is open. */
  wall: 1 | 2 | 3;
  /** How many steps a flight has, with the last one onto the floor above. */
  risers: number;
  /** The hole over them in every floor but the lowest. */
  well: Rect;
  /** Where somebody stands before the first step, and where they arrive. */
  start: Rect;
  end: Rect;
  /** Beside them, where somebody walks past. */
  aisle: Rect;
}

/** How wide stairs are, and how much floor is free before them, after them and beside them. */
export const WIDE = 1.06;
const BEFORE = 0.88, AFTER = 0.95, BESIDE = 0.98;
/** How high and deep a step is at most and at least, from comfortable to steep. */
const PITCHES = [[0.19, 0.265], [0.2, 0.24], [0.225, 0.215], [0.25, 0.195]];
/** The least a room upstairs needs. */
const LEAST = 2.05, TALL = 1.75, SLIM = 0.27, TOE = 0.16;

/** A rectangle from where it is along the stairs and across them. */
const rect = (along: "x" | "z", a0: number, a1: number, c0: number, c1: number): Rect => along === "x" ? { x0: a0, x1: a1, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: a0, z1: a1 };
const reach = (along: "x" | "z", { x0, x1, z0, z1 }: Rect) => along === "x" ? { a0: x0, a1: x1, c0: z0, c1: z1 } : { a0: z0, a1: z1, c0: x0, c1: x1 };

/** Every way that stairs of `rise` metres a floor fit into a room and into the floors above it, the most comfortable ones first. */
function* placesFor(room: Rect, inners: Rect[], rise: number, high: number): Generator<Stairs & { pitch: number }> {
  for (const [pitch, [most, tread]] of PITCHES.entries()) {
    const risers = Math.ceil(rise / most - 1e-6), long = (risers - 1) * tread;
    for (const wall of [3, 1, 2] as const) {
      const along = wall === 2 ? "x" : "z", all = [room, ...inners].map((inner) => reach(along, inner)), here = all[0], over = all.slice(1);
      // Against the wall of the room, or as near as the narrowest floor lets them.
      const side = wall === 1 ? Math.min(...all.map(({ c1 }) => c1)) - WIDE : Math.max(...all.map(({ c0 }) => c0)), far = side + WIDE;
      if (wall === 1 ? here.c1 - far > 0.2 : side - here.c0 > 0.2) continue;
      // Somebody passes between the stairs and the other side.
      if (wall === 1 ? side - here.c0 < 2.1 : here.c1 - far < 2.1) continue;
      const beside = (inner: ReturnType<typeof reach>) => wall === 1 ? side - inner.c0 : inner.c1 - far;
      if (over.some((inner) => beside(inner) < BESIDE)) continue;
      for (const up of [-1, 1] as const) {
        const low = Math.max(...over.map(({ a0 }) => a0)) + (up > 0 ? BEFORE : AFTER), top = Math.min(...over.map(({ a1 }) => a1)) - (up > 0 ? AFTER : BEFORE);
        const from = Math.max(low, here.a0 + (up > 0 ? BEFORE : 0)), to = Math.min(top, here.a1 - (up > 0 ? 0 : BEFORE)) - long;
        for (let at = from; at <= to + 1e-6; at += Math.max(0.1, (to - from) / 6 - 1e-6)) {
          const a0 = at, a1 = at + long, c0 = side, c1 = far;
          // The hole begins where a head would touch the ceiling.
          const free = Math.min(long - 0.4, (Math.floor((high - TALL) / (rise / risers)) - 1) * tread - SLIM - TOE);
          // Under a very low one it begins before the first step, where no other flight can start.
          if (free < (over.length > 1 ? 0 : -0.45)) continue;
          const well = up > 0 ? [a0 + free, a1] : [a0, a1 - free], past = wall === 1 ? [c0 - BESIDE, c0] : [c1, c1 + BESIDE];
          yield {
            along, up, wall, risers, pitch, foot: rect(along, a0, a1, c0, c1), well: rect(along, well[0], well[1], c0, c1),
            start: up > 0 ? rect(along, a0 - BEFORE, a0, c0, c1) : rect(along, a1, a1 + BEFORE, c0, c1), end: up > 0 ? rect(along, a1, a1 + AFTER, c0, c1) : rect(along, a0 - AFTER, a0, c0, c1),
            aisle: rect(along, up > 0 ? a0 - BEFORE : a0 - AFTER, up > 0 ? a1 + AFTER : a1 + BEFORE, past[0], past[1]),
          };
        }
      }
    }
  }
}

/** Where a way between two rooms can be, near `wish` (0 to 1 along the wall they share), or null. `door` asks for one no wider than a door. */
export function wayBetween(one: Rect, other: Rect, wish: number, taken: Rect[] = [], door = false): { from: 0 | 1; wall: 1 | 2; a: number; b: number } | null {
  for (const narrow of door ? [true] : taken.length ? [false, true] : [false]) for (const [from, [a, b]] of [[one, other], [other, one]].entries()) {
    const beside = Math.abs(b.x0 - a.x1 - HALF * 2) < 0.02, behind = Math.abs(a.z0 - b.z1 - HALF * 2) < 0.02;
    const low = beside ? Math.max(a.z0, b.z0) : Math.max(a.x0, b.x0), high = beside ? Math.min(a.z1, b.z1) : Math.min(a.x1, b.x1);
    if (!beside && !behind || high - low < (narrow ? 1.1 : 1.7)) continue;
    const edge = narrow ? 0.09 : 0.3, wide = Math.min(narrow ? 0.94 : behind ? 1.9 : 1.25, high - low - edge * 2), first = low + wide / 2 + edge, last = high - wide / 2 - edge, best = first + (last - first) * wish, spots = [best];
    if (taken.length) for (let at = first; at <= last + 1e-6; at += 0.1) spots.push(at);
    const line = beside ? a.x1 + HALF : a.z0 - HALF, free = (at: number) => {
      const from = at - wide / 2 - 0.04, to = at + wide / 2 + 0.04, zone: Rect = beside ? { x0: line - 0.75, x1: line + 0.75, z0: from, z1: to } : { x0: from, x1: to, z0: line - 0.75, z1: line + 0.75 };
      return !taken.some((rect) => meets(zone, rect));
    };
    const at = spots.filter(free).sort((p, q) => Math.abs(p - best) - Math.abs(q - best))[0];
    if (at !== undefined) return { from: from as 0 | 1, wall: beside ? 1 : 2, a: at - wide / 2, b: at + wide / 2 };
  }
  return null;
}

/** The rooms of a floor that stairs come up to: the landing first, with a door from it into every other one. Null where one couldn't be reached. */
export function roomsAt(frame: Frame, stairs: Stairs, goesOn: boolean): Rect[] | null {
  const { along, wall, foot, well } = stairs, across = along === "x" ? "z" : "x", inner = reach(along, innerOf(frame)), at = reach(along, foot), aisle = reach(along, stairs.aisle);
  const taken = [goesOn ? foot : well], open = wall === 1 ? -1 : 1;
  // The landing: the strip of the stairs and the way past them, with what is too narrow for a room of its own.
  const hall = { ...inner }, strips: { a0: number; a1: number; c0: number; c1: number }[] = [];
  for (const side of [-1, 1]) {
    const edge = side === open ? (side > 0 ? aisle.c1 : aisle.c0) : side > 0 ? at.c1 : at.c0, left = side > 0 ? inner.c1 - edge : edge - inner.c0;
    if (left < LEAST + HALF * 2) continue;
    // Behind the stairs a wall stands where they do. On the open side it can move to miss a window.
    const cut = side === open ? (side > 0 ? cutAt(frame, across, edge + HALF, inner.c1 - LEAST - HALF, edge + HALF) : cutAt(frame, across, inner.c0 + LEAST + HALF, edge - HALF, edge - HALF)) : clearOf(frame, side > 0 ? edge + HALF : edge - HALF, across) ? (side > 0 ? edge + HALF : edge - HALF) : null;
    if (cut === null) continue;
    if (side > 0) { hall.c1 = cut - HALF; strips.push({ ...inner, c0: cut + HALF }); } else { hall.c0 = cut + HALF; strips.push({ ...inner, c1: cut - HALF }); }
  }
  const rooms: Rect[] = [], back = (spot: typeof hall) => rect(along, spot.a0, spot.a1, spot.c0, spot.c1);
  if (!strips.length && hall.c1 - hall.c0 > 3.4) return [back(hall)];
  // What lies past the ends of the stairs can be a small room.
  const narrow = strips.length > 0 && hall.c1 - hall.c0 > 1.85 && hall.c1 - hall.c0 < 3.6;
  if (narrow) for (const side of [-1, 1]) {
    const edge = side > 0 ? aisle.a1 : aisle.a0, left = side > 0 ? inner.a1 - edge : edge - inner.a0;
    if (left < 1.75 + HALF * 2) continue;
    const cut = side > 0 ? cutAt(frame, along, edge + HALF, inner.a1 - 1.75 - HALF, edge + HALF) : cutAt(frame, along, inner.a0 + 1.75 + HALF, edge - HALF, edge - HALF);
    if (cut === null) continue;
    const spot = side > 0 ? { ...hall, a0: cut + HALF } : { ...hall, a1: cut - HALF };
    if (!wayBetween(back(side > 0 ? { ...hall, a1: cut - HALF } : { ...hall, a0: cut + HALF }), back(spot), 0.5, taken, true)) continue;
    if (side > 0) hall.a1 = cut - HALF; else hall.a0 = cut + HALF;
    rooms.push(back(spot));
  }
  for (const strip of strips) {
    const long = strip.a1 - strip.a0, deep = strip.c1 - strip.c0;
    let parts: Rect[] | null = null;
    for (let count = Math.min(4, Math.max(1, Math.floor(long / (deep < 3 ? 3.2 : 2.6)))); count > 0 && !parts; count--) {
      const cuts: number[] = [];
      for (let i = 1; i < count; i++) {
        // The first one is bigger than the others.
        const wish = strip.a0 + long * (count === 2 ? 0.58 : i / count), cut = cutAt(frame, along, Math.max(strip.a0, cuts[i - 2] ?? strip.a0) + LEAST + HALF, strip.a1 - LEAST - HALF, wish);
        if (cut === null) break;
        cuts.push(cut);
      }
      if (cuts.length < count - 1) continue;
      const edges = [strip.a0 - HALF, ...cuts, strip.a1 + HALF], tried = edges.slice(1).map((edge, i) => back({ ...strip, a0: edges[i] + HALF, a1: edge - HALF }));
      if (tried.every((part) => wayBetween(back(hall), part, 0.5, taken, true))) parts = tried;
    }
    if (!parts) return null;
    rooms.push(...parts);
  }
  return [back(hall), ...rooms];
}

/** The holes in the outer wall that stairs stand in front of, on a floor where a flight begins. */
function behind(frame: Frame, { foot, wall, along }: Stairs) {
  const inner = innerOf(frame), gap = wall === 1 ? inner.x1 - foot.x1 : wall === 3 ? foot.x0 - inner.x0 : foot.z0 - inner.z0;
  if (gap > 0.25) return [];
  const { a0, a1 } = reach(along, foot);
  return frame.windows[wall].filter(({ u0, u1 }) => {
    const [a, b] = wall === 1 ? [frame.z + frame.d / 2 - u1, frame.z + frame.d / 2 - u0] : wall === 3 ? [frame.z - frame.d / 2 + u0, frame.z - frame.d / 2 + u1] : [frame.x + frame.w / 2 - u1, frame.x + frame.w / 2 - u0];
    return a < a1 + 0.1 && b > a0 - 0.1;
  });
}

/**
 * Stairs from the room behind the front door to every floor of a building, and the rooms up there. `reached` says
 * whether the other rooms of the street floor still can be. Null for a building without a second floor, or without
 * the space. A wall with stairs along it has no windows there.
 */
export function stairsIn(frame: Frame, room: Rect, door: Rect, reached: (taken: Rect[]) => boolean): { stairs: Stairs; floors: Rect[][] } | null {
  const up = frame.up ?? [];
  if (!up.length) return null;
  const rise = up[0].floor - frame.floor, high = frame.ceiling - frame.floor;
  let best: { stairs: Stairs; floors: Rect[][]; cost: number } | null = null;
  for (const { pitch, ...stairs } of placesFor(room, up.map(innerOf), rise, high)) {
    // No later one can be better.
    if (best && best.cost <= pitch * 2 - 10) break;
    if (meets(stairs.foot, door) || !reached([stairs.foot, stairs.start])) continue;
    const floors = up.map((level, i) => roomsAt(level, stairs, i < up.length - 1));
    if (floors.some((rooms) => !rooms)) continue;
    const lost = [frame, ...up.slice(0, -1)].reduce((sum, level) => sum + behind(level, stairs).length, 0), count = Math.min(...floors.map((rooms) => rooms!.length));
    // Whoever comes in sees where they begin.
    const { start } = stairs, away = Math.hypot((start.x0 + start.x1 - door.x0 - door.x1) / 2, (start.z0 + start.z1 - door.z0 - door.z1) / 2);
    const cost = pitch * 2 + lost * 1.2 - Math.min(5, count) * 2 + away * 0.12;
    if (!best || cost < best.cost - 1e-6) best = { stairs, floors: floors as Rect[][], cost };
  }
  if (!best) return null;
  for (const level of [frame, ...up.slice(0, -1)]) {
    const gone = behind(level, best.stairs);
    level.windows[best.stairs.wall] = level.windows[best.stairs.wall].filter((hole) => !gone.includes(hole));
  }
  return best;
}

/** Where step `i` of a flight is along its foot. The first one is 0. */
export function stepAt({ along, up, foot, risers }: Stairs, i: number): Rect {
  const { a0, a1, c0, c1 } = reach(along, foot), tread = (a1 - a0) / (risers - 1);
  return up > 0 ? rect(along, a0 + tread * i, a0 + tread * (i + 1), c0, c1) : rect(along, a1 - tread * (i + 1), a1 - tread * i, c0, c1);
}

/** The open edges of the hole in a floor, where a rail keeps people from falling: along the stairs, and over their first steps, unless the next ones begin there. */
export function railsOf({ along, up, wall, well }: Stairs, goesOn: boolean): Rect[] {
  const { a0, a1, c0, c1 } = reach(along, well), t = 0.05, side = wall === 1 ? [c0 - t, c0] : [c1, c1 + t];
  return [rect(along, a0, a1, side[0], side[1]), ...(goesOn ? [] : [up > 0 ? rect(along, a0 - t, a0, c0, c1) : rect(along, a1, a1 + t, c0, c1)])];
}
