import type { Effect, Element, SpellLook } from "./spells";

/** Spells that fill a space for a while: dark glass, ice, fire, lightning or mist, in a line, a wall, a ring, a dome, a cone or along the way the player walks. `backend/app/services/spells.py` checks them. */
export interface FieldShape {
  /** Metres ahead, from side to side, and up. A wall is as long as it is from end to end, and a ring and a dome as they are across. */
  long: number;
  /** A wall, a ring and a path are as thick as this, and a cone is as wide at its far end. */
  wide: number;
  high: number;
  /** How much light it takes away: 0 is clear glass, 1 is nearly black. */
  darkness: number;
  /** Seconds until it falls. */
  stays: number;
  /** Whether enemies inside can't see. The player and people always can. */
  blinds: boolean;
  /** How its glass stands: one straight wall without one, single shards, panes that get higher towards the far end, or a hall with low sides and a high middle. */
  form?: FieldForm;
  /** What it looks like from above. Without one it's a line that runs ahead. */
  outline?: Outline;
  /** It stands where the spell is aimed, instead of by the player. */
  at?: "aim";
}
export type FieldForm = "wall" | "shards" | "rising" | "hall";
export const OUTLINES = ["line", "wall", "ring", "dome", "cone", "path"] as const;
export type Outline = (typeof OUTLINES)[number];
/** The least and the most that each can measure, in metres, and what it has by itself. `backend/app/services/spell_fields.py` has the same. */
export const SIZES: Record<Outline, Record<"long" | "wide" | "high", [least: number, most: number, usual: number]>> = {
  line: { long: [3, 300, 30], wide: [2, 60, 8], high: [2, 40, 5] },
  wall: { long: [3, 120, 12], wide: [0.5, 20, 1.5], high: [1, 40, 4] },
  ring: { long: [4, 120, 12], wide: [0.5, 30, 2], high: [1, 40, 3] },
  // As wide as it's long.
  dome: { long: [3, 120, 12], wide: [0.5, 60, 2], high: [1.5, 60, 6] },
  cone: { long: [3, 80, 14], wide: [2, 120, 12], high: [1, 40, 4] },
  path: { long: [4, 120, 30], wide: [1, 12, 3], high: [1, 12, 2] },
};
/** What was pulled in the world: how long, wide or high a field is now, and whether that was the end of the pull. */
export type FieldPulled = (size: Partial<Pick<FieldShape, "long" | "wide" | "high">>, done: boolean) => void;
/** A field that is set up: how large it is, what fills it, and how that looks. */
export interface FieldShown { shape: FieldShape; of: Element; look?: SpellLook }
/** A place on the ground. */
export interface Spot { x: number; z: number }

/** One that stands in the world. */
export interface Field {
  id: number;
  shape: FieldShape;
  /** What it's made of. Dark glass without one. */
  of?: Element;
  /** The middle of its near end, or of the whole of it for a wall, a ring and a dome, and which way it runs over the ground. */
  x: number;
  z: number;
  ahead: Spot;
  /** Where the player went, for one that follows them. The newest is the last. */
  trail?: Spot[];
  /** Seconds since it was cast. */
  age: number;
  /** How the spell looks and sounds. */
  look?: SpellLook;
  /** What it does to whoever stands in it, instead of what dark glass does by itself. */
  does?: Effect[];
}
type Lies = Pick<Field, "shape" | "x" | "z" | "ahead" | "trail">;

/** Seconds from the cast until the first pane rises, and how long all of them take to fall. */
export const RISES = 0.34, FALLS = 1.3;
/** Metres that it runs until all of it is there. */
const way = ({ long, outline }: Pick<FieldShape, "long" | "outline">) => (outline === "wall" || outline === "dome" ? long / 2 : outline === "ring" ? long * Math.PI / 2 : outline === "path" ? 0 : long);
/** Seconds until the last pane has begun to rise. */
export const runs = (shape: Pick<FieldShape, "long" | "outline">) => (shape.outline === "path" ? 0 : Math.min(1.9, Math.max(0.55, way(shape) / 90)));

/** How much of it is there, from 0 to 1. */
export function come({ shape, age }: Pick<Field, "shape" | "age">): number {
  const t = shape.outline === "path" ? Number(age > RISES) : Math.min(1, Math.max(0, (age - RISES) / runs(shape)));
  return 1 - (1 - t) ** 1.6;
}
/** How many metres of its line are there. */
export const reached = (field: Pick<Field, "shape" | "age">) => field.shape.long * come(field);
/** From 0, standing, to 1, gone. */
export const fallen = ({ shape, age }: Pick<Field, "shape" | "age">) => Math.min(1, Math.max(0, (age - RISES - runs(shape) - shape.stays) / FALLS));
export const stands = (field: Pick<Field, "shape" | "age">) => field.age > RISES && fallen(field) === 0;

/** Half of the angle that a cone opens to, in radians. */
export const opens = ({ long, wide }: Pick<FieldShape, "long" | "wide">) => Math.min(1.5, Math.atan(wide / 2 / long));
const length = (trail: readonly Spot[]) => trail.reduce((sum, { x, z }, i) => sum + (i ? Math.hypot(x - trail[i - 1].x, z - trail[i - 1].z) : 0), 0);

/** Metres from a place on the ground to the edge of a field, below 0 inside it. */
export function edge({ shape: { long, wide, outline = "line" }, x: fx, z: fz, ahead, trail = [] }: Lies, x: number, z: number): number {
  const dx = x - fx, dz = z - fz, along = dx * ahead.x + dz * ahead.z, across = dx * -ahead.z + dz * ahead.x, box = (a: number, b: number) => Math.hypot(Math.max(0, a), Math.max(0, b)) + Math.min(0, Math.max(a, b));
  if (outline === "wall") return box(Math.abs(across) - long / 2, Math.abs(along) - wide / 2);
  if (outline === "ring") return Math.abs(Math.hypot(dx, dz) - (long - wide) / 2) - wide / 2;
  if (outline === "dome") return Math.hypot(dx, dz) - long / 2;
  if (outline === "cone") {
    const away = Math.hypot(along, across), half = opens({ long, wide }), turn = Math.atan2(Math.abs(across), along) - half;
    // Beside its sides, and beyond its round far end.
    return Math.max(away - long, turn >= Math.PI / 2 ? away : away * Math.sin(turn));
  }
  if (outline === "path") {
    let least = trail.length === 1 ? Math.hypot(x - trail[0].x, z - trail[0].z) : Infinity;
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], bx = b.x - a.x, bz = b.z - a.z, t = Math.min(1, Math.max(0, ((x - a.x) * bx + (z - a.z) * bz) / (bx * bx + bz * bz || 1)));
      least = Math.min(least, Math.hypot(x - a.x - bx * t, z - a.z - bz * t));
    }
    return least - wide / 2;
  }
  return box(Math.abs(across) - wide / 2, Math.abs(along - long / 2) - long / 2);
}

/** When a place in it has its turn as it comes, from 0, at once, to 1, last. */
export function turnOf({ shape: { long, outline = "line" }, x: fx, z: fz, ahead }: Lies, x: number, z: number): number {
  const dx = x - fx, dz = z - fz, along = dx * ahead.x + dz * ahead.z, across = dx * -ahead.z + dz * ahead.x;
  const turn = outline === "wall" ? Math.abs(across) / (long / 2) : outline === "ring" ? Math.abs(Math.atan2(across, along)) / Math.PI : outline === "dome" ? 0 : outline === "cone" ? Math.hypot(dx, dz) / long : outline === "path" ? 0 : along / long;
  return Math.min(1, Math.max(0, turn));
}

/** Whether a spot on the ground lies in it. */
export const within = (field: Field, x: number, z: number) => stands(field) && edge(field, x, z) <= 0 && turnOf(field, x, z) <= come(field);

/** A place in it: `t` is how far along it, from 0 to 1, and `side` how far to one side, from -1 to 1. Gives the way that it runs there as well. */
export function spotIn({ shape, x, z, ahead, trail = [] }: Lies, t: number, side: number): Spot & { way: Spot } {
  const { long, wide, outline = "line" } = shape, at = (along: number, across: number, wx = 0, wz = 1) => ({ x: x + ahead.x * along - ahead.z * across, z: z + ahead.z * along + ahead.x * across, way: { x: ahead.x * wz - ahead.z * wx, z: ahead.z * wz + ahead.x * wx } });
  if (outline === "wall") return at(side * wide / 2, (t - 0.5) * long, 1, 0);
  if (outline === "ring" || outline === "dome") {
    const turn = (t - 0.5) * Math.PI * 2, r = outline === "ring" ? (long - wide) / 2 + side * wide / 2 : long / 2 * (side + 1) / 2;
    return at(Math.cos(turn) * r, Math.sin(turn) * r, Math.cos(turn), -Math.sin(turn));
  }
  if (outline === "cone") { const turn = side * opens(shape); return at(Math.cos(turn) * t * long, Math.sin(turn) * t * long, Math.sin(turn), Math.cos(turn)); }
  if (outline !== "path") return at(t * long, side * wide / 2);
  let left = length(trail) * t;
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i], far = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6, wx = (b.x - a.x) / far, wz = (b.z - a.z) / far;
    if (left <= far || i === trail.length - 1) { const along = Math.min(left, far); return { x: a.x + wx * along - wz * side * wide / 2, z: a.z + wz * along + wx * side * wide / 2, way: { x: wx, z: wz } }; }
    left -= far;
  }
  return { ...(trail[0] ?? { x, z }), way: ahead };
}

/** How many square metres of ground it covers. */
export function covers({ shape: { long, wide, outline = "line" }, trail = [] }: Pick<Field, "shape" | "trail">): number {
  return outline === "ring" ? Math.PI * (long - wide) * wide : outline === "dome" ? Math.PI * long * long / 4 : outline === "cone" ? opens({ long, wide }) * long * long : (outline === "path" ? length(trail) : long) * wide;
}

/** Where one is cast: by the player, ahead of them, or where the spell is aimed. */
export function placed(shape: FieldShape, you: Spot, ahead: Spot, goal: Spot): Spot {
  const { outline = "line", at } = shape, on = (far: number) => ({ x: you.x + ahead.x * far, z: you.z + ahead.z * far });
  if (at === "aim" && ["wall", "ring", "dome"].includes(outline)) return { x: goal.x, z: goal.z };
  // A wall stands where a few steps are left between it and the player.
  return on(outline === "wall" ? 4.5 + shape.wide / 2 : outline === "ring" || outline === "dome" || outline === "path" ? 0 : 1.2);
}

/** A field that follows the player goes on to where they are now, and its oldest end goes when it's too long. */
export function tread(field: Field, { x, z }: Spot) {
  const trail = (field.trail ??= [{ x: field.x, z: field.z }]), last = trail[trail.length - 1];
  if (Math.hypot(x - last.x, z - last.z) < 0.45) return;
  trail.push({ x, z });
  for (let over = length(trail) - field.shape.long; over > 0;) {
    const [a, b] = trail, far = Math.hypot(b.x - a.x, b.z - a.z);
    if (far <= over && trail.length > 2) { trail.shift(); over -= far; continue; }
    const t = Math.min(1, over / (far || 1));
    trail[0] = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    break;
  }
}

/** Dark glass and mist take the sight of enemies. */
export const hides = ({ of = "dark" }: Pick<Field, "of">) => of === "dark" || of === "mist";
/** Ice that stands as a wall, a ring or a dome lets nobody through. */
export const solid = ({ of, shape: { outline } }: Pick<Field, "of" | "shape">) => of === "ice" && (outline === "wall" || outline === "ring" || outline === "dome");
/** Whether it stands in the way of somebody who takes a step. Whoever is in the middle of it gets out. */
export function bars(field: Field, x: number, z: number, toX: number, toZ: number): boolean {
  if (!solid(field) || !stands(field)) return false;
  const before = edge(field, x, z), after = edge(field, toX, toZ);
  // Only the shell of a dome is ice.
  return field.shape.outline === "dome" ? before > 0 !== after > 0 : before > 0 && after <= 0 && turnOf(field, toX, toZ) <= come(field);
}
