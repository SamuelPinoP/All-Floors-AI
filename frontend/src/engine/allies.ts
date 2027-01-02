import type { SceneObject } from "../types";
import type { Doing } from "./foes";
import type { AllyPart } from "./parts";

/** Seconds from the start of a person's blow until it hits, until they stand again, and until they get up after they went down. */
export const HIT = { lands: 0.42, over: 0.95 }, GETS_UP = 12;
/** Metres from which somebody goes for an enemy, and how far they let the player get away before they follow. */
export const MINDS = 12, STRAYS = 3.4;

/** Somebody on the player's side while a game runs. They follow the player or guard a place, and fight by themselves. */
export class Ally {
  readonly full: number;
  health: number;
  readonly strength: number;
  readonly guards: boolean;
  /** Metres per second on foot. They run after a player who is far ahead. */
  readonly speed = 1.9;
  readonly wide = 0.7;
  readonly tall: number;
  x: number; y: number; z: number;
  turn: number;
  pace = 0;
  doing: Doing = "rest";
  since = 0;
  rests = 0;
  push = { x: 0, z: 0 };
  /** Seconds since the last blow, and what a shield still holds back for how long. */
  calm = Infinity;
  shield = 0;
  shielded = 0;

  constructor(part: AllyPart, readonly home: SceneObject) {
    this.full = this.health = Math.max(1, part.health ?? 100);
    this.strength = part.strength ?? 12;
    this.guards = part.stays === "guard";
    [this.x, this.y, this.z] = home.position;
    this.turn = home.rotation_y;
    this.tall = home.size[1];
  }

  /** On the ground, and out of the fight for a while. */
  get beaten() { return this.doing === "beaten"; }

  begin(doing: Doing) {
    this.doing = doing;
    this.since = 0;
  }

  save(): number[] | undefined {
    if (this.health === this.full && this.x === this.home.position[0] && this.z === this.home.position[2]) return undefined;
    return [this.beaten ? 0 : this.health, this.x, this.y, this.z, this.turn].map((value) => Number(value.toFixed(3)));
  }

  load(saved: unknown) {
    if (!Array.isArray(saved) || saved.length !== 5 || !saved.every(Number.isFinite)) return;
    [this.health, this.x, this.y, this.z, this.turn] = saved as number[];
    this.health = Math.min(this.full, Math.max(0, this.health));
    if (!this.health) this.begin("beaten");
  }
}
