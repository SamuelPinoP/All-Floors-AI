import type { GameWorld, Live, PlayerState } from "./gameWorld";
import { bars, fallen, hides, placed, solid, stands, tread, within, type Field } from "./fields";
import { AFAR, Ally, bodyOf, COMES, GETS_UP, GOES, MINDS, SEES, STRAYS } from "./allies";
import type { FoeAttack } from "./parts";
import { ATTACKS, FROM, RESTS, Foe } from "./foes";
import { Puppet } from "./puppet";
import { actsAs, moveThing, reachOf } from "./things";
import { chance, HANDS, layOut, moveBolt, moveShip, movesOf, partsOf, TIMING, unit, type Bolt, type Caster, type Effect, type Spell, type V3 } from "./spells";

export type Spot = readonly [x: number, z: number];

/** The land that enemies walk over. */
export interface Place {
  height(x: number, z: number): number;
  open(x: number, z: number): boolean;
  way(from: Spot, to: Spot): Spot[] | null;
}

/** Where the player looks: from their eyes, one metre along. */
export interface Look { from: V3; way: V3 }

/** One spell on its way, from the raised hand to the last shard. */
export interface Cast {
  id: number;
  /** What it sends out. A spell with several parts begins one of these for each. */
  spell: Spell;
  part: number;
  /** Seconds since it began, below 0 for a part that comes later. */
  time: number;
  bolts: Bolt[];
  target: Foe | null;
  /** Its middle on the ground, or the spot that was looked at. It follows an enemy. */
  goal: V3;
  /** Which way it goes, over the ground. */
  ahead: { x: number; z: number };
  /** When the end that all of them make together comes, or came. */
  ends: number;
  ended: boolean;
  /** An enemy casts this one. Each of its bolts goes where somebody was when it left, so they can step aside. */
  by?: { foe: Foe; to: V3[] };
  /** Somebody at the player's side casts this one. */
  from?: Ally;
}

/** A stone that an enemy threw, or an arrow that somebody shot. */
export interface Stone { from: V3; to: V3; at: V3; age: number; lasts: number; size: number; seed: number; by: Foe | Ally; landed: boolean; arrow?: boolean }

/** What happened in the last step, for whoever draws it or makes it sound. */
export type Happening =
  | { what: "cast" | "end"; cast: Cast }
  /** Somebody a spell called is here, or goes again. */
  | { what: "comes" | "goes"; ally: Ally }
  /** A spell took the player from one place to another. */
  | { what: "jumps"; from: V3; to: V3; spell: Spell }
  | { what: "forms" | "leaves" | "lands"; cast: Cast; bolt: Bolt }
  /** Something that runs over the ground hits somebody on its way. */
  | { what: "rams"; cast: Cast; bolt: Bolt; foe: Foe }
  | { what: "notices" | "swings" | "slams" | "freezes" | "thaws" | "burns" | "stuns" | "blinds" | "sees" | "falls"; foe: Foe }
  | { what: "strikes" | "hits" | "sinks" | "rises"; ally: Ally }
  | { what: "opens" | "closes"; field: Field }
  /** Lightning in a field strikes somebody who stands in it. */
  | { what: "zaps"; field: Field; foe: Foe }
  | { what: "flies" | "crashes"; stone: Stone }
  /** An effect that came to somebody, or to the player where that is null. `way` is where a push or a pull goes. */
  | { what: "touches"; effect: Effect["what"]; who: Foe | Ally | null; way: V3 }
  | { what: "hurt" | "down" };

/** Metres from which an enemy can be aimed at, and how far from the middle of the view, in radians. */
const AIMED = 45, BESIDE = 0.62;
/** Seconds a frozen enemy stays frozen, and seconds until all cold has left. */
export const FROZEN = 2.8;
const WARMS = 7;
/** Hits of about this many shards in one cast freeze an enemy. */
const FREEZES = 16;
/** Whether an enemy is so cold that the end of a cast freezes it. */
export const freezes = (foe: Foe) => foe.chill > 0.9;
/** Seconds fire goes on after the last hit, and what it takes each second, next to what one hit took. */
export const BURNS = 4;
export const BURN = 0.08;
/** Seconds an enemy stands still after lightning. */
export const STUNNED = 1.6;
/** Seconds of sleep when nobody says how long. */
export const SLEEPS = 6;
/** What a rock does: how hard it knocks an enemy back, the fastest that one as tall as a golem stumbles, both in metres a second, and for how many seconds. */
export const KNOCK = 1.8, STUMBLES = 3.4, REELS = 0.85;
/** What a spell does by itself. A model does what it's made of. */
const acts = ({ element, thing }: Spell) => (thing ? actsAs(thing) : element);
/** Seconds after darkness until an enemy sees again. */
const SEES_AFTER = 0.6;
/** Seconds a beaten enemy lies about before it's gone. */
export const LIES = 7;
/** Seconds from one beat of a field of lightning to the next. */
export const ZAPS = 0.55;
/** Seconds without a hit before the player gets better, and how much a second. */
const RECOVERS = 5, HEALS = 12;
/** Seconds an enemy that can't see goes on to where it last heard somebody. */
const REMEMBERS = 5;
/** How loud steps are next to a walk, and how fast somebody runs. Casting a spell is heard from further away still. */
const RUNS = 3.1, LOUD = { run: 1.9, cast: 2.4 };
/** Metres from the player within which a spell for allies finds them. */
const HEARS = 25;
const PLAYER_WIDE = 0.35;

const turnTo = (from: number, to: number, most: number) => {
  const way = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-most, Math.min(most, way));
};

/** Whoever walks and strikes here. */
type Body = Foe | Ally;
/** Whom an enemy goes for: the player, or somebody at their side. */
interface Prey { x: number; y: number; z: number; ally: Ally | null }
interface Walk { route: Spot[]; next: number; wait: number }

/** Enemies, spells and the player's health while a world is played. It draws nothing and makes no sound. */
export class Fight {
  readonly foes: { live: Live; foe: Foe }[] = [];
  /** The people at the player's side. Whoever draws them reads where they are and what they do. */
  readonly allies: Ally[] = [];
  readonly casts: Cast[] = [];
  /** Spaces that spells fill for a while. */
  readonly fields: Field[] = [];
  /** Stones in the air. One that came down is still here for the step it did. */
  readonly stones: Stone[] = [];
  /** What happened in the last step. */
  happened: Happening[] = [];
  /** Casts since then. A key is pressed between two steps, and the next one tells of it. */
  private begun: Happening[] = [];
  /** `shield` is what the next blows take first, for so many seconds. */
  readonly player = { health: 100, full: 100, calm: Infinity, shield: 0, shielded: 0 };
  /** A blow throws the player this way, in metres per second. */
  readonly thrown = { x: 0, z: 0 };
  /** The enemy that is aimed at. */
  target: Foe | null = null;
  /** Seconds until each spell is ready again. */
  readonly waits = new Map<string, number>();
  private made = 0;
  private walks = new Map<Body, Walk>();
  /** Whom each enemy goes for, and each ally. */
  private after = new Map<Body, Body | null>();
  private at: PlayerState = { x: 0, y: 0, z: 0, on: null };
  /** How fast the player goes, and how much of the noise of their last spell is left, in seconds. */
  private pace = 0;
  private was: { x: number; z: number } | null = null;
  private rings = 0;
  private puppets = new Map<Foe, Puppet>();
  /** Chosen by hand, so looking around doesn't change it. */
  private kept = false;

  constructor(private game: GameWorld, readonly spells: readonly Spell[], private place: Place, private down: () => void) {
    for (const live of game.live.values()) {
      if (live.foe) this.foes.push({ live, foe: live.foe });
      if (live.ally) this.allies.push(live.ally);
    }
  }

  /** One frame, after the world's own parts have moved. */
  update(delta: number, player: PlayerState, look: Look) {
    this.happened = this.begun;
    this.begun = [];
    const dt = Math.min(delta, 0.1);
    if (dt > 0) this.pace += (Math.min(9, this.was ? Math.hypot(player.x - this.was.x, player.z - this.was.z) / dt : 0) - this.pace) * (1 - Math.exp(-dt * 12));
    this.was = { x: player.x, z: player.z };
    this.rings = Math.max(0, this.rings - dt);
    this.at = player;
    for (const [id, left] of this.waits) if (left > dt) this.waits.set(id, left - dt); else this.waits.delete(id);
    this.darken(dt);
    for (const { live, foe } of this.foes) if (live.shown) this.live(foe, live, dt);
    for (const ally of this.allies) this.help(ally, dt);
    for (let i = this.allies.length - 1; i >= 0; i--) if (this.allies[i].gone > GOES) { this.walks.delete(this.allies[i]); this.after.delete(this.allies[i]); this.allies.splice(i, 1); }
    this.hail(dt);
    for (const { live, foe } of this.foes) if (live.shown && foe.stiff) live.carry([foe.x, foe.y, foe.z], foe.turn, this.puppet(foe).step(dt));
    this.aim(look);
    for (const cast of this.casts) this.fly(cast, dt);
    for (let i = this.casts.length - 1; i >= 0; i--) if (this.casts[i].ended && this.casts[i].time > this.casts[i].ends + 0.5) this.casts.splice(i, 1);
    const fade = Math.exp(-dt * 5.5);
    this.thrown.x *= fade;
    this.thrown.z *= fade;
    this.clock += dt;
    this.player.calm += dt;
    if ((this.player.shielded -= dt) <= 0) this.player.shield = this.player.shielded = 0;
    if (this.player.calm > RECOVERS) this.player.health = Math.min(this.player.full, this.player.health + HEALS * dt);
  }

  /** Fields stand for a while. Whoever is an enemy can't see in dark glass and mist, and the others do what they're made of. */
  private darken(dt: number) {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const field = this.fields[i], stood = stands(field);
      field.age += dt;
      if (field.trail && fallen(field) === 0) tread(field, this.at);
      if (!stood && stands(field)) this.happened.push({ what: "opens", field });
      if (stood && !stands(field)) this.happened.push({ what: "closes", field });
      if (fallen(field) >= 1) { this.fields.splice(i, 1); this.filled.delete(field.id); }
    }
    for (const field of this.fields) {
      if (!stands(field)) continue;
      if (!field.does) { this.soak(field, dt); continue; }
      for (const effect of field.does) {
        if (effect.whom === "enemies" || effect.whom === "everyone") for (const { live, foe } of this.foes) if (live.shown && !foe.beaten && within(field, foe.x, foe.z)) this.affect(foe, effect, dt, [field.ahead.x, 0, field.ahead.z], null);
        if (effect.whom === "allies" || effect.whom === "everyone") for (const ally of this.allies) if (!ally.beaten && within(field, ally.x, ally.z)) this.affectAlly(ally, effect, dt, field.ahead.x, field.ahead.z);
        if ((effect.whom === "you" || effect.whom === "everyone") && within(field, this.at.x, this.at.z)) this.affectPlayer(effect, dt, field.ahead.x, field.ahead.z);
      }
    }
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten) continue;
      const before = foe.blind;
      foe.blind = this.fields.some((field) => (field.does ? field.does.some(({ what, whom }) => what === "blind" && whom !== "you" && whom !== "allies") : field.shape.blinds && hides(field)) && within(field, foe.x, foe.z)) ? SEES_AFTER : Math.max(0, before - dt);
      if (foe.blind && !before) this.happened.push({ what: "blinds", foe });
      if (before && !foe.blind) this.happened.push({ what: "sees", foe });
    }
  }

  /** What a field does by itself to the enemies in it: ice bites and freezes them slowly, fire burns, and lightning strikes one after the other. */
  private soak(field: Field, dt: number) {
    const { of, id } = field, cast = this.filled.get(id);
    if (!cast || !of || hides(field)) return;
    const beat = of === "lightning" && Math.floor(field.age / ZAPS) !== Math.floor((field.age - dt) / ZAPS);
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten || !within(field, foe.x, foe.z)) continue;
      const through = foe.through(of), much = cast.spell.damage * through;
      if (of === "lightning") {
        // Each in its own beat, so a crowd isn't struck like one.
        if (!beat || chance(id + Math.floor(field.age / ZAPS), foe.x + foe.z) < 0.25) continue;
        this.hurt(foe, much * ZAPS * 4 / 3, [0, -1, 0], 1.2);
        this.affect(foe, { what: "stop", whom: "enemies", much: 0, lasts: 0.35 * through }, 1, [0, -1, 0], cast.spell);
        this.happened.push({ what: "zaps", field, foe });
        continue;
      }
      this.hurt(foe, much * dt, [0, 0, 0], 0);
      if (of === "ice") {
        foe.iced = cast.spell;
        foe.burning = 0;
        if (foe.frozen) continue;
        foe.chill = Math.min(1, foe.chill + dt * (0.34 * through + 1 / WARMS));
        // It holds them for a while, and then it begins again.
        if (foe.chill >= 1) this.affect(foe, { what: "freeze", whom: "enemies", much: 0, lasts: FROZEN }, 1, [0, 0, 0], cast.spell);
      }
      else if (of === "fire") { foe.frozen = Math.min(foe.frozen, 1e-6); foe.chill = 0; this.affect(foe, { what: "burn", whom: "enemies", much: Math.max(1, much * 0.35), lasts: BURNS }, dt, [0, 1, 0], cast.spell); }
    }
  }
  /** What the fields that stand were cast as. */
  private filled = new Map<number, Cast>();

  // ------------------------------------------------------------------ aiming
  /** Every enemy that could be aimed at, the one nearest to the middle of the view first. */
  private inView({ from, way }: Look): Foe[] {
    const flat = Math.hypot(way[0], way[2]) || 1, seen: { foe: Foe; score: number }[] = [];
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten) continue;
      const dx = foe.x - from[0], dz = foe.z - from[2], away = Math.hypot(dx, dz);
      if (away > AIMED) continue;
      const beside = Math.acos(Math.max(-1, Math.min(1, (dx * way[0] + dz * way[2]) / (Math.max(0.01, away) * flat))));
      if (beside < BESIDE) seen.push({ foe, score: beside + away / 90 });
    }
    return seen.sort((a, b) => a.score - b.score).map(({ foe }) => foe);
  }

  private aim(look: Look) {
    const seen = this.inView(look), { target } = this;
    if (target && this.kept && !target.beaten && Math.hypot(target.x - this.at.x, target.z - this.at.z) < AIMED) return;
    this.kept = false;
    // It takes a clear change to go from one to another, so the mark doesn't flicker between two.
    if (!target || !seen.includes(target)) this.target = seen[0] ?? null;
    else if (seen[0] !== target) {
      const turn = (foe: Foe) => Math.abs(Math.atan2(look.way[0], look.way[2]) - Math.atan2(foe.x - look.from[0], foe.z - look.from[2]));
      if (turn(seen[0]) < turn(target) - 0.12) this.target = seen[0];
    }
  }

  /** Aim at the next enemy in view. */
  next(look: Look) {
    const seen = this.inView(look);
    if (!seen.length) return;
    this.target = seen[(seen.indexOf(this.target as Foe) + 1) % seen.length];
    this.kept = true;
  }

  // ------------------------------------------------------------------ spells
  /** From 0, just cast, to 1, ready. */
  ready(spell: Spell): number {
    return 1 - Math.min(1, (this.waits.get(spell.id) ?? 0) / Math.max(0.01, spell.cooldown));
  }

  /** Cast the spell on a key. Says whether it began. */
  cast(key: string, look: Look): Cast | null {
    const spell = this.spells.find((item) => item.key === key.toLowerCase());
    if (!spell || this.waits.has(spell.id) || this.casts.some((cast) => !cast.by && !cast.part && cast.time < TIMING[cast.spell.element].first + 0.5)) return null;
    const { x, z } = this.at, near = this.target && Math.hypot(this.target.x - x, this.target.z - z) <= spell.reach ? this.target : null;
    const target = spell.aim === "enemy" ? near : null, goal: V3 = target ? [target.x, target.y, target.z] : this.looked(look, spell.reach);
    const [dx, , dz] = unit([goal[0] - x, 0, goal[2] - z]), all = partsOf(spell).map((sent, part): Cast => {
      const id = ++this.made;
      return { id, spell: sent, part, time: -(sent.after ?? 0), bolts: sent.field ? [] : layOut(sent, id), target, goal: [...goal], ahead: dx || dz ? { x: dx, z: dz } : { x: look.way[0], z: look.way[2] }, ends: Infinity, ended: false };
    });
    this.casts.push(...all);
    this.rings = 1;
    this.waits.set(spell.id, spell.cooldown);
    for (const cast of all) if (cast.time >= 0) this.begin(cast, this.begun);
    return all[0];
  }

  /** A part of a spell begins, now or some time after the first. */
  private begin(cast: Cast, tell: Happening[]) {
    const { id, spell: { element, field: shape, does, look }, ahead, goal } = cast;
    if (shape) {
      const field: Field = { id, shape, of: element, look, does: does?.length ? does : undefined, ...placed(shape, this.at, ahead, { x: goal[0], z: goal[2] }), ahead, age: 0 };
      if (shape.outline === "path") field.trail = [{ x: field.x, z: field.z }];
      this.fields.push(field);
      this.filled.set(id, cast);
    }
    tell.push({ what: "cast", cast });
  }

  /** The place on the ground that the player looks at. */
  private looked({ from, way }: Look, reach: number): V3 {
    for (let away = 1; away < reach + 6; away += 0.5) {
      const x = from[0] + way[0] * away, z = from[2] + way[2] * away, ground = this.place.height(x, z);
      if (from[1] + way[1] * away <= ground) return [x, ground, z];
    }
    const flat = Math.hypot(way[0], way[2]) || 1, far = Math.min(reach, 16), x = this.at.x + way[0] / flat * far, z = this.at.z + way[2] / flat * far;
    return [x, this.place.height(x, z), z];
  }

  /** What one of them will hit: a place on the enemy's body, or on the ground around the spot. */
  private hits(cast: Cast, bolt: Bolt): V3 {
    const { target, goal, ahead } = cast, { round, up, out } = bolt.spot;
    if (target) {
      // They come from where the caster is, so they hit the side that faces there.
      const turn = Math.atan2(-ahead.x, -ahead.z) + round, wide = target.wide * 0.30 * out * (0.72 + 0.5 * Math.sin(Math.min(1, up * 1.15) * Math.PI));
      return [target.x + Math.sin(turn) * wide, target.y + target.tall * up, target.z + Math.cos(turn) * wide];
    }
    const turn = bolt.index * 2.399963, far = 0.35 + Math.sqrt(bolt.index / Math.max(1, cast.bolts.length)) * 1.9, x = goal[0] + Math.cos(turn) * far, z = goal[2] + Math.sin(turn) * far;
    // What comes out of the ground stands in it with its tip up.
    return [x, this.place.height(x, z) + (movesOf(cast.spell) === "rise" ? 0.3 : 0), z];
  }

  private fly(cast: Cast, dt: number) {
    const { spell, bolts, target } = cast, early = cast.time < 0;
    // Nobody waits long to be somewhere else.
    cast.time += early || !spell.does?.some(({ what }) => what === "jump") ? dt : dt * 2;
    if (cast.time < 0) return;
    if (early) this.begin(cast, this.happened);
    if (target) cast.goal = [target.x, target.y, target.z];
    const { by } = cast, own = by?.foe ?? cast.from, caster: Caster = own?.mouth ? { x: own.x + Math.sin(own.turn) * own.mouth, y: own.y + own.tall * 0.82 - HANDS, z: own.z + Math.cos(own.turn) * own.mouth, ahead: cast.ahead, apart: 0.35 } : own ? { x: own.x, y: own.y + (own.tall - 1.75) * 0.6, z: own.z, ahead: cast.ahead } : { x: this.at.x, y: this.at.y, z: this.at.z, ahead: cast.ahead };
    // What comes down from the sky is for where somebody stood when it began, so they see it in time to walk away.
    if (by && spell.way !== "fall" && bolts.every(({ state }) => state === "waits" || state === "forms")) { const { x, y, z } = this.prey(by.foe); cast.goal = [x, y, z]; }
    for (const bolt of bolts) {
      const before = bolt.state;
      if (before === "landed") continue;
      if (spell.element === "ghost") moveShip(bolt, spell.tall ?? 6, cast.time, caster, cast.goal, spell.speed, cast.part % 2 === 1);
      else if (spell.thing) {
        const [x, , z] = bolt.at;
        moveThing(bolt, { thing: spell.thing, look: spell.look }, cast.time, caster, cast.goal, target, this.place.height);
        if (spell.thing.goes === "drive" && bolt.state !== "forms") this.ram(cast, bolt, x, z);
      }
      else {
        if (by && before !== "flies") by.to[bolt.index] = this.meets(cast, bolt);
        moveBolt(bolt, spell, cast.time, caster, by ? by.to[bolt.index] : this.hits(cast, bolt), cast.goal[1]);
      }
      if (bolt.state === before) continue;
      if (before === "waits") this.happened.push({ what: "forms", cast, bolt });
      if (bolt.state === "flies" || (before === "forms" && bolt.state === "landed")) this.happened.push({ what: "leaves", cast, bolt });
      if (bolt.state === "landed") this.land(cast, bolt);
    }
    if (cast.ends === Infinity && bolts.every(({ state }) => state === "landed")) cast.ends = cast.time + TIMING[spell.element].ends;
    if (cast.ended || cast.time < cast.ends) return;
    cast.ended = true;
    this.happened.push({ what: "end", cast });
    if (!target || target.beaten) return;
    if (!target.health) this.beat(target);
    else if (spell.element === "ice" && !spell.does && freezes(target)) {
      target.frozen = FROZEN;
      if (target.doing === "strike") target.begin("rest");
      this.happened.push({ what: "freezes", foe: target });
    }
  }

  private land(cast: Cast, bolt: Bolt) {
    this.happened.push({ what: "lands", cast, bolt });
    if (cast.spell.thing) return this.drop(cast, bolt);
    if (cast.by) return this.touches(bolt.at, cast.spell.damage, bolt.way, cast.spell.element === "stone" ? 6 : 2.5);
    const { target } = cast, [x, , z] = bolt.at;
    // Aimed at a spot, it touches whoever stands where it lands.
    const touched = target ? [target] : this.foes.filter(({ live, foe }) => live.shown && Math.hypot(foe.x - x, foe.z - z) < foe.wide * 0.5 + 0.5).map(({ foe }) => foe);
    for (const foe of touched) this.deal(foe, cast, bolt);
    this.gives(cast, bolt);
  }

  /** What a hit does to an enemy. */
  private deal(foe: Foe, { spell }: Cast, bolt: Bolt) {
    if (foe.beaten) return;
    if (!spell.does) this.usual(foe, spell, bolt);
    else for (const effect of spell.does) if (effect.whom === "enemies" || effect.whom === "everyone") this.affect(foe, effect, 1, bolt.way, spell);
  }

  /** A model comes down, or out of the ground, and hits whoever is in its way. One that ran has hit them already. */
  private drop(cast: Cast, bolt: Bolt) {
    const { target, spell } = cast, thing = spell.thing!, [x, , z] = bolt.at, reach = reachOf(thing), struck = this.rammed.get(bolt);
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten || struck?.has(foe)) continue;
      const dx = foe.x - x, dz = foe.z - z, away = Math.hypot(dx, dz);
      if (foe !== target && (thing.goes === "drive" || away > reach * 0.85 + foe.wide * 0.5)) continue;
      const way: V3 = away > 0.3 ? [dx / away, 0, dz / away] : [cast.ahead.x, 0, cast.ahead.z];
      this.deal(foe, cast, { ...bolt, way });
      // Nobody stays where something large stands now.
      if (thing.goes !== "throw" && actsAs(thing) !== "ghost") this.clear(foe, way, reach * 0.8 + foe.wide * 0.5 - away);
    }
    this.gives(cast, bolt);
  }
  private rammed = new WeakMap<Bolt, Set<Foe>>();

  /** Whoever something runs into on its way from a spot is hit once, and thrown out of its way. */
  private ram(cast: Cast, bolt: Bolt, fromX: number, fromZ: number) {
    const thing = cast.spell.thing!, [wide, , deep] = thing.size, [x, , z] = bolt.at, [wx, , wz] = bolt.way, struck = this.rammed.get(bolt) ?? new Set<Foe>(), went = Math.hypot(x - fromX, z - fromZ);
    this.rammed.set(bolt, struck);
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten || struck.has(foe)) continue;
      const dx = foe.x - x, dz = foe.z - z, along = dx * wx + dz * wz, across = dx * -wz + dz * wx;
      if (Math.abs(across) > wide * 0.5 + foe.wide * 0.4 || along > deep * 0.5 + foe.wide * 0.3 || along < -went - deep * 0.5) continue;
      struck.add(foe);
      this.happened.push({ what: "rams", cast, bolt, foe });
      const out = across < 0 ? -1 : 1, way: V3 = [wx * 0.8 - wz * out * 0.6, 0, wz * 0.8 + wx * out * 0.6];
      this.deal(foe, cast, { ...bolt, way });
      if (actsAs(thing) !== "ghost") this.clear(foe, way, 1.2 + wide * 0.4);
    }
  }

  /** Throws an enemy so many metres aside. */
  private clear(foe: Foe, way: V3, metres: number) {
    if (metres <= 0 || foe.frozen > 0) return;
    foe.reels = Math.max(foe.reels, REELS);
    const fast = Math.min(11, metres * 3.3), had = Math.max(0, foe.push.x * way[0] + foe.push.z * way[2]), more = Math.max(0, fast - had);
    foe.push.x += way[0] * more;
    foe.push.z += way[2] * more;
  }

  /** What a hit gives to those who aren't enemies. */
  private gives(cast: Cast, bolt: Bolt) {
    const { spell: { does } } = cast, [x, , z] = bolt.at;
    // What is meant for the player reaches them wherever they are. What is for everyone has to come down near them.
    const first = cast.bolts.filter(({ state }) => state === "landed").length === 1;
    for (const effect of does ?? []) {
      // However many come down, somebody comes once, and the player goes once.
      if (effect.what === "summon" || effect.what === "jump") { if (first) this[effect.what](cast, effect); continue; }
      if (effect.whom === "allies" || effect.whom === "everyone") for (const ally of this.allies) {
        if (!ally.beaten && (effect.whom === "allies" ? Math.hypot(this.at.x - ally.x, this.at.z - ally.z) < HEARS : Math.hypot(ally.x - x, ally.z - z) < 1.6)) this.affectAlly(ally, effect, 1, bolt.way[0], bolt.way[2]);
      }
      if (effect.whom === "you" || effect.whom === "everyone" && Math.hypot(this.at.x - x, this.at.z - z) < 1.6) this.affectPlayer(effect, 1, bolt.way[0], bolt.way[2]);
    }
  }

  /** Calls somebody to the player's side. Whoever the same spell called before goes. */
  private summon({ spell, goal: [x, , z], target: aimed }: Cast, { much, lasts, helper }: Effect) {
    if (!helper?.size) return;
    const target = aimed ?? this.standsAt(x, z);
    for (const ally of this.allies) if (ally.called?.spell.id === spell.id) this.dismiss(ally);
    const near = target ? target.wide * 0.5 + 1.6 : 0, back = Math.atan2(this.at.x - x, this.at.z - z), apart = Math.max(helper.size[0], helper.size[2] * 0.6) * 0.75;
    for (let i = 0; i < helper.count; i++) {
      // Side by side around the spot, and in front of an enemy that stands on it.
      const turn = back + (i - (helper.count - 1) / 2) * (target ? 0.9 : Math.PI * 2 / helper.count), away = helper.count > 1 || target ? Math.max(near, apart) : 0;
      const [sx, sz] = this.roomAt(x + Math.sin(turn) * away, z + Math.cos(turn) * away);
      const ally = new Ally({ health: much, strength: helper.strength }, bodyOf(helper, `called-${++this.made}`, [sx, this.place.height(sx, sz), sz], target ? Math.atan2(x - sx, z - sz) : back + Math.PI), { helper, spell });
      ally.left = lasts || 20;
      this.allies.push(ally);
      this.happened.push({ what: "comes", ally });
    }
  }

  /** Somebody that a spell called goes again. */
  private dismiss(ally: Ally) {
    if (ally.gone >= 0) return;
    ally.gone = 0;
    this.happened.push({ what: "goes", ally });
  }

  /** The enemy that stands on a spot, where nobody else can. */
  private standsAt(x: number, z: number): Foe | null {
    return this.foes.find(({ live, foe }) => live.shown && !foe.beaten && Math.hypot(foe.x - x, foe.z - z) < foe.wide * 0.5 + 0.4)?.foe ?? null;
  }

  /** The nearest place to a spot where somebody can stand. */
  private roomAt(x: number, z: number): Spot {
    if (this.place.open(x, z)) return [x, z];
    for (let far = 0.6; far < 6; far += 0.6) for (let i = 0; i < 12; i++) {
      const turn = i / 12 * Math.PI * 2, nx = x + Math.sin(turn) * far, nz = z + Math.cos(turn) * far;
      if (this.place.open(nx, nz)) return [nx, nz];
    }
    return [this.at.x, this.at.z];
  }

  /** Takes the player to where the spell came down, as far as it reaches, or as near to it as there is room. */
  private jump({ spell, goal: [x, , z], target: aimed }: Cast, { much }: Effect) {
    const target = aimed ?? this.standsAt(x, z), { x: fromX, y: fromY, z: fromZ } = this.at, away = Math.hypot(x - fromX, z - fromZ), most = Math.min(much || 15, away - (target ? target.wide * 0.5 + 1.3 : 0));
    for (let far = most; far > 0.8; far -= 0.4) {
      const nx = fromX + (x - fromX) / away * far, nz = fromZ + (z - fromZ) / away * far;
      if (!this.place.open(nx, nz) || !this.passes(nx, nz, nx, nz)) continue;
      const to: V3 = [nx, this.place.height(nx, nz), nz];
      this.happened.push({ what: "jumps", from: [fromX, fromY, fromZ], to, spell });
      this.was = null;
      this.thrown.x = this.thrown.z = 0;
      return this.game.send(to);
    }
  }

  /** How hard a part shakes whoever it hits. */
  private force = ({ element, thing }: Spell): number => (thing ? Math.min(9, 3 + reachOf(thing) * 1.5) : element === "fire" ? 2.6 : element === "lightning" ? 1.8 : element === "ghost" ? 6 : element === "stone" ? 3.2 : 1.1);

  /** One of the things that an effect does. `share` is the part of a second that a field has had for it, or 1 for a hit. */
  private affect(foe: Foe, { what, much, lasts }: Effect, share: number, way: V3, spell: Spell | null) {
    const inside = spell === null;
    if (what === "shield") return;
    if (what === "pull") {
      // Towards whoever cast it, and not into them.
      const x = this.at.x - foe.x, z = this.at.z - foe.z, away = Math.hypot(x, z);
      way = away > 0.01 ? [x / away, 0, z / away] : way;
      // What it slides is a seventh of how fast it goes, and that ends before them.
      const room = Math.max(0, (away - foe.wide * 0.5 - 1.6) * 7 - foe.push.x * way[0] - foe.push.z * way[2]);
      much = Math.min(much, inside ? room / Math.max(1e-6, share * 7) : room);
    }
    this.tell(what, foe, way);
    if (what === "damage") this.hurt(foe, much * share * foe.through(spell ? acts(spell) : undefined), way, spell ? this.force(spell) : 0);
    else if (what === "heal") foe.health = Math.min(foe.full, foe.health + much * share);
    else if (what === "sleep") {
      foe.sleeps = Math.max(foe.sleeps, lasts || SLEEPS);
      foe.awake = false;
      foe.heard = null;
      if (foe.doing === "strike") foe.begin("rest");
    }
    else if (what === "push" || what === "pull") { foe.push.x += way[0] * much * (inside ? share * 7 : 1); foe.push.z += way[2] * much * (inside ? share * 7 : 1); if (what === "push" && spell && acts(spell) === "stone") this.stagger(foe); }
    else if (what === "slow") { foe.chill = Math.max(foe.chill, much); foe.iced = spell; }
    else if (what === "blind") foe.blind = Math.max(foe.blind, lasts || (inside ? SEES_AFTER : 4));
    else if (what === "burn") {
      if (!foe.burning) this.happened.push({ what: "burns", foe });
      foe.burnt = Math.max(foe.burning ? foe.burnt : 0, much);
      foe.burning = lasts || BURNS;
      foe.charred = Math.min(1, foe.charred + 0.22 * share);
      foe.lit = spell;
    } else {
      if (what === "freeze") {
        if (!foe.frozen) this.happened.push({ what: "freezes", foe });
        foe.frozen = lasts || FROZEN;
        foe.iced = spell;
      } else {
        if (!foe.stunned) this.happened.push({ what: "stuns", foe });
        foe.stunned = lasts || STUNNED;
        foe.struck = spell;
      }
      if (foe.doing === "strike") foe.begin("rest");
    }
  }

  private affectPlayer({ what, much, lasts }: Effect, share: number, x: number, z: number) {
    const { player, thrown } = this;
    this.tell(what, null, [x, 0, z]);
    if (what === "damage") this.wound(much * share);
    else if (what === "heal") player.health = Math.min(player.full, player.health + much * share);
    else if (what === "shield") { player.shield = Math.max(player.shield, much); player.shielded = Math.max(player.shielded, lasts || 8); }
    else if (what === "push") { thrown.x += x * much * share; thrown.z += z * much * share; }
  }

  private affectAlly(ally: Ally, { what, much, lasts }: Effect, share: number, x: number, z: number) {
    this.tell(what, ally, [x, 0, z]);
    if (what === "damage") this.woundAlly(ally, much * share);
    else if (what === "heal") ally.health = Math.min(ally.full, ally.health + much * share);
    else if (what === "shield") { ally.shield = Math.max(ally.shield, much); ally.shielded = Math.max(ally.shielded, lasts || 8); }
    else if (what === "push") { ally.push.x += x * much * share; ally.push.z += z * much * share; }
  }

  /** Says that an effect came to somebody. Many at once, or a field that goes on and on, are told now and then. */
  private tell(effect: Effect["what"], who: Foe | Ally | null, way: V3) {
    if (effect === "damage") return;
    const key = who ?? this.player, told = this.told.get(key) ?? {};
    if (this.clock - (told[effect] ?? -1) < 0.3) return;
    told[effect] = this.clock;
    this.told.set(key, told);
    this.happened.push({ what: "touches", effect, who, way });
  }
  private told = new WeakMap<object, Partial<Record<Effect["what"], number>>>();
  private clock = 0;
  /** Where the player stands. */
  get feet() { const { x, y, z } = this.at; return { x, y, z }; }

  /** What each kind does by itself. */
  private usual(target: Foe, spell: Spell, bolt: Bolt) {
    const element = acts(spell), through = target.through(element);
    this.hurt(target, spell.damage * through, bolt.way, this.force(spell));
    if (element === "ice") {
      // One large piece is as cold as many small ones.
      target.chill = Math.min(1, Math.max(spell.thing ? 0.5 * through : 0, target.chill + through / FREEZES));
      target.iced = spell;
      target.burning = 0;
    } else if (element === "fire") {
      if (target.frozen) target.frozen = 1e-6;
      target.chill = 0;
      target.charred = Math.min(1, target.charred + 0.22 + spell.damage / target.full);
      target.burnt = Math.max(target.burning ? target.burnt : 0, spell.damage * BURN * through);
      if (!target.burning) this.happened.push({ what: "burns", foe: target });
      target.burning = BURNS;
      target.lit = spell;
    } else if (element === "stone") {
      target.push.x += bolt.way[0] * KNOCK;
      target.push.z += bolt.way[2] * KNOCK;
      this.stagger(target);
    } else if (element === "ghost") {
      // It carries whoever it hits along for a moment, further the faster it sails.
      const pace = (spell.speed ?? TIMING.ghost.speed) * (target.frozen ? 0.4 : 1.1);
      target.push.x += bolt.way[0] * pace;
      target.push.z += bolt.way[2] * pace;
      if (target.doing === "strike") target.begin("rest");
    } else {
      if (!target.stunned) this.happened.push({ what: "stuns", foe: target });
      target.stunned = STUNNED;
      target.struck = spell;
      if (target.doing === "strike") target.begin("rest");
    }
  }

  /** A rock throws an enemy off its feet: it stumbles back, and what it was about to do is over. Small ones go further than large ones. */
  private stagger(foe: Foe) {
    const most = STUMBLES * Math.min(1.5, Math.max(0.7, Math.sqrt(3.6 / foe.tall))), fast = Math.hypot(foe.push.x, foe.push.z), less = fast > most ? most / fast : 1;
    foe.push.x *= less;
    foe.push.z *= less;
    foe.reels = REELS;
    if (foe.doing === "strike") foe.begin("rest");
  }

  /** Takes health from an enemy and shakes it. It falls when nothing else is about to hit it. */
  hurt(foe: Foe, amount: number, way: V3, force: number) {
    foe.health = Math.max(0, foe.health - amount);
    foe.awake = true;
    foe.sleeps = 0;
    foe.shaken.x += way[0] * force;
    foe.shaken.z += way[2] * force;
    if (!foe.frozen) { foe.push.x += way[0] * force * 0.16; foe.push.z += way[2] * force * 0.16; }
    if (!foe.health && !this.casts.some((cast) => cast.target === foe && !cast.ended)) this.beat(foe);
  }

  private beat(foe: Foe) {
    foe.begin("beaten");
    foe.pace = 0;
    this.happened.push({ what: "falls", foe });
  }

  // ------------------------------------------------------------------ enemies
  private live(foe: Foe, live: Live, dt: number) {
    foe.since += dt;
    if (foe.beaten) {
      if (foe.since > LIES) this.game.show(live, false);
      return;
    }
    const slide = Math.exp(-dt * (foe.reels > 0 ? 3 : 7));
    this.step(foe, foe.push.x * dt, foe.push.z * dt);
    foe.push.x *= slide;
    foe.push.z *= slide;
    if (foe.frozen > 0 || foe.stunned > 0) this.rise(foe, dt, 0, 3.5);
    if (foe.frozen > 0) {
      foe.pace = 0;
      this.put(foe, live);
      if ((foe.frozen -= dt) > 0) return;
      foe.frozen = 0;
      foe.chill = 0.55;
      this.happened.push({ what: "thaws", foe });
    }
    foe.chill = Math.max(0, foe.chill - dt / WARMS);
    foe.rests = Math.max(0, foe.rests - dt);
    foe.charred = Math.max(0, foe.charred - (foe.burning ? 0 : dt / WARMS));
    if (foe.burning > 0) {
      foe.burning = Math.max(0, foe.burning - dt);
      foe.health = Math.max(0, foe.health - foe.burnt * dt);
      if (!foe.health && !this.casts.some((cast) => cast.target === foe && !cast.ended)) return this.beat(foe);
    }
    if (foe.stunned > 0) {
      foe.stunned = Math.max(0, foe.stunned - dt);
      foe.pace = 0;
      return this.put(foe, live);
    }
    if (foe.sleeps > 0) {
      foe.sleeps = Math.max(0, foe.sleeps - dt);
      foe.pace = 0;
      this.rise(foe, dt, 0, 1.2);
      return this.put(foe, live);
    }
    if (foe.reels > 0) {
      foe.reels = Math.max(0, foe.reels - dt);
      foe.pace = Math.hypot(foe.push.x, foe.push.z);
      return this.put(foe, live);
    }
    const prey = this.prey(foe), slow = 1 - foe.chill * 0.65, { x, y, z } = prey, away = Math.hypot(x - foe.x, z - foe.z), level = Math.abs(y - foe.y + foe.lift) < 6, dark = foe.blind > 0 || !foe.notice;
    if (foe.heard && (foe.heard.ago += dt) > REMEMBERS) foe.heard = null;
    if (level && away < foe.hears * this.loud(prey)) {
      foe.heard = { x, z, ago: 0 };
      if (!foe.awake) this.wake(foe);
    }
    if (foe.blind && !foe.heard && foe.doing !== "strike") return this.grope(foe, live, dt);
    if (!dark && !foe.awake && away < foe.notice && level) this.wake(foe);
    if (foe.awake && !foe.heard && (dark || away > foe.notice * 2.6)) foe.awake = false;
    if (foe.doing === "strike") return this.strike(foe, live, dt, slow, prey);
    this.rise(foe, dt, foe.high, 2.5);
    // One that can't see goes for the place where the last step was.
    const [gx, gz] = dark && foe.heard ? [foe.heard.x, foe.heard.z] : [x, z], dx = gx - foe.x, dz = gz - foe.z, far = Math.hypot(dx, dz);
    const attack = foe.awake && level ? this.picks(foe, far, [gx, gz]) : null;
    if (foe.keeps && foe.awake && far > 0.3 && (foe.rests || !attack)) return this.circle(foe, dt, slow, [gx, gz], far);
    if (attack) {
      this.stand(foe, dt);
      foe.turn = turnTo(foe.turn, Math.atan2(dx, dz), dt * 2.6 * slow);
      const facing = Math.cos(foe.turn - Math.atan2(dx, dz));
      if (!foe.rests && facing > 0.9) this.attack(foe, attack);
    } else if (foe.awake && !foe.rests && far > 0.3) {
      // Whoever only fights from afar keeps away from somebody who comes too close.
      const shy = far < 3.5 && foe.attacks.every(({ how }) => how === "throw" || how === "cast");
      this.walk(foe, dt, slow, shy ? [foe.x - dx / far * 4, foe.z - dz / far * 4] : [gx, gz]);
      return;
    } else {
      const [hx, , hz] = foe.home.position;
      if (!foe.awake && Math.hypot(hx - foe.x, hz - foe.z) > 1) return this.walk(foe, dt, slow * 0.7, [hx, hz]);
      this.stand(foe, dt);
      if (foe.awake) foe.turn = turnTo(foe.turn, Math.atan2(dx, dz), dt * 1.8);
    }
    this.put(foe, live);
  }

  /** It goes round somebody as far away as it likes to be, and looks at them all the while. */
  private circle(foe: Foe, dt: number, slow: number, [x, z]: Spot, far: number) {
    if ((foe.turns -= dt) <= 0) {
      // Every few seconds it may go the other way.
      foe.turns = 2.5 + 3 * chance(foe.attacked, foe.home.position[0]);
      if (chance(foe.attacked + 11, foe.home.position[2] + foe.turns) < 0.4) foe.round *= -1;
    }
    if (foe.doing !== "walk") foe.begin("walk");
    const ahead = [(x - foe.x) / far, (z - foe.z) / far], near = Math.max(-1, Math.min(1, (far - foe.keeps) / 2)), side = foe.round * Math.sqrt(1 - near * near * 0.9);
    foe.turn = turnTo(foe.turn, Math.atan2(ahead[0], ahead[1]), dt * 3.2 * slow);
    foe.pace += (foe.speed * slow - foe.pace) * (1 - Math.exp(-dt * 3));
    const { x: wasX, z: wasZ } = foe, step = foe.pace * dt;
    this.step(foe, (ahead[0] * near + ahead[1] * side) * step, (ahead[1] * near - ahead[0] * side) * step);
    // A wall or water in the way turns it round.
    if (Math.hypot(foe.x - wasX, foe.z - wasZ) < step * 0.35 && foe.turns < 2.4) { foe.round *= -1; foe.turns = 2.5; }
    const live = this.foes.find((item) => item.foe === foe)?.live;
    if (live) this.put(foe, live);
  }

  private wake(foe: Foe) {
    foe.awake = true;
    this.happened.push({ what: "notices", foe });
    foe.rests = 0.7;
  }

  /** How loud somebody's steps are, next to a walk. Whoever stands still makes no sound. */
  private loud({ ally }: Prey): number {
    if (ally) return ally.pace > 0.4 ? (ally.pace > RUNS ? LOUD.run : 1) : 0;
    return Math.max(this.rings ? LOUD.cast : 0, this.pace < 0.5 ? 0 : this.pace > RUNS ? LOUD.run : 1);
  }

  /** Brings it up or down, as far over the ground as it likes to be. */
  private rise(foe: Foe, dt: number, to: number, fast: number) {
    if (foe.lift === to) return;
    foe.lift += (to - foe.lift) * (1 - Math.exp(-dt * fast));
    if (Math.abs(foe.lift - to) < 0.005) foe.lift = to;
  }

  /** What it does from as far away as this, or null when it has to come closer. It stays with what it chose while that still goes. */
  private picks(foe: Foe, far: number, to: Spot): FoeAttack | null {
    const fits = ({ how }: FoeAttack) => (how === "strike" ? far <= foe.close + PLAYER_WIDE : far >= FROM[how][0] && far <= FROM[how][1] && (how !== "charge" || foe.moves === "fly" || this.free(foe.x, foe.z, ...to)));
    if (foe.plans && fits(foe.plans)) return foe.plans;
    const all = foe.attacks.filter(fits);
    // It likes the first one best, but doesn't do the same every time.
    return foe.plans = all.find((_, i) => i === all.length - 1 || chance(foe.attacked * 7 + i, foe.home.position[0] + foe.home.position[2]) < 0.65) ?? null;
  }

  private attack(foe: Foe, attack: FoeAttack) {
    foe.attack = attack;
    foe.attacked++;
    foe.plans = null;
    foe.ran = 0;
    foe.spent = false;
    foe.begin("strike");
    this.happened.push({ what: "swings", foe });
  }

  private puppet(foe: Foe): Puppet {
    let puppet = this.puppets.get(foe);
    if (!puppet) this.puppets.set(foe, puppet = new Puppet(foe));
    return puppet;
  }

  /** Whom an enemy goes for: whoever is nearest. It takes a clear difference to turn from one to another. */
  private prey(foe: Foe): Prey {
    const old = this.after.get(foe) ?? null, far = (who: { x: number; z: number }, same: boolean) => Math.hypot(who.x - foe.x, who.z - foe.z) * (same ? 0.7 : 1);
    let best: Ally | null = null, least = far(this.at, !old);
    for (const ally of this.allies) if (!ally.beaten && ally.gone < 0 && far(ally, old === ally) < least) { best = ally; least = far(ally, old === ally); }
    // Nobody turns round in the middle of a blow.
    if (foe.doing === "strike") best = old instanceof Ally && !old.beaten ? old : null;
    this.after.set(foe, best);
    const { x, y, z } = best ?? this.at;
    return { x, y, z, ally: best };
  }

  /** In the dark it turns this way and that with short steps. It finds only what it bumps into, and strikes there. */
  private grope(foe: Foe, live: Live, dt: number) {
    const prey = this.prey(foe), dx = prey.x - foe.x, dz = prey.z - foe.z, near = Math.hypot(dx, dz) < foe.wide * 0.5 + PLAYER_WIDE + 0.35 && Math.abs(prey.y - foe.y) < 2;
    foe.awake = false;
    if (near) {
      this.stand(foe, dt);
      foe.turn = turnTo(foe.turn, Math.atan2(dx, dz), dt * 2.2);
      if (!foe.rests && Math.cos(foe.turn - Math.atan2(dx, dz)) > 0.8) this.attack(foe, foe.attacks.find(({ how }) => how === "strike") ?? foe.attacks[0]);
      return this.put(foe, live);
    }
    if (foe.doing !== "walk") foe.begin("walk");
    foe.turn += Math.sin(foe.since * 1.1 + foe.home.position[0]) * dt * 1.3;
    foe.pace += (foe.speed * 0.3 * Math.max(0, Math.sin(foe.since * 0.9)) - foe.pace) * (1 - Math.exp(-dt * 4));
    this.step(foe, Math.sin(foe.turn) * foe.pace * dt, Math.cos(foe.turn) * foe.pace * dt);
    this.put(foe, live);
  }

  private strike(foe: Foe, live: Live, dt: number, slow: number, prey: Prey) {
    const { how } = foe.attack, { lands, over, runs } = ATTACKS[how], dx = prey.x - foe.x, dz = prey.z - foe.z, away = Math.hypot(dx, dz), strikes = how === "strike" || how === "charge";
    // Somebody cold is slow to strike too.
    foe.since -= dt * (1 - slow);
    const before = foe.since - dt * slow;
    // One that flies comes down for a blow.
    this.rise(foe, dt, strikes && foe.since > lands * 0.3 && foe.since < lands + 0.3 ? Math.min(foe.high, 0.3) : foe.high, strikes ? 8 : 2.5);
    if (foe.since < lands * 0.6 && !foe.blind && foe.notice) foe.turn = turnTo(foe.turn, Math.atan2(dx, dz), dt * (how === "strike" ? 1.6 : 3) * slow);
    if (how === "charge" && foe.since >= lands && !foe.spent) {
      // Its clock waits until the run is over.
      foe.since = lands;
      foe.ran += dt;
      foe.pace += (Math.min(11, 3 + foe.speed * 3) * slow - foe.pace) * (1 - Math.exp(-dt * 7));
      const { x, z } = foe;
      this.step(foe, Math.sin(foe.turn) * foe.pace * dt, Math.cos(foe.turn) * foe.pace * dt);
      const hits = away < foe.wide * 0.45 + PLAYER_WIDE + 0.35 && Math.abs(prey.y - foe.y) < 1.8;
      if (hits || foe.ran > 0.25 && Math.hypot(foe.x - x, foe.z - z) < foe.pace * dt * 0.3) this.happened.push({ what: "slams", foe });
      if (hits) this.struck(foe, prey.ally, Math.sin(foe.turn), Math.cos(foe.turn));
      foe.spent = hits || foe.ran > runs || foe.ran > 0.25 && Math.hypot(foe.x - x, foe.z - z) < foe.pace * dt * 0.3;
      return this.put(foe, live);
    }
    this.stand(foe, dt);
    if (before < lands && foe.since >= lands) {
      if (how === "throw") this.toss(foe, prey, away);
      else if (how === "cast") this.conjure(foe, prey, away);
      else if (how === "strike") {
        this.happened.push({ what: "slams", foe });
        const facing = Math.cos(foe.turn - Math.atan2(dx, dz));
        if (away < foe.arm + PLAYER_WIDE && facing > 0.25 && prey.y - foe.y < 1.1 && !this.walled(foe.x, foe.z, prey.x, prey.z)) this.struck(foe, prey.ally, dx / (away || 1), dz / (away || 1));
      }
    }
    if (foe.high || foe.stiff) this.put(foe, live);
    if (foe.since < over) return;
    foe.begin("rest");
    foe.rests = RESTS[how];
  }

  /** It throws a stone at where somebody will be if they go on like this. */
  private toss(foe: Foe, prey: Prey, away: number) {
    const sin = Math.sin(foe.turn), cos = Math.cos(foe.turn), size = Math.min(0.5, 0.16 + foe.tall * 0.07), from: V3 = [foe.x + sin * foe.wide * 0.4, foe.y + foe.tall * 0.9, foe.z + cos * foe.wide * 0.4];
    const arrow = foe.attack.thrown === "arrow", seed = chance(foe.x + this.stones.length, foe.z + away), stone: Stone = { from, to: [prey.x, prey.y + 0.8, prey.z], at: [...from], age: 0, lasts: Math.min(1.7, Math.max(0.45, away / 13)), size, seed, by: foe, landed: false, arrow };
    if (arrow) {
      // An arrow goes for the chest, and sticks in the ground behind whoever it misses.
      const beyond = 1 + 2.4 / Math.max(2, away);
      from[1] = foe.y + foe.tall * 0.72;
      Object.assign(stone, { to: [foe.x + (prey.x - foe.x) * beyond, prey.y, foe.z + (prey.z - foe.z) * beyond], lasts: Math.max(0.2, (away + 2.4) / 27), size: Math.min(1.5, Math.max(0.6, foe.tall * 0.42)) });
      this.happened.push({ what: "flies", stone });
    }
    this.stones.push(stone);
  }

  /** Stones fly in an arc and come down where they were thrown at. */
  private hail(dt: number) {
    for (let i = this.stones.length - 1; i >= 0; i--) {
      const stone = this.stones[i], { from, to, at, lasts } = stone;
      if (stone.landed) { this.stones.splice(i, 1); continue; }
      const t = Math.min(1, (stone.age += dt) / lasts), far = Math.hypot(to[0] - from[0], to[2] - from[2]), high = stone.arrow ? far * 0.035 : 0.5 + far * 0.13;
      const [bx, , bz] = at;
      for (let k = 0; k < 3; k++) at[k] = from[k] + (to[k] - from[k]) * t;
      at[1] += 4 * t * (1 - t) * high;
      // What an enemy throws breaks on a wall of ice.
      const stopped = stone.by instanceof Foe && this.fields.some((field) => at[1] < this.place.height(at[0], at[2]) + field.shape.high && bars(field, bx, bz, at[0], at[2]));
      const way = unit([to[0] - from[0], 0, to[2] - from[2]]), hits = stone.arrow && (stone.by instanceof Ally ? this.pierces(at, stone.by, way) : this.touches(at, stone.by.strength, way, 2.5, -0.3));
      if (t < 1 && !hits && !stopped) continue;
      stone.landed = true;
      this.happened.push({ what: "crashes", stone });
      if (!stone.arrow) this.touches(at, stone.by.strength, way, 6, stone.size);
    }
  }

  /** Whether an arrow of a helper is in an enemy now. */
  private pierces([x, y, z]: V3, { strength }: Ally, way: V3): boolean {
    const hit = this.foes.find(({ live, foe }) => live.shown && !foe.beaten && Math.hypot(foe.x - x, foe.z - z) < foe.wide * 0.5 + 0.2 && y > foe.y - 0.3 && y < foe.y + foe.tall + 0.2);
    if (hit) this.hurt(hit.foe, strength, way, 0.5);
    return Boolean(hit);
  }

  /** A helper that fights from afar shoots, or casts. */
  private aims(ally: Ally, foe: Foe) {
    const dx = foe.x - ally.x, dz = foe.z - ally.z, away = Math.hypot(dx, dz) || 1, { attack, strength, home } = ally, { element, thrown } = attack!;
    if (thrown === "arrow") {
      const beyond = 1 + 2.4 / Math.max(2, away), from: V3 = [ally.x + Math.sin(ally.turn) * ally.home.size[0] * 0.4, ally.y + ally.tall * 0.72, ally.z + Math.cos(ally.turn) * ally.home.size[0] * 0.4];
      // It goes for the chest, and on behind it.
      const stone: Stone = { from, to: [ally.x + dx * beyond, foe.y + foe.tall * 0.5, ally.z + dz * beyond], at: [...from], age: 0, lasts: Math.max(0.2, (away + 2.4) / 27), size: Math.min(1.5, Math.max(0.6, ally.tall * 0.42)), seed: chance(ally.x, ally.z + ally.age), by: ally, landed: false, arrow: true };
      this.stones.push(stone);
      this.happened.push({ what: "flies", stone });
      return;
    }
    const id = ++this.made, count = element === "ice" ? 5 : element === "lightning" ? 1 : 2;
    const spell: Spell = { id: `${home.id} casts`, name: home.label, key: "", element: element!, way: element === "lightning" ? "fall" : "throw", count, damage: strength / count, aim: "enemy", reach: 60, cooldown: 0 };
    const cast: Cast = { id, spell, part: 0, time: 0, bolts: layOut(spell, id), target: foe, goal: [foe.x, foe.y, foe.z], ahead: { x: dx / away, z: dz / away }, ends: Infinity, ended: false, from: ally };
    this.casts.push(cast);
    this.begin(cast, this.happened);
  }

  /** An enemy casts a spell of its own at somebody. */
  private conjure(foe: Foe, prey: Prey, away: number) {
    const { element = "fire", moves, color, count = element === "ice" ? 6 : element === "stone" ? 3 : element === "fire" ? 2 : 1 } = foe.attack, id = ++this.made;
    const spell: Spell = {
      id: `${foe.home.id} casts`, name: foe.home.label, key: "", element, way: element === "lightning" && !moves ? "fall" : "throw", moves, count, damage: foe.strength / count, aim: "look", reach: 60, cooldown: 0,
      ...(color ? { look: { color, bright: 1, size: 1, speed: 1, trail: 1, light: 1, loud: 1, pitch: 1 } } : {}),
    };
    const ahead = away > 0.01 ? { x: (prey.x - foe.x) / away, z: (prey.z - foe.z) / away } : { x: Math.sin(foe.turn), z: Math.cos(foe.turn) };
    const cast: Cast = { id, spell, part: 0, time: 0, bolts: layOut(spell, id), target: null, goal: [prey.x, prey.y, prey.z], ahead, ends: Infinity, ended: false, by: { foe, to: [] } };
    this.casts.push(cast);
    this.begin(cast, this.happened);
  }

  /** Where one of an enemy's bolts would hit whoever it is for. */
  private meets({ goal: [x, y, z] }: Cast, { spot: { round, up, out } }: Bolt): V3 {
    return [x + Math.sin(round) * 0.22 * out, y + 0.25 + up * 1.35, z + Math.cos(round) * 0.22 * out];
  }

  /** Something of an enemy's came down here. It hurts the player and their allies, if they are still there. Gives whether it hit anybody. */
  private touches([x, y, z]: V3, amount: number, way: V3, hard: number, wide = 0): boolean {
    let hits = false;
    const near = (who: { x: number; y: number; z: number }) => Math.hypot(who.x - x, who.z - z) < 0.75 + wide && y > who.y - 0.6 && y < who.y + 2.3;
    for (const ally of this.allies) if (!ally.beaten && near(ally)) { hits = true; ally.push.x += way[0] * hard; ally.push.z += way[2] * hard; this.woundAlly(ally, amount); }
    if (!near(this.at)) return hits;
    this.thrown.x += way[0] * hard;
    this.thrown.z += way[2] * hard;
    this.wound(amount);
    return true;
  }

  /** The player is hit, or somebody at their side. */
  private struck(foe: Foe, ally: Ally | null, x: number, z: number) {
    if (ally) {
      ally.push.x += x * 7;
      ally.push.z += z * 7;
      return this.woundAlly(ally, foe.strength);
    }
    const { thrown } = this;
    thrown.x += x * 9;
    thrown.z += z * 9;
    this.wound(foe.strength);
  }

  /** Takes health from the player, what shields them first. */
  private wound(amount: number) {
    const { player, thrown } = this, held = Math.min(player.shield, amount);
    player.shield -= held;
    amount -= held;
    // Fire that somebody stands in hurts all the time, but it isn't a blow each time.
    if (player.calm > 0.4) this.happened.push({ what: "hurt" });
    if (!amount) return;
    player.health = Math.max(0, player.health - amount);
    player.calm = 0;
    if (player.health) return;
    this.happened.push({ what: "down" });
    player.health = player.full;
    thrown.x = thrown.z = 0;
    for (const { foe: other } of this.foes) { other.awake = false; if (other.doing === "strike") other.begin("rest"); }
    this.down();
  }

  private woundAlly(ally: Ally, amount: number) {
    const held = Math.min(ally.shield, amount);
    ally.shield -= held;
    ally.calm = 0;
    ally.health = Math.max(0, ally.health - amount + held);
    if (ally.health || ally.beaten) return;
    ally.begin("beaten");
    ally.pace = 0;
    this.happened.push({ what: "sinks", ally });
  }

  // ------------------------------------------------------------------ allies
  /** One step of somebody at the player's side: they go for an enemy that is near, and otherwise come along or stay at their post. */
  private help(ally: Ally, dt: number) {
    const { home: { position: [hx, , hz] }, guards } = ally;
    ally.since += dt;
    ally.calm += dt;
    ally.rests = Math.max(0, ally.rests - dt);
    if ((ally.shielded -= dt) <= 0) ally.shield = ally.shielded = 0;
    if (ally.called) {
      ally.age += dt;
      if (ally.gone >= 0) { ally.gone += dt; return this.stand(ally, dt); }
      // Whoever is beaten lies there for a moment, and doesn't get up again.
      if ((ally.left -= dt) <= 0 || ally.beaten && ally.since > 2.5) return this.dismiss(ally);
      if (ally.age < COMES) return;
    }
    const slide = Math.exp(-dt * 7);
    this.step(ally, ally.push.x * dt, ally.push.z * dt);
    ally.push.x *= slide;
    ally.push.z *= slide;
    if (ally.beaten) {
      if (ally.since < GETS_UP) return;
      ally.health = ally.full / 2;
      ally.begin("rest");
      this.happened.push({ what: "rises", ally });
    }
    if (ally.calm > RECOVERS) ally.health = Math.min(ally.full, ally.health + HEALS * 0.5 * dt);
    const foe = this.chase(ally, guards ? hx : this.at.x, guards ? hz : this.at.z);
    if (ally.doing !== "strike") this.sinks(ally, dt, ally.high);
    if (ally.doing === "strike") {
      const { lands, over } = ally.hit;
      this.sinks(ally, dt, !ally.attack && ally.since > lands * 0.3 && ally.since < lands + 0.25 ? Math.min(ally.high, 0.3) : ally.high);
      if (foe && ally.since < lands) ally.turn = turnTo(ally.turn, Math.atan2(foe.x - ally.x, foe.z - ally.z), dt * 5);
      if (ally.attack) { if (ally.since - dt < lands && ally.since >= lands && foe) this.aims(ally, foe); }
      else if (ally.since - dt < lands && ally.since >= lands && foe && Math.hypot(foe.x - ally.x, foe.z - ally.z) < foe.wide * 0.5 + 1.3 + ally.ahead) {
        this.happened.push({ what: "hits", ally });
        this.hurt(foe, ally.strength, [Math.sin(ally.turn), 0, Math.cos(ally.turn)], 0.9);
      }
      if (ally.since >= over) { ally.begin("rest"); ally.rests = ally.attack ? 1.3 : 0.45; }
      return this.stand(ally, dt);
    }
    if (foe) {
      const dx = foe.x - ally.x, dz = foe.z - ally.z;
      if (Math.hypot(dx, dz) > foe.wide * 0.5 + (ally.attack ? AFAR : 0.9 + ally.ahead)) return this.walk(ally, dt, 1.4, [foe.x, foe.z]);
      this.stand(ally, dt);
      ally.turn = turnTo(ally.turn, Math.atan2(dx, dz), dt * 5);
      if (!ally.rests && Math.cos(ally.turn - Math.atan2(dx, dz)) > 0.9) { ally.begin("strike"); this.happened.push({ what: "strikes", ally }); }
      return;
    }
    const x = guards ? hx : this.at.x, z = guards ? hz : this.at.z, away = Math.hypot(x - ally.x, z - ally.z);
    // They stop a little behind the player, and set off again only once the player is well ahead.
    if (away > (guards ? 0.8 : ally.doing === "walk" ? STRAYS * 0.7 : STRAYS)) return this.walk(ally, dt, guards ? 1 : Math.min(ally.called ? 8 / ally.speed : 2.6, Math.max(1, away / 4)), [x, z]);
    this.stand(ally, dt);
    if (guards) ally.turn = turnTo(ally.turn, ally.home.rotation_y, dt * 2);
  }

  /** Brings somebody who flies down for a blow, and up again. */
  private sinks(ally: Ally, dt: number, to: number) { if (ally.high) { ally.lift += (to - ally.lift) * (1 - Math.exp(-dt * (to < ally.lift ? 8 : 2.5))); ally.y = this.place.height(ally.x, ally.z) + ally.lift; } }

  /** The enemy somebody goes for: the nearest one to them that isn't too far from the player or from their post. */
  private chase(ally: Ally, x: number, z: number): Foe | null {
    const old = this.after.get(ally) ?? null;
    let best: Foe | null = null, least = Infinity;
    for (const { live, foe } of this.foes) {
      if (!live.shown || foe.beaten || Math.hypot(foe.x - x, foe.z - z) > (ally.called ? SEES : MINDS) || Math.abs(foe.y - ally.y + ally.lift) > 6) continue;
      const away = Math.hypot(foe.x - ally.x, foe.z - ally.z) * (foe === old ? 0.6 : 1);
      if (away < least) { best = foe; least = away; }
    }
    this.after.set(ally, best);
    return best;
  }

  private stand(foe: Body, dt: number) {
    foe.pace *= Math.exp(-dt * 7);
    if (foe.pace < 0.03) foe.pace = 0;
    if (foe.doing === "walk") foe.begin("rest");
  }

  private walk(foe: Body, dt: number, slow: number, [x, z]: Spot) {
    if (foe.doing !== "walk") foe.begin("walk");
    let walk = this.walks.get(foe);
    if (!walk) this.walks.set(foe, walk = { route: [], next: 0, wait: 0 });
    if ((walk.wait -= dt) <= 0) {
      walk.wait = 0.8;
      walk.route = foe instanceof Foe && foe.moves === "fly" || this.free(foe.x, foe.z, x, z) ? [[x, z]] : this.place.way([foe.x, foe.z], [x, z])?.slice(1) ?? [];
      walk.next = 0;
    }
    while (walk.next < walk.route.length - 1 && Math.hypot(walk.route[walk.next][0] - foe.x, walk.route[walk.next][1] - foe.z) < 0.6) walk.next++;
    const goal = walk.route[walk.next];
    if (!goal) return this.stand(foe, dt);
    const dx = goal[0] - foe.x, dz = goal[1] - foe.z, left = Math.hypot(dx, dz), want = Math.atan2(dx, dz);
    foe.turn = turnTo(foe.turn, want, dt * (foe instanceof Foe && foe.moves === "crawl" ? 1.5 : 2.4) * slow);
    // It turns on the spot first when the way lies behind it.
    const ahead = Math.max(0, Math.cos(want - foe.turn));
    foe.pace += (foe.speed * slow * ahead ** 2 - foe.pace) * (1 - Math.exp(-dt * 4));
    const step = Math.min(left, foe.pace * dt);
    this.step(foe, Math.sin(foe.turn) * step, Math.cos(foe.turn) * step);
    const live = this.foes.find((item) => item.foe === foe)?.live;
    if (live) this.put(foe as Foe, live);
  }

  /** Nothing stands on the straight line between two places. */
  private free(x: number, z: number, toX: number, toZ: number): boolean {
    const steps = Math.ceil(Math.hypot(toX - x, toZ - z) / 0.5);
    for (let i = 1; i < steps; i++) if (!this.place.open(x + (toX - x) * i / steps, z + (toZ - z) * i / steps)) return false;
    return !this.walled(x, z, toX, toZ);
  }

  /** Whether ice stands between two places. */
  private walled(x: number, z: number, toX: number, toZ: number): boolean {
    const walls = this.fields.filter(solid), steps = Math.ceil(Math.hypot(toX - x, toZ - z) / 0.4);
    return walls.some((field) => { for (let i = 1; i <= steps; i++) if (bars(field, x + (toX - x) * (i - 1) / steps, z + (toZ - z) * (i - 1) / steps, x + (toX - x) * i / steps, z + (toZ - z) * i / steps)) return true; return false; });
  }

  /** Moves an enemy a little, but not into a wall, water or another enemy. */
  private step(foe: Body, x: number, z: number) {
    if (!x && !z) return;
    const { lift } = foe, room = foe instanceof Foe ? foe.room : foe.wide, inside = foe instanceof Foe && foe.moves === "fly" || !this.place.open(foe.x, foe.z);
    // Nobody walks through ice, except the helpers of whoever put it there.
    const walls = foe instanceof Foe && foe.moves !== "fly" ? this.fields.filter(solid) : [];
    const free = (nx: number, nz: number) => (inside || this.place.open(nx, nz)) && !walls.some((field) => bars(field, foe.x, foe.z, nx, nz)) && this.foes.every(({ foe: other, live }) =>
      other === foe || other.beaten || !live.shown || Math.hypot(other.x - nx, other.z - nz) >= Math.min((other.room + room) * 0.42, Math.hypot(other.x - foe.x, other.z - foe.z)))
      && (foe instanceof Foe || this.allies.every((other) => other === foe || other.beaten || Math.hypot(other.x - nx, other.z - nz) >= Math.min((other.wide + room) * 0.42, Math.hypot(other.x - foe.x, other.z - foe.z))));
    if (free(foe.x + x, foe.z)) foe.x += x;
    if (free(foe.x, foe.z + z)) foe.z += z;
    foe.y = this.place.height(foe.x, foe.z) + lift;
  }

  private put(foe: Foe, live: Live) {
    foe.y = this.place.height(foe.x, foe.z) + foe.lift;
    if (!foe.stiff) live.place([foe.x, foe.y, foe.z], foe.turn);
  }

  /** Whether the player's body may take a step: nobody walks through an enemy, but away from one is always free. */
  passes(x: number, z: number, toX: number, toZ: number): boolean {
    return this.foes.every(({ live, foe }) => {
      if (!live.shown || foe.beaten) return true;
      const room = foe.room * 0.36 + PLAYER_WIDE, before = Math.hypot(foe.x - x, foe.z - z), after = Math.hypot(foe.x - toX, foe.z - toZ);
      return after >= room || after >= before;
    });
  }
}
