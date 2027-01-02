import { spotIn, stands, type Field } from "../engine/fields";
import type { Happening } from "../engine/fight";
import { sideOf, stuffOf, type Ear } from "./hearing";
import type { SceneObject } from "../types";
import type { FoeVoice } from "../engine/parts";
import { chance } from "../engine/spells";
import type { Thing } from "../engine/things";
import type { Shot, THROATS } from "./recordings";
import type { WorldSound } from "./worldSound";

/** Metres at which something is half as loud as close by. What isn't here carries 18. */
const CARRIES: Partial<Record<Shot, number>> = { "ice-burst": 30, "fire-hit": 32, "bolt-hit": 60, "golem-slam": 32, "golem-roar": 34, "golem-fall": 28, "golem-step": 15, "beast-call": 30, "wood-call": 30, "bird-call": 30, "arrow-hit": 10 };
/** How tall one is that sounds as it was recorded, in metres. */
const TALL: Record<(typeof THROATS)[number], number> = { beast: 1.5, hiss: 0.9, dead: 1.8, slime: 1.2, metal: 1.95, wood: 4.2, bird: 1 };
const isThroat = (voice: FoeVoice): voice is keyof typeof TALL => voice in TALL;
/** This many of a kind in one frame are enough for an ear. */
const AT_ONCE = 3;

/** Something heavy that came down: a foot, or a stone of a golem that falls apart. `hard` is how hard, from 0 to 1. */
type Thud = { at: { x: number; z: number }; hard: number };

/** A model that a spell sends. The larger it is, the deeper it sounds. */
function hearThing(what: "forms" | "leaves" | "lands" | "rams", thing: Thing, share: number, own: number, play: (name: Shot, loud: number, pitch: number) => void) {
  const deep = Math.min(1.35, Math.max(0.5, (2 / Math.max(...thing.size)) ** 0.35)) * own, light = Math.min(1, 0.35 + Math.max(...thing.size) * 0.18) * share, { goes, shown } = thing;
  if (what === "forms") {
    play("ice-form", 0.55 * share, shown === "fire" ? 0.5 : 0.7 * deep);
    if (goes === "rise") play("golem-step", light, 0.6 * deep);
    return;
  }
  if (what === "leaves") return play("golem-swing", light, (goes === "fall" ? 0.7 : goes === "drive" ? 0.55 : 1) * deep);
  // Whatever it's made of is heard, and then its weight. What ran has hit already.
  if (what === "lands" && goes === "drive") return;
  play("golem-slam", 1.15 * light, 1.1 * deep);
  if (shown === "ghost") return play("ice-burst", 0.7 * light, 0.6 * deep);
  play(shown === "stone" || shown === "ice" ? "knock-stone" : `knock-${stuffOf({ ...thing.body, label: thing.label } as unknown as SceneObject)}`, 1.1 * light, 0.85 * deep);
  if (shown === "ice") play("ice-break", light, deep);
  if (shown === "fire") play("fire-hit", 0.8 * light, deep);
}

/** What a field sounds like as it comes, as it goes, and now and then while it stands: which recording, how loud and how high. Mist makes no sound but a breath of wind. */
const SPACES: Partial<Record<NonNullable<Field["of"]>, { opens: [Shot, number, number][]; closes: [Shot, number, number][]; stands?: [Shot, number, number, every: number] }>> = {
  dark: { opens: [["ice-form", 0.9, 0.5]], closes: [["ice-burst", 0.9, 0.62]] },
  ice: { opens: [["ice-form", 0.9, 0.7], ["ice-frost", 0.9, 0.7]], closes: [["ice-burst", 1, 0.8]] },
  fire: { opens: [["fire-hit", 0.8, 0.7], ["fire-fly", 0.9, 0.6]], closes: [["fire-fly", 0.5, 0.5]], stands: ["fire-burn", 0.8, 0.8, 1.1] },
  lightning: { opens: [["bolt-hit", 0.8, 1.2]], closes: [["bolt-charge", 0.5, 0.8]], stands: ["bolt-charge", 0.6, 1.25, 0.8] },
  mist: { opens: [["golem-swing", 0.5, 0.45]], closes: [] },
};

/** What a fight sounds like. */
export class FightSound {
  constructor(private sound: Pick<WorldSound, "play">) {}
  /** How old each field is when it's heard again. */
  private again = new Map<number, number>();

  /** What happened in one frame, heard from where the player is. */
  hear(happened: readonly Happening[], thuds: readonly Thud[], ear: Pick<Ear, "x" | "z" | "yaw">, fields: readonly Field[] = []) {
    const count = new Map<Shot, number>();
    /** How loud and how high the spell is that is heard now. */
    let voice = { loud: 1, pitch: 1 };
    const at = (name: Shot, x: number, z: number, loud: number, pitch = 1) => {
      const before = count.get(name) ?? 0, away = Math.hypot(x - ear.x, z - ear.z), heard = loud * voice.loud / (1 + (away / (CARRIES[name] ?? 18)) ** 2);
      if (before >= AT_ONCE || heard < 0.02) return;
      count.set(name, before + 1);
      this.sound.play(name, heard, sideOf(x, z, ear), pitch * voice.pitch);
    };
    for (const event of happened) {
      voice = "cast" in event && event.cast.spell.look || { loud: 1, pitch: 1 };
      if ("bolt" in event) {
        const { bolt, cast: { bolts, spell } } = event, [x, , z] = bolt.at;
        // Many small ones share the room that a single large one would take, and each has a voice of its own.
        const share = 1 / Math.max(1, bolts.length / 4) ** 0.62, own = 0.9 + bolt.seed * 0.22, { element } = spell;
        if (element === "dark" || element === "mist") continue;
        // An old hull groans as it comes, and everything breaks where it hits.
        if (element === "ghost") {
          if (event.what === "forms") at("ice-frost", x, z, 1, 0.42);
          else if (event.what === "leaves") { at("golem-swing", x, z, 1, 0.55); at("golem-roar", x, z, 0.5, 0.5); }
          else { at("golem-slam", x, z, 1.2, 0.8); at("ice-burst", x, z, 1, 0.6); }
          continue;
        }
        if (element === "thing" || spell.thing) { if (spell.thing) hearThing(event.what, spell.thing, share, own, (name, loud, pitch) => at(name, x, z, loud, pitch)); continue; }
        // It grinds as it comes out of the ground, and cracks where it breaks.
        if (element === "stone") {
          if (event.what === "forms") { at("golem-step", x, z, 1.1 * share, 0.7 * own); at("knock-stone", x, z, 0.5 * share, 0.6 * own); }
          else if (event.what === "leaves") at("golem-swing", x, z, 0.8 * share, 1.15 * own);
          else { at("golem-slam", x, z, 1.1 * share, 1.35 * own); at("knock-stone", x, z, 0.9 * share, 0.8 * own); }
          continue;
        }
        if (element === "lightning") { if (event.what === "lands") at("bolt-hit", x, z, 1.15 * share, own); }
        else if (event.what === "forms") at(`${element}-form`, x, z, 0.85 * share, element === "ice" ? own * 1.35 : own);
        else if (event.what === "leaves") at(`${element}-fly`, x, z, 0.95 * share, own * 1.25);
        else at(`${element}-hit`, x, z, 1.1 * share, own);
      } else if ("cast" in event) {
        const { cast: { bolts, goal, spell: { element } } } = event, much = Math.min(1.1, 0.5 + bolts.length / 34);
        if (element === "ghost" || element === "thing" || element === "mist") continue;
        if (event.cast.spell.field && element !== "dark") continue;
        if (element === "dark") { if (event.what === "cast") this.sound.play("ice-frost", 0.6 * voice.loud, 0, 0.55 * voice.pitch); }
        else if (event.what === "cast") { if (element === "ice") this.sound.play("ice-frost", 0.55 * voice.loud, 0, 1.2 * voice.pitch); else if (element === "lightning") at("bolt-charge", goal[0], goal[2], 0.9); }
        else if (element === "stone") at("golem-fall", goal[0], goal[2], 0.55 * much, 1.3);
        else if (element === "ice") at("ice-burst", goal[0], goal[2], much, bolts.length < 6 ? 1.25 : 1);
        else if (element === "fire" && bolts.length > 1) at("fire-hit", goal[0], goal[2], 0.9, 0.72);
      } else if (event.what === "jumps") {
        // A rush where they go, and a ring where they come down.
        at("golem-swing", event.from[0], event.from[2], 0.8, 1.5);
        at("ice-form", event.to[0], event.to[2], 0.7, 0.75); at("golem-swing", event.to[0], event.to[2], 0.6, 0.8);
      } else if (event.what === "comes" || event.what === "goes") {
        const { x, z, tall, called } = event.ally, voice_ = called?.helper.voice ?? "none";
        at("ice-form", x, z, 0.6, event.what === "comes" ? 0.6 : 0.9); at("golem-swing", x, z, 0.5, event.what === "comes" ? 0.7 : 1.3);
        if (event.what === "comes" && isThroat(voice_)) at(`${voice_}-call`, x, z, 0.9, Math.min(1.45, Math.max(0.5, (TALL[voice_] / tall) ** 0.45)));
      } else if ("ally" in event && event.ally.called) {
        const { x, z, tall, called: { helper: { voice: own } } } = event.ally;
        if (isThroat(own)) { if (event.what === "strikes") at(`${own}-bite`, x, z, 0.8, Math.min(1.45, Math.max(0.5, (TALL[own] / tall) ** 0.45))); else if (event.what === "hits") at("knock-soft", x, z, 0.5); }
      } else if (event.what === "zaps") {
        voice = event.field.look ?? voice;
        at("bolt-hit", event.foe.x, event.foe.z, 0.6, 1.35 + 0.2 * chance(event.foe.x, event.field.age));
      } else if (event.what === "touches") {
        // Light things ring, and what moves somebody rushes.
        const { x, z } = event.who ?? ear;
        if (event.effect === "heal") { at("ice-form", x, z, 0.5, 1.9); at("ice-form", x, z, 0.35, 2.4); }
        else if (event.effect === "shield") at("ice-frost", x, z, 0.7, 1.5);
        else if (event.effect === "sleep") at("ice-form", x, z, 0.5, 0.55);
        else if (event.effect === "push" || event.effect === "pull") at("golem-swing", x, z, 0.7, event.effect === "push" ? 1.2 : 0.75);
      } else if ("foe" in event) {
        const { x, z, tall } = event.foe, own = event.foe.pitch ?? 1, size = Math.min(1.5, Math.max(0.65, 3.6 / tall)) * own;
        if (event.what === "freezes") at("ice-frost", x, z, 0.9);
        else if (event.what === "thaws") at("ice-break", x, z, 0.9);
        else if (event.what === "burns") at("fire-burn", x, z, 0.9);
        else if (event.what === "stuns") at("bolt-charge", x, z, 0.7, 1.15);
        else if (event.what === "blinds") at("ice-frost", x, z, 0.7, 0.5);
        else if (event.foe.voice === "none") continue;
        else if (isThroat(event.foe.voice)) {
          // The voice of a creature. The larger it is, the deeper.
          const throat = event.foe.voice, deep = Math.min(1.45, Math.max(0.5, (TALL[throat] / tall) ** 0.45)) * own * (0.94 + 0.12 * chance(x, z + event.foe.attacked));
          if (event.what === "notices" || event.what === "sees") at(`${throat}-call`, x, z, event.what === "sees" ? 0.7 : 1, deep);
          else if (event.what === "swings") at(`${throat}-bite`, x, z, 0.85, deep);
          else if (event.what === "falls") at(`${throat}-fall`, x, z, 1, deep);
          else at("knock-soft", x, z, Math.min(1, 0.35 + tall * 0.2), deep);
        }
        else if (event.what === "sees") at("golem-roar", x, z, 0.6, size * 1.1);
        else if (event.foe.voice === "glass" && event.what !== "slams") {
          // Nothing of a wraith is heavy. It rings like cold glass far away, and its cloak rushes.
          at(event.what === "falls" ? "ice-burst" : "ice-form", x, z, event.what === "swings" ? 0.5 : 0.9, (event.what === "falls" ? 0.55 : 0.42) * own);
          if (event.what !== "notices") at("golem-swing", x, z, 0.5, 0.8 * own);
        } else at(({ notices: "golem-roar", swings: "golem-swing", slams: "golem-slam", falls: "golem-fall" } as const)[event.what], x, z, event.what === "swings" ? 0.8 : 1, size);
      } else if ("field" in event) {
        // Panes ring as they rise, one after the other along the line, and all break at the end.
        voice = event.field.look ?? voice;
        for (const [name, loud, pitch] of SPACES[event.field.of ?? "dark"]?.[event.what] ?? []) for (const t of [0.1, 0.5]) { const { x, z } = spotIn(event.field, t, 0); at(name, x, z, loud, pitch); }
      } else if ("stone" in event && event.stone.arrow) at(event.what === "flies" ? "arrow-fly" : "arrow-hit", event.stone.at[0], event.stone.at[2], 0.9, 0.9 + event.stone.seed * 0.25);
      else if ("stone" in event) at("golem-slam", event.stone.at[0], event.stone.at[2], 0.6, 1.5);
      else if (event.what === "hurt") this.sound.play("hurt", 0.9);
    }
    // Fire crackles and lightning hums where the field is nearest.
    for (const field of fields) {
      const own = SPACES[field.of ?? "dark"]?.stands;
      if (!own || !stands(field) || field.age < (this.again.get(field.id) ?? 0)) continue;
      const [name, loud, pitch, every] = own, near = Array.from({ length: 9 }, (_, i) => spotIn(field, (i + 0.5) / 9, 0)).reduce((a, b) => (Math.hypot(a.x - ear.x, a.z - ear.z) <= Math.hypot(b.x - ear.x, b.z - ear.z) ? a : b)), own_ = chance(field.id, field.age);
      this.again.set(field.id, field.age + every * (0.7 + 0.6 * own_));
      voice = field.look ?? { loud: 1, pitch: 1 };
      at(name, near.x, near.z, loud, pitch * (0.9 + 0.2 * own_));
    }
    for (const id of this.again.keys()) if (!fields.some((field) => field.id === id)) this.again.delete(id);
    voice = { loud: 1, pitch: 1 };
    for (const { at: spot, hard } of thuds) at("golem-step", spot.x, spot.z, Math.min(1, 0.3 + hard * 1.2));
  }
}
