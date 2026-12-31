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

/** A room upstairs. `from` is the one whose door leads into it, counted from the landing. */
export interface UpRoom extends Rect { from: number; use?: "home" | "bedroom" | "bath" }

/** How wide stairs are, and how much floor is free before them, after them and beside them. */
export const WIDE = 1.06;
/** How many floors stairs go up at most. */
const MOST = 6;
const BEFORE = 0.88, AFTER = 0.95, BESIDE = 0.98;
/** How high and deep a step is at most and at least, from comfortable to steep. */
const PITCHES = [[0.19, 0.265], [0.2, 0.24], [0.225, 0.215], [0.25, 0.195]];
/** The least a room upstairs needs. */
const LEAST = 2.05, TALL = 1.75, SLIM = 0.27, TOE = 0.16;

/** A rectangle from where it is along the stairs and across them. */
const rect = (along: "x" | "z", a0: number, a1: number, c0: number, c1: number): Rect => along === "x" ? { x0: a0, x1: a1, z0: c0, z1: c1 } : { x0: c0, x1: c1, z0: a0, z1: a1 };
const reach = (along: "x" | "z", { x0, x1, z0, z1 }: Rect) => along === "x" ? { a0: x0, a1: x1, c0: z0, c1: z1 } : { a0: z0, a1: z1, c0: x0, c1: x1 };

/** Every way that stairs fit into a room and into the floors above it, the most comfortable ones first. `levels` says how far up each flight goes and how high the ceiling over it is, and `least` how much floor is left beside them. */
function* placesFor(room: Rect, inners: Rect[], levels: { rise: number; high: number }[], least: number): Generator<Stairs & { pitch: number }> {
  for (const [pitch, [most, tread]] of PITCHES.entries()) {
    const risers = Math.ceil(Math.max(...levels.map(({ rise }) => rise)) / most - 1e-6), long = (risers - 1) * tread;
    for (const wall of [3, 1, 2] as const) {
      const along = wall === 2 ? "x" : "z", all = [room, ...inners].map((inner) => reach(along, inner)), here = all[0], over = all.slice(1);
      // Against the wall of the room, or as near as the narrowest floor lets them.
      const side = wall === 1 ? Math.min(...all.map(({ c1 }) => c1)) - WIDE : Math.max(...all.map(({ c0 }) => c0)), far = side + WIDE;
      if (wall === 1 ? here.c1 - far > 0.2 : side - here.c0 > 0.2) continue;
      // Somebody passes between the stairs and the other side.
      if (wall === 1 ? side - here.c0 < least : here.c1 - far < least) continue;
      const beside = (inner: ReturnType<typeof reach>) => wall === 1 ? side - inner.c0 : inner.c1 - far;
      if (over.some((inner) => beside(inner) < BESIDE)) continue;
      for (const up of [-1, 1] as const) {
        const low = Math.max(...over.map(({ a0 }) => a0)) + (up > 0 ? BEFORE : AFTER), top = Math.min(...over.map(({ a1 }) => a1)) - (up > 0 ? AFTER : BEFORE);
        const from = Math.max(low, here.a0 + (up > 0 ? BEFORE : 0)), to = Math.min(top, here.a1 - (up > 0 ? 0 : BEFORE)) - long;
        for (let at = from; at <= to + 1e-6; at += Math.max(0.2, (to - from) / 3 - 1e-6)) {
          const a0 = at, a1 = at + long, c0 = side, c1 = far;
          // The hole begins where a head would touch the ceiling.
          const free = Math.min(long - 0.4, ...levels.map(({ rise, high }) => (Math.floor((high - TALL) / (rise / risers)) - 1) * tread - SLIM - TOE));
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

/** Divides one home of a block: a living room with a kitchen at the door, and behind it a bedroom and a bath where there is space. */
function homeIn(frame: Frame, along: "x" | "z", part: Rect, side: number, from: number): UpRoom[] {
  const across = along === "x" ? "z" : "x", { a0, a1, c0, c1 } = reach(along, part), whole: UpRoom[] = [{ ...part, from: 0, use: "home" }];
  if (c1 - c0 < 5.4) return whole;
  const near = side > 0 ? c0 : c1, wish = near + side * (c1 - c0) * 0.56, cut = cutAt(frame, across, c0 + 2.6, c1 - 2.6, wish);
  if (cut === null) return whole;
  const living = rect(along, a0, a1, side > 0 ? c0 : cut + HALF, side > 0 ? cut - HALF : c1), rest = { a0, a1, c0: side > 0 ? cut + HALF : c0, c1: side > 0 ? c1 : cut - HALF };
  const split = a1 - a0 > 4.7 ? cutAt(frame, along, a0 + LEAST, a1 - LEAST, a0 + (a1 - a0) * (a0 + a1 > 2 * frame.z ? 0.38 : 0.62)) : null, back = (spot: typeof rest) => rect(along, spot.a0, spot.a1, spot.c0, spot.c1);
  const inner = split === null ? [back(rest)] : [back({ ...rest, a1: split - HALF }), back({ ...rest, a0: split + HALF })].sort((p, q) => (q.x1 - q.x0) * (q.z1 - q.z0) - (p.x1 - p.x0) * (p.z1 - p.z0));
  if (!inner.every((room) => wayBetween(living, room, 0.5, [], true))) return whole;
  return [{ ...living, from: 0, use: "home" }, ...inner.map((room, i): UpRoom => ({ ...room, from, use: i ? "bath" : "bedroom" }))];
}

/** The rooms of a floor that stairs come up to: the landing first, with a door from it into the others. In a block, `homes`, those are whole flats. Null where one couldn't be reached. */
export function roomsAt(frame: Frame, stairs: Stairs, goesOn: boolean, homes = false): UpRoom[] | null {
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
  if (!strips.length && hall.c1 - hall.c0 > 3.4) return [{ ...back(hall), from: 0 }];
  // What lies past the ends of the stairs can be a small room.
  const narrow = !homes && strips.length > 0 && hall.c1 - hall.c0 > 1.85 && hall.c1 - hall.c0 < 3.6;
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
  const flats: UpRoom[] = [];
  for (const strip of strips) {
    const long = strip.a1 - strip.a0, deep = strip.c1 - strip.c0;
    let parts: Rect[] | null = null;
    for (let count = homes ? long > 9.4 ? 2 : 1 : Math.min(4, Math.max(1, Math.floor(long / (deep < 3 ? 3.2 : 2.6)))); count > 0 && !parts; count--) {
      const cuts: number[] = [];
      for (let i = 1; i < count; i++) {
        // The first one is bigger than the others.
        const wish = strip.a0 + long * (count === 2 && !homes ? 0.58 : i / count), cut = cutAt(frame, along, Math.max(strip.a0, cuts[i - 2] ?? strip.a0) + LEAST + HALF, strip.a1 - LEAST - HALF, wish);
        if (cut === null) break;
        cuts.push(cut);
      }
      if (cuts.length < count - 1) continue;
      const edges = [strip.a0 - HALF, ...cuts, strip.a1 + HALF], tried = edges.slice(1).map((edge, i) => back({ ...strip, a0: edges[i] + HALF, a1: edge - HALF }));
      if (tried.every((part) => wayBetween(back(hall), part, 0.5, taken, true))) parts = tried;
    }
    if (!parts) return null;
    if (homes) for (const part of parts) flats.push(...homeIn(frame, along, part, strip.c0 > hall.c0 ? 1 : -1, flats.length + 1));
    else rooms.push(...parts);
  }
  return [{ ...back(hall), from: 0 }, ...rooms.map((room) => ({ ...room, from: 0 })), ...flats];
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

/** The small house on a flat roof that the last flight comes up into. Its door is straight ahead, or beside the last step where the edge of the roof is near. */
export function headOn(roof: Frame, stairs: Stairs, deck: number): Frame {
  const { along, up, wall, well, end } = stairs, thick = 0.2, all = [well, end], x0 = Math.min(...all.map((spot) => spot.x0)) - thick, x1 = Math.max(...all.map((spot) => spot.x1)) + thick, z0 = Math.min(...all.map((spot) => spot.z0)) - thick, z1 = Math.max(...all.map((spot) => spot.z1)) + thick;
  const inner = reach(along, innerOf(roof)), last = reach(along, end), ahead = up > 0 ? inner.a1 - last.a1 : last.a0 - inner.a0, floor = deck + 0.02;
  // Counted from the left end of each wall, seen from outside.
  const face = ahead > 1.4 ? (along === "z" ? (up > 0 ? 0 : 2) : up > 0 ? 1 : 3) : along === "z" ? (wall === 1 ? 3 : 1) : 0, half = 0.51, middle = { x: (end.x0 + end.x1) / 2, z: (end.z0 + end.z1) / 2 };
  const u = [middle.x - x0, z1 - middle.z, x1 - middle.x, middle.z - z0][face], wide = ahead > 1.4 ? half : Math.min(half, AFTER / 2 - 0.02);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, thick, floor, ceiling: floor + 2.35, doors: [{ wall: face as 0 | 1 | 2 | 3, u0: u - wide, u1: u + wide, v0: floor, v1: floor + 2.1, kind: "leaf", real: true }], windows: [[], [], [], []] };
}

/**
 * Stairs from the room behind the front door to every floor of a building, and the rooms up there. `reached` says
 * whether the other rooms of the street floor still can be. Null for a building without a second floor, or without
 * the space. A wall with stairs along it has no windows there. A block has `homes` around its landings.
 */
export function stairsIn(frame: Frame, room: Rect, door: Rect, reached: (taken: Rect[]) => boolean, homes = false): { stairs: Stairs; floors: UpRoom[][] } | null {
  // Nobody climbs higher than this, and onto the roof only from the floor under it.
  const up = (frame.up ?? []).slice(0, MOST);
  if (!up.length) return null;
  const below = [frame, ...up], tops = [...up.map(({ floor }) => floor), ...(frame.deck === undefined || frame.up!.length > MOST ? [] : [frame.deck + 0.02])], levels = tops.map((top, i) => ({ rise: top - below[i].floor, high: below[i].ceiling - below[i].floor }));
  let best: { stairs: Stairs; floors: UpRoom[][]; cost: number } | null = null;
  for (const { pitch, ...stairs } of placesFor(room, up.map(innerOf), levels, homes ? BESIDE : 2.1)) {
    // No later one can be better.
    if (best && best.cost <= pitch * 2 - 10) break;
    if (meets(stairs.foot, door) || !reached([stairs.foot, stairs.start])) continue;
    const first = roomsAt(up[0], stairs, tops.length > 1, homes);
    if (!first) continue;
    const lost = below.slice(0, tops.length).reduce((sum, level) => sum + behind(level, stairs).length, 0);
    // Whoever comes in sees where they begin.
    const { start } = stairs, away = Math.hypot((start.x0 + start.x1 - door.x0 - door.x1) / 2, (start.z0 + start.z1 - door.z0 - door.z1) / 2);
    const costs = (count: number) => pitch * 2 + lost * 1.2 - Math.min(5, count) * 2 + away * 0.12, better = (count: number) => !best || costs(count) < best.cost - 1e-6, floors = [first];
    // The floors above are only worked out where they could make this the best place.
    while (floors.length < up.length && better(Math.min(...floors.map(({ length }) => length)))) {
      const rooms = roomsAt(up[floors.length], stairs, floors.length < tops.length - 1, homes);
      if (!rooms) break;
      floors.push(rooms);
    }
    const count = Math.min(...floors.map(({ length }) => length));
    if (floors.length === up.length && better(count)) best = { stairs, floors, cost: costs(count) };
  }
  if (!best) return null;
  for (const level of below.slice(0, tops.length)) {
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
