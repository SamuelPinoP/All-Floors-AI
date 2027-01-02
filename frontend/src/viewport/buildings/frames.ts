import { SHOPS, wordWidth } from "./lettering";
import { dice, type Plan } from "./plan";

/** A hole in a wall: metres along it from its left end, seen from outside, and up from the building's foot. */
export interface Hole {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** There is a real room behind it (rooms.ts). Other windows show a painted one. */
  real?: boolean;
}

/** A way into a building, or out onto its roof. Those of the street floor are in its front wall. */
export interface Doorway extends Hole {
  /** Front, right, back or left. Metres along it are counted from its left end, seen from outside. */
  wall?: 0 | 1 | 2 | 3;
  /** What closes it: a leaf on hinges, glass doors, or a gate that goes up. */
  kind: "leaf" | "glass" | "gate" | "lift";
}

/** The street floor of a building: where its outer walls stand and what is cut out of them. */
export interface Frame {
  /** The middle of its outer walls, and how wide and deep they stand. */
  x: number;
  z: number;
  w: number;
  d: number;
  /** How far in the rooms begin. */
  thick: number;
  floor: number;
  ceiling: number;
  doors: Doorway[];
  /** The windows of the front, the right side, the back and the left. */
  windows: [Hole[], Hole[], Hole[], Hole[]];
  /** The floors above it, from the second up, for a building that can have stairs. */
  up?: Frame[];
  /** How high its flat roof is, for one that stairs can lead onto. */
  deck?: number;
}

const none = (): Frame["windows"] => [[], [], [], []];

/** Which of the kinds of house it is, or null for one with walls someone asked for, and how steep each one's roof is. */
export function houseKind(plan: Plan): number | null {
  const roll = dice(plan.seed);
  roll.roll();
  roll.roll();
  return plan.wall ? null : Math.floor(roll.roll() * STEEP.length);
}
const STEEP = [1.05, 1.1, 0.9, 0.85, 0.75];
/** The lowest that a floor of a house is, from one to the next. */
const LOWEST = 2.55;

export function houseFrame(plan: Plan) {
  const kind = houseKind(plan), steep = plan.spooky ? 1.35 : kind === null ? 0.95 : STEEP[kind], over = Math.min(0.45, Math.min(plan.width, plan.depth * 1.5) * 0.05), porch = plan.door ? Math.min(0.75, plan.depth * 0.12) : 0;
  const w = plan.width - over * 2, d = plan.depth - over * 2 - porch * 0.6, z = -porch * 0.3;
  const alongX = plan.roof === "hip" || w >= d * 0.92, span = plan.roof === "hip" ? Math.min(w, d) : alongX ? d : w;
  let rise = plan.roof === "flat" ? 0 : Math.max(Math.min(0.8, plan.height * 0.16), Math.min(span / 2 * (plan.roof === "hip" ? 0.72 : steep), plan.height * 0.5, plan.height - 2.7));
  // A house with a second floor has a flatter roof rather than only an attic, where that is enough to stand up in both.
  const flatter = plan.height - 0.32 - LOWEST * 2;
  if (rise && plan.floors > 1 && Math.round((plan.height - rise - 0.32) / 2.85) < 2 && flatter > Math.max(1.2, span / 2 * (plan.roof === "hip" ? 0.32 : 0.38))) rise = flatter;
  const eave = plan.height - rise, step = Math.min(0.32, eave * 0.08);
  const storeys = Math.max(1, Math.min(plan.floors, Math.round((eave - step) / 2.85))), tall = (eave - step) / storeys;
  // Old houses have tall, narrow windows.
  const high = plan.spooky ? Math.min(2.4, tall * 0.54) : Math.min(1.35, tall * 0.46), wide = Math.min(plan.spooky ? 1.05 : 1.25, w / plan.columns * 0.5), doorBay = Math.floor(plan.columns / 2), low = step + Math.min(0.92, tall * 0.33);
  const roll = dice(plan.seed * 41 + 3), windows = none(), doors: Doorway[] = [];
  const bays = (face: number) => face % 2 === 0 ? plan.columns : Math.max(1, Math.round(d / 4.2));
  for (let face = 0; face < 4; face++) for (let bay = 0; bay < bays(face); bay++) {
    const u = (face % 2 ? d : w) * (bay + 0.5) / bays(face);
    if (face === 0 && plan.door && bay === doorBay) doors.push({ u0: u - 0.56, v0: step, u1: u + 0.56, v1: step + Math.min(2.15, tall - 0.2), kind: "leaf" });
    else if (face !== 3 || !roll.chance(0.3)) windows[face].push({ u0: u - wide / 2, v0: low, u1: u + wide / 2, v1: low + high });
  }
  const up = Array.from({ length: storeys - 1 }, (_, i): Frame => {
    const floor = step + (i + 1) * tall, holes = none();
    for (let face = 0; face < 4; face++) for (let bay = 0; bay < bays(face); bay++) {
      const u = (face % 2 ? d : w) * (bay + 0.5) / bays(face), v0 = floor + low - step;
      if (face !== 3 || !roll.chance(0.3)) holes[face].push({ u0: u - wide / 2, v0, u1: u + wide / 2, v1: v0 + high });
    }
    return { x: 0, z, w, d, thick: 0.24, floor, ceiling: floor + tall - 0.1, doors: [], windows: holes };
  });
  return { x: 0, z, w, d, thick: 0.24, floor: step, ceiling: step + tall - 0.1, doors, windows, up, over, porch, alongX, span, rise, eave, step, storeys, tall, high, wide, bays };
}

export function villaFrame(plan: Plan) {
  const floors = plan.floors, parapet = Math.min(0.45, plan.height * 0.09), tall = (plan.height - parapet) / floors, porch = plan.door ? Math.min(1.1, plan.depth * 0.16) : 0.3;
  const w = plan.width - 0.3, d = plan.depth - porch, z = -porch / 2 + 0.1, windows = none(), doors: Doorway[] = [], top = floors === 1;
  const bays = (face: number, width: number) => face % 2 === 0 ? plan.columns : Math.max(1, Math.round(width / 5)), entrance = plan.door ? Math.floor(plan.columns / 2) : -1;
  for (let face = 0; face < 4; face++) {
    const width = face % 2 ? d : w, count = bays(face, width), bay = width / count;
    for (let i = 0; i < count; i++) {
      const u = bay * (i + 0.5);
      if (face === 0 && i === entrance) doors.push({ u0: u - Math.min(0.65, bay * 0.4), v0: 0.02, u1: u + Math.min(0.65, bay * 0.4), v1: Math.min(2.4, tall - 0.3), kind: "leaf" });
      // Glass ends where the rooms do, or a wall would stand behind it.
      else windows[face].push(face % 2 === 0 ? { u0: Math.max(0.36, u - bay * 0.41), v0: 0.06, u1: Math.min(width - 0.36, u + bay * 0.41), v1: tall - (top ? 0.35 : 0.42) }
        : { u0: u - Math.min(1.1, bay * 0.3), v0: tall * 0.42, u1: u + Math.min(1.1, bay * 0.3), v1: tall - 0.45 });
    }
  }
  // The upper floors hang over the lowest one, and step in on one side.
  const roll = dice(plan.seed * 13 + 5), inset = w * 0.14, ahead = 0.55;
  roll.roll();
  const left = roll.chance(0.5), fw = w - inset, fd = d + ahead * 0.6;
  const up = Array.from({ length: floors - 1 }, (_, i): Frame => {
    const v = (i + 1) * tall, holes = none(), last = i === floors - 2;
    for (let face = 0; face < 4; face++) {
      const width = face % 2 ? fd : fw, count = bays(face, width), bay = width / count, big = face % 2 === 0;
      for (let j = 0; j < count; j++) {
        const u = bay * (j + 0.5);
        holes[face].push(big ? { u0: Math.max(0.36, u - bay * 0.41), v0: v + 0.35, u1: Math.min(width - 0.36, u + bay * 0.41), v1: v + tall - (last ? 0.35 : 0.42) } : { u0: u - Math.min(1.1, bay * 0.3), v0: v + tall * 0.42, u1: u + Math.min(1.1, bay * 0.3), v1: v + tall - 0.45 });
      }
    }
    return { x: (left ? 1 : -1) * inset / 2, z: z + ahead * 0.5, w: fw, d: fd, thick: 0.3, floor: v + 0.02, ceiling: v + tall - 0.18, doors: [], windows: holes };
  });
  return { x: 0, z, w, d, thick: 0.3, floor: 0.02, ceiling: tall - 0.18, doors, windows, up, floors, parapet, tall, porch, bays };
}

/** The part of a shop front that is its door, and the glass beside it. */
export function shopHoles({ u0, u1 }: Hole, street: number, door: boolean): { door: Hole | null; glass: Hole } {
  const top = street - 0.75, enter = door ? Math.min(1.1, (u1 - u0) * 0.3) : 0;
  return { door: door ? { u0, v0: 0.02, u1: u0 + Math.max(enter, 0.95), v1: top } : null, glass: { u0: u0 + (door ? Math.max(enter, 0.95) + 0.12 : 0), v0: 0.5, u1, v1: top } };
}

/** A shop: metres along the front from its left end, the bay its door is in, and the name on its sign. */
export interface Shop { from: number; to: number; door: number; name: string }

/** Whether bay `i` of a wall of flats has a glass door to a balcony on that floor. Its walls differ in a pattern of their own. */
export function opensAt(pattern: number, face: number, i: number, bays: number, floor: number): boolean {
  const mirrored = Math.min(i, bays - 1 - i);
  return face % 2 === 0 && (pattern === 0 ? mirrored % 2 === 0 : pattern === 1 ? mirrored > 0 || bays < 3 : (mirrored + floor) % 2 === 0);
}

export function flatsFrame(plan: Plan) {
  const classic = plan.roof !== "flat", over = classic ? 0.5 : 0, reach = 1.25, w = plan.width - over * 2, d = plan.depth - over * 2 - reach, z = -reach / 2 + 0.1;
  const rise = classic ? Math.min(3.4, Math.min(w, d) * 0.26, plan.height * 0.2) : 0, parapet = classic ? 0 : 0.95;
  const eave = plan.height - rise - parapet, street = plan.floors > 3 ? Math.max(Math.min(2.95, eave / 2), Math.min(3.9, eave / plan.floors * 1.25)) : eave / plan.floors, tall = plan.floors > 1 ? (eave - street) / (plan.floors - 1) : eave;
  const bays = plan.columns, bay = w / bays, lobby = plan.door ? Math.floor(bays / 2) : -1, shops = plan.floors >= 5 || dice(plan.seed * 19 + 11).chance(0.5);
  const windows = none(), doors: Doorway[] = [], trade: Shop[] = [], half = Math.max(0.6, Math.min(1.1, bay * 0.36));
  // Every shop has a door of its own, and takes the bay beside it when that has none.
  const doored = new Set<number>();
  for (const [from, to] of [[0, lobby < 0 ? bays : lobby], [lobby + 1, bays]]) if (shops && (lobby >= 0 || from === 0)) for (let i = from; i < to; i += 2) {
    const names = SHOPS.filter((name) => wordWidth(name, 0.3) < bay - 0.9 && !trade.some((shop) => shop.name === name));
    doored.add(i);
    trade.push({ from: bay * i, to: bay * Math.min(to, i + 2), door: i, name: names.length ? dice(plan.seed * 23 + i).pick(names) : "" });
  }
  for (let i = 0; i < bays; i++) {
    const u = bay * i;
    if (i === lobby) doors.push({ u0: u + bay / 2 - half, v0: 0.02, u1: u + bay / 2 + half, v1: Math.min(street - 0.7, 3), kind: "glass" });
    else if (shops) {
      const { door, glass } = shopHoles({ u0: u + 0.3, v0: 0.02, u1: u + bay - 0.3, v1: street - 0.75 }, street, doored.has(i));
      if (door) doors.push({ ...door, kind: "glass" });
      windows[0].push(glass);
    } else windows[0].push({ u0: u + bay / 2 - 0.7, v0: 1.05, u1: u + bay / 2 + 0.7, v1: street - 0.75 });
  }
  // Which windows of the upper floors are wide enough for a balcony. The dice are those of the walls outside (raiseApartments).
  const roll = dice(plan.seed * 17 + 3);
  for (let i = (classic ? 0 : 3) + (plan.wall ? 0 : 1) + 1; i > 0; i--) roll.roll();
  const pattern = roll.pick([0, 1, 2]);
  const up = Array.from({ length: plan.floors - 1 }, (_, i): Frame => {
    const v = street + i * tall, holes = none();
    for (let face = 0; face < 4; face++) {
      const width = face % 2 ? d : w, count = face % 2 ? Math.max(2, Math.round(width / 3.6)) : bays, bay = width / count;
      for (let j = 0; j < count; j++) {
        const opens = opensAt(pattern, face, j, count, i + 1), u = bay * (j + 0.5), half = opens ? Math.min(1.35, bay * 0.38) : Math.min(0.85, bay * 0.3);
        holes[face].push({ u0: u - half, v0: v + (opens ? 0.06 : Math.min(0.9, tall * 0.32)), u1: u + half, v1: v + tall - (classic ? 0.45 : 0.38) });
      }
    }
    return { x: 0, z, w, d, thick: 0.28, floor: v + 0.02, ceiling: v + tall - 0.2, doors: [], windows: holes };
  });
  return { x: 0, z, w, d, thick: 0.28, floor: 0.02, ceiling: street - 0.25, doors, windows, up, ...(classic ? {} : { deck: eave }), pattern, reach, rise, parapet, eave, street, tall, bay, lobby, shops, trade };
}

/** A stretch of a tower that is as wide all the way up, from `from` to `to` metres. */
export interface Tier { w: number; d: number; from: number; to: number; storeys: number }

/** The floors of an office between the street floor and the roof, and the one that has desks and people's things in it. */
function glassFloors(plan: Plan, street: number, step: number, top: number): { tiers: Tier[]; office: Frame } {
  const storeys = Math.max(1, Math.round((top - street) / step)), tall = (top - street) / storeys, w = plan.width - 1.2, d = plan.depth - 1.2;
  let level = Math.max(0, Math.round(storeys * 0.7) - 1);
  // Machines are on that one (raiseOffice).
  if (storeys > 14 && level === Math.floor(storeys * 0.55)) level++;
  const v = street + level * tall, windows = none();
  for (let face = 0; face < 4; face++) {
    const width = face % 2 ? d : w, count = Math.max(3, Math.round(width / 1.5)), pitch = width / count;
    for (let from = 0; from < count; from += 3) windows[face].push({ u0: Math.max(0.36, from * pitch + 0.05), v0: v + 0.5, u1: Math.min(width - 0.36, Math.min(count, from + 3) * pitch - 0.05), v1: v + tall - 0.32 });
  }
  return { tiers: [{ w, d, from: street, to: top, storeys }], office: { x: 0, z: 0, w, d, thick: 0.3, floor: v + 0.02, ceiling: v + tall - 0.25, doors: [], windows } };
}

/** The same for a tower that gets slimmer as it climbs. Its office is under the first step back. */
function tiersOf(plan: Plan, street: number, step: number, top: number): { tiers: Tier[]; office: Frame } {
  const rest = plan.floors - street / step, shares = plan.height > 55 ? [0.5, 0.3, 0.2] : [0.62, 0.38];
  let v = street;
  const tiers = shares.map((share, i): Tier => {
    const to = v + (top - street) * share, tier = { w: (plan.width - 0.4) * (1 - i * 0.15), d: (plan.depth - 0.4) * (1 - i * 0.15), from: v, to, storeys: Math.max(1, Math.round(rest * share)) };
    v = to;
    return tier;
  });
  const [{ w, d, to, storeys }] = tiers, tall = (to - street) / storeys, low = to - tall, windows = none();
  for (let face = 0; face < 4; face++) {
    const width = face % 2 ? d : w, bays = Math.max(2, Math.round(width / 3.1)), bay = width / bays;
    for (let i = 0; i < bays; i++) windows[face].push({ u0: bay * (i + 0.2), v0: low + tall * 0.24, u1: bay * (i + 0.8), v1: low + tall * 0.9 });
  }
  return { tiers, office: { x: 0, z: 0, w, d, thick: 0.34, floor: low + 0.02, ceiling: low + tall - 0.12, doors: [], windows } };
}

/** The glass street floor under an office or a tower, `tall` metres high. */
export function lobbyFrame(plan: Plan) {
  const crown = plan.look === "tower" ? Math.min(10, plan.height * 0.12) : plan.height > 24 ? Math.min(9, plan.height * 0.1) : 1.2, top = plan.height - crown, step = top / plan.floors;
  const tall = plan.look === "tower" ? Math.min(step * 1.8, 6) : Math.min(step * 2, 6.2), w = plan.width - 0.2, d = plan.depth - 0.2, windows = none(), doors: Doorway[] = [];
  const holes = [0, 1, 2, 3].map((face) => {
    const width = face % 2 ? d : w, count = Math.max(width < 5 ? 1 : 2, Math.round(width / 5)), bay = width / count;
    return Array.from({ length: count }, (_, i): Hole => ({ u0: bay * i + 0.45, v0: 0.05, u1: bay * (i + 1) - 0.45, v1: tall - 0.7 }));
  });
  holes.forEach((list, face) => list.forEach((hole, i) => {
    if (face !== 0 || !plan.door || i !== Math.floor(list.length / 2)) { windows[face].push(hole); return; }
    const mid = (hole.u0 + hole.u1) / 2, half = Math.min(1.1, (hole.u1 - hole.u0) / 2);
    const door: Doorway = { u0: mid - half, v0: 0.05, u1: mid + half, v1: Math.min(2.7, tall - 0.9), kind: "glass" };
    doors.push(door);
    windows[0].push(...[{ ...hole, u1: door.u0 }, { ...hole, u0: door.u1 }, { u0: door.u0, u1: door.u1, v0: door.v1, v1: hole.v1 }].filter(({ u0, u1, v0, v1 }) => u1 - u0 > 0.1 && v1 - v0 > 0.1));
  }));
  const { tiers, office } = plan.look === "tower" ? tiersOf(plan, tall, step, top) : glassFloors(plan, tall, step, top);
  return { x: 0, z: 0, w, d, thick: 0.42, floor: 0.05, ceiling: tall - 0.4, doors, windows, crown, top, step, tall, holes, tiers, office };
}

export function hallFrame(plan: Plan) {
  // A small one stands closer to the edge of its plot.
  const inset = Math.min(1, plan.depth * 0.1), w = plan.width - 0.8 * inset, d = plan.depth - 1.4 * inset, z = -0.3 * inset, alongX = w >= d, span = alongX ? d : w, flat = plan.roof === "flat";
  const rise = flat ? 0 : Math.min(span / 2 * 0.36, plan.height * 0.3, Math.max(0.2, plan.height - 2.4)), eave = plan.height - rise - (flat ? Math.min(0.8, plan.height * 0.2) : 0), foot = Math.min(1.3, eave * 0.25);
  // One band of high windows, or as many rows as someone asked for.
  const row = (eave - 0.5) / Math.max(plan.rows, 1), high = plan.rows > 1 ? Math.min(2.2, row * 0.62) : Math.min(1.5, eave * 0.18), light = eave - high - 0.5;
  const windows = none(), doors: Doorway[] = [], baysOn = (face: number) => (plan.rows > 1 && face % 2 === 0 ? plan.columns : Math.max((face % 2 ? d : w) < 5 ? 1 : 2, Math.round((face % 2 ? d : w) / 5)));
  for (let face = 0; face < 4; face++) {
    const width = face % 2 ? d : w, bays = baysOn(face), bay = width / bays, edge = Math.min(0.5, bay * 0.18);
    for (let i = 0; i < bays; i++) {
      const u = bay * i, gated = face === 0 && plan.door && (bays < 3 || i % 2 === 0), gate = Math.min(4.4, Math.max(plan.rows > 1 ? row - 0.4 : light - 0.35, Math.min(2.3, eave - 0.3)));
      if (gated) doors.push({ u0: u + bay / 2 - Math.min(1.9, bay * 0.38), v0: 0.02, u1: u + bay / 2 + Math.min(1.9, bay * 0.38), v1: gate, kind: "gate" });
      for (let r = 0; r < plan.rows; r++) {
        const v = light - r * row, blocked = face === 0 && (gated || i === 1) && (r === plan.rows - 1 && plan.rows > 1 || v < gate + 0.2);
        if (v > foot + 0.2 && !blocked) windows[face].push({ u0: u + edge, v0: v, u1: u + bay - edge, v1: v + high });
      }
    }
    if (face === 0 && plan.door && bays >= 3) doors.push({ u0: bay * 1.5 - 0.5, v0: 0.02, u1: bay * 1.5 + 0.5, v1: 2.15, kind: "leaf" });
  }
  return { x: 0, z, w, d, thick: 0.24, floor: 0.02, ceiling: eave - 0.05, doors, windows, alongX, flat, rise, eave, foot, bays: baysOn };
}
