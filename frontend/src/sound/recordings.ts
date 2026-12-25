import files from "./files.json";

/** Every sound of a world. `art/sounds.py` makes the files and `files.json`, which says where in a file each sound lies. */
export const GROUNDS = ["grass", "sand", "stone", "snow", "wood", "water"] as const;
export type Ground = (typeof GROUNDS)[number];
/** What things that fall are made of. */
export const STUFF = ["wood", "metal", "stone", "soft"] as const;
export type Stuff = (typeof STUFF)[number];
/** Sounds that go on and on. */
export const LOOPS = ["wind", "leaves", "stream", "shore", "rain", "crickets"] as const;
export type Loop = (typeof LOOPS)[number];
/** Shards of ice: they freeze out of the air, fly, strike and break, frost creeps over the ground, and the last ones burst together. */
export const ICE = ["form", "fly", "hit", "break", "frost", "burst"] as const;
/** Fire flares up, flies, blows up and burns on; lightning charges the air and strikes. */
export const FIRE = ["form", "fly", "hit", "burn"] as const;
export const BOLT = ["charge", "hit"] as const;
/** A golem walks, roars, swings its arms, strikes the ground and falls apart. */
export const GOLEM = ["step", "roar", "swing", "slam", "fall"] as const;
/** The doors of buildings: of wood, of glass that slides, and a gate that rolls up. */
export const DOORS = ["door-open", "door-close", "door-slide", "gate"] as const;
/** Sounds that are heard once. */
export type Shot = (typeof DOORS)[number] | `step-${Ground}` | `land-${Ground}` | `knock-${Stuff}` | `ice-${(typeof ICE)[number]}` | `fire-${(typeof FIRE)[number]}` | `bolt-${(typeof BOLT)[number]}` | `golem-${(typeof GOLEM)[number]}` | "hurt" | "bird" | "thunder" | "coin" | "win" | "use";
export const SHOTS: Shot[] = [
  ...GROUNDS.map((ground) => `step-${ground}` as const), ...GROUNDS.map((ground) => `land-${ground}` as const),
  ...STUFF.map((stuff) => `knock-${stuff}` as const), ...DOORS, ...ICE.map((what) => `ice-${what}` as const),
  ...FIRE.map((what) => `fire-${what}` as const), ...BOLT.map((what) => `bolt-${what}` as const),
  ...GOLEM.map((what) => `golem-${what}` as const), "hurt", "coin", "win", "use", "bird", "thunder",
];

/** Where a sound starts in its file, and how long it is, in seconds. */
type Cut = [start: number, length: number];
const LIST = files as unknown as Record<Shot, { file?: string; at: Cut[] }> & Record<Loop, { file?: string; loop: [start: number, end: number] }>;

export const fileOf = (name: Shot | Loop) => `${LIST[name].file ?? name}.mp3`;
/** The ways a sound comes in, so that the same one isn't heard twice in a row. */
export const cutsOf = (name: Shot) => LIST[name].at;
/** The part of a file that goes round. Its end runs into its start. */
export const roundOf = (name: Loop) => LIST[name].loop;
