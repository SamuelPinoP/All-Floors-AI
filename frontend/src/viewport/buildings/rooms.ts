import type { SceneObject } from "../../types";
import { cutAt, HALF, innerOf, meets, mix, type Rect } from "./cuts";
import { bridgeBlocks, isBridge, planBridge } from "../pieces/bridges";
import { isWall, planWall, wallBlocks } from "../pieces/walls";
import { flatsFrame, hallFrame, houseFrame, lobbyFrame, villaFrame, type Doorway, type Frame } from "./frames";
import { shaftBlocks, shaftOf, SHAFT, waitingAt, type Stop } from "./lifts";
import { dice, planOf, type Dice, type Plan } from "./plan";
import { headOn, railsOf, stairsIn, stepAt, wayBetween, type Stairs, type UpRoom } from "./stairs";
import { SURPRISES } from "./surprises";

/** What a room is for. It decides its furniture. */
export type Use = "living" | "kitchen" | "bedroom" | "bath" | "store" | "study" | "home" | "office" | "landing" | "hallway" | "shop" | "lobby" | "works";

/** A solid box, in the building's own metres: `x` to the right, `z` to the front, `y` up from its foot. */
export interface Block extends Rect {
  y0: number;
  y1: number;
  /** The camera looks over it, or between its bars. */
  low?: boolean;
}

/** A hole in a room's wall. `a` to `b` runs along x in the front and back walls, and along z in the others. */
export interface Opening {
  /** Front, right, back or left. */
  wall: 0 | 1 | 2 | 3;
  a: number;
  b: number;
  v0: number;
  v1: number;
  /** A way leads into the next room. */
  sort: "window" | "door" | "way";
  /** Metres from the room to where the hole in the outer wall, or the next room, begins. */
  deep: number;
}

/** Something that stands in a room. It faces `turn` quarter turns from the front, `w` wide and `d` deep. */
export interface Piece { kind: string; x: number; z: number; turn: 0 | 1 | 2 | 3; w: number; d: number; h: number; seed: number; /** Nobody walks through it. */ solid: boolean; /** What it hangs at. */ y?: number }

export interface Room {
  use: Use;
  /** The name on its sign, for a shop. */
  name?: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  openings: Opening[];
  pieces: Piece[];
  /** Where its lamps hang. */
  lamps: [number, number, number][];
  /** Candles, a hearth's fire and what shines by itself. They light the walls around them. */
  glows: [number, number, number][];
  /** Where stairs stand, or the hole they come up through. */
  taken: Rect[];
  /** Where people come from stairs or go to them. */
  gates: Rect[];
}

/** One floor of a building that can be walked into. */
export interface Storey {
  floor: number;
  ceiling: number;
  rooms: Room[];
  frame: Frame;
  /** The hole in it that stairs come up through. */
  well: Rect | null;
}

/** A door someone can open, in the middle of its hole and seen from outside. */
export interface Door extends Doorway { x: number; z: number }

/** The rooms of a building that can be walked into. What it says itself is about its street floor. */
export interface Inside extends Storey {
  /** Every floor somebody can get to, the street floor first. */
  storeys: Storey[];
  stairs: Stairs | null;
  /** The part of a lower roof that a door upstairs leads onto. */
  terrace: Terrace | null;
  /** The outer walls of the small house on the roof that the stairs end in. */
  head: Frame | null;
  /** Where its lift stops, the street floor first. */
  stops: Stop[];
  /** A flat roof that people can get onto. */
  roof: Roof | null;
  doors: Door[];
  /** Everything that stands in the way: walls, what is above the rooms, and furniture. */
  blocks: Block[];
  /** The same for whatever stays on the street, with all that is above the street floor as one solid piece. */
  street: Block[];
  /** What feet stand on: the floor and the steps up to it. */
  floors: Block[];
}

/** A flat roof with an edge around it: how high it is, the machines on it, and the block in its middle that carries a tower's mast. */
export interface Roof { whole: Rect; y: number; edge: number; units: Rect[]; box: (Rect & { high: number }) | null }

/** The least a body needs: how wide and high a door is, and how high and wide a room. */
const DOOR = [0.74, 1.76], ROOM = [1.85, 1.5];
const ACROSS: Record<number, "x" | "z"> = { 0: "x", 1: "z", 2: "x", 3: "z" };

export function frameOf(plan: Plan): Frame {
  if (plan.look === "house") return houseFrame(plan);
  if (plan.look === "villa") return villaFrame(plan);
  if (plan.look === "apartments") return flatsFrame(plan);
  return plan.look === "hall" ? hallFrame(plan) : lobbyFrame(plan);
}

/** The holes of an outer wall as openings of the room behind them: all of a hole, or nothing. Those that are `real` show it from outside too. */
function openingsOf(frame: Frame, rect: Rect, cut: number, real = true): Opening[] {
  const { x, z, w, d, thick } = frame, left = x - w / 2, right = x + w / 2, front = z + d / 2, back = z - d / 2, list: Opening[] = [];
  const at = [
    { on: rect.z1 > front - thick - 0.01, from: (u0: number, u1: number) => [left + u0, left + u1], low: rect.x0, high: rect.x1 },
    { on: rect.x1 > right - thick - 0.01, from: (u0: number, u1: number) => [front - u1, front - u0], low: rect.z0, high: rect.z1 },
    { on: rect.z0 < back + thick + 0.01, from: (u0: number, u1: number) => [right - u1, right - u0], low: rect.x0, high: rect.x1 },
    { on: rect.x0 < left + thick + 0.01, from: (u0: number, u1: number) => [back + u0, back + u1], low: rect.z0, high: rect.z1 },
  ];
  at.forEach(({ on, from, low, high }, wall) => {
    if (!on) return;
    const holes = [...frame.windows[wall].map((hole) => ({ hole, sort: "window" as const })), ...frame.doors.filter((door) => (door.wall ?? 0) === wall).map((hole) => ({ hole, sort: "door" as const }))];
    for (const { hole, sort } of holes) {
      const { u0, u1, v0, v1 } = hole, [a, b] = from(u0, u1);
      if (a < low + 0.012 || b > high - 0.012 || v1 > frame.ceiling - 0.03) continue;
      list.push({ wall: wall as Opening["wall"], a, b, v0: sort === "door" ? frame.floor : Math.max(v0, frame.floor + 0.02), v1, sort, deep: thick - cut });
      if (real) hole.real = true;
    }
  });
  return list;
}

/** A home: a living room behind the front door, and as many more rooms as there is space for. */
function homeRooms(frame: Frame, roll: Dice): (Rect & { use: Use })[] {
  const { x0, x1, z0, z1 } = innerOf(frame), door = frame.doors[0], u0 = frame.x - frame.w / 2 + door.u0, u1 = frame.x - frame.w / 2 + door.u1;
  const main = { x0, z0, x1, z1 }, rooms: (Rect & { use: Use })[] = [], rest: Use[] = roll.chance(0.6) ? ["kitchen", "bedroom", "study"] : ["kitchen", "study", "bedroom"];
  const wide = x1 - x0, first = roll.chance(0.5) ? -1 : 1;
  for (const side of wide > 12.4 ? [first, -first] : wide > 7.6 ? [first] : []) {
    const cut = side < 0 ? cutAt(frame, "x", x0 + 2.7, Math.min(u0 - 0.7, main.x1 - 4.3, x0 + 5.6), x0 + 3.7) : cutAt(frame, "x", Math.max(u1 + 0.7, main.x0 + 4.3, x1 - 5.6), x1 - 2.7, x1 - 3.7);
    if (cut === null) continue;
    rooms.push({ ...main, ...(side < 0 ? { x1: cut - HALF } : { x0: cut + HALF }), use: rest.shift()! });
    if (side < 0) main.x0 = cut + HALF; else main.x1 = cut - HALF;
  }
  if (z1 - z0 > 7.4) {
    const cut = cutAt(frame, "z", z0 + 2.7, z1 - 3.9, z0 + (z1 - z0) * 0.42);
    if (cut !== null) { rooms.push({ ...main, z1: cut - HALF, use: rest.shift()! }); main.z0 = cut + HALF; }
  }
  return [{ ...main, use: "living" }, ...rooms];
}

/** The rooms along a street: the way up to the flats, and shops. */
function streetRooms(plan: Plan, frame: ReturnType<typeof flatsFrame>): (Rect & { use: Use; name?: string })[] {
  const left = frame.x - frame.w / 2, right = frame.x + frame.w / 2, z1 = frame.z + frame.d / 2 - frame.thick, back = frame.z - frame.d / 2 + frame.thick;
  const deep = Math.min(z1 - back, 7.2), z0 = z1 - deep - back < 2.6 ? back : z1 - deep;
  const between = (from: number, to: number) => ({ x0: left + from < left + 0.01 ? left + frame.thick : left + from + HALF, x1: left + to > right - 0.01 ? right - frame.thick : left + to - HALF, z0, z1 });
  const rooms: (Rect & { use: Use; name?: string })[] = frame.trade.map(({ from, to, name }) => ({ ...between(from, to), use: "shop", name }));
  // The hallway goes through to the back where stairs lead up from it.
  if (plan.door && frame.lobby >= 0) rooms.push({ ...between(frame.bay * frame.lobby, frame.bay * (frame.lobby + 1)), ...(frame.up.length ? { z0: back } : {}), use: "hallway" });
  return rooms;
}

/** Joins two rooms with an open way through the wall between them, and says whether there was space for one. `taken` is where stairs are. */
function join(one: Room, other: Room, floor: number, ceiling: number, roll: Dice, taken: Rect[] = [], door = false): boolean {
  const way = wayBetween(one, other, roll.range(0.3, 0.7), taken, door);
  if (!way) return false;
  const [a, b] = way.from ? [other, one] : [one, other], hole = { a: way.a, b: way.b, v0: floor, v1: Math.min(floor + 2.2, ceiling - 0.15), sort: "way" as const, deep: HALF };
  a.openings.push({ ...hole, wall: way.wall });
  b.openings.push({ ...hole, wall: way.wall === 1 ? 3 : 0 });
  return true;
}

const FACES = [2, 3, 0, 1] as const;
/** Room for a leaf to swing and for somebody to come in, and for a way through. */
const SWING = 1.35, PASS = 0.9;
/** Half of the narrowest way between furniture. A body is narrower, so nobody has to aim. */
const BODY = 0.37;

export const footOf = ({ x, z, turn, w, d }: Pick<Piece, "x" | "z" | "turn" | "w" | "d">): Rect => {
  const wide = (turn % 2 ? d : w) / 2, deep = (turn % 2 ? w : d) / 2;
  return { x0: x - wide, x1: x + wide, z0: z - deep, z1: z + deep };
};

/** Where a door or a way leaves its room, and the floor in front of it. */
function before(room: Room, { wall, a, b, sort }: Opening): Rect {
  const deep = sort === "door" && wall === 0 ? SWING : PASS, x = ACROSS[wall] === "x";
  return x ? { x0: a - 0.05, x1: b + 0.05, z0: wall === 0 ? room.z1 - deep : room.z0, z1: wall === 0 ? room.z1 : room.z0 + deep }
    : { x0: wall === 1 ? room.x1 - deep : room.x0, x1: wall === 1 ? room.x1 : room.x0 + deep, z0: a - 0.05, z1: b + 0.05 };
}

/** Puts furniture in a room so that it stands along the walls, leaves doors and windows free, and can be walked around. */
class Layout {
  private keep: Rect[];
  private hung: { wall: number; a: number; b: number }[] = [];
  readonly wide: number;
  readonly deep: number;
  /** The highest that something can be here. */
  get tallest() { return this.tall - 0.12; }

  constructor(readonly room: Room, private floor: number, private tall: number, readonly roll: Dice) {
    this.keep = [...room.openings.filter(({ sort }) => sort !== "window").map((opening) => before(room, opening)), ...room.taken, ...room.gates];
    this.wide = room.x1 - room.x0;
    this.deep = room.z1 - room.z0;
  }

  private add(kind: string, spot: Pick<Piece, "x" | "z" | "turn">, w: number, d: number, h: number, solid: boolean, y?: number): Piece {
    const piece: Piece = { kind, ...spot, w, d, h, seed: Math.floor(this.roll.roll() * 1e6), solid, ...(y === undefined ? {} : { y }) };
    this.room.pieces.push(piece);
    return piece;
  }

  private free(rect: Rect, gap = 0.04) {
    const { room } = this;
    return rect.x0 > room.x0 - 0.001 && rect.x1 < room.x1 + 0.001 && rect.z0 > room.z0 - 0.001 && rect.z1 < room.z1 + 0.001
      && !this.keep.some((zone) => meets(rect, zone)) && !room.pieces.some((piece) => piece.solid && meets(rect, footOf(piece), gap));
  }

  /** A place along a wall, with its back to it. `like` says where: in the middle, in a corner or anywhere. */
  against(kind: string, w: number, d: number, h: number, { walls = [2, 1, 3, 0], like = "any", solid = true }: { walls?: number[]; like?: "middle" | "corner" | "any"; solid?: boolean } = {}): Piece | null {
    if (h > this.tall - 0.1) return null;
    const { room } = this;
    for (const wall of walls) {
      const x = ACROSS[wall] === "x", low = (x ? room.x0 : room.z0) + w / 2 + 0.02, high = (x ? room.x1 : room.z1) - w / 2 - 0.02, spots: number[] = [];
      for (let at = low; at <= high + 1e-6; at += 0.15) spots.push(at);
      if (high >= low) spots.push(high);
      const middle = (low + high) / 2, start = this.roll.range(low, Math.max(low, high));
      const cost = (at: number) => like === "middle" ? Math.abs(at - middle) : like === "corner" ? Math.min(at - low, high - at) : Math.abs(at - start);
      for (const at of spots.sort((a, b) => cost(a) - cost(b))) {
        const spot = x ? { x: at, z: wall === 0 ? room.z1 - d / 2 - 0.02 : room.z0 + d / 2 + 0.02 } : { x: wall === 1 ? room.x1 - d / 2 - 0.02 : room.x0 + d / 2 + 0.02, z: at };
        const covers = room.openings.some((hole) => hole.wall === wall && hole.a < at + w / 2 + 0.06 && hole.b > at - w / 2 - 0.06 && (hole.sort !== "window" || hole.v0 < this.floor + h + 0.02));
        const turn = FACES[wall];
        if (!covers && this.free(footOf({ ...spot, turn, w, d }))) return this.add(kind, { ...spot, turn }, w, d, h, solid);
      }
    }
    return null;
  }

  /** A place in the room itself, if there is space around it. */
  stand(kind: string, x: number, z: number, turn: Piece["turn"], w: number, d: number, h: number, { gap = 0.04, solid = true, y }: { gap?: number; solid?: boolean; y?: number } = {}): Piece | null {
    const rect = footOf({ x, z, turn, w, d });
    if (solid ? !this.free(rect, gap) : rect.x0 < this.room.x0 || rect.x1 > this.room.x1 || rect.z0 < this.room.z0 || rect.z1 > this.room.z1 || this.room.taken.some((spot) => meets(rect, spot))) return null;
    return this.add(kind, { x, z, turn }, w, d, h, solid, y);
  }

  /** A place in front of a piece, `ahead` metres from its front. */
  ahead(piece: Piece, kind: string, w: number, d: number, h: number, ahead: number, options: { aside?: number; turn?: number; gap?: number; solid?: boolean } = {}): Piece | null {
    const way = [[0, 1], [1, 0], [0, -1], [-1, 0]][piece.turn], turn = ((piece.turn + (options.turn ?? 0)) % 4) as Piece["turn"], reach = piece.d / 2 + ahead + ((options.turn ?? 0) % 2 ? w : d) / 2, aside = options.aside ?? 0;
    return this.stand(kind, piece.x + way[0] * reach + way[1] * aside, piece.z + way[1] * reach - way[0] * aside, turn, w, d, h, options);
  }

  /** Something flat on a wall, with its middle `y` metres over the floor. */
  hang(kind: string, w: number, h: number, y: number, walls = [2, 1, 3, 0]): Piece | null {
    const { room } = this;
    if (y + h / 2 > this.tall - 0.12) return null;
    for (const wall of walls) {
      const x = ACROSS[wall] === "x", low = (x ? room.x0 : room.z0) + w / 2 + 0.25, high = (x ? room.x1 : room.z1) - w / 2 - 0.25, middle = (low + high) / 2, spots: number[] = [];
      for (let at = low; at <= high + 1e-6; at += 0.2) spots.push(at);
      for (const at of spots.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))) {
        const a = at - w / 2 - 0.12, b = at + w / 2 + 0.12;
        if (room.openings.some((hole) => hole.wall === wall && hole.a < b && hole.b > a) || this.hung.some((other) => other.wall === wall && other.a < b && other.b > a)) continue;
        const tall = room.pieces.some((piece) => {
          const foot = footOf(piece), [from, to] = x ? [foot.x0, foot.x1] : [foot.z0, foot.z1], gap = [room.z1 - foot.z1, room.x1 - foot.x1, foot.z0 - room.z0, foot.x0 - room.x0][wall];
          return piece.solid && gap < 0.3 && from < b && to > a && piece.h > y - h / 2 - 0.08;
        });
        const stairs = room.taken.some((foot) => [room.z1 - foot.z1, room.x1 - foot.x1, foot.z0 - room.z0, foot.x0 - room.x0][wall] < 0.3 && (x ? foot.x0 : foot.z0) < b && (x ? foot.x1 : foot.z1) > a);
        if (tall || stairs) continue;
        this.hung.push({ wall, a, b });
        const spot = x ? { x: at, z: wall === 0 ? room.z1 - 0.03 : room.z0 + 0.03 } : { x: wall === 1 ? room.x1 - 0.03 : room.x0 + 0.03, z: at };
        return this.add(kind, { ...spot, turn: FACES[wall] }, w, 0.05, h, false, y);
      }
    }
    return null;
  }

  /** Four chairs at most, around a table that `piece` is. */
  chairs(piece: Piece, along: number) {
    const long = piece.w, pitch = long / along;
    for (const side of [1, -1]) for (let i = 0; i < along; i++) {
      const out = side * (piece.d / 2 + 0.16), at = pitch * (i + 0.5) - long / 2, way = [[0, 1], [1, 0], [0, -1], [-1, 0]][piece.turn];
      const x = piece.x + way[0] * out + way[1] * at, z = piece.z + way[1] * out - way[0] * at, turn = ((piece.turn + (side > 0 ? 2 : 0)) % 4) as Piece["turn"];
      const foot = footOf({ x, z, turn, w: 0.46, d: 0.5 }), { room } = this;
      if (foot.x0 < room.x0 || foot.x1 > room.x1 || foot.z0 < room.z0 || foot.z1 > room.z1 || this.keep.some((zone) => meets(foot, zone)) || room.pieces.some((other) => other !== piece && other.solid && meets(foot, footOf(other)))) continue;
      this.add("chair", { x, z, turn }, 0.46, 0.5, 0.88, true);
    }
  }

  /** Takes furniture out again until every door and way of the room can be reached from every other: the one piece that is in the way, or else the last ones. */
  clear() {
    const { room } = this, cell = 0.15, nx = Math.max(1, Math.floor((this.wide - BODY * 2) / cell) + 1), nz = Math.max(1, Math.floor((this.deep - BODY * 2) / cell) + 1);
    // How many things keep a body from each spot of a grid over the floor.
    const full = new Int16Array(nx * nz), put = (rect: Rect, by: number) => {
      const left = room.x0 + BODY, back = room.z0 + BODY, from = Math.max(0, Math.ceil((rect.x0 - BODY - left) / cell)), to = Math.min(nx - 1, Math.floor((rect.x1 + BODY - left) / cell)), last = Math.min(nz - 1, Math.floor((rect.z1 + BODY - back) / cell));
      for (let j = Math.max(0, Math.ceil((rect.z0 - BODY - back) / cell)); j <= last; j++) for (let i = from; i <= to; i++) {
        const dx = Math.max(rect.x0 - left - i * cell, 0, left + i * cell - rect.x1), dz = Math.max(rect.z0 - back - j * cell, 0, back + j * cell - rect.z1);
        if (dx * dx + dz * dz < BODY * BODY) full[j * nx + i] += by;
      }
    };
    for (const piece of room.pieces) if (piece.solid) put(footOf(piece), 1);
    for (const spot of room.taken) put(spot, 1);
    const doors = room.openings.filter(({ sort }) => sort !== "window").map(({ wall, a, b }) => {
      const middle = (a + b) / 2;
      return [wall === 1 ? room.x1 - 0.5 : wall === 3 ? room.x0 + 0.5 : middle, wall === 0 ? room.z1 - 0.5 : wall === 2 ? room.z0 + 0.5 : middle];
    }).concat(room.gates.map(({ x0, x1, z0, z1 }) => [(x0 + x1) / 2, (z0 + z1) / 2]))
      .map(([x, z]) => Math.min(nx - 1, Math.max(0, Math.round((x - room.x0 - BODY) / cell))) + nx * Math.min(nz - 1, Math.max(0, Math.round((z - room.z0 - BODY) / cell))));
    if (!doors.length) return;
    const list = new Int32Array(nx * nz), open = () => {
      if (full[doors[0]]) return false;
      const seen = new Uint8Array(nx * nz), visit = (k: number) => { if (!full[k] && !seen[k]) { seen[k] = 1; list[count++] = k; } };
      let count = 0, free = 0;
      visit(doors[0]);
      for (let at = 0; at < count; at++) {
        const k = list[at], i = k % nx;
        if (i + 1 < nx) visit(k + 1);
        if (i > 0) visit(k - 1);
        if (k + nx < nx * nz) visit(k + nx);
        if (k >= nx) visit(k - nx);
      }
      for (const value of full) if (!value) free++;
      return doors.every((k) => seen[k]) && count > free * 0.85;
    };
    const without = (piece: Piece) => { put(footOf(piece), -1); room.pieces.splice(room.pieces.indexOf(piece), 1); };
    while (!open()) {
      const solid = room.pieces.filter((piece) => piece.solid).reverse();
      if (!solid.length) return;
      const one = solid.find((piece) => { const foot = footOf(piece); put(foot, -1); const done = open(); put(foot, 1); return done; });
      without(one ?? solid[0]);
    }
  }
}

const FURNISH: Record<Use, (set: Layout, home: { modern: boolean; alone: boolean }) => void> = {
  living(set, { modern, alone }) {
    const { roll, wide, deep, room } = set, big = wide * deep > 22;
    const sofa = set.against("sofa", big ? 2.2 : 1.7, 0.92, 0.82, { walls: roll.chance(0.5) ? [1, 3, 2] : [3, 1, 2], like: "middle" });
    if (sofa) {
      const table = set.ahead(sofa, "low table", 1.05, 0.58, 0.4, 0.42, { gap: 0.3 });
      set.ahead(sofa, "rug", 2.6, 1.9, 0.02, -0.35, { solid: false });
      if (table && big) set.ahead(sofa, "armchair", 0.84, 0.84, 0.8, 0.35, { aside: roll.chance(0.5) ? 1.35 : -1.35, turn: 2 });
    }
    if (modern) set.against("screen", 1.7, 0.4, 1.25, { walls: sofa ? [(sofa.turn + 0) % 4 === 1 ? 1 : sofa.turn === 3 ? 3 : 0, 2, 1, 3] : [2, 1, 3], like: "middle" });
    else set.against("hearth", 1.5, 0.45, 1.2, { walls: sofa ? [sofa.turn === 1 ? 1 : sofa.turn === 3 ? 3 : 0, 2, 1, 3] : [2, 1, 3], like: "middle" });
    set.against("bookcase", 1.15, 0.34, 2, { walls: [2, 1, 3, 0] });
    if (alone && big) {
      const x = mix(room.x0, room.x1, roll.pick([0.3, 0.7])), z = mix(room.z0, room.z1, 0.3), table = set.stand("table", x, z, roll.chance(0.5) ? 0 : 1, 1.5, 0.86, 0.75, { gap: 0.75 });
      if (table) set.chairs(table, 2);
    }
    set.against("standing lamp", 0.4, 0.4, 1.6, { like: "corner", walls: [1, 3, 2, 0] });
    set.against("plant", 0.5, 0.5, 1.35, { like: "corner", walls: [0, 2, 1, 3] });
    set.against("sideboard", 1.4, 0.42, 0.8, { walls: [0, 1, 3, 2] });
    for (let i = 0; i < 3; i++) set.hang("painting", roll.pick([0.6, 0.8, 1.05]), roll.pick([0.6, 0.75]), 1.6, roll.chance(0.5) ? [2, 1, 3, 0] : [3, 1, 2, 0]);
  },
  kitchen(set) {
    const { roll, room } = set, walls = roll.chance(0.5) ? [2, 1, 3] : [1, 3, 2];
    const long = Math.min(3.6, Math.max(set.wide, set.deep) - 0.9);
    const counter = [long, 2.4, 1.8].reduce<Piece | null>((found, w) => found ?? set.against("kitchen", w, 0.62, 0.92, { walls, like: "middle" }), null);
    set.against("fridge", 0.7, 0.68, 1.85, { like: "corner" });
    const table = set.stand("table", (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2, set.wide > set.deep ? 0 : 1, 1.4, 0.82, 0.75, { gap: 0.72 })
      ?? set.against("table", 1.2, 0.75, 0.75, { walls: [0, 1, 3, 2], like: "middle" });
    if (table) set.chairs(table, 2);
    set.against("plant", 0.42, 0.42, 1.0, { like: "corner" });
    if (counter) set.hang("cupboards", Math.min(1.7, counter.w * 0.5), 0.62, 1.78, [FACES.indexOf(counter.turn)]);
    set.hang("painting", 0.6, 0.6, 1.6);
  },
  bedroom(set) {
    const { roll } = set, bed = set.against("bed", 1.65, 2.05, 1.05, { walls: [2, 1, 3, 0], like: "middle" });
    if (bed) {
      set.ahead(bed, "rug", 2.5, 1.5, 0.02, -1.1, { solid: false });
      for (const side of [-1, 1]) set.ahead(bed, "night table", 0.45, 0.4, 0.5, -2.05, { aside: side * 1.1 });
    }
    set.against("wardrobe", 1.5, 0.6, 2.05, { walls: [1, 3, 0, 2] });
    set.against("sideboard", 1.1, 0.42, 0.8);
    set.against("plant", 0.45, 0.45, 1.2, { like: "corner" });
    for (let i = 0; i < 2; i++) set.hang("painting", roll.pick([0.6, 0.9]), 0.6, 1.6);
  },
  // A living room with its kitchen, in a flat.
  home(set, home) {
    const { room } = set, long = Math.min(3.2, Math.max(set.wide, set.deep) - 1.6), counter = [long, 2.4, 1.8].reduce<Piece | null>((found, w) => found ?? set.against("kitchen", w, 0.62, 0.92, { walls: [2, 1, 3, 0], like: "corner" }), null);
    set.against("fridge", 0.7, 0.68, 1.85, { like: "corner" });
    if (counter) set.hang("cupboards", Math.min(1.7, counter.w * 0.5), 0.62, 1.78, [FACES.indexOf(counter.turn)]);
    FURNISH.living(set, { ...home, modern: true, alone: false });
    const table = set.stand("table", (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2, set.wide > set.deep ? 0 : 1, 1.4, 0.82, 0.75, { gap: 0.7 });
    if (table) set.chairs(table, 2);
  },
  bath(set, { modern }) {
    const { wide, deep } = set, walls = wide > deep ? [1, 3, 2, 0] : [2, 0, 1, 3];
    const tub = [1.7, 1.5].reduce<Piece | null>((found, w) => found ?? set.against("bath", w, 0.76, 0.58, { walls, like: "corner" }), null) ?? set.against("shower", 0.9, 0.9, 2.05, { walls, like: "corner" });
    const basin = set.against("basin", modern ? 1.1 : 0.9, 0.48, 0.86, { walls: [1, 3, 2, 0], like: "middle" });
    set.against("toilet", 0.4, 0.68, 0.8, { walls: [3, 1, 0, 2] });
    if (basin) set.hang("mirror", 0.62, 0.8, 1.5, [FACES.indexOf(basin.turn)]);
    if (tub) set.ahead(tub, "rug", 0.9, 0.55, 0.02, 0.12, { solid: false });
    set.against("plant", 0.36, 0.36, 0.8, { like: "corner" });
  },
  store(set) {
    set.against("wardrobe", 1.5, 0.6, 2.05, { walls: [2, 1, 3, 0] });
    for (let i = 0; i < 3; i++) set.against("goods", 1.1, 0.36, 1.9, { walls: [1, 3, 2, 0] });
    set.against("sideboard", 1.1, 0.4, 0.8);
  },
  landing(set, { modern }) {
    const { roll, wide, deep } = set;
    // One big room at the top of the stairs is somewhere to sit and read.
    if (Math.min(wide, deep) > 3.4) {
      const bed = set.against("bed", 1.65, 2.05, 1.05, { walls: [2, 1, 3, 0], like: "middle" });
      if (bed) for (const side of [-1, 1]) set.ahead(bed, "night table", 0.45, 0.4, 0.5, -2.05, { aside: side * 1.1 });
      const seat = set.against("armchair", 0.84, 0.84, 0.8, { like: "corner" });
      if (seat) set.ahead(seat, "rug", 1.9, 1.4, 0.02, -0.5, { solid: false });
      set.against("wardrobe", 1.5, 0.6, 2.05, { walls: [1, 3, 0, 2] });
    }
    if (roll.chance(0.6)) set.against("bookcase", 1.15, 0.34, 2, { walls: [1, 3, 2, 0] });
    set.against("sideboard", 1.1, 0.36, 0.8, { walls: [1, 3, 0, 2] });
    set.against("plant", 0.45, 0.45, 1.3, { like: "corner" });
    if (modern) set.against("standing lamp", 0.4, 0.4, 1.6, { like: "corner" });
    for (let i = 0; i < 3; i++) set.hang("painting", roll.pick([0.6, 0.8]), roll.pick([0.6, 0.75]), 1.6);
  },
  study(set) {
    const { roll } = set, desk = set.against("desk", 1.4, 0.7, 0.75, { walls: [0, 1, 3, 2], like: "middle" });
    if (desk) set.ahead(desk, "chair", 0.46, 0.5, 0.88, 0.02, { turn: 2, gap: 0 });
    for (let i = 0; i < 3; i++) set.against("bookcase", 1.15, 0.34, 2, { walls: [2, 1, 3, 0] });
    const seat = set.against("armchair", 0.84, 0.84, 0.8, { like: "corner" });
    if (seat) set.ahead(seat, "rug", 1.9, 1.4, 0.02, -0.5, { solid: false });
    set.against("standing lamp", 0.4, 0.4, 1.6, { like: "corner" });
    for (let i = 0; i < 2; i++) set.hang("painting", roll.pick([0.6, 0.8]), 0.6, 1.6);
  },
  hallway(set) {
    const { room, deep } = set;
    set.stand("runner", (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2 + 0.2, 1, Math.min(4.6, deep - 1), 1.1, 0.02, { solid: false });
    set.against("bench", 1.4, 0.42, 0.46, { walls: [1, 3, 2], like: "middle" });
    set.hang("letter boxes", 1.5, 0.75, 1.35, [3, 1, 2]);
    set.against("plant", 0.55, 0.55, 1.5, { like: "corner", walls: [2, 1, 3] });
    set.against("sideboard", 1.1, 0.36, 0.8, { walls: [2, 1, 3], like: "middle" });
    set.hang("mirror", 0.8, 1.2, 1.5, [2, 1, 3]);
    for (let i = 0; i < 2; i++) set.hang("painting", 0.7, 0.7, 1.6);
  },
  shop(set) {
    const { room, roll, wide, deep } = set, name = room.name ?? "", x = (room.x0 + room.x1) / 2, front = room.openings.find(({ sort }) => sort === "door"), side = front && (front.a + front.b) / 2 < x ? 1 : -1;
    const rows = (kind: string, w: number, d: number, h: number, count: number, walls = [2, 1, 3]) => { for (let i = 0; i < count; i++) if (!set.against(kind, w, d, h, { walls, like: "corner" })) break; };
    if (["CAFE", "BAKERY", "PIZZA", "DELI"].includes(name)) {
      set.against("bread", 1.5, 0.36, 2, { walls: [2], like: "middle" });
      set.stand("till", x + side * Math.min(0.5, wide * 0.08), room.z0 + 1.55, 0, Math.min(2.6, wide - 1.7), 0.7, 1.05, { gap: 0.6 });
      for (const [px, pz] of [[0.75, 0.62], [0.25, 0.62], [0.72, 0.84], [0.28, 0.4], [0.75, 0.42]]) {
        const table = set.stand("round table", mix(room.x0, room.x1, side > 0 ? px : 1 - px), mix(room.z0, room.z1, pz), 0, 0.7, 0.7, 0.74, { gap: 0.85 });
        if (table) set.chairs(table, 1);
      }
      set.hang("menu", 1.3, 0.8, 1.75, [1, 3]);
    } else if (name === "GALLERY") {
      for (let i = 0; i < 5; i++) set.hang("painting", roll.pick([0.9, 1.2, 1.5]), roll.pick([0.9, 1.1]), 1.6);
      set.stand("bench", x, mix(room.z0, room.z1, 0.5), 0, 1.5, 0.45, 0.46, { gap: 0.8 });
      for (const at of [0.22, 0.78]) set.stand("statue", mix(room.x0, room.x1, at), mix(room.z0, room.z1, 0.25), 0, 0.45, 0.45, 1.6, { gap: 0.7 });
    } else {
      const shelf = { BOOKS: "bookcase", FLOWERS: "flower stand", TAILOR: "clothes" }[name] ?? "goods";
      set.stand("till", x - side * wide * 0.14, room.z0 + 1.5, 0, Math.min(1.7, wide - 1.9), 0.62, 1.02, { gap: 0.6 });
      rows(shelf, 1.2, shelf === "clothes" ? 0.5 : 0.38, shelf === "clothes" ? 1.55 : shelf === "flower stand" ? 1.3 : 2, 6);
      for (const pz of [0.58, 0.8]) for (const px of [0.3, 0.7]) set.stand(name === "FLOWERS" ? "flower stand" : name === "TAILOR" ? "clothes" : "display", mix(room.x0, room.x1, px), mix(room.z0, room.z1, pz), 0, 1.15, 0.7, name === "TAILOR" ? 1.55 : name === "FLOWERS" ? 1.3 : 0.85, { gap: 0.8 });
    }
    if (deep > 4) set.against("plant", 0.45, 0.45, 1.2, { like: "corner", walls: [0, 1, 3] });
    for (let i = 0; i < 2; i++) set.hang("painting", 0.7, 0.6, 1.65, [1, 3, 2]);
  },
  lobby(set) {
    const { room, wide, deep, roll } = set, door = room.openings.find(({ sort }) => sort === "door"), x = door ? (door.a + door.b) / 2 : (room.x0 + room.x1) / 2, tall = Math.min(3.4, set.tallest);
    // A wall of wood and stone in the middle carries the building's name. The desk stands in front of it.
    const core = wide > 9 && deep > 8 ? set.stand("core", x, mix(room.z0, room.z1, 0.34), 0, Math.min(7, wide * 0.36), Math.min(4.4, deep * 0.24), set.tallest, { gap: 1.2 }) : null;
    const desk = core ? set.ahead(core, "reception", Math.min(3.4, core.w - 0.6), 0.8, 1.08, 1.15, { gap: 0.7 }) : set.stand("reception", x, room.z0 + Math.min(2.2, deep * 0.3), 0, Math.min(3, wide * 0.5), 0.8, 1.08, { gap: 0.7 });
    if (!core && desk) set.hang("name wall", Math.min(3.4, wide * 0.55), Math.min(1.5, tall - 1.6), 1.95, [2]);
    for (const way of [-1, 1]) {
      const sx = x + way * Math.min(wide * 0.34, 6.4), sz = mix(room.z0, room.z1, 0.66);
      const table = set.stand("low table", sx, sz, 1, 1.05, 0.58, 0.4, { gap: 0.5 });
      if (!table) continue;
      set.stand("rug", sx, sz, 0, 3.2, 2.5, 0.02, { solid: false });
      set.stand("sofa", sx + way * 1.25, sz, way > 0 ? 3 : 1, 2.1, 0.88, 0.78, { gap: 0.2 });
      set.stand("armchair", sx - way * 1.2, sz, way > 0 ? 1 : 3, 0.84, 0.84, 0.8, { gap: 0.2 });
      set.stand("plant", sx + way * 1.3, sz - 1.7, 0, 0.6, 0.6, 1.7);
    }
    for (const way of [-1, 1]) for (const at of [0.12, 0.88]) set.stand("planter", (room.x0 + room.x1) / 2 + way * (wide / 2 - 0.9), mix(room.z0, room.z1, at), 0, 1.3, 0.45, 1.2, { gap: 0.5 });
    if (roll.chance(0.6)) set.stand("statue", x + (roll.chance(0.5) ? 1 : -1) * Math.min(3.2, wide * 0.24), room.z1 - 1.9, 0, 0.6, 0.6, 2.1, { gap: 0.9 });
  },
  office(set) {
    const { room, wide, deep, roll } = set, [shaft] = room.taken, x = (shaft.x0 + shaft.x1) / 2;
    // The wall behind the lift, and desks in rows around it.
    const deepest = Math.min(3, Math.max(0.6, shaft.z0 - room.z0 - 3.4));
    set.stand("core", x, shaft.z0 - 0.02 - deepest / 2, 0, Math.min(6, wide * 0.32), deepest, set.tallest, { gap: 0 });
    // Somewhere to wait, and a table for meetings, where the floor is wide enough for both and the desks.
    if (wide > 14) {
      set.stand("sofa", x + 3.2, shaft.z1 + 0.5, 0, 2.1, 0.88, 0.78, { gap: 0.3 });
      set.stand("low table", x + 3.2, shaft.z1 + 1.7, 0, 1.05, 0.58, 0.4, { gap: 0.4 });
      const meeting = set.stand("table", x - 3.6, shaft.z1 + 1.2, 1, 2.6, 1.1, 0.75, { gap: 0.8 });
      if (meeting) set.chairs(meeting, 3);
    }
    const along = (low: number, high: number, step: number) => { const count = Math.max(1, Math.floor((high - low - 3.8) / step) + 1); return Array.from({ length: count }, (_, i) => count === 1 ? (low + high) / 2 : mix(low + 1.9, high - 1.9, i / (count - 1))); };
    for (const cx of along(room.x0, room.x1, 3.2)) for (const cz of along(room.z0, room.z1, 3.5)) {
      if (roll.chance(0.1)) { set.stand("plant", cx, cz, 0, 0.6, 0.6, 1.7, { gap: 0.6 }); continue; }
      for (const way of [-1, 1]) {
        const desk = set.stand("desk", cx, cz + way * 0.37, way > 0 ? 0 : 2, 1.4, 0.7, 0.75, { gap: 0.02 });
        if (desk) set.ahead(desk, "chair", 0.46, 0.5, 0.88, 0.02, { turn: 2, gap: 0 });
      }
    }
    for (const [px, pz] of [[0.7, 0.7], [wide - 0.7, 0.7], [0.7, deep - 0.7], [wide - 0.7, deep - 0.7]]) set.stand("plant", room.x0 + px, room.z0 + pz, 0, 0.6, 0.6, 1.8, { gap: 0.3 });
  },
  works(set) {
    const { room, wide, deep, roll } = set, racks = Math.min(10, Math.floor((wide + deep * 2) / 3.4));
    for (let i = 0; i < racks; i++) if (!set.against("rack", 2.6, 1, Math.min(3.1, set.tallest - 0.4), { walls: [2, 1, 3], like: "corner" })) break;
    for (let i = 0; i < 2; i++) set.against("workbench", 2.1, 0.75, 0.92, { walls: [1, 3, 2, 0], like: "any" });
    const across = Math.max(1, Math.floor(wide / 6.5)), rows = deep > 9 ? 2 : 1;
    for (let i = 0; i < across; i++) for (let j = 0; j < rows; j++) {
      const x = mix(room.x0, room.x1, (i + 0.5) / across) + roll.range(-0.4, 0.4), z = mix(room.z0, room.z1, rows > 1 ? 0.32 + j * 0.28 : 0.45);
      const kind = roll.pick(["pallet", "machine", "pallet", "barrels"]);
      if (kind === "machine") set.stand(kind, x, z, roll.pick([0, 1]), 2.1, 1.3, 1.6, { gap: 1 });
      else set.stand(kind, x, z, 0, 1.25, 1.05, kind === "barrels" ? 0.95 : 1.15, { gap: 1 });
    }
    set.against("barrels", 1.25, 1.05, 0.95, { walls: [0, 1, 3], like: "corner" });
  },
};

/** Lamps over a room: one over a small one, rows of them over a big one. */
function lampsOf({ x0, z0, x1, z1, use, pieces }: Room, ceiling: number, floor: number, well: Rect | null): Room["lamps"] {
  const table = pieces.find(({ kind }) => kind === "table"), pitch = use === "works" ? 6 : use === "lobby" || use === "office" ? 4.4 : 3.6, drop = use === "works" ? 0.9 : use === "lobby" ? 0.35 : use === "office" ? 0.2 : Math.min(0.75, Math.max(0.3, ceiling - floor - 2.1));
  if (use === "kitchen" && table) return [[table.x, Math.max(floor + 1.95, ceiling - 0.9), table.z]];
  const across = Math.max(1, Math.round((x1 - x0) / pitch)), deep = Math.max(1, Math.round((z1 - z0) / pitch));
  return Array.from({ length: across * deep }, (_, i): [number, number, number] => {
    const x = mix(x0, x1, ((i % across) + 0.5) / across), z = mix(z0, z1, (Math.floor(i / across) + 0.5) / deep);
    if (!well || !meets({ x0: x, x1: x, z0: z, z1: z }, well, 0.4)) return [x, ceiling - drop, z];
    // Beside the hole that stairs go up through, on the side with more room.
    const beside = well.x1 - well.x0 < well.z1 - well.z0;
    return beside ? [well.x0 - x0 > x1 - well.x1 ? (x0 + well.x0) / 2 : (well.x1 + x1) / 2, ceiling - drop, z] : [x, ceiling - drop, well.z0 - z0 > z1 - well.z1 ? (z0 + well.z0) / 2 : (well.z1 + z1) / 2];
  });
}

/** Where a stretch of an outer wall is, from `a` to `b` metres along it from its left end, seen from outside. */
function alongWall({ x, z, w, d, thick }: Frame, wall: number, a: number, b: number): Rect {
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  if (wall === 0) return { x0: x0 + a, x1: x0 + b, z0: z1 - thick, z1 };
  if (wall === 1) return { x0: x1 - thick, x1, z0: z1 - b, z1: z1 - a };
  return wall === 2 ? { x0: x1 - b, x1: x1 - a, z0, z1: z0 + thick } : { x0, x1: x0 + thick, z0: z0 + a, z1: z0 + b };
}

/** The walls of a floor as boxes from `y0` up to its ceiling, with gaps where its doors are. */
function wallsOf(frame: Frame, rooms: Room[], y0: number): Block[] {
  const { x, z, w, d, thick, ceiling: y1 } = frame, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, list: Block[] = [];
  for (let wall = 0; wall < 4; wall++) {
    let from = 0;
    for (const { u0, u1, v1 } of frame.doors.filter((door) => (door.wall ?? 0) === wall).sort((a, b) => a.u0 - b.u0)) {
      list.push({ ...alongWall(frame, wall, from, u0), y0, y1 }, { ...alongWall(frame, wall, u0, u1), y0: v1, y1 });
      from = u1;
    }
    list.push({ ...alongWall(frame, wall, from, wall % 2 ? d : w), y0, y1 });
  }
  // What lies between and behind the rooms is solid too. Each stretch across the house is cut at every room's edge.
  const cut = (values: number[], low: number, high: number) => [...new Set([low, ...values.filter((value) => value > low && value < high), high])].sort((a, b) => a - b);
  const xs = cut(rooms.flatMap((room) => [room.x0, room.x1]), x0 + thick, x1 - thick), zs = cut(rooms.flatMap((room) => [room.z0, room.z1]), z0 + thick, z1 - thick);
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const cell = { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1] }, mx = (cell.x0 + cell.x1) / 2, mz = (cell.z0 + cell.z1) / 2;
    if (cell.x1 - cell.x0 < 0.001 || cell.z1 - cell.z0 < 0.001 || rooms.some((room) => mx > room.x0 && mx < room.x1 && mz > room.z0 && mz < room.z1)) continue;
    // A way through leaves the wall open up to its top.
    const ways = rooms.flatMap((room) => room.openings.filter(({ sort }) => sort === "way").flatMap(({ wall, a, b, v1 }) => {
      const beside = wall % 2 === 1, line = beside ? (wall === 1 ? room.x1 + HALF : room.x0 - HALF) : wall === 0 ? room.z1 + HALF : room.z0 - HALF;
      const here = beside ? Math.abs(mx - line) < 0.02 && b > cell.z0 && a < cell.z1 : Math.abs(mz - line) < 0.02 && b > cell.x0 && a < cell.x1;
      return here ? [{ beside, a, b, v1 }] : [];
    }));
    const way = ways[0];
    if (!way) { list.push({ ...cell, y0, y1 }); continue; }
    const [low, high] = way.beside ? [cell.z0, cell.z1] : [cell.x0, cell.x1], piece = (a: number, b: number, bottom: number) => {
      if (b - a > 0.001) list.push(way.beside ? { ...cell, z0: a, z1: b, y0: bottom, y1 } : { ...cell, x0: a, x1: b, y0: bottom, y1 });
    };
    piece(low, Math.max(low, way.a), y0);
    piece(Math.max(low, way.a), Math.min(high, way.b), way.v1);
    piece(Math.min(high, way.b), high, y0);
  }
  return list;
}

/** What a foot can step up on in front of the doors. */
function stepsOf(plan: Plan, frame: Frame): Block[] {
  const x = frame.x - frame.w / 2, front = frame.z + frame.d / 2;
  if (plan.look === "house") {
    const [{ u0, u1 }] = frame.doors, { floor } = frame;
    return [{ x0: x + u0 - 0.35, x1: x + u1 + 0.35, y0: -1.5, y1: floor, z0: front, z1: front + 0.85 }, ...(floor > 0.2 ? [{ x0: x + u0 - 0.2, x1: x + u1 + 0.2, y0: -1.5, y1: floor / 2, z0: front + 0.85, z1: front + 1.15 }] : [])];
  }
  return [];
}

type Planned = (Rect & { use: Use; name?: string; /** The room whose door leads into it. */ from?: number })[];

/** What each room upstairs is for. The landing is the first one. A bedroom has a window, and a bath can do without. */
function usesOf(frame: Frame, rooms: UpRoom[], cut: number): Planned {
  const area = ({ x0, x1, z0, z1 }: Rect) => (x1 - x0) * (z1 - z0), [landing, ...others] = rooms, lit = (room: Rect) => openingsOf(frame, room, cut, false).length > 0, first = { ...landing, use: "landing" as const };
  if (others.some(({ use }) => use)) return [first, ...others.map((room) => ({ ...room, use: room.use! }))];
  const sorted = [...others].sort((a, b) => area(b) - area(a)), dark = sorted.filter((room) => !lit(room)), bright = sorted.filter(lit), uses = new Map<Rect, Use>(), bath = dark.length ? dark.pop() : others.length > 1 ? bright.pop() : undefined;
  if (bath) uses.set(bath, "bath");
  for (const room of dark) uses.set(room, "store");
  bright.forEach((room, i) => uses.set(room, i === 2 ? "study" : "bedroom"));
  return [first, ...others.map((room) => ({ ...room, use: uses.get(room)! }))];
}

/** A flat roof beside a room, with a door onto it: where it is, how high, and which sides are open. */
export interface Terrace extends Rect { floor: number; edges: Rect[] }
const RAIL = 0.05;

/** A door out onto the part of a villa's lower roof that the floor above leaves free, in place of a window of the best room there. */
function terraceOf(frame: Frame, rooms: Planned, stairs: Stairs): Terrace | null {
  const above = frame.up![0], left = above.x - above.w / 2 - (frame.x - frame.w / 2), wall = left > 0.5 ? 3 : 1, x0 = left > 0.5 ? frame.x - frame.w / 2 : above.x + above.w / 2, x1 = left > 0.5 ? above.x - above.w / 2 : frame.x + frame.w / 2;
  if (x1 - x0 < 1) return null;
  const { z, d, floor, ceiling, windows } = above, liked: Use[] = ["bedroom", "landing", "study", "bath"], half = 0.53, v1 = Math.min(floor + 2.15, ceiling - 0.12);
  const spots = windows[wall].flatMap((hole) => {
    const u = (hole.u0 + hole.u1) / 2, at = wall === 3 ? z - d / 2 + u : z + d / 2 - u, room = rooms.find((one) => at - half > one.z0 + 0.05 && at + half < one.z1 - 0.05 && (wall === 3 ? one.x0 < x1 + above.thick + 0.01 : one.x1 > x0 - above.thick - 0.01));
    const inside: Rect = { x0: wall === 3 ? x1 : x0 - 1.3, x1: wall === 3 ? x1 + 1.3 : x0, z0: at - half, z1: at + half };
    return room && !meets(inside, stairs.foot) ? [{ hole, u, rank: liked.indexOf(room.use) }] : [];
  }).filter(({ rank }) => rank >= 0).sort((a, b) => a.rank - b.rank);
  if (!spots.length || v1 - floor < DOOR[1]) return null;
  const [{ hole, u }] = spots, z0 = frame.z - frame.d / 2, z1 = frame.z + frame.d / 2, out = wall === 3 ? { x0, x1: x0 + RAIL } : { x0: x1 - RAIL, x1 };
  windows[wall] = windows[wall].filter((other) => other !== hole);
  above.doors.push({ wall, u0: u - half, u1: u + half, v0: floor, v1, kind: "leaf", real: true });
  return { x0, x1, z0, z1, floor, edges: [{ ...out, z0, z1 }, { x0, x1, z0, z1: z0 + RAIL }, { x0, x1, z0: z1 - RAIL, z1 }] };
}

interface Layouts { frame: Frame; street: Planned | null; stairs: Stairs | null; upstairs: Planned[]; terrace: Terrace | null; /** The small house at the top of the stairs. */ head: Frame | null; stops: Stop[]; /** The floor that only a lift goes to. */ office: Frame | null; roll: Dice }
const rectOf = ({ x, z, w, d }: Pick<Frame, "x" | "z" | "w" | "d">): Rect => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });

/** Where the lift of an office or a tower stops: in the lobby beside its middle, on one floor with desks, and on the roof. */
function liftIn(plan: Plan, frame: ReturnType<typeof lobbyFrame>): Pick<Layouts, "stops" | "office"> {
  const { office, tiers, top, crown, tall, tiers: [{ from }] } = frame, inner = innerOf(frame), deep = inner.z1 - inner.z0, wide = inner.x1 - inner.x0, last = tiers[tiers.length - 1], [{ u0, u1 }] = frame.doors, door = frame.x - frame.w / 2 + (u0 + u1) / 2;
  if (wide < 6 || deep < 5.5 || office.ceiling - office.floor < SHAFT.tall + 0.25 || frame.ceiling - frame.floor < SHAFT.tall + 0.25 || last.w < 6 || last.d < 6.5) return { stops: [], office: null };
  // Beside the wall that carries the building's name (FURNISH.lobby), or in the middle of the back wall of a small one.
  const core = wide > 9 && deep > 8, side = dice(plan.seed * 67 + 3).chance(0.5) ? 1 : -1, x = core ? door + side * (Math.min(7, wide * 0.36) / 2 + SHAFT.w / 2 + 0.02) : side * (wide / 2 - SHAFT.w / 2 - 0.4);
  const lobby = { x, z: core ? mix(inner.z0, inner.z1, 0.34) + Math.min(4.4, deep * 0.24) / 2 - SHAFT.d / 2 : inner.z0 + SHAFT.d / 2 + 0.02 }, number = Math.round((office.floor - from) / ((tiers[0].to - from) / tiers[0].storeys)) + 2;
  // On the roof it stands before the block in the middle, with space to step out.
  const roof = crown > 5 ? Math.min(last.d / 4 + SHAFT.d / 2, last.d / 2 - 0.3 - 1.5 - SHAFT.d / 2) : 0;
  return {
    office, stops: [
      { ...lobby, floor: frame.floor, high: tall - 0.4 - frame.floor, name: "Take the lift down to the street" },
      { x: 0, z: 0.4, floor: office.floor, high: office.ceiling - office.floor, name: `Take the lift up to floor ${number}` },
      { x: 0, z: roof, floor: top + 0.02, high: 2.75, name: "Take the lift up to the roof", roof: true },
    ],
  };
}

/** Which rooms a building has on each floor, and where its stairs and its lift go. No rooms at all where nobody can walk in. */
function layoutOf(plan: Plan): Layouts {
  const frame = frameOf(plan), roll = dice(plan.seed * 57 + 13), { floor, ceiling } = frame, home = plan.look === "house" || plan.look === "villa", none: Layouts = { frame, street: null, stairs: null, upstairs: [], terrace: null, head: null, stops: [], office: null, roll };
  if (!plan.door || !frame.doors.length || ceiling - floor < ROOM[0] || frame.doors.some(({ u0, u1, v0, v1 }) => u1 - u0 < DOOR[0] || v1 - v0 < DOOR[1])) return none;
  const street: Planned = home ? homeRooms(frame, roll) : plan.look === "apartments" ? streetRooms(plan, frame as ReturnType<typeof flatsFrame>)
    : [{ ...innerOf(frame), use: plan.look === "hall" ? "works" : "lobby" }];
  if (street.some((rect) => rect.x1 - rect.x0 < ROOM[1] || rect.z1 - rect.z0 < ROOM[1])) return none;
  if (plan.look === "office" || plan.look === "tower") return { ...none, street, ...liftIn(plan, frame as ReturnType<typeof lobbyFrame>) };
  const main = street.find(({ use }) => use === (home ? "living" : "hallway")), left = frame.x - frame.w / 2;
  if (!main || !frame.up?.length) return { ...none, street };
  const door = frame.doors.find(({ u0, u1 }) => left + u0 > main.x0 - 0.01 && left + u1 < main.x1 + 0.01), joined = home ? street.slice(1).filter((room) => wayBetween(main, room, 0.5)) : [];
  if (!door) return { ...none, street };
  const found = stairsIn(frame, main, { x0: left + door.u0 - 0.05, x1: left + door.u1 + 0.05, z0: main.z1 - SWING, z1: main.z1 }, (taken) => joined.every((room) => wayBetween(main, room, 0.5, taken)), !home);
  if (!found) return { ...none, street };
  const { stairs, floors } = found, upstairs = floors.map((rooms, i) => usesOf(frame.up![i], rooms, CUT[plan.look])), all = floors.length === frame.up.length;
  // A block with more floors than somebody climbs has a lift to its roof, at the back of the hallway.
  const lift = { x: stairs.wall === 1 ? main.x0 + SHAFT.w / 2 + 0.02 : main.x1 - SHAFT.w / 2 - 0.02, z: main.z0 + SHAFT.d / 2 + 0.02 }, clear = [stairs.foot, stairs.start].every((spot) => !meets(spot, { ...shaftOf(lift), z1: waitingAt(lift).z1 }));
  const stops: Stop[] = all || frame.deck === undefined || !clear || main.x1 - main.x0 < SHAFT.w + 0.1 ? [] : [
    { ...lift, floor, high: ceiling - floor, name: "Take the lift down to the street" }, { ...lift, z: frame.z, floor: frame.deck + 0.02, high: 2.75, name: "Take the lift up to the roof", roof: true },
  ];
  return { ...none, street, stairs, upstairs, terrace: plan.look === "villa" ? terraceOf(frame, upstairs[0], stairs) : null, head: frame.deck === undefined || !all ? null : headOn(frame.up[floors.length - 1], stairs, frame.deck), stops };
}

/** Puts furniture and lamps in the rooms of a floor. `well` is the hole in the floor above it. */
function furnish(plan: Plan, { floor, ceiling, rooms }: Storey, level: number, well: Rect | null) {
  for (const room of rooms) {
    const set = new Layout(room, floor, ceiling - floor, dice(plan.seed * 91 + Math.round(room.x0 * 7 + room.z0 * 13) + level * 977));
    if (plan.surprise && !level && room === rooms[0]) {
      // It has the best place, and the furniture goes around it.
      const { w, d, h } = SURPRISES[plan.surprise];
      if (!set.against(plan.surprise, w, d, h, { walls: [2, 1, 3], like: "middle" })) set.stand(plan.surprise, (room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2, 0, w, d, h);
    }
    if (plan.spooky) set.against("candles", 0.4, 0.4, 1.35, { like: "corner", walls: [2, 1, 3, 0] });
    FURNISH[room.use](set, { modern: plan.look === "villa", alone: rooms.length === 1 });
    set.clear();
    room.lamps = lampsOf(room, ceiling, floor, well).slice(0, plan.spooky ? 1 : undefined);
    room.glows = room.pieces.filter(({ kind }) => kind === "candles" || kind === "crystal" || (plan.spooky && kind === "hearth")).map(({ x, z, h, kind }) => [x, floor + (kind === "hearth" ? 0.4 : h * 0.9), z]);
  }
}

/** The floor between two storeys as boxes: over the whole of the lower one and under the whole of the upper one, but for the hole of the stairs. */
function slab(below: Frame, above: Frame, well: Rect): Block[] {
  const outer = [below, above].map(({ x, z, w, d }): Rect => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 })), all = [...outer, well], list: Block[] = [];
  const cuts = (values: number[]) => [...new Set(values)].sort((a, b) => a - b), xs = cuts(all.flatMap(({ x0, x1 }) => [x0, x1])), zs = cuts(all.flatMap(({ z0, z1 }) => [z0, z1]));
  const inside = (rect: Rect, x: number, z: number) => x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1;
  for (let j = 0; j + 1 < zs.length; j++) {
    let last: Block | null = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2;
      if (inside(well, x, z) || !outer.some((rect) => inside(rect, x, z))) { last = null; continue; }
      if (last) last.x1 = xs[i + 1]; else list.push(last = { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1], y0: below.ceiling, y1: above.floor });
    }
  }
  return list;
}

/** One flight as boxes. There is space under a step only where it stands over the hole in its floor. */
function flight(stairs: Stairs, from: Storey, to: Storey): Block[] {
  const rise = (to.floor - from.floor) / stairs.risers, across = stairs.along === "x" ? ["z0", "z1"] as const : ["x0", "x1"] as const, open = stairs.wall === 1 ? 0 : 1;
  return Array.from({ length: stairs.risers - 1 }, (_, i) => {
    const step = stepAt(stairs, i), top = from.floor + rise * (i + 1), edge = step[across[open]], rail = { ...step, [across[0]]: edge - (open ? 0.05 : 0), [across[1]]: edge + (open ? 0 : 0.05) };
    return [{ ...step, y0: from.well && meets(step, from.well, -0.02) ? top - 0.34 : from.floor - 0.1, y1: top }, ...(i ? [{ ...rail, y0: top, y1: top + 0.9, low: true }] : [])];
  }).flat();
}

/** A roof that stairs or a lift lead onto. `out` is what stands there already: the head of the stairs, or the shaft of the lift. */
function roofOn(plan: Plan, layout: Layouts): Roof | null {
  const { frame, head, stops } = layout, lift = stops.find(({ roof }) => roof);
  if (!head && !lift) return null;
  const tall = plan.look === "office" || plan.look === "tower" ? frame as ReturnType<typeof lobbyFrame> : null, last = tall?.tiers[tall.tiers.length - 1], whole = rectOf(last ? { x: 0, z: 0, w: last.w, d: last.d } : frame), y = tall ? tall.top : frame.deck!, edge = tall ? 1.17 : plan.height - y + 0.07;
  const out = lift ? { ...shaftOf(lift), z1: shaftOf(lift).z1 + 0.6 } : rectOf(head!), wide = whole.x1 - whole.x0, deep = whole.z1 - whole.z0;
  const box = tall && lift && tall.crown > 5 ? { x0: -wide / 4, x1: wide / 4, z0: -deep / 4, z1: Math.min(deep / 4, shaftOf(lift).z0), high: Math.min(tall.crown * 0.42, 5) } : null;
  // Machines that cool the building.
  const roll = dice(plan.seed * 71 + 5), units: Rect[] = [], taken = [{ x0: out.x0 - 0.8, x1: out.x1 + 0.8, z0: out.z0 - 0.8, z1: out.z1 + 0.8 }, ...(box ? [box] : [])], most = Math.min(6, Math.max(1, Math.round(wide * deep / 90)));
  if (edge > 0.4) for (let i = most * 4; i > 0 && units.length < most; i--) {
    const ux = (whole.x0 + whole.x1) / 2 + (roll.roll() - 0.5) * (wide - 3.4), uz = (whole.z0 + whole.z1) / 2 + (roll.roll() - 0.5) * (deep - 3.4), spot = { x0: ux - 0.6, x1: ux + 0.6, z0: uz - 0.45, z1: uz + 0.45 };
    if (![...taken, ...units].some((other) => meets(spot, other, 0.8))) units.push(spot);
  }
  return { whole, y, edge, units, box };
}

/** A floor whose furniture is only put in its place when somebody asks what is in it. */
function storeyOf(frame: Frame, well: Rect | null, make: () => Room[]): Storey {
  let rooms: Room[] | null = null;
  return { floor: frame.floor, ceiling: frame.ceiling, frame, well, get rooms() { return rooms ??= make(); } };
}

function build(plan: Plan): Inside | null {
  const layout = layoutOf(plan), { frame, street, stairs, upstairs, terrace, head, stops, office, roll } = layout, { floor, ceiling } = frame, roof = roofOn(plan, layout);
  if (!street) return null;
  const inner = head && innerOf(head), frames = [frame, ...(stairs ? frame.up!.slice(0, upstairs.length) : []), ...(head ? [head] : []), ...(office && stops.length ? [office] : [])];
  const plans: Planned[] = [street, ...upstairs, ...(inner ? [[{ ...inner, use: "landing" as const }]] : []), ...(office && stops.length ? [[{ ...innerOf(office), use: "office" as const }]] : [])];
  const storeys: Storey[] = frames.map((frame, level): Storey => {
    const goesOn = stairs !== null && level < frames.length - 1, well = level && stairs ? stairs.well : null, main = Math.max(0, plans[level].findIndex(({ use }) => use === "living" || use === "hallway" || use === "landing")), lift = stops.filter((stop) => Math.abs(stop.floor - frame.floor) < 0.1);
    return storeyOf(frame, well, () => {
      const taken = [...(!stairs ? [] : goesOn ? [stairs.foot] : [stairs.well]), ...lift.map(shaftOf)], gates = [...(!stairs ? [] : [...(goesOn ? [stairs.start] : []), ...(level ? [stairs.end] : [])]), ...lift.map(waitingAt)], dicey = level ? dice(plan.seed * 57 + 13 + level * 7919) : roll;
      const rooms = plans[level].map(({ x0, x1, z0, z1, use }, i): Room =>
        ({ x0, x1, z0, z1, use, openings: openingsOf(frame, { x0, x1, z0, z1 }, CUT[plan.look], !level), pieces: [], lamps: [], glows: [], taken: i === main ? taken : [], gates: i !== main ? [] : level && stairs && frame !== head ? [...gates, stairs.aisle] : gates }));
      if (plan.look === "house" || plan.look === "villa" || level) for (let i = 1; i < rooms.length; i++) {
        const from = rooms[plans[level][i].from ?? 0];
        join(from, rooms[i], frame.floor, frame.ceiling, dicey, [...from.taken, ...(level ? [] : from.gates)], level > 0);
      }
      furnish(plan, { floor: frame.floor, ceiling: frame.ceiling, frame, rooms, well }, level, goesOn ? stairs!.well : null);
      return rooms;
    });
  });
  // Every door has to lead into one of them.
  if (storeys[0].rooms.reduce((sum, room) => sum + room.openings.filter(({ sort }) => sort === "door").length, 0) !== frame.doors.length) return null;
  const { x0, x1, z0, z1 } = rectOf(frame), last = storeys[storeys.length - 1], edge = 0.24, tiers = office && stops.length ? (frame as ReturnType<typeof lobbyFrame>).tiers : null;
  const things = (storey: Storey) => storey.rooms.flatMap(({ pieces }) => pieces.filter(({ solid }) => solid).map((piece): Block => ({ ...footOf(piece), y0: storey.floor - 0.1, y1: storey.floor + piece.h, ...(piece.h < 1.2 ? { low: true } : {}) })));
  /** What is solid all through: the floors that nobody gets to. */
  const solid = (): Block[] => {
    // A house of several floors is solid from its last ceiling up, and so is a lobby without a lift.
    if (!tiers) return [{ ...rectOf(frames[upstairs.length]), y0: storeys[upstairs.length].ceiling, y1: roof ? roof.y : plan.height }];
    const cut = office!, stories = tiers.map((tier): Block => ({ ...rectOf({ x: 0, z: 0, w: tier.w, d: tier.d }), y0: tier.from, y1: tier.to }));
    return [{ x0, x1, z0, z1, y0: ceiling, y1: tiers[0].from }, ...stories.flatMap((tier) => tier.y0 < cut.floor && tier.y1 > cut.floor ? [{ ...tier, y1: cut.floor }, ...(tier.y1 > cut.ceiling + 0.01 ? [{ ...tier, y0: cut.ceiling }] : [])] : [tier])];
  };
  let blocks: Block[] | null = null, low: Block[] | null = null;
  const all = (): Block[] => [
    ...storeys.flatMap((storey, level) => [...wallsOf(storey.frame, storey.rooms, storey.frame === office ? storey.floor : level ? storeys[level - 1].ceiling : -3), ...things(storey)]),
    ...(stairs ? storeys.slice(1).flatMap((storey, i) => [
      ...(storey.frame === head ? slab(storeys[i].frame, storey.frame, stairs.well) : slab(storeys[i].frame, storey.frame, storey.well!)), ...flight(stairs, storeys[i], storey),
      ...(storey.frame === head ? [] : railsOf(stairs, i + 2 < storeys.length)).map((rail): Block => ({ ...rail, y0: storey.floor, y1: storey.floor + 0.95, low: true })),
    ]) : []),
    ...(head ? [{ ...rectOf(head), y0: last.ceiling, y1: last.ceiling + 0.26 }] : solid()),
    // Around a roof that people walk on, its edge is in the way.
    ...(roof ? [
      ...[{ ...roof.whole, x1: roof.whole.x0 + edge }, { ...roof.whole, x0: roof.whole.x1 - edge }, { ...roof.whole, z1: roof.whole.z0 + edge }, { ...roof.whole, z0: roof.whole.z1 - edge }].map((side): Block => ({ ...side, y0: roof.y, y1: roof.y + roof.edge, low: true })),
      ...roof.units.map((unit): Block => ({ ...unit, y0: roof.y, y1: roof.y + Math.min(1, roof.edge), low: true })), ...(roof.box ? [{ x0: roof.box.x0, x1: roof.box.x1, z0: roof.box.z0, z1: roof.box.z1, y0: roof.y, y1: roof.y + roof.box.high }] : []),
    ] : []),
    ...stops.flatMap(shaftBlocks),
    ...(terrace?.edges ?? []).map((side): Block => ({ ...side, y0: terrace!.floor - 0.1, y1: terrace!.floor + 1.05, low: true })),
  ];
  return {
    ...storeys[0], rooms: storeys[0].rooms, floor, ceiling, storeys, stairs, terrace, head, stops, roof,
    doors: frames.flatMap((one) => one.doors.map((door): Door => {
      const spot = alongWall({ ...one, thick: 0 }, door.wall ?? 0, door.u0, door.u1);
      return { ...door, x: (spot.x0 + spot.x1) / 2, z: (spot.z0 + spot.z1) / 2 };
    })).concat(stops.map((stop): Door => ({ kind: "lift", x: stop.x, z: stop.z + SHAFT.d / 2, u0: 0, u1: SHAFT.door, v0: stop.floor, v1: stop.floor + SHAFT.tall }))),
    get blocks() { return blocks ??= all(); },
    get street() {
      return low ??= [
        ...wallsOf(frame, storeys[0].rooms, -3), ...things(storeys[0]), ...(stairs ? flight(stairs, storeys[0], storeys[1]).filter(({ y0 }) => y0 < ceiling) : []), ...stops.slice(0, 1).flatMap(shaftBlocks),
        ...(tiers ? tiers.map((tier, i): Block => ({ ...rectOf({ x: 0, z: 0, w: tier.w, d: tier.d }), y0: i ? tier.from : ceiling, y1: tier.to })) : [{ x0, x1, z0, z1, y0: ceiling, y1: roof ? roof.y : plan.height }]),
      ];
    },
    floors: [{ x0, x1, z0, z1, y0: -3, y1: floor }, ...stepsOf(plan, frame)],
  };
}

/** How deep the holes in the outer walls of the street floor are. The rooms' own walls go on from there. */
export const CUT: Record<Plan["look"], number> = { house: 0.2, villa: 0.26, apartments: 0.22, office: 0.4, tower: 0.4, hall: 0.2 };

const known = new WeakMap<SceneObject, Inside | null>();
type Ground = { frame: Frame; inside: Inside | null };
/** The rooms of the last buildings that were laid out, by all that decides them. A building is asked for its rooms many times: when it is drawn, furnished, walked into. */
const laid = new Map<string, Ground>(), MOST_LAID = 240, grounds = new WeakMap<Plan, Ground>();
/** The street floor of a plan, with its rooms where it has any. One that is `shut` has none, also for whoever asks about the same plan later. */
export function groundFloor(plan: Plan, shut = false): Ground {
  const before = grounds.get(plan);
  if (before) return before;
  const { look, width, depth, height, floors, columns, rows, door, roof, wall, seed, spooky, surprise } = plan, key = [shut, look, width, depth, height, floors, columns, rows, door, roof, wall, seed, spooky, surprise].join();
  let ground = laid.get(key);
  if (!ground) {
    const inside = shut ? null : build(plan);
    ground = { frame: inside?.frame ?? layoutOf(plan).frame, inside };
    if (laid.size >= MOST_LAID) laid.delete(laid.keys().next().value!);
    laid.set(key, ground);
  }
  grounds.set(plan, ground);
  return ground;
}

/** The solid parts of something that isn't solid all through: a building with rooms, a wall with an opening, or a bridge. Null for everything else. */
export function hollowOf(object: SceneObject): Pick<Inside, "blocks" | "floors"> & Partial<Pick<Inside, "street">> | null {
  const bridge = isBridge(object);
  if (!bridge && !isWall(object)) return insideOf(object);
  let hollow = walls.get(object);
  if (hollow === undefined) {
    const blocks = bridge ? null : wallBlocks(planWall(object.size, object.asset!.params));
    walls.set(object, hollow = bridge ? bridgeBlocks(planBridge(object.size, object.asset!.params)) : blocks && { blocks, floors: [] });
  }
  return hollow;
}
const walls = new WeakMap<SceneObject, Pick<Inside, "blocks" | "floors"> | null>();

const sorted = new WeakMap<Block[], Map<number, Block[]>>();
/** The blocks of a building that are within half a metre of a spot, or a few more. A house of several floors has hundreds, and whoever walks asks many times a second. */
export function blocksAt(blocks: Block[], x: number, z: number): Block[] {
  if (blocks.length < 24) return blocks;
  const key = (i: number, j: number) => (i + 512) * 1024 + j + 512;
  let cells = sorted.get(blocks);
  if (!cells) {
    sorted.set(blocks, cells = new Map());
    for (const block of blocks) for (let i = Math.floor(block.x0 - 0.5); i <= block.x1 + 0.5; i++) for (let j = Math.floor(block.z0 - 0.5); j <= block.z1 + 0.5; j++) {
      const list = cells.get(key(i, j));
      if (list) list.push(block); else cells.set(key(i, j), [block]);
    }
  }
  return cells.get(key(Math.floor(x), Math.floor(z))) ?? [];
}

/** The same building with less in the way: only the blocks that `keep` picks. */
export function openUp(object: SceneObject, keep: (block: Block) => boolean): SceneObject {
  const inside = insideOf(object), open = { ...object };
  known.set(open, inside && { ...inside, blocks: inside.blocks.filter(keep) });
  return open;
}

/** The room of a building that a place in the world is in, or null. */
export function roomAt(object: SceneObject, x: number, y: number, z: number): Room | null {
  const { position: [ox, oy, oz], rotation_y } = object, storey = insideOf(object)?.storeys.find(({ floor, ceiling }) => y >= oy + floor && y <= oy + ceiling);
  if (!storey) return null;
  const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), u = cos * (x - ox) - sin * (z - oz), v = sin * (x - ox) + cos * (z - oz);
  return storey.rooms.find((room) => u > room.x0 && u < room.x1 && v > room.z0 && v < room.z1) ?? null;
}

/** The rooms behind a building's doors, or null for one without a door, or too small to walk into. */
export function insideOf(object: SceneObject): Inside | null {
  if (object.kind !== "building") return null;
  let inside = known.get(object);
  if (inside === undefined) known.set(object, inside = groundFloor(planOf(object)).inside);
  return inside;
}
