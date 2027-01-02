import type { SceneObject } from "../types";
import { Ally } from "./allies";
import { Foe } from "./foes";
import { poseAt, roomFor } from "./motion";
import type { Parts, Rule } from "./parts";
import { moved, poseOf } from "./tumble";
import type { PlayerState, Runner, Running } from "./gameWorld";

/** Metres between the player's body and an object's walls, on the ground and up or down. */
export function reachOf({ position: [x, y, z], size: [w, h, d], rotation_y }: SceneObject, player: PlayerState): { flat: number; up: number } {
  const dx = player.x - x, dz = player.z - z, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  const flat = Math.hypot(Math.max(0, Math.abs(cos * dx - sin * dz) - w / 2), Math.max(0, Math.abs(sin * dx + cos * dz) - d / 2));
  return { flat, up: Math.max(0, y - (player.y + BODY), player.y - (y + h)) };
}
const BODY = 1.8;
/** How close is touching, from the middle of the player: half a body and a little. */
const TOUCH = 0.55;
/** Something a floor above or below isn't near. */
const SAME_FLOOR = 2.2;

/** How near a door comes to the middle of somebody, and how many places on its way are looked at. */
const CLEAR = 0.25, LOOKS = 7;
/** How far a door opens when it has to go the other way, in degrees. Any more, and it would go into the wall. */
const OTHER_WAY = 88;

const motion: Runner<"motion"> = (part, me, world) => {
  const seconds = Math.max(0.1, part.seconds ?? 1), rest = part.wait ?? 0;
  // `going` is for something that moves by itself: closing it brings it home, opening it sets it off again.
  let progress = 0, wish = 0, going = Boolean(part.always), waited = rest;
  // Doors never go through anybody. One that wants to close waits in `shuts` until its way is free, and `other` is one that
  // opened to its other side, because somebody stood where it would have gone.
  const door = part.way === "swing" || part.way === "slide" && me.home.category === "building door", angle = part.angle ?? 100;
  let shuts = false, other = false;
  const at = (where: number, flip = other) => poseAt(me.home, flip ? { ...part, angle: -Math.sign(angle) * Math.min(Math.abs(angle), OTHER_WAY) } : part, where);
  const show = () => { const { position, turn } = at(progress); me.place(position, turn); };
  /** Whether nobody stands where it would go. Somebody it only moves away from is no trouble. */
  const free = (to: number, flip = other) => {
    const { size } = me.home, now = at(progress, flip), way = Array.from({ length: LOOKS }, (_, i) => at(progress + (to - progress) * (i + 1) / LOOKS, flip));
    return world.bodies().every((body) => { const room = roomFor(now, size, body); return way.every((pose) => { const left = roomFor(pose, size, body); return left >= CLEAR || left >= room - 1e-4; }); });
  };
  return {
    update(delta) {
      if (part.way === "spin") {
        if (!going && !wish) return;
        progress = (progress + delta / seconds) % 1;
        return show();
      }
      if (door && shuts && free(0)) { shuts = false; wish = 0; }
      if (progress === wish) {
        if (!going || (waited += delta) < rest) return;
        waited = 0;
        wish = 1 - wish;
      }
      const step = delta / seconds, before = progress, next = wish > progress ? Math.min(wish, progress + step) : Math.max(wish, progress - step);
      if (door) {
        // It opens to the side where nobody stands, and stays closed while there is none.
        if (!before && part.way === "swing") {
          other = !free(1, false);
          if (other && !free(1, true)) return;
        }
        if (!free(next)) {
          // Somebody came into its way: a closing door swings back, and an opening one waits.
          if (!wish) { wish = 1; shuts = !part.always; }
          return;
        }
      }
      progress = next;
      show();
      const there = progress === wish;
      if (part.way === "swing") {
        if (!before) world.noise("door_open", me);
        if (!progress) world.noise("door_close", me);
      } else {
        if (there && !part.always) world.noise("lift_stop", me);
        me.driven = !there;
      }
    },
    act({ act }) {
      if (act !== "open" && act !== "close" && act !== "toggle") return false;
      const open = act === "open" || (act === "toggle" && !(part.always ? going : wish && !shuts));
      shuts = false;
      if (part.always) going = open;
      if (door && !open && !part.always && progress && !free(0)) shuts = true;
      else if (!part.always || !open) wish = open ? 1 : 0;
      return true;
    },
    save: () => (part.always && going && part.way === "spin" || !progress && !wish && going === Boolean(part.always) ? undefined : [Number(progress.toFixed(3)), shuts ? 0 : wish, going ? 1 : 0, ...(other ? [1] : [])]),
    load(saved) {
      if (!Array.isArray(saved) || !saved.every(Number.isFinite)) return;
      progress = Math.min(1, Math.max(0, saved[0]));
      wish = saved[1] ? 1 : 0;
      going = Boolean(saved[2]);
      other = Boolean(saved[3]);
      show();
    },
  };
};

/** Seconds a lamp takes to come on. */
const WARM_UP = 0.35;

const light: Runner<"light"> = (part, me) => {
  const first = part.on ?? true;
  let on = first;
  me.lit = on ? 1 : 0;
  return {
    update(delta) { me.lit = Math.min(1, Math.max(0, me.lit! + (on ? delta : -delta) / WARM_UP)); },
    act({ act }) {
      if (act !== "light_on" && act !== "light_off" && act !== "light_toggle") return false;
      on = act === "light_on" || (act === "light_toggle" && !on);
      return true;
    },
    save: () => (on === first ? undefined : on),
    load(saved) { on = Boolean(saved); me.lit = on ? 1 : 0; },
  };
};

const sound: Runner<"sound"> = (part, me) => {
  const first = part.on ?? true, heard = { name: part.name ?? "fire", volume: part.volume ?? 1, reach: part.reach ?? 20 };
  let on = first;
  const turn = (to: boolean) => { on = to; me.sounding = on ? heard : null; };
  turn(first);
  return {
    act({ act }) {
      if (act !== "sound_on" && act !== "sound_off" && act !== "sound_toggle") return false;
      turn(act === "sound_on" || (act === "sound_toggle" && !on));
      return true;
    },
    save: () => (on === first ? undefined : on),
    load(saved) { turn(Boolean(saved)); },
  };
};

const item: Runner<"item"> = (_part, me, world) => ({
  act({ act }) {
    if (act === "take") world.take(me);
    return act === "take";
  },
  // Without a rule of its own, walking into it picks it up.
  update: me.home.parts?.rules?.some((rule) => rule.do.some((action) => action.act === "take" && !action.object)) ? undefined : (_delta, player) => {
    if (!me.shown) return;
    const { flat, up } = reachOf(me.object, player);
    if (flat < TOUCH && up === 0) world.take(me);
  },
});

/** The falling itself is in physics.ts, which moves everything with weight at once. This keeps where it ended up. */
const body: Runner<"body"> = (_part, me) => ({
  save: () => (me.fallen && moved(poseOf(me.home), me.fallen) ? [...me.fallen.middle, ...me.fallen.turned].map((value) => Number(value.toFixed(3))) : undefined),
  load(saved) {
    if (!Array.isArray(saved) || saved.length !== 7 || !saved.every(Number.isFinite)) return;
    const [x, y, z, ...turned] = saved as number[];
    if (Math.hypot(...turned) > 0.5) me.tumble({ middle: [x, y, z], turned: turned as [number, number, number, number] });
  },
});

/** Walking and striking are in fight.ts, which knows them all. This keeps how it was. */
const foe: Runner<"foe"> = (part, me) => {
  const one = me.foe = new Foe(part, me.home);
  return { save: () => one.save(), load(saved) { one.load(saved); me.place([one.x, one.y, one.z], one.turn); } };
};

const rules: Runner<"rules"> = (list, me, world) => {
  // For each rule: whether it was true the last time, how often it ran, and how long since.
  const states = list.map(() => ({ inside: false, ran: 0, since: 0 }));
  const allowed = (rule: Rule, index: number) => !(rule.once && states[index].ran) && world.taken >= (rule.needs ?? 0);
  const go = (rule: Rule, index: number) => {
    if (!allowed(rule, index)) return false;
    states[index].ran++;
    world.run(rule.do, me);
    return true;
  };
  const inReach = (rule: Rule, player: PlayerState) => {
    const { flat, up } = reachOf(me.object, player);
    return flat <= (rule.within ?? 3) && up < SAME_FLOOR;
  };
  let started = false;
  const running: Running = {
    update(delta, player) {
      list.forEach((rule, index) => {
        const state = states[index];
        if (rule.when === "start") { if (!started) go(rule, index); return; }
        if (rule.when === "every") {
          if ((state.since += delta) < Math.max(0.1, rule.seconds ?? 5)) return;
          state.since = 0;
          go(rule, index);
          return;
        }
        if (!me.shown) return;
        if (rule.when === "touch") {
          const { flat, up } = reachOf(me.object, player), inside = player.on === me.home.id || (flat < TOUCH && up === 0);
          // A rule that waits for enough things tries again until it may.
          if (inside && !state.inside) state.inside = go(rule, index) || !rule.needs;
          else if (!inside) state.inside = false;
        } else if (rule.when === "near") {
          const inside = inReach(rule, player);
          if (inside && !state.inside) state.inside = go(rule, index) || !rule.needs;
          else if (!inside) state.inside = false;
        } else if (rule.when === "leave") {
          const inside = inReach(rule, player);
          if (!inside && state.inside) go(rule, index);
          state.inside = inside;
        }
      });
      started = true;
    },
    signal(name) { list.forEach((rule, index) => { if (rule.when === "signal" && rule.signal === name) go(rule, index); }); },
    allTaken() { list.forEach((rule, index) => { if (rule.when === "all_items") go(rule, index); }); },
    save: () => (states.some(({ ran }) => ran) ? states.map(({ ran }) => ran) : undefined),
    load(saved) {
      started = true;
      if (Array.isArray(saved)) states.forEach((state, index) => { state.ran = Number(saved[index]) || 0; });
    },
  };
  const uses = list.map((rule, index) => ({ rule, index })).filter(({ rule }) => rule.when === "use");
  if (uses.length) {
    running.usable = (player) => uses.some(({ rule, index }) => allowed(rule, index) && inReach(rule, player));
    running.use = () => uses.filter(({ rule }) => inReach(rule, world.player)).map(({ rule, index }) => go(rule, index)).some(Boolean);
  }
  return running;
};

/** Somebody at the player's side. The fight moves them, as it does with an enemy. */
const ally: Runner<"ally"> = (part, me) => {
  const mine = me.ally = new Ally(part, me.home);
  return { save: () => mine.save(), load: (saved) => mine.load(saved) };
};

/** Every kind of part, in the order they run each frame: rules before things are picked up, so a coin can still say something. A new kind is one more line here. */
export const RUNNERS: { [K in keyof Parts]-?: Runner<K> } = { motion, light, sound, body, foe, ally, rules, item };
