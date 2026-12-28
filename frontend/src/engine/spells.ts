import type { FieldShape } from "./fields";

/** One thing that a part of a spell does, and to whom. `Effect` in `backend/app/services/spells.py` checks it. */
export interface Effect {
  what: "damage" | "slow" | "freeze" | "burn" | "stop" | "blind" | "push" | "heal" | "shield";
  whom: "enemies" | "allies" | "you" | "everyone";
  /** Health for damage, heal and shield, health a second for burn, metres a second for push, and a share for slow. A field does as much every second. */
  much: number;
  /** Seconds it goes on, or 0 for as long as usual. */
  lasts: number;
}
/** One thing that a spell sends out: shards, balls, bolts, a field or a ship. */
export interface SpellPart {
  element: Element;
  /** Thrown from around the caster, or falling from the sky. */
  way: "throw" | "fall";
  /** How many shards, balls or bolts. Every one of them lands. */
  count: number;
  /** What each of them takes from an enemy's health. */
  damage: number;
  /** Only for a spell that fills a space instead of throwing something. */
  field?: FieldShape;
  /** Only for a ghost: metres from the keel of its ship to the top of the mast. */
  tall?: number;
  /** How fast it sails, in metres per second, and the colour it glows in. */
  speed?: number;
  color?: string;
  /** How it looks and sounds, where that isn't what its kind looks and sounds like by itself. */
  look?: SpellLook;
  /** What it does and to whom, instead of what its kind does by itself. */
  does?: Effect[];
  /** Seconds after the press until it begins. */
  after?: number;
}
/** Spells are data, never code: what one is made of, how it travels, and what it aims at. `backend/app/services/spells.py` checks them. */
export interface Spell extends SpellPart {
  id: string;
  name: string;
  /** The key that casts it: one letter or digit, in lower case. */
  key: string;
  /** The enemy that is aimed at, or the spot the player looks at. */
  aim: "enemy" | "look";
  /** Metres it reaches. */
  reach: number;
  /** Seconds until it can be cast again. */
  cooldown: number;
  /** What else comes with the same press. */
  more?: SpellPart[];
}
const PARTS = new WeakMap<Spell, Spell[]>();
/** Everything that one press sends out, each as a spell of its own. The first is the spell itself. */
export function partsOf(spell: Spell): Spell[] {
  if (!spell.more?.length) return [spell];
  const known = PARTS.get(spell);
  if (known) return known;
  const { id, name, key, aim, reach, cooldown } = spell, all = [spell, ...spell.more.map((part, i): Spell => ({ ...part, id: `${id}+${i + 1}`, name, key, aim, reach, cooldown }))];
  PARTS.set(spell, all);
  return all;
}
/** Every number is a share of what the kind of spell has by itself, so 1 changes nothing. */
export interface SpellLook {
  /** What its light is coloured in, or null for its kind's own. */
  color: string | null;
  bright: number;
  /** How large each shard, ball or bolt is, and how fast it flies. */
  size: number;
  speed: number;
  /** What it leaves behind in the air, and the light it throws on what is around it. */
  trail: number;
  light: number;
  /** How loud it is, and how high it sounds. */
  loud: number;
  pitch: number;
}
export const PLAIN_LOOK: Readonly<SpellLook> = { color: null, bright: 1, size: 1, speed: 1, trail: 1, light: 1, loud: 1, pitch: 1 };
/** What a ghost ship glows in when nobody chose a colour. */
export const SHIP_COLOR = "#91ffed";

export const ELEMENTS = ["ice", "fire", "lightning", "dark", "ghost"] as const;
export type Element = (typeof ELEMENTS)[number];
export type V3 = [number, number, number];

/** When things happen in a cast, in seconds, and how fast they fly. `spread` is shared by all, however many there are. */
interface Timing {
  /** Until the first one starts to form, how long they all take to start, and how long one grows. */
  first: number; forming: number; grows: number;
  /** How long all of them wait once they are there, and how long they take to leave. */
  holds: number; leaving: number;
  /** Metres per second at the end of the way. */
  speed: number;
  /** From the last landing to the end that all of them make together. */
  ends: number;
}
export const TIMING: Record<Element, Timing> = {
  ice: { first: 0.16, forming: 0.62, grows: 0.36, holds: 0.16, leaving: 0.78, speed: 34, ends: 0.34 },
  fire: { first: 0.18, forming: 0.45, grows: 0.42, holds: 0.05, leaving: 0.7, speed: 24, ends: 0.12 },
  lightning: { first: 0.34, forming: 0.5, grows: 0.05, holds: 0, leaving: 0.5, speed: 400, ends: 0.1 },
  dark: { first: 0.2, forming: 0, grows: 0.2, holds: 0, leaving: 0.3, speed: 30, ends: 0.9 },
  ghost: { first: 0.25, forming: 0, grows: 1.5, holds: 0.15, leaving: 0, speed: 13, ends: 1.4 },
};
/** How long a ghost ship is for its height. */
export const SHIP_LONG = 1.25;
/** Seconds one pulls back before it shoots off. */
export const DRAW = 0.14;

/** One shard, ball or bolt of a cast. */
export interface Bolt {
  index: number;
  /** 0 to 1, different for each. */
  seed: number;
  /** Seconds since the cast began. */
  born: number;
  leaves: number;
  lands: number;
  /** Where it waits: metres to the caster's right, up from their feet, and ahead of them. */
  slot: V3;
  /** How it curves away on its way: to the right, up. */
  bend: [number, number];
  /** Where it hits: how far round the target from where it comes, how high up its body, and how far from the middle. */
  spot: { round: number; up: number; out: number };
  state: "waits" | "forms" | "flies" | "landed";
  /** Where it is, and which way it points. */
  at: V3;
  way: V3;
  /** Where it left from. */
  from: V3 | null;
}

/** The same number from 0 to 1 for the same two numbers. */
export function chance(a: number, b: number): number {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Everything a cast is made of, laid out in time and space before it begins. */
export function layOut(spell: Pick<Spell, "element" | "way" | "count">, seed: number): Bolt[] {
  const { first, forming, grows, holds, leaving, speed } = TIMING[spell.element], { count } = spell, all = Math.max(1, count - 1);
  const ready = first + forming + grows + holds;
  // They don't leave one by one from left to right: that would look like a machine.
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => chance(a, seed + 3) - chance(b, seed + 3)), rank = new Array<number>(count);
  order.forEach((index, place) => { rank[index] = place; });
  return Array.from({ length: count }, (_, index): Bolt => {
    const roll = (k: number) => chance(index + 1, seed + k * 7.3), share = count === 1 ? 0.5 : index / all;
    // A wide fan over head and shoulders, in as many rows as it takes.
    const rows = Math.min(3, Math.ceil(count / 9)), row = index % rows, angle = (share - 0.5) * Math.PI * Math.min(1.12, 0.3 + count * 0.07) + (roll(1) - 0.5) * 0.10;
    const far = 1.22 + row * 0.46 + (roll(2) - 0.5) * 0.16, slot: V3 = spell.way === "fall"
      ? [Math.cos(index * 2.399963) * Math.sqrt((index + 0.5) / count) * 2.4, 7.4 + roll(3) * 1.6, Math.sin(index * 2.399963) * Math.sqrt((index + 0.5) / count) * 2.4]
      : [Math.sin(angle) * far * 1.12, 1.42 + Math.cos(angle) * far * 0.86, 0.30 - row * 0.22 + (roll(4) - 0.5) * 0.2];
    // They appear from the middle outwards on both sides.
    const born = first + forming * (Math.abs(share - 0.5) * 2 * 0.85 + roll(5) * 0.15), leaves = ready + leaving * (rank[index] / all) ** 0.85 * (count === 1 ? 0 : 1);
    const side = Math.sin(angle);
    return {
      index, seed: roll(6), born, leaves, lands: leaves + 8 / speed, slot,
      bend: spell.way === "fall" ? [(roll(7) - 0.5) * 0.1, 0] : [side * (0.16 + roll(7) * 0.12) + (roll(8) - 0.5) * 0.08, 0.05 + roll(9) * 0.12 + Math.cos(angle) * 0.05],
      spot: { round: (roll(10) - 0.5) * 2.1, up: 0.22 + 0.68 * ((rank[index] * 0.618034 + roll(11) * 0.2) % 1), out: 0.8 + roll(12) * 0.2 },
      state: "waits", at: [0, -1000, 0], way: [0, 1, 0], from: null,
    };
  });
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const between = (a: V3, b: V3): V3 => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
export const lengthOf = (v: V3) => Math.hypot(v[0], v[1], v[2]);
export const unit = (v: V3): V3 => { const long = lengthOf(v) || 1; return [v[0] / long, v[1] / long, v[2] / long]; };
const smooth = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };
const mix = (a: V3, b: V3, t: number): V3 => add(a, between(a, b), t);

/** Who casts, from above: where their feet are and which way they face. */
export interface Caster { x: number; y: number; z: number; ahead: { x: number; z: number } }

/** A ghost ship rises beside the caster and sails over the ground, in a curve, until its bow is in whoever it was sent at. */
export function moveShip(bolt: Bolt, tall: number, time: number, caster: Caster, goal: V3, speed: number = TIMING.ghost.speed) {
  const { ahead } = caster, right = { x: -ahead.z, z: ahead.x }, side = -(1.6 + tall * 0.34), front = Math.min(tall * 0.9, Math.hypot(goal[0] - caster.x, goal[2] - caster.z) * 0.35);
  if (bolt.state === "landed") return;
  if (time < bolt.leaves) {
    // It has its place from the first moment, because the mist is there before the ship.
    if (time >= bolt.born) bolt.state = "forms";
    bolt.at = [caster.x + right.x * side + ahead.x * front, caster.y, caster.z + right.z * side + ahead.z * front];
    bolt.way = [ahead.x, 0, ahead.z];
    return;
  }
  if (bolt.state !== "flies") {
    bolt.state = "flies";
    bolt.from = [...bolt.at];
    // Near or far, there is time to see it sail. A ship that is twice as fast takes half of it.
    const usual = TIMING.ghost.speed;
    bolt.lands = bolt.leaves + Math.min(2.8, Math.max(0.8, Math.hypot(goal[0] - bolt.at[0], goal[2] - bolt.at[2]) / usual)) * usual / speed;
  }
  const start = bolt.from!, flat: V3 = [goal[0] - start[0], 0, goal[2] - start[2]], far = lengthOf(flat), straight = unit(flat), stop = add(goal, straight, -Math.min(far * 0.5, tall * SHIP_LONG * 0.42));
  const share = Math.min(1, (time - bolt.leaves) / (bolt.lands - bolt.leaves)), t = share ** 1.45, s = 1 - t, turn = add(start, [ahead.x, 0, ahead.z], far * 0.45);
  for (let i = 0; i < 3; i++) {
    bolt.at[i] = s * s * start[i] + 2 * s * t * turn[i] + t * t * stop[i];
    bolt.way[i] = i === 1 ? 0 : 2 * s * (turn[i] - start[i]) + 2 * t * (stop[i] - turn[i]);
  }
  bolt.way = unit(bolt.way);
  if (share >= 1) bolt.state = "landed";
}

/** Moves one to where it is `time` seconds into its cast. `goal` is what it will hit. */
export function moveBolt(bolt: Bolt, spell: Pick<Spell, "element" | "way" | "look">, time: number, caster: Caster, goal: V3) {
  const { grows, speed } = TIMING[spell.element], { ahead } = caster, right = { x: -ahead.z, z: ahead.x };
  if (bolt.state === "landed" || time < bolt.born) return;
  if (time < bolt.leaves) {
    bolt.state = "forms";
    const [across, up, front] = bolt.slot, still = time * 2.3 + bolt.seed * 6.3;
    const place: V3 = spell.way === "fall" ? [goal[0] + across, goal[1] + up, goal[2] + front]
      : [caster.x + right.x * across + ahead.x * front, caster.y + up + Math.sin(still) * 0.035, caster.z + right.z * across + ahead.z * front];
    const aim = unit(between(place, goal)), grown = smooth(bolt.born, bolt.born + grows, time);
    // It grows outwards like a frozen spike, then turns to what it will hit.
    const out: V3 = spell.way === "fall" ? [0, -1, 0] : unit([right.x * across + ahead.x * 0.5, up - 1.1, right.z * across + ahead.z * 0.5]);
    bolt.way = unit(mix(out, aim, smooth(0.35, 1, grown) * smooth(bolt.leaves - 0.42, bolt.leaves - 0.10, time) * 0.75 + 0.25 * smooth(0.5, 1, grown)));
    const back = smooth(bolt.leaves - DRAW, bolt.leaves, time);
    bolt.at = add(place, aim, -0.26 * back);
    return;
  }
  if (bolt.state !== "flies") {
    bolt.state = "flies";
    bolt.from = [...bolt.at];
    // Near or far, there is time to see it go. One that is twice as fast takes half of it.
    bolt.lands = bolt.leaves + Math.min(0.72, Math.max(spell.element === "lightning" ? 0.02 : 0.24, lengthOf(between(bolt.at, goal)) / speed)) / (spell.look?.speed ?? 1);
  }
  const share = Math.min(1, (time - bolt.leaves) / (bolt.lands - bolt.leaves)), t = share ** 1.55, start = bolt.from!, line = between(start, goal), long = lengthOf(line), way = unit(line);
  const side = unit([-way[2], 0, way[0]]), over: V3 = [side[0] * bolt.bend[0], bolt.bend[1], side[2] * bolt.bend[0]];
  const first = add(add(start, way, long * 0.30), over, long), second = add(add(goal, way, -long * 0.34), over, long * 0.55), s = 1 - t;
  for (let i = 0; i < 3; i++) {
    bolt.at[i] = s ** 3 * start[i] + 3 * s * s * t * first[i] + 3 * s * t * t * second[i] + t ** 3 * goal[i];
    bolt.way[i] = 3 * s * s * (first[i] - start[i]) + 6 * s * t * (second[i] - first[i]) + 3 * t * t * (goal[i] - second[i]);
  }
  bolt.way = unit(bolt.way);
  if (share >= 1) bolt.state = "landed";
}
