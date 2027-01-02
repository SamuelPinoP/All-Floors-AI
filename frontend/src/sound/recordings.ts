import type { Lasting, Noise } from "../engine/parts";
import files from "./files.json";
import music from "./music.json";

/** Every sound of a world. `art/sounds.py` makes the files and `files.json`, which says where in a file each sound lies. */
export const GROUNDS = ["grass", "sand", "stone", "snow", "wood", "water"] as const;
export type Ground = (typeof GROUNDS)[number];
/** What things that fall are made of. */
export const STUFF = ["wood", "metal", "stone", "soft"] as const;
export type Stuff = (typeof STUFF)[number];
/** Sounds of a place that go on and on. */
export const AMBIENCE = ["wind", "leaves", "stream", "shore", "rain", "crickets"] as const;
export type Ambient = (typeof AMBIENCE)[number];
/** Every sound that goes on and on. The last ones come from things. */
export const LOOPS = [...AMBIENCE, "fire", "fountain", "machine"] as const;
export type Loop = (typeof LOOPS)[number];
/** Shards of ice: they freeze out of the air, fly, strike and break, frost creeps over the ground, and the last ones burst together. */
export const ICE = ["form", "fly", "hit", "break", "frost", "burst"] as const;
/** Fire flares up, flies, blows up and burns on; lightning charges the air and strikes. */
export const FIRE = ["form", "fly", "hit", "burn"] as const;
export const BOLT = ["charge", "hit"] as const;
/** A golem walks, roars, swings its arms, strikes the ground and falls apart. */
export const GOLEM = ["step", "roar", "swing", "slam", "fall"] as const;
/** What each kind of creature sounds like when it notices somebody, strikes, and goes down. `FoeVoice` has the same names. */
export const THROATS = ["beast", "hiss", "dead", "slime", "metal", "wood", "bird"] as const;
export const CRIES = ["call", "bite", "fall"] as const;
export const ARROW = ["fly", "hit"] as const;
/** The doors of buildings: of wood, of glass that slides, and a gate that rolls up. */
export const DOORS = ["door-open", "door-close", "door-slide", "gate"] as const;
/** Somebody in water deeper than their knees: they step in, wade, run, fall in, get out, swim and go under. */
export const WATER = ["enter", "wade", "run", "fall", "leave", "stroke", "dive"] as const;
/** What a running foot comes down on. In water it is `water-run`. */
export const RUN_ON = ["grass", "sand", "stone", "snow", "wood"] as const;
/** The sounds that come in several sets for a world to choose from. The first set is the one it starts with. */
export const SETS = { swim: ["clear", "soft", "deep"], run: ["trainers", "boots", "barefoot"], wind: ["breeze", "open", "gusts"] } as const;
export type SoundSet = (typeof SETS)[keyof typeof SETS][number];
/** Sounds that are heard once. */
export type Shot = (typeof DOORS)[number] | `water-${(typeof WATER)[number]}` | `step-${Ground}` | `run-${(typeof RUN_ON)[number]}` | `land-${Ground}` | `knock-${Stuff}` | `ice-${(typeof ICE)[number]}` | `fire-${(typeof FIRE)[number]}` | `bolt-${(typeof BOLT)[number]}` | `golem-${(typeof GOLEM)[number]}` | `${(typeof THROATS)[number]}-${(typeof CRIES)[number]}` | `arrow-${(typeof ARROW)[number]}` | "hurt" | "lift-stop" | "bell" | "bird" | "thunder" | "coin" | "win" | "use";
export const SHOTS: Shot[] = [
  ...GROUNDS.map((ground) => `step-${ground}` as const), ...RUN_ON.map((ground) => `run-${ground}` as const), ...GROUNDS.map((ground) => `land-${ground}` as const),
  ...WATER.map((what) => `water-${what}` as const), ...STUFF.map((stuff) => `knock-${stuff}` as const), ...DOORS, ...ICE.map((what) => `ice-${what}` as const),
  ...FIRE.map((what) => `fire-${what}` as const), ...BOLT.map((what) => `bolt-${what}` as const),
  ...GOLEM.map((what) => `golem-${what}` as const), ...THROATS.flatMap((throat) => CRIES.map((cry) => `${throat}-${cry}` as const)), ...ARROW.map((what) => `arrow-${what}` as const), "hurt", "lift-stop", "bell", "coin", "win", "use", "bird", "thunder",
];

/** The recordings behind the names that rules and parts use. Worlds are saved with those names, so they stay. */
export const NOISES: Record<Noise | "lift_stop", Shot> = {
  bell: "bell", click: "use", coin: "coin", win: "win", door_open: "door-open", door_close: "door-close", lift_stop: "lift-stop",
  knock_wood: "knock-wood", knock_metal: "knock-metal", knock_stone: "knock-stone", splash: "land-water", thunder: "thunder",
};
export const LASTING: Record<Lasting, Loop> = { fire: "fire", fountain: "fountain", machine: "machine", stream: "stream", wind: "wind", leaves: "leaves", crickets: "crickets" };

/** Where a sound starts in its file, and how long it is, in seconds. */
type Cut = [start: number, length: number];
type Listed<T> = { file?: string } & T & { sets?: Partial<Record<SoundSet, { file: string } & T>> };
type Cuts = { at: Cut[] };
type Round = { loop: [start: number, end: number] };
const LIST = files as unknown as Record<Shot, Listed<Cuts>> & Record<Loop, Listed<Round>>;

const listed = (name: Shot | Loop, set?: SoundSet) => { const item = LIST[name]; return set && item.sets?.[set] || item; };
export const fileOf = (name: Shot | Loop, set?: SoundSet) => `${listed(name, set).file ?? name}.mp3`;
/** The ways a sound comes in, so that the same one isn't heard twice in a row. */
export const cutsOf = (name: Shot, set?: SoundSet) => (listed(name, set) as Cuts).at;
/** The part of a file that goes round. Its end runs into its start. */
export const roundOf = (name: Loop, set?: SoundSet) => (listed(name, set) as Round).loop;

/** The pieces of music, and the part of each file that goes round. `art/music.py` plays and writes them. */
export const MUSIC = music as unknown as Record<string, [start: number, end: number]>;
export const musicFile = (piece: string) => `music/${piece}.mp3`;
