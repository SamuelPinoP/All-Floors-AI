import type { FieldShape } from "./fields";
import type { FoeVoice } from "./parts";
import { THING, timed, type Thing } from "./things";

/** One thing that a part of a spell does, and to whom. `Effect` in `backend/app/services/spells.py` checks it. */
export interface Effect {
  what: "damage" | "slow" | "freeze" | "burn" | "stop" | "blind" | "push" | "pull" | "sleep" | "heal" | "shield" | "summon" | "jump";
  whom: "enemies" | "allies" | "you" | "everyone";
  /** Health for damage, heal and shield, health a second for burn, metres a second for push and pull, a share for slow, and metres for a jump. A field does as much every second. */
  much: number;
  /** Seconds it goes on, or 0 for as long as usual. */
  lasts: number;
  /** Who comes, for a spell that calls somebody. `much` is their health and `lasts` how long they stay. */
  helper?: Helper | null;
}
/** Somebody that a spell calls to the player's side: a creature like one in the world, and how it fights. */
export interface Helper {
  label: string;
  /** What it looks like, by the names of a creature's recipe. What its kind has isn't listed. */
  look: { kind: string; belly: string; marks: string; iris: string } & Record<string, unknown>;
  /** What its back is coloured in. */
  color: string;
  size: V3;
  count: number;
  /** What a blow takes, and metres a second. */
  strength: number;
  speed: number;
  moves: "walk" | "crawl" | "float" | "fly";
  voice: FoeVoice;
  /** How it goes for an enemy: it runs up to it, shoots arrows, or casts from where it stands. */
  fights: "close" | "arrows" | "ice" | "fire" | "lightning" | "stone";
}
/** One thing that a spell sends out: shards, balls, bolts, a field, a ship or a model. */
export interface SpellPart {
  element: Element;
  /** Thrown from around the caster, or falling from the sky. */
  way: "throw" | "fall";
  /** How they get there, where that isn't a fan from the caster or a rain from above. */
  moves?: Moves | "fan";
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
  /** Only for a spell that sends a model. */
  thing?: Thing;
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

export const ELEMENTS = ["ice", "fire", "lightning", "stone", "dark", "mist", "ghost", "thing"] as const;
export type Element = (typeof ELEMENTS)[number];
export type V3 = [number, number, number];
/** One after the other, winding around one line, in a high arc, in wide curves from everywhere, from all around the enemy, out of the ground, or side by side.
 * `Moves` in `backend/app/services/spells.py` is the same list. */
export const MOVES = ["stream", "drill", "lob", "swarm", "around", "rise", "row"] as const;
export type Moves = (typeof MOVES)[number];
/** What falls from the sky can't come out of the ground as well. */
export const FALLING: readonly Moves[] = ["stream", "drill", "row"];
/** How a spell moves. What makes no sense for where it comes from is left out. */
export const movesOf = ({ way, moves }: Pick<SpellPart, "way" | "moves">): Moves | null => (moves && moves !== "fan" && (way !== "fall" || FALLING.includes(moves)) ? moves : null);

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
  stone: { first: 0.12, forming: 0.5, grows: 0.72, holds: 0.55, leaving: 0.8, speed: 25, ends: 0.3 },
  dark: { first: 0.2, forming: 0, grows: 0.2, holds: 0, leaving: 0.3, speed: 30, ends: 0.9 },
  mist: { first: 0.2, forming: 0, grows: 0.2, holds: 0, leaving: 0.3, speed: 30, ends: 0.9 },
  ghost: { first: 0.25, forming: 0, grows: 1.5, holds: 0.15, leaving: 0, speed: 13, ends: 1.4 },
  thing: THING,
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
  /** For one that winds around a line: where in its ring it stands, in radians, and how wide that is. */
  wind?: { turn: number; wide: number };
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
export function layOut(spell: Pick<Spell, "element" | "way" | "count" | "moves">, seed: number): Bolt[] {
  const { first, forming, grows, holds, leaving, speed } = TIMING[spell.element], { count } = spell, all = Math.max(1, count - 1), falls = spell.way === "fall", moves = movesOf(spell);
  const ready = first + forming + grows + holds;
  // They don't leave one by one from left to right: that would look like a machine.
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => chance(a, seed + 3) - chance(b, seed + 3)), rank = new Array<number>(count);
  order.forEach((index, place) => { rank[index] = place; });
  const bolts = Array.from({ length: count }, (_, index): Bolt => {
    const roll = (k: number) => chance(index + 1, seed + k * 7.3), share = count === 1 ? 0.5 : index / all;
    // A wide fan over head and shoulders, in as many rows as it takes.
    const rows = Math.min(3, Math.ceil(count / 9)), row = index % rows, angle = (share - 0.5) * Math.PI * Math.min(1.12, 0.3 + count * 0.07) + (roll(1) - 0.5) * 0.10;
    const far = 1.22 + row * 0.46 + (roll(2) - 0.5) * 0.16, slot: V3 = falls
      ? [Math.cos(index * 2.399963) * Math.sqrt((index + 0.5) / count) * 2.4, 7.4 + roll(3) * 1.6, Math.sin(index * 2.399963) * Math.sqrt((index + 0.5) / count) * 2.4]
      : [Math.sin(angle) * far * 1.12, 1.42 + Math.cos(angle) * far * 0.86, 0.30 - row * 0.22 + (roll(4) - 0.5) * 0.2];
    // They appear from the middle outwards on both sides.
    const born = first + forming * (Math.abs(share - 0.5) * 2 * 0.85 + roll(5) * 0.15), leaves = ready + leaving * (rank[index] / all) ** 0.85 * (count === 1 ? 0 : 1);
    const side = Math.sin(angle);
    const bolt: Bolt = {
      index, seed: roll(6), born, leaves, lands: leaves + 8 / speed, slot,
      bend: falls ? [(roll(7) - 0.5) * 0.1, 0] : [side * (0.16 + roll(7) * 0.12) + (roll(8) - 0.5) * 0.08, 0.05 + roll(9) * 0.12 + Math.cos(angle) * 0.05],
      spot: { round: (roll(10) - 0.5) * 2.1, up: 0.22 + 0.68 * ((rank[index] * 0.618034 + roll(11) * 0.2) % 1), out: 0.8 + roll(12) * 0.2 },
      state: "waits", at: [0, -1000, 0], way: [0, 1, 0], from: null,
    };
    if (spell.element === "stone" && !falls) {
      // Large, so they hang further apart than what is light and leave the view ahead free, and they go in a low arc.
      bolt.slot = [slot[0] * 1.55 + Math.sign(slot[0] || roll(14) - 0.5) * (count === 1 ? 1.1 : 0.35), 1.0 + (slot[1] - 1.05) * 0.72 + roll(13) * 0.3, slot[2] + 0.25];
      bolt.bend[1] += 0.07;
    }
    return moves ? arrange(bolt, moves, { share, rank: rank[index] / all, count, falls, ready, roll }) : bolt;
  });
  return spell.element === "thing" ? timed(bolts) : bolts;

  /** Another place to wait, another moment to leave and another way there. */
  function arrange(bolt: Bolt, how: Moves, { share, rank: later, count: many, falls: above, ready: set, roll }: { share: number; rank: number; count: number; falls: boolean; ready: number; roll: (k: number) => number }): Bolt {
    const off = (k: number, most: number) => (roll(k) - 0.5) * 2 * most;
    if (how === "stream") {
      // Each one is made just before it goes, out of the same spot.
      const lasts = many === 1 ? 0 : Math.min(1.7, Math.max(0.35, many * 0.075)), made = Math.min(grows, 0.3);
      bolt.born = first + lasts * share;
      bolt.leaves = bolt.born + made;
      bolt.slot = above ? [off(13, 0.55), 8.2 + roll(14), off(15, 0.55)] : [0.62 + off(13, 0.14), 1.5 + off(14, 0.14), 0.75 + off(15, 0.1)];
      bolt.bend = [off(16, 0.025), above ? 0 : 0.025 + roll(17) * 0.02];
    } else if (how === "drill") {
      // Rings of ten that turn while they wait, and wind around one line on their way.
      const ring = Math.floor(bolt.index / 10), turn = bolt.index % 10 / Math.min(10, many - ring * 10) * Math.PI * 2 + ring * 0.3;
      bolt.slot = above ? [0, 8, 0] : [0, 2.05, 1.05 - ring * 0.35];
      bolt.wind = { turn, wide: (above ? 1.5 : 0.72) + ring * 0.28 };
      bolt.born = first + forming * share;
      bolt.leaves = set + 0.45 * share;
      bolt.bend = [0, 0];
    } else if (how === "lob") {
      bolt.leaves = set + leaving * 0.9 * later;
      bolt.bend = [off(13, 0.1), 0.62 + roll(14) * 0.22];
      bolt.spot = { ...bolt.spot, up: 0.62 + 0.34 * roll(15), out: 0.5 + roll(16) * 0.4 };
    } else if (how === "swarm") {
      const way = bolt.index % 2 ? 1 : -1;
      bolt.leaves = set + leaving * 1.25 * later;
      bolt.bend = [way * (0.30 + roll(13) * 0.42), 0.02 + roll(14) * 0.42];
      bolt.spot = { ...bolt.spot, round: way * (0.3 + roll(15) * 1.5) };
    } else if (how === "around") {
      // They come up one by one in a circle, and then all of them close in at once.
      const turn = (bolt.index + 0.5) / many * Math.PI * 2, out = 3.1 + off(13, 0.25), sweep = forming * 1.5;
      bolt.slot = [Math.sin(turn) * out, 0.45 + roll(14) * 1.1, -Math.cos(turn) * out];
      bolt.spot = { ...bolt.spot, round: turn + off(15, 0.1) };
      bolt.born = first + sweep * share;
      bolt.leaves = first + sweep + grows + holds + 0.12 + 0.10 * later;
      bolt.bend = [0, off(16, 0.03)];
    } else if (how === "rise") {
      const turn = bolt.index * 2.399963, out = 0.35 + Math.sqrt((bolt.index + 0.5) / many) * 0.95;
      bolt.slot = [Math.sin(turn) * out, 0, -Math.cos(turn) * out];
      bolt.spot = { round: turn, up: 0.14 + 0.5 * roll(13), out: 1 };
      bolt.born = first + forming * 0.8 * later;
      bolt.leaves = set - 0.1 + leaving * 0.55 * later;
      bolt.bend = [0, 0];
    } else {
      // Side by side, as wide as it takes. From the sky they come down along that line, from one end to the other.
      const wide = Math.min(above ? 7 : 6.5, Math.max(1, many - 1) * (above ? 0.7 : 0.62)), across = many === 1 ? 0 : (share - 0.5) * wide;
      bolt.slot = above ? [across, 7.8 + roll(13) * 0.5, off(14, 0.2)] : [across, 1.35 + off(13, 0.05), 0.85];
      bolt.leaves = above ? set + leaving * share : set + 0.05 * roll(15);
      bolt.bend = [0, above ? 0 : 0.015];
      bolt.spot = { ...bolt.spot, round: (share - 0.5) * 2.2, up: 0.3 + 0.4 * roll(16) };
    }
    bolt.lands = bolt.leaves + 8 / speed;
    return bolt;
  }
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const between = (a: V3, b: V3): V3 => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
export const lengthOf = (v: V3) => Math.hypot(v[0], v[1], v[2]);
export const unit = (v: V3): V3 => { const long = lengthOf(v) || 1; return [v[0] / long, v[1] / long, v[2] / long]; };
const smooth = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };
const mix = (a: V3, b: V3, t: number): V3 => add(a, between(a, b), t);

/** Who casts, from above: where their feet are and which way they face. */
/** About how high over the ground things form between two hands, in metres. */
export const HANDS = 1.35;
export interface Caster { x: number; y: number; z: number; ahead: { x: number; z: number }; /** How far apart things form, next to between two hands. */ apart?: number }

/** A ghost ship rises beside the caster and sails over the ground, in a curve, until its bow is in whoever it was sent at. `other` has it come up on the right instead of the left. */
export function moveShip(bolt: Bolt, tall: number, time: number, caster: Caster, goal: V3, speed: number = TIMING.ghost.speed, other = false) {
  const { ahead } = caster, right = { x: -ahead.z, z: ahead.x }, side = (other ? 1 : -1) * (1.6 + tall * 0.34), front = Math.min(tall * 0.9, Math.hypot(goal[0] - caster.x, goal[2] - caster.z) * 0.35);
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

/** Metres in the ground where a rock begins. */
const DEEP = 0.45;
/** How far a rock is out of the ground, from 0 to 1, `share` of the way through its rise: it strains against the earth first, comes free all at once and swings a little too high. */
export function torn(share: number): number {
  if (share <= 0) return 0;
  if (share < 0.34) return 0.16 * smooth(0, 0.34, share);
  const t = Math.min(1, (share - 0.34) / 0.66) - 1;
  return 0.16 + 0.84 * (1 + 2.1 * t ** 3 + 1.1 * t * t);
}

/** Radians a second that a ring turns while it waits, and how far it turns on its way. */
const TURNS = 2.6, WINDS = 9.5;
/** How much longer it takes along a way that isn't straight. */
const LONGER: Partial<Record<Moves, number>> = { lob: 2.1, swarm: 1.7, drill: 1.35, rise: 0.8 };
/** Two ways across a line that lie at right angles, for one that points anywhere. */
function across(way: V3, { ahead }: Caster): [V3, V3] {
  const side: V3 = Math.abs(way[1]) > 0.94 ? [-ahead.z, 0, ahead.x] : unit([-way[2], 0, way[0]]);
  return [side, unit([side[1] * way[2] - side[2] * way[1], side[2] * way[0] - side[0] * way[2], side[0] * way[1] - side[1] * way[0]])];
}
const ring = ([a, b]: [V3, V3], turn: number, wide: number): V3 => add(add([0, 0, 0], a, Math.cos(turn) * wide), b, Math.sin(turn) * wide);

/** Moves one to where it is `time` seconds into its cast. `goal` is what it will hit, and `floor` the height of the ground there. */
export function moveBolt(bolt: Bolt, spell: Pick<Spell, "element" | "way" | "look" | "moves">, time: number, caster: Caster, goal: V3, floor: number = goal[1]) {
  const { grows, speed } = TIMING[spell.element], { ahead } = caster, right = { x: -ahead.z, z: ahead.x }, moves = movesOf(spell), falls = spell.way === "fall", { wind } = bolt;
  if (bolt.state === "landed" || time < bolt.born) return;
  if (time < bolt.leaves) {
    bolt.state = "forms";
    const still = time * 2.3 + bolt.seed * 6.3, there = falls || moves === "around" || moves === "rise", apart = there ? 1 : caster.apart ?? 1, side = bolt.slot[0] * apart, up = HANDS + (bolt.slot[1] - HANDS) * apart, front = bolt.slot[2] * apart, grown = smooth(bolt.born, bolt.born + Math.min(grows, bolt.leaves - bolt.born), time);
    // In the ground at first, and its tip comes out as it grows.
    const high = moves === "rise" ? floor - 1.15 + 0.75 * grown : there ? goal[1] + up : caster.y + up + Math.sin(still) * 0.035;
    let place: V3 = [(there ? goal[0] : caster.x) + right.x * side + ahead.x * front, high, (there ? goal[2] : caster.z) + right.z * side + ahead.z * front];
    if (spell.element === "stone" && !falls && moves !== "rise") {
      // It comes out of the ground further out than where it will hang, and jolts while the earth still holds it.
      const share = (time - bolt.born) / Math.max(0.01, Math.min(grows, bolt.leaves - bolt.born)), free = torn(share), held = share < 0.34 ? 0.02 * Math.sin(time * 90 + bolt.seed * 20) : 0, out = 1 + 0.5 * (1 - free);
      const ground = (there ? floor : caster.y) - DEEP;
      place = [(there ? goal[0] : caster.x) + (right.x * side + ahead.x * front) * out + held, ground + (high - ground) * free, (there ? goal[2] : caster.z) + (right.z * side + ahead.z * front) * out - held];
    }
    if (wind) place = add(place, ring(across(unit(between(place, goal)), caster), wind.turn + time * TURNS, wind.wide * (0.4 + 0.6 * grown)));
    const aim: V3 = moves === "rise" ? [0, 1, 0] : unit(between(place, goal));
    // It grows outwards like a frozen spike, then turns to what it will hit.
    const out: V3 = falls && !moves ? [0, -1, 0] : moves && moves !== "lob" ? aim : unit([right.x * side + ahead.x * 0.5, up - 1.1, right.z * side + ahead.z * 0.5]);
    bolt.way = unit(mix(out, aim, smooth(0.35, 1, grown) * smooth(bolt.leaves - 0.42, bolt.leaves - 0.10, time) * 0.75 + 0.25 * smooth(0.5, 1, grown)));
    const back = smooth(bolt.leaves - DRAW, bolt.leaves, time);
    bolt.at = add(place, aim, -0.26 * back);
    return;
  }
  if (bolt.state !== "flies") {
    bolt.state = "flies";
    bolt.from = [...bolt.at];
    // Near or far, there is time to see it go. One that is twice as fast takes half of it.
    bolt.lands = bolt.leaves + Math.min(0.72, Math.max(spell.element === "lightning" ? 0.02 : 0.24, lengthOf(between(bolt.at, goal)) / speed)) * (spell.element === "lightning" ? 1 : LONGER[moves!] ?? 1) / (spell.look?.speed ?? 1);
  }
  const share = Math.min(1, (time - bolt.leaves) / (bolt.lands - bolt.leaves)), start = bolt.from!, line = between(start, goal), long = lengthOf(line), way = unit(line);
  // What goes up slows down until it turns, so a high arc has no rush at its start.
  const t = share ** (moves === "lob" ? 1.15 : 1.55), s = 1 - t;
  if (wind) {
    const two = across(way, caster), from = wind.turn + bolt.leaves * TURNS, began = ring(two, from, wind.wide);
    const at = (k: number): V3 => add(add(add(start, line, k), ring(two, from + WINDS * k, wind.wide * (1 - k ** 3))), began, k - 1), near = at(Math.max(0, t - 0.01));
    bolt.at = at(t);
    bolt.way = unit(between(near, at(Math.max(0, t - 0.01) + 0.01)));
    if (share >= 1) bolt.state = "landed";
    return;
  }
  const side = unit([-way[2], 0, way[0]]), over: V3 = [side[0] * bolt.bend[0], bolt.bend[1], side[2] * bolt.bend[0]];
  // Most of them straighten out. One of a swarm swings over to the other side first, and a high arc stays high for long.
  const then = moves === "swarm" ? -0.35 : moves === "lob" ? 0.95 : 0.55;
  const near = add(add(start, way, long * 0.30), over, long), last = add(add(goal, way, -long * 0.34), over, long * then);
  for (let i = 0; i < 3; i++) {
    bolt.at[i] = s ** 3 * start[i] + 3 * s * s * t * near[i] + 3 * s * t * t * last[i] + t ** 3 * goal[i];
    bolt.way[i] = 3 * s * s * (near[i] - start[i]) + 6 * s * t * (last[i] - near[i]) + 3 * t * t * (goal[i] - last[i]);
  }
  bolt.way = unit(bolt.way);
  if (share >= 1) bolt.state = "landed";
}
