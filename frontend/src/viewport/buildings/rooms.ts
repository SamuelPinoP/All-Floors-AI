import type { SceneObject } from "../../types";
import { cutAt, HALF, innerOf, meets, mix, type Rect } from "./cuts";
import { bridgeBlocks, isBridge, planBridge } from "../pieces/bridges";
import { isWall, planWall, wallBlocks } from "../pieces/walls";
import { flatsFrame, hallFrame, houseFrame, lobbyFrame, villaFrame, type Doorway, type Frame } from "./frames";
import { dice, planOf, type Dice, type Plan } from "./plan";
import { railsOf, stairsIn, stepAt, wayBetween, type Stairs } from "./stairs";
import { SURPRISES } from "./surprises";

/** What a room is for. It decides its furniture. */
export type Use = "living" | "kitchen" | "bedroom" | "bath" | "store" | "study" | "landing" | "hallway" | "shop" | "lobby" | "works";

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
  doors: Door[];
  /** Everything that stands in the way: walls, what is above the rooms, and furniture. */
  blocks: Block[];
  /** What feet stand on: the floor and the steps up to it. */
  floors: Block[];
}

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
    const holes = [...frame.windows[wall].map((hole) => ({ hole, sort: "window" as const })), ...(wall === 0 ? frame.doors.map((hole) => ({ hole, sort: "door" as const })) : [])];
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
  if (plan.door && frame.lobby >= 0) rooms.push({ ...between(frame.bay * frame.lobby, frame.bay * (frame.lobby + 1)), use: "hallway" });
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
/** Half a body, with a little to spare. */
const BODY = 0.31;

export const footOf = ({ x, z, turn, w, d }: Pick<Piece, "x" | "z" | "turn" | "w" | "d">): Rect => {
  const wide = (turn % 2 ? d : w) / 2, deep = (turn % 2 ? w : d) / 2;
  return { x0: x - wide, x1: x + wide, z0: z - deep, z1: z + deep };
};

/** Where a door or a way leaves its room, and the floor in front of it. */
function before(room: Room, { wall, a, b, sort }: Opening): Rect {
  const deep = sort === "door" ? SWING : PASS, x = ACROSS[wall] === "x";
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
    if (desk) set.ahead(desk, "chair", 0.46, 0.5, 0.88, -0.1 + 0.02, { turn: 2, gap: 0 });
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
  const table = pieces.find(({ kind }) => kind === "table"), pitch = use === "works" ? 6 : use === "lobby" ? 4.4 : 3.6, drop = use === "works" ? 0.9 : use === "lobby" ? 0.35 : Math.min(0.75, Math.max(0.3, ceiling - floor - 2.1));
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

/** The walls of a floor as boxes from `y0` up to its ceiling, with gaps where its doors are. */
function wallsOf(frame: Frame, rooms: Room[], y0: number): Block[] {
  const { x, z, w, d, thick, ceiling: y1 } = frame, x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, list: Block[] = [];
  let from = x0;
  for (const { u0, u1, v1 } of [...frame.doors].sort((a, b) => a.u0 - b.u0)) {
    list.push({ x0: from, x1: x0 + u0, y0, y1, z0: z1 - thick, z1 }, { x0: x0 + u0, x1: x0 + u1, y0: v1, y1, z0: z1 - thick, z1 });
    from = x0 + u1;
  }
  list.push({ x0: from, x1, y0, y1, z0: z1 - thick, z1 }, { x0, x1, y0, y1, z0, z1: z0 + thick }, { x0, x1: x0 + thick, y0, y1, z0, z1 }, { x0: x1 - thick, x1, y0, y1, z0, z1 });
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

type Planned = (Rect & { use: Use; name?: string })[];

/** What each room upstairs is for. The landing is the first one. A bedroom has a window, and a bath can do without. */
function usesOf(frame: Frame, rooms: Rect[], cut: number): Planned {
  const area = ({ x0, x1, z0, z1 }: Rect) => (x1 - x0) * (z1 - z0), [landing, ...others] = rooms, lit = (room: Rect) => openingsOf(frame, room, cut, false).length > 0;
  const sorted = [...others].sort((a, b) => area(b) - area(a)), dark = sorted.filter((room) => !lit(room)), bright = sorted.filter(lit), uses = new Map<Rect, Use>(), bath = dark.length ? dark.pop() : others.length > 1 ? bright.pop() : undefined;
  if (bath) uses.set(bath, "bath");
  for (const room of dark) uses.set(room, "store");
  bright.forEach((room, i) => uses.set(room, i === 2 ? "study" : "bedroom"));
  return [{ ...landing, use: "landing" }, ...others.map((room) => ({ ...room, use: uses.get(room)! }))];
}

/** Which rooms a building has on each floor, and where its stairs go. No rooms at all where nobody can walk in. */
function layoutOf(plan: Plan): { frame: Frame; street: Planned | null; stairs: Stairs | null; upstairs: Planned[]; roll: Dice } {
  const frame = frameOf(plan), roll = dice(plan.seed * 57 + 13), { floor, ceiling } = frame, home = plan.look === "house" || plan.look === "villa", none = { frame, street: null, stairs: null, upstairs: [], roll };
  if (!plan.door || !frame.doors.length || ceiling - floor < ROOM[0] || frame.doors.some(({ u0, u1, v0, v1 }) => u1 - u0 < DOOR[0] || v1 - v0 < DOOR[1])) return none;
  const street: Planned = home ? homeRooms(frame, roll) : plan.look === "apartments" ? streetRooms(plan, frame as ReturnType<typeof flatsFrame>)
    : [{ ...innerOf(frame), use: plan.look === "hall" ? "works" : "lobby" }];
  if (street.some((rect) => rect.x1 - rect.x0 < ROOM[1] || rect.z1 - rect.z0 < ROOM[1])) return none;
  if (!home) return { ...none, street };
  const [main, ...others] = street, [{ u0, u1 }] = frame.doors, left = frame.x - frame.w / 2, joined = others.filter((room) => wayBetween(main, room, 0.5));
  const found = stairsIn(frame, main, { x0: left + u0 - 0.05, x1: left + u1 + 0.05, z0: main.z1 - SWING, z1: main.z1 }, (taken) => joined.every((room) => wayBetween(main, room, 0.5, taken)));
  return { frame, street, stairs: found?.stairs ?? null, upstairs: (found?.floors ?? []).map((rooms, i) => usesOf(frame.up![i], rooms, CUT[plan.look])), roll };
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

function build(plan: Plan): Inside | null {
  const { frame, street, stairs, upstairs, roll } = layoutOf(plan), { floor, ceiling } = frame;
  if (!street) return null;
  const storeys = [frame, ...(stairs ? frame.up! : [])].map((frame, level): Storey => {
    const goesOn = stairs && level < upstairs.length, taken = !stairs ? [] : goesOn ? [stairs.foot] : [stairs.well], gates = !stairs ? [] : [...(goesOn ? [stairs.start] : []), ...(level ? [stairs.end] : [])];
    const rooms = (level ? upstairs[level - 1] : street).map((rect, i): Room =>
      ({ ...rect, openings: openingsOf(frame, rect, CUT[plan.look], !level), pieces: [], lamps: [], glows: [], taken: i ? [] : taken, gates: i ? [] : level ? [...gates, stairs!.aisle] : gates }));
    return { floor: frame.floor, ceiling: frame.ceiling, frame, rooms, well: level ? stairs!.well : null };
  });
  // Every door has to lead into one of them.
  if (storeys[0].rooms.reduce((sum, room) => sum + room.openings.filter(({ sort }) => sort === "door").length, 0) !== frame.doors.length) return null;
  storeys.forEach((storey, level) => {
    const [first, ...others] = storey.rooms;
    if (plan.look === "house" || plan.look === "villa") for (const room of others) join(first, room, storey.floor, storey.ceiling, roll, [...first.taken, ...(level ? [] : first.gates)], level > 0);
    furnish(plan, storey, level, storeys[level + 1]?.well ?? null);
  });
  const x0 = frame.x - frame.w / 2, x1 = x0 + frame.w, z1 = frame.z + frame.d / 2, z0 = z1 - frame.d, last = storeys[storeys.length - 1], roof = last.frame;
  const things = (storey: Storey) => storey.rooms.flatMap(({ pieces }) => pieces.filter(({ solid }) => solid).map((piece): Block => ({ ...footOf(piece), y0: storey.floor - 0.1, y1: storey.floor + piece.h, ...(piece.h < 1.2 ? { low: true } : {}) })));
  return {
    ...storeys[0], floor, ceiling, storeys, stairs,
    doors: frame.doors.map((door) => ({ ...door, x: x0 + (door.u0 + door.u1) / 2, z: z1 })),
    blocks: [
      ...storeys.flatMap((storey, level) => [...wallsOf(storey.frame, storey.rooms, level ? storeys[level - 1].ceiling : -3), ...things(storey)]),
      ...storeys.slice(1).flatMap((storey, i) => [...slab(storeys[i].frame, storey.frame, storey.well!), ...flight(stairs!, storeys[i], storey), ...railsOf(stairs!, i + 2 < storeys.length).map((rail): Block => ({ ...rail, y0: storey.floor, y1: storey.floor + 0.95, low: true }))]),
      // Everything over the last rooms is solid.
      { x0: roof.x - roof.w / 2, x1: roof.x + roof.w / 2, z0: roof.z - roof.d / 2, z1: roof.z + roof.d / 2, y0: last.ceiling, y1: plan.height },
    ],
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
export function hollowOf(object: SceneObject): Pick<Inside, "blocks" | "floors"> | null {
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
