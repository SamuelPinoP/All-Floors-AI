import type { Spell } from "./spells";
import type { SceneObject } from "../types";
import type { FoePart } from "./parts";

/** What an enemy is busy with. */
export type Doing = "rest" | "walk" | "strike" | "beaten";

/** Seconds from the start of a blow until its fist comes down, and until the enemy stands again. */
export const BLOW = { lands: 0.92, over: 2.0 };
/** How far in front of its middle a blow reaches, next to the enemy's own height, and how much of the way round. */
export const ARM = 0.95;

/** An enemy while a game runs: where it is, how it feels and what it's doing. */
export class Foe {
  readonly full: number;
  health: number;
  readonly speed: number;
  readonly strength: number;
  readonly notice: number;
  readonly tall: number;
  readonly wide: number;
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

  constructor(part: FoePart, readonly home: SceneObject) {
    this.full = this.health = Math.max(1, part.health ?? 300);
    this.speed = part.speed ?? 1.7;
    this.strength = part.strength ?? 18;
    this.notice = part.notice ?? 22;
    [this.x, this.y, this.z] = home.position;
    this.turn = home.rotation_y;
    this.tall = home.size[1];
    this.wide = home.size[0];
  }

  /** It is over for this one. */
  get beaten() { return this.doing === "beaten"; }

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
