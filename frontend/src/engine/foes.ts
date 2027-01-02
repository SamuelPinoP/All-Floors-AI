import type { Element, Spell } from "./spells";
import type { SceneObject } from "../types";
import type { FoeAttack, FoeMoves, FoePart, FoeVoice } from "./parts";

/** What an enemy is busy with. */
export type Doing = "rest" | "walk" | "strike" | "beaten";

/** Seconds from the start of a blow until its fist comes down, and until the enemy stands again. */
export const BLOW = { lands: 0.92, over: 2.0 };
/** How far in front of its middle a blow reaches, next to the enemy's own height, and how much of the way round. */
export const ARM = 0.95;

/** When each attack lands, and when it is over. A run begins at `lands` and goes on until it hits somebody, for `runs` seconds at most. */
export const ATTACKS = {
  strike: { ...BLOW, runs: 0 },
  charge: { lands: 0.7, over: 1.6, runs: 1.25 },
  throw: { lands: 0.66, over: 1.5, runs: 0 },
  cast: { lands: 0.55, over: 1.7, runs: 0 },
} as const;
/** From how far away each of them goes, in metres. What isn't here depends on how large the enemy is. */
export const FROM = { charge: [3.5, 15], throw: [4, 30], cast: [3, 32] } as const;
/** Seconds of rest after each. */
export const RESTS = { strike: 0.8, charge: 1.5, throw: 1.3, cast: 2.2 } as const;
/** How much of a spell's harm comes through to somebody who is weak to it, and to somebody who is tough against it. */
export const THROUGH = { weak: 2, tough: 0.35 };
/** How high one that flies stays over the ground, and one that floats. */
export const HIGH = { walk: 0, crawl: 0, float: 0.35, fly: 3.1 } as const;

/** Enemies with a body of their own (`viewport/foes`). Everything else is moved as one piece, and people by their bones. */
export const MADE = ["golem", "wraith", "creature"];
/** Which of those bodies an enemy has. One whose model somebody changed or brought along has none, and moves as one piece. */
export const madeOf = ({ prop_kind, asset }: Pick<SceneObject, "prop_kind" | "asset">) => (asset?.archetype === "own_model" ? undefined : MADE.find((kind) => kind === prop_kind));

/** What an enemy sounds like when nobody said. */
export const soundsLike = (home: Pick<SceneObject, "prop_kind" | "asset">): FoeVoice => ({ wraith: "glass", creature: "beast" } as const)[madeOf(home) ?? ""] ?? "stone";

const STRIKE: FoeAttack = { how: "strike" };

/** An enemy while a game runs: where it is, how it feels and what it's doing. */
export class Foe {
  readonly full: number;
  health: number;
  readonly speed: number;
  readonly strength: number;
  readonly notice: number;
  readonly tall: number;
  readonly wide: number;
  /** How much room it takes among others, in metres. One on four legs is longer than wide. */
  readonly room: number;
  /** How far ahead of its middle its mouth is, for an animal, which casts from there. Without one it casts from its hands. */
  readonly mouth: number;
  x: number; y: number; z: number;
  /** Radians round the upright. At 0 it looks along +z, like every object. */
  turn: number;
  /** Metres per second over the ground. */
  pace = 0;
  doing: Doing = "rest";
  /** Seconds it has been doing that. */
  since = 0;
  /** It has seen the player, and comes for them. */
  awake = false;
  /** How cold it is: 0 is not at all, 1 is as slow as it gets. */
  chill = 0;
  /** Seconds it stays frozen. */
  frozen = 0;
  /** Seconds it still burns, what that takes from its health each second, and how black it is, from 0 to 1. */
  burning = 0;
  burnt = 0;
  charred = 0;
  /** Seconds it can't move, because lightning went through it. */
  stunned = 0;
  /** Seconds it still sleeps. A blow wakes it, and fire that burns on doesn't. */
  sleeps = 0;
  /** Seconds it still staggers back, after a rock hit it. */
  reels = 0;
  /** The spells that made it so, for the colour of their ice, their fire and their sparks. */
  iced: Spell | null = null;
  lit: Spell | null = null;
  struck: Spell | null = null;
  /** Seconds until it can see again, after it stood in darkness. */
  blind = 0;
  /** The last hits push it around: a speed over the ground that dies away. */
  push = { x: 0, z: 0 };
  /** How hard the last hits shook it, and which way. The one who draws it lets it flinch. */
  shaken = { x: 0, z: 0 };
  /** Seconds until it may strike again. */
  rests = 0;
  readonly moves: FoeMoves;
  readonly hears: number;
  readonly attacks: readonly FoeAttack[];
  readonly keeps: number;
  /** Which way round it circles, and seconds until it thinks about that again. */
  round = 1;
  turns = 0;
  /** What it is doing when it strikes. */
  attack: FoeAttack = STRIKE;
  /** Metres between it and the ground, and how many it likes. */
  lift = 0;
  readonly high: number;
  /** Where it last heard somebody, and seconds since. */
  heard: { x: number; z: number; ago: number } | null = null;
  /** Seconds it has run, and whether that's over: it hit somebody, or came to a wall. */
  ran = 0;
  spent = false;
  /** How often it has attacked, so that it doesn't do the same every time. */
  attacked = 0;
  /** What it means to do next. */
  plans: FoeAttack | null = null;
  readonly voice: FoeVoice;
  readonly pitch: number;
  private weak: readonly Element[];
  private tough: readonly Element[];

  constructor(part: FoePart, readonly home: SceneObject) {
    this.full = this.health = Math.max(1, part.health ?? 300);
    this.speed = part.speed ?? 1.7;
    this.strength = part.strength ?? 18;
    this.notice = part.notice ?? 22;
    this.moves = part.moves ?? "walk";
    this.hears = part.hears ?? 0;
    this.attacks = part.attacks?.length ? part.attacks : [STRIKE];
    this.keeps = part.keeps ?? 0;
    this.voice = part.voice ?? soundsLike(home);
    this.pitch = part.pitch ?? 1;
    this.weak = part.weak ?? [];
    this.tough = part.tough ?? [];
    this.high = this.lift = HIGH[this.moves];
    [this.x, this.y, this.z] = home.position;
    this.turn = home.rotation_y;
    this.tall = home.size[1];
    this.wide = home.size[0];
    this.mouth = madeOf(home) === "creature" && home.size[2] >= home.size[0] ? home.size[2] * 0.44 : 0;
    this.room = madeOf(home) === "creature" ? Math.max(this.wide, home.size[2] * 0.6) : this.wide;
  }

  /** It is over for this one. */
  get beaten() { return this.doing === "beaten"; }

  /** Whether nobody made joints or a walk for its body. Then it's moved as one piece. */
  get stiff() { return this.home.kind !== "person" && !madeOf(this.home); }

  /** How much of what a spell does gets through to it. */
  through(element: Element | undefined): number {
    return element === undefined ? 1 : this.weak.includes(element) ? THROUGH.weak : this.tough.includes(element) ? THROUGH.tough : 1;
  }

  /** How close it has to be for a blow, and how far that reaches, from its middle. A wide one that is low has to get as near as a tall one. */
  get close() { return Math.max(this.tall * 0.72, this.wide * 0.55 + 0.2); }
  get arm() { return Math.max(this.tall * ARM, this.wide * 0.55 + 0.7); }

  begin(doing: Doing) {
    this.doing = doing;
    this.since = 0;
  }

  save(): number[] | undefined {
    if (this.health === this.full && this.x === this.home.position[0] && this.z === this.home.position[2]) return undefined;
    return [this.beaten ? 0 : this.health, this.x, this.y, this.z, this.turn, this.awake ? 1 : 0].map((value) => Number(value.toFixed(3)));
  }

  load(saved: unknown) {
    if (!Array.isArray(saved) || saved.length !== 6 || !saved.every(Number.isFinite)) return;
    [this.health, this.x, this.y, this.z, this.turn] = saved as number[];
    this.health = Math.min(this.full, Math.max(0, this.health));
    this.awake = Boolean(saved[5]);
    if (!this.health) { this.begin("beaten"); this.since = Infinity; }
  }
}
