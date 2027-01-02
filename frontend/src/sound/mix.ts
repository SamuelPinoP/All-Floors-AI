import type { Preview, Take } from "../types";
import { CRIES, THROATS, type Loop, type SETS, type Shot, type SoundSet } from "./recordings";

/** Kinds of sounds that can be turned up or down together. `backend/app/services/sound_mix.py` knows the same names. */
export const KINDS = ["steps", "nature", "things", "fights"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABELS: Record<Kind, string> = { steps: "Steps", nature: "Nature", things: "Things", fights: "Fights" };

interface Entry { label: string; kind: Kind; heard: Array<Shot | Loop> }
/** Every sound somebody can change by itself, and the recordings behind it. */
export const SOUNDS = {
  "step-grass": { label: "Steps on grass", kind: "steps", heard: ["step-grass"] },
  "step-sand": { label: "Steps on sand", kind: "steps", heard: ["step-sand"] },
  "step-stone": { label: "Steps on roads and stone", kind: "steps", heard: ["step-stone"] },
  "step-snow": { label: "Steps on snow", kind: "steps", heard: ["step-snow"] },
  "step-wood": { label: "Steps on wood", kind: "steps", heard: ["step-wood"] },
  "step-water": { label: "Steps in water", kind: "steps", heard: ["step-water"] },
  run: { label: "Running", kind: "steps", heard: ["run-grass", "run-stone", "run-wood", "run-sand", "run-snow"] },
  swim: { label: "Wading, swimming and splashes", kind: "steps", heard: ["water-enter", "water-wade", "water-run", "water-fall", "water-leave", "water-stroke", "water-dive"] },
  landing: { label: "Landing after a jump", kind: "steps", heard: ["land-grass", "land-sand", "land-stone", "land-snow", "land-wood", "land-water"] },
  wind: { label: "Wind", kind: "nature", heard: ["wind"] },
  leaves: { label: "Leaves", kind: "nature", heard: ["leaves"] },
  stream: { label: "Rivers", kind: "nature", heard: ["stream"] },
  shore: { label: "Waves", kind: "nature", heard: ["shore"] },
  rain: { label: "Rain", kind: "nature", heard: ["rain"] },
  thunder: { label: "Thunder", kind: "nature", heard: ["thunder"] },
  bird: { label: "Birds", kind: "nature", heard: ["bird"] },
  crickets: { label: "Crickets", kind: "nature", heard: ["crickets"] },
  door: { label: "Doors", kind: "things", heard: ["door-open", "door-close", "door-slide", "gate"] },
  lift: { label: "Lifts", kind: "things", heard: ["lift-stop"] },
  coin: { label: "Coins", kind: "things", heard: ["coin"] },
  use: { label: "Buttons", kind: "things", heard: ["use"] },
  win: { label: "The finish", kind: "things", heard: ["win"] },
  bell: { label: "Bells", kind: "things", heard: ["bell"] },
  fire: { label: "Fires", kind: "things", heard: ["fire"] },
  fountain: { label: "Fountains", kind: "things", heard: ["fountain"] },
  machine: { label: "Machines", kind: "things", heard: ["machine"] },
  "knock-wood": { label: "Wood that falls", kind: "things", heard: ["knock-wood"] },
  "knock-metal": { label: "Metal that falls", kind: "things", heard: ["knock-metal"] },
  "knock-stone": { label: "Stone that falls", kind: "things", heard: ["knock-stone"] },
  "knock-soft": { label: "Soft things that fall", kind: "things", heard: ["knock-soft"] },
  ice: { label: "Ice spells", kind: "fights", heard: ["ice-form", "ice-fly", "ice-hit", "ice-break", "ice-frost", "ice-burst"] },
  fireball: { label: "Fire spells", kind: "fights", heard: ["fire-form", "fire-fly", "fire-hit", "fire-burn"] },
  lightning: { label: "Lightning spells", kind: "fights", heard: ["bolt-charge", "bolt-hit"] },
  golem: { label: "Golems", kind: "fights", heard: ["golem-step", "golem-roar", "golem-swing", "golem-slam", "golem-fall"] },
  creature: { label: "Animals and monsters", kind: "fights", heard: THROATS.flatMap((throat) => CRIES.map((cry) => `${throat}-${cry}` as const)) },
  arrow: { label: "Arrows", kind: "fights", heard: ["arrow-fly", "arrow-hit"] },
  hurt: { label: "Being hit", kind: "fights", heard: ["hurt"] },
} satisfies Record<string, Entry>;
export type SoundName = keyof typeof SOUNDS;

/** What goes on by itself in a world. A new one is quiet until somebody asks for it (#522). `Nature` in `backend/app/schemas.py` has the same names. */
export const NATURE = ["wind", "leaves", "stream", "shore", "rain", "thunder", "bird", "crickets"] as const satisfies readonly SoundName[];
/** Whether nothing of nature is heard, because each of its sounds is off. */
export const isSilent = (sound: Preview["sound"]) => NATURE.every((name) => sound?.[name]?.volume === 0) || sound?.nature?.volume === 0;

const NAMED = new Map<Shot | Loop, SoundName>((Object.entries(SOUNDS) as Array<[SoundName, Entry]>).flatMap(([name, { heard }]) => heard.map((one) => [one, name] as const)));
export const nameOf = (heard: Shot | Loop) => NAMED.get(heard);

/** With the volume all the way up, a river and a landing together are about as loud as speakers go. */
export const LOUDEST = 1.8;
/** How loud what goes on and on is next to the rest. */
export const MIX: Record<Loop, number> = { wind: 0.8, leaves: 0.55, stream: 0.75, shore: 0.7, rain: 0.75, crickets: 0.55, fire: 0.9, fountain: 0.8, machine: 0.6 };
export const MUSIC_MIX = 0.48;

/** Half of a slider sounds half as loud when the number behind it is squared. */
export const loudness = (volume: number) => volume ** 2;

/** What somebody chooses between when a sound comes in several sets, and what each set is called. */
export const SETS_OF: Record<keyof typeof SETS, string> = { swim: "Which water", run: "Which shoes", wind: "Which wind" };
export const SET_LABELS: Record<SoundSet, string> = {
  clear: "Clear", soft: "Soft", deep: "Deep", trainers: "Running shoes", boots: "Boots", barefoot: "Bare feet",
  breeze: "Soft breeze", open: "Open land", gusts: "Gusts around a house",
};

/** What somebody changed about a sound: how much louder and higher it is than it came, and which set of it is heard. */
export function changed(sound: Preview["sound"], heard: Shot | Loop): { loud: number; pitch: number; takes: Take[]; set?: SoundSet } {
  const name = nameOf(heard), own = name && sound?.[name], kind = name && sound?.[SOUNDS[name].kind];
  // A take that says which recording it stands in for is heard for that one alone.
  const takes = (own?.takes ?? []).filter((take) => !take.heard || take.heard === heard);
  return { loud: loudness((own?.volume ?? 1) * (kind?.volume ?? 1)), pitch: (own?.pitch ?? 1) * (kind?.pitch ?? 1), takes, ...(own?.set ? { set: own.set } : {}) };
}
