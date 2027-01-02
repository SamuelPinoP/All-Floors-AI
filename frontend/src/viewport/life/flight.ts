import type { Preview } from "../../types";
import type { Blossom } from "../meadow/blossoms";

/**
 * Small life in the air of a world: leaves that come loose, butterflies and birds. Here is where each of them is and what
 * it does. `life.ts` draws them, and asks nobody but this.
 */

/** A tree, as far as leaves and birds care. */
export interface Tree { x: number; z: number; /** The ground it stands on, its height and its crown's width. */ foot: number; high: number; wide: number; leafy: boolean }

/** What they have to know about the world. */
export interface Nature {
  trees: readonly Tree[];
  ground(x: number, z: number): number;
  /** Where water stands, or far below the ground. */
  water(x: number, z: number): number;
  /** Whether grass and flowers grow at a place. */
  meadow(x: number, z: number): boolean;
}

/** How much of each there is, from 0 to 1. */
export interface Awake { leaves: number; seeds: number; butterflies: number; birds: number }

/** What the day and the weather are like. */
export interface Day { /** How high the sun stands, in degrees. */ sun: number; rain: number; snow: number; cloud: number; /** How much snow lies. */ white: number; wind: number }

const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const smooth = (low: number, high: number, value: number) => { const t = clamp((value - low) / (high - low)); return t * t * (3 - 2 * t); };

/** Who is about in this weather at this hour. Rain sends all of them home, and so does the night. */
export function awake({ sun, rain, snow, cloud, white, wind }: Day, dry = false): Awake {
  const fair = 1 - smooth(0.05, 0.3, Math.max(rain, snow)), warm = 1 - smooth(0.15, 0.5, white);
  return {
    // Wet leaves stick to the twig, and bare trees have none.
    leaves: fair * warm * (dry ? 0.25 : 1),
    // They are seen in a low sun, and not at all once it's gone.
    seeds: fair * warm * smooth(-1, 3, sun) * (1 - 0.75 * smooth(20, 45, sun)) * (1 - 0.85 * smooth(0.5, 0.9, cloud)),
    butterflies: fair * warm * smooth(6, 14, sun) * (1 - 0.7 * smooth(0.5, 0.95, cloud)) * (1 - smooth(0.6, 0.95, wind)) * (dry ? 0.3 : 1),
    birds: fair * smooth(-4, 1, sun) * (1 - 0.5 * smooth(0.3, 0.8, white)),
  };
}

/** The trees of a world that leaves fall from and birds rest in. Bushes and palms are left out. */
export function treesOf(preview: Pick<Preview, "objects">, ground: (x: number, z: number) => number): Tree[] {
  return preview.objects.filter(({ kind, size, foliage }) => kind === "tree" && size[1] > 3 && !["shrub", "grass", "moss"].includes(foliage?.species ?? "")).map(({ position: [x, , z], size, species, asset }) =>
    ({ x, z, foot: ground(x, z), high: size[1], wide: Math.max(size[0], size[2]), leafy: !/pine|fir|palm|cactus|spruce|dead/.test(`${species} ${asset?.archetype}`) }));
}

/** How hard it gusts at a moment, from 0 to 1: long calm stretches, and a front every ten seconds or so. */
export function gustAt(time: number, wind: number): number {
  const front = Math.sin(time * 0.61) * 0.5 + Math.sin(time * 0.23 + 1.7) * 0.35 + Math.sin(time * 1.37 + 0.4) * 0.15;
  return clamp(smooth(0.05, 0.75, front) * (0.25 + wind * 0.95));
}

type Dice = () => number;
const between = (dice: Dice, low: number, high: number) => low + dice() * (high - low);
const away = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** The short way from one direction to another. */
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export interface Leaf {
  state: "holds" | "falls" | "lies";
  x: number; y: number; z: number;
  /** Which way it faces: round the upright axis, and how far it leans to either side. */
  turn: number; lean: number; roll: number;
  /** Seconds in this state, and how many there will be. */
  age: number; ends: number;
  size: number; /** 0 to 1: which of the colours it has. */ tone: number; seed: number;
}

/** How far from the viewer leaves come loose. */
export const LEAF_REACH = 46;

export class Leaves {
  readonly all: Leaf[];
  constructor(count: number, private dice: Dice = Math.random) {
    this.all = Array.from({ length: count }, () => ({ state: "holds", x: 0, y: 0, z: 0, turn: 0, lean: 0, roll: 0, age: 0, ends: between(dice, 0, 14), size: between(dice, 0.055, 0.1), tone: dice(), seed: dice() * 100 }) as Leaf);
  }

  step(delta: number, nature: Nature, eye: { x: number; z: number }, much: number, gust: number, way: { x: number; z: number }) {
    const near = nature.trees.filter((tree) => tree.leafy && away(tree, eye) < LEAF_REACH), { dice } = this;
    for (const leaf of this.all) {
      // A gust shakes more of them loose.
      leaf.age += delta * (leaf.state === "holds" ? much * (0.35 + gust * 5) : 1);
      if (leaf.state === "holds") {
        if (leaf.age < leaf.ends || !near.length || much < 0.02) continue;
        const tree = near[Math.floor(dice() * near.length)], turn = dice() * Math.PI * 2, far = Math.sqrt(between(dice, 0.15, 1)) * tree.wide * 0.46, up = between(dice, 0.34, 0.86);
        // A crown is widest at half its height.
        const wide = Math.sqrt(Math.max(0.1, 1 - ((up - 0.6) / 0.42) ** 2));
        Object.assign(leaf, { state: "falls", age: 0, x: tree.x + Math.cos(turn) * far * wide, y: tree.foot + tree.high * up, z: tree.z + Math.sin(turn) * far * wide, turn: dice() * 6.28 });
      } else if (leaf.state === "falls") {
        // It swings like a pendulum: fast and flat to one side, a stop, and back.
        const swing = leaf.age * (2.1 + (leaf.seed % 1) * 1.3) + leaf.seed, side = Math.cos(swing), bold = 0.5 + gust * 1.7;
        leaf.x += (way.x * bold + Math.cos(leaf.turn) * side * 0.75) * delta;
        leaf.z += (way.z * bold + Math.sin(leaf.turn) * side * 0.75) * delta;
        leaf.y -= (0.55 + 0.6 * Math.abs(side) - gust * 0.35) * delta;
        leaf.lean = Math.sin(swing) * 0.95;
        leaf.roll = Math.sin(swing * 0.61 + leaf.seed) * 0.7;
        leaf.turn += delta * (0.5 + gust) * Math.sin(leaf.seed * 7);
        const wet = nature.water(leaf.x, leaf.z), low = Math.max(nature.ground(leaf.x, leaf.z), wet) + 0.012;
        if (leaf.y <= low) Object.assign(leaf, { state: "lies", y: low, age: 0, ends: between(dice, 6, 16), lean: wet > low - 0.02 ? 0 : between(dice, -0.22, 0.22), roll: wet > low - 0.02 ? 0 : between(dice, -0.22, 0.22) });
        else if (away(leaf, eye) > LEAF_REACH * 1.7) Object.assign(leaf, { state: "holds", age: 0, ends: between(dice, 2, 14) });
      } else if (leaf.age > leaf.ends) Object.assign(leaf, { state: "holds", age: 0, ends: between(dice, 2, 14) });
    }
  }

  /** How much of a leaf is there: it comes out of the crown and is gone into the ground without a jump. */
  static shown({ state, age, ends }: Leaf): number {
    return state === "holds" ? 0 : state === "falls" ? smooth(0, 0.35, age) : 1 - smooth(ends - 2.5, ends, age);
  }
}

export interface Butterfly {
  state: "flies" | "rests";
  x: number; y: number; z: number; turn: number;
  /** How far its wings are up, from 0 flat to 1 closed over its back. */
  wings: number;
  /** Where it's going, or sits. A flower there has a foot and swings in the wind, and whoever sits on it swings along. */
  goal: { x: number; y: number; z: number } & Partial<Blossom>;
  /** How much it holds on to that flower, from 0 to 1. */
  held: number;
  age: number; ends: number; beat: number; kind: number; size: number;
  /** 0 while it's gone for the night, 1 when it's about. */
  shown: number;
}

/** How far from the viewer they are, at most. */
export const FLUTTER = 12;

export class Butterflies {
  readonly all: Butterfly[];
  constructor(count: number, private dice: Dice = Math.random) {
    this.all = Array.from({ length: count }, (_, i) => ({ state: "flies", x: Infinity, y: 0, z: 0, turn: 0, wings: 0, goal: { x: 0, y: 0, z: 0 }, held: 0, age: 0, ends: 0, beat: dice() * 6, kind: i % 4, size: between(dice, 0.85, 1.2), shown: 0 }) as Butterfly);
  }

  /** A flower to go to: somewhere grass grows, no further than a few metres on. Null where there is none. */
  private flower(nature: Nature, from: { x: number; z: number }, near: number, far: number, flowers: readonly Blossom[]): Butterfly["goal"] | null {
    const { dice } = this, close = flowers.filter((one) => { const d = away(one, from); return d > near && d < far; });
    if (close.length) return close[Math.floor(dice() * close.length)];
    for (let tries = 0; tries < 6; tries++) {
      const turn = dice() * Math.PI * 2, d = between(dice, near, far), x = from.x + Math.cos(turn) * d, z = from.z + Math.sin(turn) * d;
      if (nature.meadow(x, z)) return { x, y: nature.ground(x, z) + between(dice, 0.3, 0.48), z };
    }
    return null;
  }

  /** `you` is somebody they keep away from, and `flowers` are blossoms that are known to stand near here. */
  step(delta: number, nature: Nature, eye: { x: number; z: number }, you: { x: number; z: number } | null, much: number, wind: number, flowers: readonly Blossom[] = []) {
    const { dice } = this;
    this.all.forEach((one, i) => {
      const wanted = i < Math.round(much * this.all.length);
      if (!(away(one, eye) < FLUTTER * 1.6)) {
        one.shown = 0;
        const at = wanted ? this.flower(nature, eye, 3, FLUTTER, flowers) : null;
        if (!at) { one.x = Infinity; return; }
        Object.assign(one, { x: at.x, y: at.y + 0.6, z: at.z, state: "flies", goal: at, age: 0 });
      }
      one.shown = clamp(one.shown + (wanted ? delta : -delta) * 0.9);
      one.age += delta;
      const scared = you !== null && away(one, you) < 1.3;
      if (one.state === "rests") {
        // Slowly open, slowly shut.
        one.wings = 0.52 + 0.46 * Math.sin(one.age * 1.5 + one.beat);
        one.held = 1;
        if (one.age < one.ends && !scared) return;
        const next = this.flower(nature, one, 0.8, scared ? 9 : 5, flowers) ?? one.goal;
        Object.assign(one, { state: "flies", goal: next, age: 0 });
      }
      one.beat += delta * 2 * Math.PI * (8.5 + Math.sin(one.age * 3.1 + i) * 2);
      one.wings = 0.5 + 0.5 * Math.sin(one.beat);
      const { goal } = one, far = away(one, goal), landing = smooth(1.1, 0, far);
      one.held = Math.max(one.held - delta * 3, 1 - smooth(0.05, 0.4, far));
      // Never straight on: it wavers from side to side, drops and catches itself.
      const waver = Math.sin(one.age * 4.3 + i * 2.1) * 0.9 + Math.sin(one.age * 1.9 + i) * 0.7;
      one.turn += turnTo(one.turn, Math.atan2(goal.x - one.x, goal.z - one.z) + waver * (1 - landing)) * Math.min(1, delta * 7);
      const speed = (1.5 - landing * 1.15) * (1 + wind * 0.3);
      one.x += Math.sin(one.turn) * speed * delta;
      one.z += Math.cos(one.turn) * speed * delta;
      const high = goal.y + Math.min(1.1, far * 0.4) * (0.75 + 0.45 * Math.sin(one.age * 2.7 + i * 1.3)) + Math.sin(one.beat) * 0.02;
      one.y += clamp((Math.max(high, nature.ground(one.x, one.z) + 0.18) - one.y) * 4, -2.2, 2.2) * delta;
      if (far < 0.07 && Math.abs(one.y - goal.y) < 0.09) Object.assign(one, { state: "rests", x: goal.x, y: goal.y, z: goal.z, age: 0, ends: between(dice, 2.5, 8) });
      else if (one.age > 14) { one.goal = this.flower(nature, one, 0.8, 5, flowers) ?? goal; one.age = 0; }
    });
  }
}

export interface Bird {
  x: number; y: number; z: number;
  turn: number; /** Into the curve, and up or down. */ bank: number; climb: number;
  /** Where its wings are in their stroke, in radians, how wide that is, and how far they are folded, from 0 to 1. */
  beat: number; stroke: number; folded: number;
  size: number;
}
interface Seat { x: number; y: number; z: number; turn: number }
interface Member extends Bird { side: number; behind: number; over: number; seat: Seat | null; glides: number; speed: number }

/** How high above the land a flock crosses, and how far off it turns back. */
const OVER = [13, 30] as const, TURNS_AT = 130;

/** A few birds that belong together. They cross the sky in wide curves, and rest in a tree from time to time. */
export class Flock {
  readonly birds: Member[];
  state: "flies" | "lands" | "sits" = "flies";
  private lead = { x: 0, y: 0, z: 0, turn: 0 };
  private age = 0;
  private ends: number;
  private started = false;

  constructor(count: number, private dice: Dice = Math.random) {
    this.ends = between(dice, 8, 25);
    this.birds = Array.from({ length: count }, (_, i) => ({
      x: 0, y: 0, z: 0, turn: 0, bank: 0, climb: 0, beat: dice() * 6, stroke: 1, folded: 0, size: between(dice, 0.9, 1.15),
      // Loosely beside and behind the one in front.
      side: (i % 2 ? 1 : -1) * Math.ceil(i / 2) * between(dice, 1.3, 2.4), behind: Math.ceil(i / 2) * between(dice, 1.1, 2.3), over: between(dice, -0.9, 0.9), seat: null, glides: dice() * 9, speed: 0,
    }));
  }

  /** Somewhere off to the side, already on its way. */
  private begin(nature: Nature, eye: { x: number; z: number }) {
    const turn = this.dice() * Math.PI * 2, far = between(this.dice, 50, 95), x = eye.x + Math.cos(turn) * far, z = eye.z + Math.sin(turn) * far;
    this.lead = { x, z, y: nature.ground(x, z) + between(this.dice, ...OVER), turn: Math.atan2(eye.x - x, eye.z - z) + between(this.dice, -0.7, 0.7) };
    for (const bird of this.birds) Object.assign(bird, this.place(bird), { turn: this.lead.turn });
    this.started = true;
  }

  private place({ side, behind, over }: Member): { x: number; y: number; z: number } {
    const { x, y, z, turn } = this.lead;
    return { x: x + Math.cos(turn) * side - Math.sin(turn) * behind, y: y + over, z: z - Math.sin(turn) * side - Math.cos(turn) * behind };
  }

  /** A tree with room on top, not too near to somebody and not too far away to be seen. */
  private rest(nature: Nature, eye: { x: number; z: number }): boolean {
    const trees = nature.trees.filter((tree) => { const d = away(tree, eye); return tree.high > 5 && d > 12 && d < 75; });
    if (!trees.length) return false;
    const tree = trees[Math.floor(this.dice() * trees.length)];
    this.birds.forEach((bird, i) => {
      const turn = i * 2.4 + this.dice(), far = tree.wide * (0.03 + 0.045 * Math.sqrt(i)) * (tree.leafy ? 1.6 : 0.6);
      bird.seat = { x: tree.x + Math.cos(turn) * far, y: tree.foot + tree.high * (tree.leafy ? 0.965 - 0.02 * Math.sqrt(i) : 0.97 - 0.06 * i), z: tree.z + Math.sin(turn) * far, turn: this.dice() * 6.28 };
    });
    return true;
  }

  /** `calm` is false in weather or at an hour when birds stay away: then the flock flies off and is gone. Returns whether there is anything to see. */
  step(delta: number, nature: Nature, eye: { x: number; z: number }, you: { x: number; y: number; z: number } | null, calm: boolean): boolean {
    if (!this.started) { if (!calm) return false; this.begin(nature, eye); }
    this.age += delta;
    const { lead, dice } = this, gone = away(lead, eye);
    const scared = you !== null && this.state !== "flies" && this.birds.some(({ x, y, z }) => Math.hypot(x - you.x, y - you.y, z - you.z) < 8);
    if (this.state !== "flies" && (scared || !calm || this.state === "sits" && this.age > this.ends)) {
      const { x, y, z } = this.birds[0];
      // Up and away from whoever came.
      this.lead = { x, y: y + 2, z, turn: scared && you ? Math.atan2(x - you.x, z - you.z) : dice() * 6.28 };
      Object.assign(this, { state: "flies", age: 0, ends: between(dice, 18, 45) });
      for (const bird of this.birds) bird.seat = null;
      return true;
    }
    if (this.state === "flies") {
      if (!calm && gone > TURNS_AT) { this.started = false; return false; }
      if (calm && this.age > this.ends) { if (this.rest(nature, eye)) Object.assign(this, { state: "lands", age: 0 }); else this.age = 0; }
      // Wide, lazy curves, and back towards the viewer when they got far.
      const back = calm && gone > TURNS_AT * 0.75 ? turnTo(lead.turn, Math.atan2(eye.x - lead.x, eye.z - lead.z)) * 0.55 : Math.sin(this.age * 0.21 + this.birds[0].size * 9) * 0.22;
      lead.turn += back * delta;
      lead.x += Math.sin(lead.turn) * 9 * delta;
      lead.z += Math.cos(lead.turn) * 9 * delta;
      const high = nature.ground(lead.x, lead.z) + OVER[0] + (OVER[1] - OVER[0]) * (0.5 + 0.5 * Math.sin(this.age * 0.13 + this.birds[0].size * 5));
      lead.y += (high - lead.y) * Math.min(1, delta * 0.35);
    }
    let settled = true;
    this.birds.forEach((bird, i) => {
      const { seat } = bird;
      if (seat && bird.folded === 1) {
        // It looks about, in small quick turns.
        if (Math.sin(this.age * 1.7 + i * 4.1) > 0.985) bird.turn += delta * 9 * Math.sin(i * 3.3 + this.age);
        return;
      }
      const goal = seat ?? this.place(bird), dx = goal.x - bird.x, dy = goal.y - bird.y, dz = goal.z - bird.z, far = Math.hypot(dx, dy, dz);
      const before = bird.turn, pace = seat ? Math.min(9, 1.1 + far * 0.85) : clamp(9 + (far - 1) * 0.9, 7, 13);
      bird.speed += (pace - bird.speed) * Math.min(1, delta * 2.5);
      bird.turn += turnTo(bird.turn, far > 0.3 ? Math.atan2(dx, dz) : bird.turn) * Math.min(1, delta * (seat && far < 6 ? 6 : 2.2));
      const turned = turnTo(before, bird.turn) / Math.max(delta, 0.001), flat = Math.hypot(dx, dz), steep = Math.atan2(dy, Math.max(0.5, flat));
      bird.bank += (clamp(-turned * 0.7, -0.9, 0.9) - bird.bank) * Math.min(1, delta * 4);
      bird.climb += (clamp(steep, -0.6, 0.7) - bird.climb) * Math.min(1, delta * 3);
      const run = Math.min(far, bird.speed * delta);
      // Near its seat it goes straight for it, or it would circle around it.
      if (seat && far < 4) { bird.x += dx / far * run || 0; bird.y += dy / far * run || 0; bird.z += dz / far * run || 0; }
      else { bird.x += Math.sin(bird.turn) * Math.cos(bird.climb) * run; bird.z += Math.cos(bird.turn) * Math.cos(bird.climb) * run; bird.y += dy * Math.min(1, delta * 1.2); }
      // A few strokes, then a glide. Going up and landing take work.
      const works = seat && far < 12 || bird.climb > 0.12 ? 1 : smooth(-0.25, 0.25, Math.sin(this.age * 0.9 + bird.glides));
      bird.stroke += ((0.12 + works * 0.88) - bird.stroke) * Math.min(1, delta * 5);
      bird.beat += delta * 2 * Math.PI * (2.2 + works * 3.4 + (seat && far < 5 ? 2.5 : 0));
      bird.folded = clamp(bird.folded - delta * 5);
      if (seat && far < 0.06) Object.assign(bird, { ...seat, folded: 1, bank: 0, climb: 0, stroke: 0, speed: 0 });
      else settled = false;
    });
    if (this.state === "lands" && settled) Object.assign(this, { state: "sits", age: 0, ends: between(dice, 15, 45) });
    return true;
  }
}
