import type { SceneObject } from "../types";
import type { Bolt, Caster, Spell, V3 } from "./spells";

/** A model that a spell sends: a copy of how something looks, how large it is, how it comes and what it's made of. `Thing` in `backend/app/services/spell_things.py` checks it. */
export interface Thing {
  label: string;
  /** How it looks, by the names of an object in a world. */
  body: { kind: string; prop_kind?: string; color: string; accent: string } & Record<string, unknown>;
  /** Metres from side to side, up and deep. */
  size: V3;
  /** The size that it was modelled in, when that is another one. A house that is thrown still has all its floors. */
  made?: V3;
  goes: "throw" | "fall" | "rise" | "drive";
  shown: Shown;
}
export const GOES = ["throw", "fall", "rise", "drive"] as const;
export const SHOWN = ["itself", "ghost", "ice", "fire", "stone"] as const;
export type Shown = (typeof SHOWN)[number];

/** A spell's thing as an object that stands nowhere, at the size it was modelled in. */
export const objectOf = ({ label, body, size, made }: Thing): SceneObject =>
  ({ id: "spell-thing", label, category: "For games", emissive: 0, ...body, position: [0, 0, 0], rotation_y: 0, size: [...(made ?? size)] }) as unknown as SceneObject;

/** When things happen in a cast, in seconds. `TIMING` in `spells.ts` has the same for other kinds. */
export const THING = { first: 0.15, forming: 0.45, grows: 0.6, holds: 0.15, leaving: 0.9, speed: 20, ends: 0.35 };
/** These fly with their point first. They stand in the studio with it down. */
const POINTED = ["sword", "spear"], ALIVE = ["creature", "golem", "wraith"];
export const pointed = ({ body: { prop_kind: kind } }: Pick<Thing, "body">) => POINTED.includes(kind ?? "");
export const living = ({ body: { prop_kind: kind } }: Pick<Thing, "body">) => ALIVE.includes(kind ?? "");
/** What it does to whoever it hits: what it's made of does, and what is as it is hits like a rock. */
export const actsAs = ({ shown }: Pick<Thing, "shown">) => (shown === "itself" ? "stone" : shown);
/** How far it reaches over the ground from its middle, in metres. */
export const reachOf = ({ size: [wide, , deep] }: Pick<Thing, "size">) => Math.max(wide, deep) / 2;

/** Whoever it is sent at: how tall and how wide they are. */
export interface Aimed { tall: number; wide: number }
/** Whether it's so large that whoever it comes down on is under it, instead of it bouncing off them. */
export const buries = (thing: Pick<Thing, "size">, aimed: Aimed | null) => !aimed || reachOf(thing) * 2 > aimed.wide * 1.7;

const smooth = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };

/** Changes when each of several comes and goes: one soon after the other, in an order that isn't a row. */
export function timed(bolts: Bolt[]): Bolt[] {
  const { first, forming, grows, holds, leaving, speed } = THING, count = bolts.length;
  bolts.forEach((bolt, i) => {
    const turn = count === 1 ? 0 : i / (count - 1);
    bolt.born = first + forming * turn;
    bolt.leaves = first + forming + grows + holds + leaving * turn * (count > 4 ? 1.5 : 1);
    if (count === 1) bolt.leaves = first + grows + holds;
    bolt.lands = bolt.leaves + 8 / speed;
  });
  return bolts;
}

/** Where one of several comes down, next to the spot that all of them are for. Each still touches whoever stands there. */
function beside(bolt: Bolt, thing: Thing, aimed: Aimed | null): { x: number; z: number } {
  if (!bolt.index) return { x: 0, z: 0 };
  const turn = bolt.index * 2.399963, far = aimed ? (reachOf(thing) + aimed.wide * 0.5) * 0.55 : reachOf(thing) * 1.1 * Math.sqrt(bolt.index) + 0.3;
  return { x: Math.cos(turn) * far, z: Math.sin(turn) * far };
}

/** Moves one to where its middle is `time` seconds into its cast. `goal` is where whoever it's for stands, or the spot it is for. */
export function moveThing(bolt: Bolt, { thing, look }: Pick<Spell, "look"> & { thing: Thing }, time: number, caster: Caster, goal: V3, aimed: Aimed | null, height: (x: number, z: number) => number) {
  if (bolt.state === "landed" || time < bolt.born) return;
  const { size: [wide, tall, deep], goes } = thing, fast = look?.speed ?? 1, { ahead } = caster, right = { x: -ahead.z, z: ahead.x }, side = bolt.index % 2 ? -1 : 1, row = Math.floor(bolt.index / 2), off = beside(bolt, thing, aimed);
  const long = pointed(thing) ? tall : Math.max(wide, tall, deep);
  const leaves = time >= bolt.leaves, starts = leaves && bolt.state !== "flies";
  if (starts) { bolt.state = "flies"; bolt.from = [...bolt.at]; } else if (!leaves) bolt.state = "forms";
  const since = Math.max(0, time - bolt.leaves), still = Math.sin(time * 2.1 + bolt.seed * 6.3);
  if (goes === "fall") {
    const x = goal[0] + off.x, z = goal[2] + off.z, ground = height(x, z), high = 8.5 + tall * 0.7 + bolt.seed * 1.2, low = buries(thing, aimed) || off.x || off.z ? ground + tall / 2 : Math.max(ground, goal[1] + aimed!.tall * 0.86) + tall / 2;
    // It falls as heavy things do: slowly at first, and ever faster.
    if (starts) bolt.lands = bolt.leaves + Math.sqrt(2 * high / 42) / fast;
    const t = leaves ? Math.min(1, since / (bolt.lands - bolt.leaves)) : 0, top = low + high;
    bolt.at = [x, top - (top - low) * t * t + (leaves ? 0 : still * 0.06), z];
    bolt.way = [0, -1, 0];
  } else if (goes === "rise") {
    const x = goal[0] + off.x * 1.3, z = goal[2] + off.z * 1.3, ground = height(x, z);
    if (starts) bolt.lands = bolt.leaves + 0.17 / fast;
    const t = leaves ? Math.min(1, since / (bolt.lands - bolt.leaves)) : 0;
    bolt.at = [x, ground - tall / 2 - 0.15 + (tall * 0.96 + 0.15) * (1 - (1 - t) ** 2), z];
    bolt.way = [0, 1, 0];
  } else if (goes === "drive") {
    const out = side * (1.1 + wide / 2 + row * (wide + 0.5)), x = caster.x + right.x * out + ahead.x * (0.6 + deep * 0.2), z = caster.z + right.z * out + ahead.z * (0.6 + deep * 0.2);
    if (!leaves) {
      bolt.at = [x, height(x, z) + tall / 2, z];
      bolt.way = [ahead.x, 0, ahead.z];
      return;
    }
    const [sx, , sz] = bolt.from!, dx = goal[0] + right.x * (row ? out * 0.3 : 0) - sx, dz = goal[2] + right.z * (row ? out * 0.3 : 0) - sz, far = Math.hypot(dx, dz) || 1, past = Math.min(11, 4 + deep + (aimed?.wide ?? 0));
    // Once it has run through, it goes on straight.
    if (starts) { bolt.lands = bolt.leaves + Math.min(2.4, Math.max(0.75, (far + past) / 19)) / fast; bolt.way = [dx / far, 0, dz / far]; }
    const t = Math.min(1, since / (bolt.lands - bolt.leaves)), ran = Math.hypot(bolt.at[0] - sx, bolt.at[2] - sz), goesTo = (far + past) * t ** 1.5, step = Math.max(0, goesTo - ran);
    if (ran < far - 0.5) bolt.way = [(goal[0] - bolt.at[0]), 0, (goal[2] - bolt.at[2])];
    const flat = Math.hypot(bolt.way[0], bolt.way[2]) || 1;
    bolt.way = [bolt.way[0] / flat, 0, bolt.way[2] / flat];
    const nx = bolt.at[0] + bolt.way[0] * step, nz = bolt.at[2] + bolt.way[2] * step;
    bolt.at = [nx, height(nx, nz) + tall / 2, nz];
    if (t >= 1) bolt.state = "landed";
    return;
  } else {
    // Beside the shoulder, and the larger it is the further out, up and ahead: the way stays free to see, and nobody has it in the face.
    const out = side * (0.85 + Math.min(wide, 12) * 0.5 + row * (wide * 0.9 + 0.35)), up = Math.max(1.75 + Math.min(tall, long) * 0.28, pointed(thing) ? 0 : tall / 2 + 0.25) + (row % 2) * 0.55, before = Math.max(-0.1, Math.min(Math.hypot(goal[0] - caster.x, goal[2] - caster.z) * 0.5, (pointed(thing) ? tall * 0.3 : deep * 0.5 + Math.max(0, Math.max(wide, tall) - 2.5) * 0.9) - 0.9)), grown = smooth(bolt.born, bolt.born + THING.grows, time);
    const wait: V3 = [caster.x + right.x * out + ahead.x * before, caster.y + up * (0.72 + 0.28 * grown) + still * 0.05, caster.z + right.z * out + ahead.z * before];
    const end: V3 = [goal[0] + off.x * 0.6, aimed ? goal[1] + Math.max(aimed.tall * 0.55, Math.min(tall / 2, aimed.tall)) : height(goal[0] + off.x, goal[2] + off.z) + Math.min(tall, long) * 0.4, goal[2] + off.z * 0.6];
    const line: V3 = [end[0] - wait[0], end[1] - wait[1], end[2] - wait[2]], far = Math.hypot(...line) || 1;
    if (!leaves) {
      const back = smooth(bolt.leaves - 0.22, bolt.leaves, time) * 0.45;
      bolt.at = [wait[0] - line[0] / far * back, wait[1] - line[1] / far * back, wait[2] - line[2] / far * back];
      bolt.way = [line[0] / far, line[1] / far, line[2] / far];
      return;
    }
    const from = bolt.from!, near = aimed ? aimed.wide * 0.24 + (pointed(thing) ? tall * 0.34 : Math.min(wide, deep) * 0.2) : 0, flat = Math.hypot(end[0] - from[0], end[2] - from[2]) || 1, way = [(end[0] - from[0]) / flat, (end[2] - from[2]) / flat];
    if (starts) bolt.lands = bolt.leaves + Math.min(1.1, Math.max(0.28, flat / (THING.speed * 1.15))) / fast;
    const t = Math.min(1, since / (bolt.lands - bolt.leaves)) ** 1.25, arc = (0.045 + bolt.seed * 0.02) * flat, was = bolt.at;
    bolt.at = [from[0] + (end[0] - way[0] * near - from[0]) * t, from[1] + (end[1] - from[1]) * t + arc * 4 * t * (1 - t), from[2] + (end[2] - way[1] * near - from[2]) * t];
    const gone: V3 = [bolt.at[0] - was[0], bolt.at[1] - was[1], bolt.at[2] - was[2]], moved = Math.hypot(...gone);
    if (moved > 1e-5) bolt.way = [gone[0] / moved, gone[1] / moved, gone[2] / moved];
  }
  if (leaves && time >= bolt.lands) bolt.state = "landed";
}
