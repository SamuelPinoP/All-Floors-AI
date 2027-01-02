import type { SceneObject } from "../types";
import { ATTACKS, HIGH, type Doing } from "./foes";
import type { AllyPart, FoeAttack } from "./parts";
import type { Helper, Spell } from "./spells";

/** Seconds from the start of a person's blow until it hits, until they stand again, and until they get up after they went down. */
export const HIT = { lands: 0.42, over: 0.95 }, GETS_UP = 12;
/** The same for a creature that a spell called, and how long it takes one to come and to go. */
export const BITE = { lands: 0.62, over: 1.3 }, COMES = 0.55, GOES = 0.6;
/** From how far away a helper shoots or casts, in metres. */
export const AFAR = 13;
/** Metres from which somebody goes for an enemy, and how far they let the player get away before they follow. */
export const MINDS = 12, STRAYS = 3.4;
/** Whoever a spell called came to fight, so they go for enemies further away. */
export const SEES = 24;

/** Bodies that aren't creatures of the workshop, and only take a size and colours. */
export const OTHERS = ["golem", "wraith"];
/** A creature that a spell calls, as a thing in the world. */
export const bodyOf = ({ label, look: { belly, marks, iris, ...look }, color, size }: Helper, id = "called", position: [number, number, number] = [0, 0, 0], turn = 0) => ({
  id, label, kind: "prop", prop_kind: OTHERS.find((other) => other === look.kind) ?? "creature", category: "Creatures", position, size, rotation_y: turn, color, accent: iris, emissive: 0,
  asset: { engine: "p2w-assets-v1", archetype: OTHERS.find((other) => other === look.kind) ?? "creature", label, group: "prop", category: "Creatures", variant: 0, triangles: 0, params: Object.fromEntries(Object.entries(look).filter(([, value]) => value !== null)), materials: { body: color, trim: belly, glass: marks, glow: iris } },
}) as unknown as SceneObject;

/** Somebody on the player's side while a game runs. They follow the player or guard a place, and fight by themselves. */
export class Ally {
  readonly full: number;
  health: number;
  readonly strength: number;
  readonly guards: boolean;
  /** Metres per second on foot. They run after a player who is far ahead. */
  readonly speed: number;
  readonly wide: number;
  /** How far ahead of its middle its mouth is. */
  readonly ahead: number;
  /** How far ahead an animal's fire comes out. Without a mouth like that it comes from its hands. */
  readonly mouth: number;
  /** What it does to an enemy, in the words for one of them, or null for a blow. */
  readonly attack: FoeAttack | null;
  readonly hit: { lands: number; over: number };
  /** How far over the ground it is, and likes to be. */
  lift: number;
  readonly high: number;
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

  /** Seconds since a spell called it, how many it still has, and since when it goes. Somebody who lives in the world always stays. */
  age = Infinity;
  left = Infinity;
  gone = -1;

  constructor(part: AllyPart, readonly home: SceneObject, readonly called: { helper: Helper; spell: Spell } | null = null) {
    const [wide, , long] = home.size, { helper } = called ?? {};
    this.speed = helper?.speed ?? 1.9;
    this.wide = helper ? Math.max(wide, long * 0.6) : 0.7;
    this.ahead = helper ? Math.max(0, long * 0.5 - 0.3) : 0;
    this.mouth = helper && home.prop_kind === "creature" && long >= wide ? long * 0.44 : 0;
    const fights = helper?.fights ?? "close";
    this.attack = fights === "close" ? null : fights === "arrows" ? { how: "throw", thrown: "arrow" } : { how: "cast", element: fights };
    this.hit = this.attack ? ATTACKS[this.attack.how] : helper ? BITE : HIT;
    this.high = this.lift = helper ? HIGH[helper.moves] * (helper.moves === "fly" ? 0.6 : 1) : 0;
    if (helper) this.age = 0;
    this.full = this.health = Math.max(1, part.health ?? 100);
    this.strength = part.strength ?? 12;
    this.guards = part.stays === "guard";
    [this.x, this.y, this.z] = home.position;
    this.turn = home.rotation_y;
    this.tall = home.size[1];
  }

  /** On the ground, and out of the fight for a while. */
  get beaten() { return this.doing === "beaten"; }

  /** How much of it is there, from 0 to 1, while it comes or goes. */
  get there() {
    const come = Math.min(1, this.age / COMES), goes = this.gone < 0 ? 0 : Math.min(1, this.gone / GOES);
    return (1 - (1 - come) ** 3) * (1 - goes * goes);
  }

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
