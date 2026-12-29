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

/** A way into a building. All of them are in its front wall. */
export interface Doorway extends Hole {
  /** What closes it: a leaf on hinges, glass doors, or a gate that goes up. */
  kind: "leaf" | "glass" | "gate";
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

export function houseFrame(plan: Plan) {
  const kind = houseKind(plan), steep = plan.spooky ? 1.35 : kind === null ? 0.95 : STEEP[kind], over = Math.min(0.45, Math.min(plan.width, plan.depth * 1.5) * 0.05), porch = plan.door ? Math.min(0.75, plan.depth * 0.12) : 0;
  const w = plan.width - over * 2, d = plan.depth - over * 2 - porch * 0.6, z = -porch * 0.3;
  const alongX = plan.roof === "hip" || w >= d * 0.92, span = plan.roof === "hip" ? Math.min(w, d) : alongX ? d : w;
  const rise = plan.roof === "flat" ? 0 : Math.max(Math.min(0.8, plan.height * 0.16), Math.min(span / 2 * (plan.roof === "hip" ? 0.72 : steep), plan.height * 0.5, plan.height - 2.7));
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
  return { x: 0, z, w, d, thick: 0.24, floor: step, ceiling: step + tall - 0.1, doors, windows, over, porch, alongX, span, rise, eave, step, storeys, tall, high, wide, bays };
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
      else windows[face].push(face % 2 === 0 ? { u0: u - bay * 0.41, v0: 0.06, u1: u + bay * 0.41, v1: tall - (top ? 0.35 : 0.42) }
        : { u0: u - Math.min(1.1, bay * 0.3), v0: tall * 0.42, u1: u + Math.min(1.1, bay * 0.3), v1: tall - 0.45 });
    }
  }
  return { x: 0, z, w, d, thick: 0.3, floor: 0.02, ceiling: tall - 0.18, doors, windows, floors, parapet, tall, porch, bays };
}

/** The part of a shop front that is its door, and the glass beside it. */
export function shopHoles({ u0, u1 }: Hole, street: number, door: boolean): { door: Hole | null; glass: Hole } {
  const top = street - 0.75, enter = door ? Math.min(1.1, (u1 - u0) * 0.3) : 0;
  return { door: door ? { u0, v0: 0.02, u1: u0 + Math.max(enter, 0.95), v1: top } : null, glass: { u0: u0 + (door ? Math.max(enter, 0.95) + 0.12 : 0), v0: 0.5, u1, v1: top } };
}

/** A shop: metres along the front from its left end, the bay its door is in, and the name on its sign. */
export interface Shop { from: number; to: number; door: number; name: string }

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
  return { x: 0, z, w, d, thick: 0.28, floor: 0.02, ceiling: street - 0.25, doors, windows, reach, rise, parapet, eave, street, tall, bay, lobby, shops, trade };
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
  return { x: 0, z: 0, w, d, thick: 0.42, floor: 0.05, ceiling: tall - 0.4, doors, windows, crown, top, step, tall, holes };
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
