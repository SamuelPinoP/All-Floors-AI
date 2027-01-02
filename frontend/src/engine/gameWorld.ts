import type { SceneObject } from "../types";
import type { Ally } from "./allies";
import type { Foe } from "./foes";
import { RUNNERS } from "./runners";
import type { Action, Lasting, Noise, Parts } from "./parts";
import { uprightBox, type Pose } from "./tumble";

/** The player, as the world sees them: where their feet are and what they stand on. */
export interface PlayerState {
  x: number;
  y: number;
  z: number;
  on: string | null;
  /** Where they want to go, in metres per second. Something in the way may still stop them. */
  wish?: { x: number; z: number };
}

/** Somebody who may stand in the way of a door: where their feet are. */
export interface Body { x: number; y: number; z: number }

/** What a world asks of whatever shows it. */
export interface Host {
  /** Everybody who walks about beside the player, the enemies and the allies. */
  people?(): Iterable<Body>;
  /** Words from an object, or from the world. */
  say(text: string, from: SceneObject | null): void;
  /** The count of things picked up changed. */
  items(taken: number, total: number): void;
  /** The game is won. */
  win(text: string | null): void;
  /** Put the player somewhere, or back at the start. */
  sendPlayer(to: NonNullable<Action["to"]> | null): void;
  /** Something is heard once, from where an object is. */
  sound?(name: Noise | "lift_stop", from: SceneObject): void;
  /** Something is set up wrong. It's off; everything else goes on. */
  trouble(text: string): void;
}

/** One part of one object while a game runs. */
export interface Running {
  update?(delta: number, player: PlayerState): void;
  /** Does what a rule asks for, and says whether it could. */
  act?(action: Action): boolean;
  /** The player pressed the use key. Says whether this part did something. */
  use?(): boolean;
  /** Whether the use key would do something now. */
  usable?(player: PlayerState): boolean;
  signal?(name: string): void;
  allTaken?(): void;
  save?(): unknown;
  load?(saved: unknown): void;
}

/** Makes a part run. A new kind of part is one of these, listed in runners.ts. */
export type Runner<K extends keyof Parts> = (part: NonNullable<Parts[K]>, me: Live, world: GameWorld) => Running;

/** An object that does something. `object` is where it is now; `home` is how it was placed. */
export class Live {
  readonly object: SceneObject;
  /** In the world, or gone: picked up or hidden. */
  shown = true;
  /** How bright its lamp is, or null when it has none. */
  lit: number | null = null;
  /** The sound that goes on where it is, and how loud. Null while it's silent. */
  sounding: { name: Lasting; volume: number; reach: number } | null = null;
  /** Its motor runs, because it slides somewhere now. */
  driven = false;
  readonly running = new Map<string, Running>();
  /** Where it fell to, for something with weight. Null while it stands as it was placed. */
  fallen: Pose | null = null;
  /** How it is doing, for an enemy. */
  foe: Foe | null = null;
  /** The same for somebody at the player's side. */
  ally: Ally | null = null;
  /** Goes up when it moves, appears or goes. */
  changes = 0;
  /** How much it set off in this frame. */
  busy = 0;

  constructor(readonly home: SceneObject) {
    this.object = { ...home, position: [...home.position], size: [...home.size] };
  }

  place([x, y, z]: readonly number[], turn: number) {
    const { position } = this.object;
    if (position[0] === x && position[1] === y && position[2] === z && this.object.rotation_y === turn) return;
    position[0] = x; position[1] = y; position[2] = z;
    this.object.rotation_y = turn;
    this.changes++;
  }

  /** It goes about by itself, and leans, hops or falls over as it likes. Others still meet it where it stands. */
  carry(at: readonly number[], turn: number, pose: Pose) {
    this.place(at, turn);
    this.fallen = pose;
    this.changes++;
  }

  /** It fell, rolled or was pushed. `object` becomes the upright box around it. */
  tumble(pose: Pose) {
    this.fallen = pose;
    const round = this.home.parts?.body?.shape === "ball", { position, size, rotation_y } = round
      ? { position: [pose.middle[0], pose.middle[1] - this.home.size[1] / 2, pose.middle[2]] as const, size: this.home.size, rotation_y: 0 } : uprightBox(pose, this.home.size);
    for (let i = 0; i < 3; i++) { this.object.position[i] = position[i]; this.object.size[i] = size[i]; }
    this.object.rotation_y = rotation_y;
    this.changes++;
  }
}

/** Something that goes on sounding, and where it is. */
export interface Sounding { id: string; object: SceneObject; name: Lasting; volume: number; reach: number }

export interface GameState {
  taken: number;
  won: boolean;
  /** What isn't as it was at the start, by object. */
  objects: Record<string, { gone?: true; parts?: Record<string, unknown> }>;
}

/** Things one object may set off in one frame, and things that may wait their turn. A rule that sets itself off forever is stopped here. */
const MOST_AT_ONCE = 100, MOST_WAITING = 2000;

/**
 * The objects that may move, change or go while a game runs. Whatever draws the world keeps these apart
 * from the rest, which never changes.
 */
export function changing(objects: SceneObject[]): Set<string> {
  const ids = new Set<string>();
  for (const { id, parts } of objects) {
    if (!parts) continue;
    if (parts.motion || parts.light || parts.item || parts.body || parts.foe) ids.add(id);
    for (const rule of parts.rules ?? []) for (const { act, object } of rule.do) if (act === "show" || act === "hide" || act === "take") ids.add(object ?? id);
  }
  return ids;
}

/** Something loose that a foot kicks away instead of standing on it. */
const small = ({ home: { parts, size } }: Live) => Boolean(parts?.body) && Math.max(...size) <= 0.5;

/** A world that is being played: every object with parts, and the rules between them. It draws nothing. */
export class GameWorld {
  readonly live = new Map<string, Live>();
  taken = 0;
  total = 0;
  won = false;
  player: PlayerState = { x: 0, y: 0, z: 0, on: null };
  private everything: SceneObject[];
  private solidNow: SceneObject[] | null = null;
  private waiting: { left: number; action: Action; from: Live }[] = [];
  private signals: { name: string; from: Live }[] = [];
  private told = new Set<string>();

  /** Puts the player somewhere else, such as where a spell took them. */
  send(to: [number, number, number]) { this.host.sendPlayer(to); }

  constructor(objects: SceneObject[], private host: Host) {
    this.everything = objects;
    const moving = changing(objects);
    for (const object of objects) if (moving.has(object.id) || object.parts?.rules?.length || object.parts?.sound || object.parts?.ally) this.live.set(object.id, new Live(object));
    for (const me of this.live.values()) {
      for (const name of Object.keys(RUNNERS) as (keyof Parts)[]) {
        const part = me.home.parts?.[name];
        if (part) this.safely(me, () => me.running.set(name, (RUNNERS[name] as Runner<keyof Parts>)(part, me, this)));
      }
      this.total += me.home.parts?.item ? me.home.parts.item.worth ?? 1 : 0;
    }
  }

  /** What stands in the way and can be stood on, where it is now. */
  get solid(): SceneObject[] {
    return this.solidNow ??= this.everything.flatMap((object) => {
      const me = this.live.get(object.id);
      if (!me) return [object];
      // Enemies are kept apart by the fight itself, because they are round and nobody stands on them.
      return me.shown && !me.home.parts?.item && !me.foe && !small(me) ? [me.object] : [];
    });
  }

  /** Whether an object is still there. */
  has(id: string) { return this.live.get(id)?.shown ?? true; }

  /** One step of time. `player` is where they are now. Returns how whatever they stand on carried them. */
  update(delta: number, player: PlayerState): { x: number; z: number } | null {
    this.player = player;
    const ride = player.on ? this.live.get(player.on)?.object : undefined;
    const from = ride && { x: ride.position[0], z: ride.position[2], turn: ride.rotation_y };
    for (const me of this.live.values()) me.busy = 0;
    for (const me of this.live.values()) for (const [name, part] of me.running) if (part.update) this.safely(me, () => part.update!(delta, player), name);
    const due = this.waiting.filter((item) => (item.left -= delta) <= 0);
    if (due.length) this.waiting = this.waiting.filter((item) => item.left > 0);
    for (const { action, from: me } of due) this.safely(me, () => this.perform(action, me), "rules");
    // A signal can send another one, so the list may grow while it is read.
    for (let i = 0; i < this.signals.length; i++) {
      const { name } = this.signals[i];
      for (const me of this.live.values()) for (const [part, running] of me.running) if (running.signal) this.safely(me, () => running.signal!(name), part);
    }
    this.signals = [];
    if (!ride || !from) return null;
    const [x, , z] = ride.position, turn = ride.rotation_y - from.turn, dx = player.x - from.x, dz = player.z - from.z;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    return { x: x + cos * dx + sin * dz - player.x, z: z - sin * dx + cos * dz - player.z };
  }

  /** Everybody whom a door must not go through. */
  bodies(): Body[] {
    const fighters = [...this.live.values()].flatMap(({ foe, ally, shown }) => shown && (foe ?? ally) && (foe ?? ally)!.health > 0 ? [(foe ?? ally)!] : []);
    return [this.player, ...fighters, ...this.host.people?.() ?? []];
  }

  /** Something is heard once, from where an object is now. */
  noise(name: Noise | "lift_stop", { object, shown }: Live) { if (shown) this.host.sound?.(name, object); }

  /** Everything that goes on sounding now: things with a sound of their own, and motors that run. */
  sounding(): Sounding[] {
    const heard: Sounding[] = [];
    for (const { home: { id }, object, shown, sounding, driven } of this.live.values()) {
      if (!shown) continue;
      if (sounding) heard.push({ id, object, ...sounding });
      if (driven) heard.push({ id: `${id} motor`, object, name: "machine", volume: 0.55, reach: 16 });
    }
    return heard;
  }

  /** The nearest thing that the use key would work on, or null. */
  usable(): Live | null {
    let nearest: Live | null = null, distance = Infinity;
    for (const me of this.live.values()) {
      if (!me.shown || ![...me.running.values()].some((part) => part.usable?.(this.player))) continue;
      const away = Math.hypot(me.object.position[0] - this.player.x, me.object.position[2] - this.player.z);
      if (away < distance) { distance = away; nearest = me; }
    }
    return nearest;
  }

  /** The player pressed the use key. Says whether something happened. */
  use(): boolean {
    const me = this.usable();
    let done = false;
    if (me) for (const [name, part] of me.running) if (part.use) this.safely(me, () => { done = part.use!() || done; }, name);
    return done;
  }

  /** Do a list of things for an object, now or after a while. */
  run(actions: Action[], from: Live) {
    for (const action of actions) {
      if (action.after && this.waiting.length >= MOST_WAITING) throw new Error("it starts more than it finishes");
      if (action.after) this.waiting.push({ left: action.after, action, from });
      else this.perform(action, from);
    }
  }

  private perform(action: Action, from: Live) {
    if (++from.busy > MOST_AT_ONCE) throw new Error("it set itself off over and over");
    const { act, text } = action;
    if (act === "say") return this.host.say(text ?? "", from.home);
    if (act === "signal") { this.signals.push({ name: text ?? "", from }); return; }
    if (act === "send_player") return this.host.sendPlayer(action.to ?? null);
    if (act === "play" && action.sound) {
      const at = action.object ? this.everything.find((object) => object.id === action.object) : from.object;
      if (!at) return this.complain(from, "it asks for something that is no longer in this world");
      return this.host.sound?.(action.sound, this.live.get(at.id)?.object ?? at);
    }
    if (act === "win") {
      if (!this.won) { this.won = true; this.host.win(text ?? null); }
      return;
    }
    const target = action.object ? this.live.get(action.object) : from;
    if (!target) {
      const still = this.everything.some((object) => object.id === action.object);
      return this.complain(from, still ? "it asks something to move or change that has no parts" : "it asks for something that is no longer in this world");
    }
    if (act === "show" || act === "hide") return this.show(target, act === "show");
    for (const part of target.running.values()) if (part.act?.(action)) return;
    this.complain(from, `"${target.home.label}" can't do that: ${act.replaceAll("_", " ")}`);
  }

  show(me: Live, shown: boolean) {
    if (me.shown === shown) return;
    me.shown = shown;
    me.changes++;
    this.solidNow = null;
  }

  /** The player picked something up. */
  take(me: Live) {
    if (!me.shown) return;
    this.show(me, false);
    this.taken += me.home.parts?.item?.worth ?? 1;
    this.host.items(this.taken, this.total);
    if (this.taken < this.total) return;
    for (const other of this.live.values()) for (const [name, part] of other.running) if (part.allTaken) this.safely(other, () => part.allTaken!(), name);
  }

  /** Runs one part. When it fails, that part stops alone and the world goes on. */
  private safely(me: Live, run: () => void, name?: string) {
    try {
      run();
    } catch (reason) {
      if (name) me.running.delete(name);
      this.complain(me, reason instanceof Error ? reason.message : String(reason), Boolean(name));
    }
  }

  private complain(me: Live, why: string, stopped = false) {
    const text = `${stopped ? `Something on "${me.home.label}" was switched off` : `A rule on "${me.home.label}" doesn't work`}: ${why}.`;
    if (this.told.has(text)) return;
    this.told.add(text);
    this.host.trouble(text);
  }

  /** What changed since the start, for a saved game. */
  save(): GameState {
    const objects: GameState["objects"] = {};
    for (const [id, me] of this.live) {
      const parts: Record<string, unknown> = {};
      for (const [name, part] of me.running) {
        const kept = part.save?.();
        if (kept !== undefined) parts[name] = kept;
      }
      if (!me.shown || Object.keys(parts).length) objects[id] = { ...(me.shown ? {} : { gone: true as const }), ...(Object.keys(parts).length ? { parts } : {}) };
    }
    return { taken: this.taken, won: this.won, objects };
  }

  /** Go on from a saved game. Objects that are no longer in the world are passed over. */
  load(state: GameState) {
    this.taken = Math.min(this.total, Math.max(0, Number(state.taken) || 0));
    this.won = Boolean(state.won);
    for (const [id, kept] of Object.entries(state.objects ?? {})) {
      const me = this.live.get(id);
      if (!me) continue;
      this.show(me, !kept.gone);
      for (const [name, value] of Object.entries(kept.parts ?? {})) this.safely(me, () => me.running.get(name)?.load?.(value), name);
    }
    this.host.items(this.taken, this.total);
  }
}
