import { MADE } from "../engine/foes";
import type { SceneObject } from "../types";
import type { Act, Action, Lasting, Noise, Parts, Rule, When } from "../engine/parts";

export type Behaviour = "none" | "door" | "lift" | "moving" | "spins" | "pick_up" | "lamp" | "speaks" | "button" | "finish" | "danger" | "loose" | "sounds" | "enemy" | "own";

/** What an object can do in Play, in the words of the panel. The backend fits each to the object's size. */
export const BEHAVIOURS: ReadonlyArray<{ value: Behaviour; label: string }> = [
  { value: "none", label: "Nothing" },
  { value: "door", label: "Opens like a door" },
  { value: "lift", label: "Goes up like a lift" },
  { value: "moving", label: "Moves back and forth" },
  { value: "spins", label: "Spins" },
  { value: "pick_up", label: "Can be picked up" },
  { value: "lamp", label: "Lights up when you're near" },
  { value: "speaks", label: "Says something" },
  { value: "button", label: "Is a button" },
  { value: "finish", label: "Finishes the game" },
  { value: "danger", label: "Sends you back to the start" },
  { value: "loose", label: "Falls and can be pushed" },
  { value: "sounds", label: "Makes a sound" },
];

/** What comes for the player and attacks. What is part of the land or of a street can't get up and go. */
const ENEMY = { value: "enemy", label: "Is an enemy" } as const;
const ROOTED = ["tree", "building", "wall", "bridge"];
const fights = ({ kind }: SceneObject) => !ROOTED.includes(kind);

/** Plants and people stay where they are, so they only get what needs no moving. */
const FIXED: Behaviour[] = ["none", "speaks", "button", "finish", "danger", "sounds"];
export const stays = ({ kind }: SceneObject) => kind === "tree" || kind === "person";
export function behavioursOf(object: SceneObject): ReadonlyArray<{ value: Behaviour; label: string }> {
  const all = stays(object) ? BEHAVIOURS.filter(({ value }) => FIXED.includes(value)) : BEHAVIOURS, enemy = MADE.includes(object.prop_kind ?? "");
  // A golem or a wraith is there to be fought. For anything else it's the unusual thing, so it comes last.
  return !fights(object) ? all : enemy ? [all[0], ENEMY, ...all.slice(1)] : [...all, ENEMY];
}

/** Which of the ready-made sets an object has, or "own" when somebody put its rules together. */
export function behaviourOf(parts?: Parts): Behaviour {
  if (!parts) return "none";
  if (parts.foe) return "enemy";
  const { motion, light, item, body, sound, rules = [] } = parts, acts = rules.flatMap((rule) => rule.do.map(({ act }) => act)), whens = rules.map(({ when }) => when).join();
  const only = (when: string, ...wanted: Act[]) => whens === when && acts.join() === wanted.join();
  // A sound goes beside anything else: a door that hums is still a door.
  if (!motion && !light && !item && !body && !rules.length) return sound ? "sounds" : "none";
  if (body) return !light && !item && !rules.length ? "loose" : "own";
  if (item) return motion?.way !== "slide" && motion?.way !== "swing" && !light && !rules.length ? "pick_up" : "own";
  if (light) return !motion && only("near,leave", "light_on", "light_off") ? "lamp" : "own";
  if (motion) {
    if (!rules.length) return motion.way === "spin" ? "spins" : motion.way === "slide" && motion.always ? "moving" : "own";
    if (motion.way === "swing" && only("near,leave", "open", "close")) return "door";
    return motion.way === "slide" && !motion.always && only("touch,leave", "open", "close") ? "lift" : "own";
  }
  if (only("near", "say")) return "speaks";
  if (only("use", "toggle") || only("use", "light_toggle") || only("use", "say")) return "button";
  if (only("touch", "win")) return "finish";
  return only("touch", "say", "send_player") ? "danger" : "own";
}

export const WHENS: ReadonlyArray<{ value: When; label: string }> = [
  { value: "near", label: "The player comes near" },
  { value: "leave", label: "The player goes away" },
  { value: "touch", label: "The player touches it or stands on it" },
  { value: "use", label: "The player presses E at it" },
  { value: "start", label: "Play starts" },
  { value: "every", label: "Again and again" },
  { value: "all_items", label: "Everything is picked up" },
  { value: "signal", label: "It hears a signal" },
];

export const ACTS: ReadonlyArray<{ value: Act; label: string }> = [
  { value: "open", label: "Open it" },
  { value: "close", label: "Close it" },
  { value: "toggle", label: "Open or close it" },
  { value: "light_on", label: "Switch its light on" },
  { value: "light_off", label: "Switch its light off" },
  { value: "light_toggle", label: "Switch its light" },
  { value: "play", label: "Play a sound" },
  { value: "sound_on", label: "Start its sound" },
  { value: "sound_off", label: "Stop its sound" },
  { value: "sound_toggle", label: "Start or stop its sound" },
  { value: "hide", label: "Make it disappear" },
  { value: "show", label: "Bring it back" },
  { value: "take", label: "Pick it up" },
  { value: "say", label: "Say something" },
  { value: "send_player", label: "Send the player to the start" },
  { value: "win", label: "Finish the game" },
  { value: "signal", label: "Send a signal" },
];

/** Sounds that go on where a thing stands. */
export const LASTING: ReadonlyArray<{ value: Lasting; label: string }> = [
  { value: "fire", label: "A crackling fire" },
  { value: "fountain", label: "A fountain" },
  { value: "stream", label: "A stream" },
  { value: "machine", label: "A machine" },
  { value: "wind", label: "Wind" },
  { value: "leaves", label: "Rustling leaves" },
  { value: "crickets", label: "Crickets" },
];

/** Sounds that a rule can play. */
export const NOISES: ReadonlyArray<{ value: Noise; label: string }> = [
  { value: "bell", label: "A bell" },
  { value: "click", label: "A click" },
  { value: "coin", label: "A coin" },
  { value: "win", label: "A cheer of bells" },
  { value: "door_open", label: "A door that opens" },
  { value: "door_close", label: "A door that shuts" },
  { value: "knock_wood", label: "Something wooden that lands" },
  { value: "knock_metal", label: "Something metal that lands" },
  { value: "knock_stone", label: "A stone that lands" },
  { value: "splash", label: "A splash" },
  { value: "thunder", label: "Thunder" },
];

/** What an act needs beside its name. */
export const needsObject = (act: Act) => ["open", "close", "toggle", "light_on", "light_off", "light_toggle", "play", "sound_on", "sound_off", "sound_toggle", "hide", "show", "take"].includes(act);
export const needsText = (act: Act) => act === "say" || act === "win" || act === "signal";
export const needsDistance = (when: When) => when === "near" || when === "leave" || when === "use";

/** The objects an act could be about: a door for "open", a lamp for "light on". */
export const fitting = (act: Act, objects: SceneObject[]) => objects.filter(({ parts, ...object }) =>
  act === "open" || act === "close" || act === "toggle" ? parts?.motion : act.startsWith("light") ? parts?.light : act.startsWith("sound") ? parts?.sound : act === "play" ? true : act === "take" ? parts?.item : !stays(object as SceneObject));

/** A rule that can be saved: every field that its kind needs has something in it. */
export function readyRule(rule: Rule): Rule {
  const act = (action: Action): Action => {
    const { act: name, object, text, to, sound, after } = action;
    return { act: name, ...(needsObject(name) && object ? { object } : {}), ...(needsText(name) ? { text: text?.trim() || (name === "signal" ? "go" : name === "win" ? "You made it!" : "Hello!") } : {}),
      ...(name === "play" ? { sound: sound ?? "bell" } : {}),
      ...(name === "send_player" && to ? { to } : {}), ...(after ? { after } : {}) };
  };
  const { when, within, signal, seconds, once, needs } = rule;
  return { when, ...(needsDistance(when) ? { within: within ?? 3 } : {}), ...(when === "signal" ? { signal: signal?.trim() || "go" } : {}), ...(when === "every" ? { seconds: seconds ?? 5 } : {}),
    ...(once ? { once } : {}), ...(needs ? { needs } : {}), do: rule.do.map(act) };
}
