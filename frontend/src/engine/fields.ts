import type { Effect } from "./spells";

/** Spells that fill a space for a while: dark glass that runs ahead of the player in a straight line. `backend/app/services/spells.py` checks them. */
export interface FieldShape {
  /** Metres ahead, from side to side, and up. */
  long: number;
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
}
export type FieldForm = "wall" | "shards" | "rising" | "hall";
/** The far end of a field was pulled in the world: how long it is now, and whether that was the end of the pull. */
export type FieldPulled = (long: number, done: boolean) => void;

/** One that stands in the world. */
export interface Field {
  id: number;
  shape: FieldShape;
  /** The middle of its near end, and which way it runs over the ground. */
  x: number;
  z: number;
  ahead: { x: number; z: number };
  /** Seconds since it was cast. */
  age: number;
  /** What it does to whoever stands in it, instead of what dark glass does by itself. */
  does?: Effect[];
}

/** Seconds from the cast until the first pane rises, and how long all of them take to fall. */
export const RISES = 0.34, FALLS = 1.3;
/** Seconds until the last pane has begun to rise. */
export const runs = ({ long }: Pick<FieldShape, "long">) => Math.min(1.9, Math.max(0.55, long / 90));

/** How many metres of it are there. */
export function reached({ shape, age }: Pick<Field, "shape" | "age">): number {
  const t = Math.min(1, Math.max(0, (age - RISES) / runs(shape)));
  return shape.long * (1 - (1 - t) ** 1.6);
}
/** From 0, standing, to 1, gone. */
export const fallen = ({ shape, age }: Pick<Field, "shape" | "age">) => Math.min(1, Math.max(0, (age - RISES - runs(shape) - shape.stays) / FALLS));
export const stands = (field: Pick<Field, "shape" | "age">) => field.age > RISES && fallen(field) === 0;

/** Whether a spot on the ground lies in it. */
export function within(field: Field, x: number, z: number): boolean {
  const dx = x - field.x, dz = z - field.z, along = dx * field.ahead.x + dz * field.ahead.z, across = dx * -field.ahead.z + dz * field.ahead.x;
  return stands(field) && along >= 0 && along <= reached(field) && Math.abs(across) <= field.shape.wide / 2;
}
