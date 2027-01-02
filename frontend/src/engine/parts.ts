import type { Element, Moves } from "./spells";
/**
 * What an object does in Play. Parts are data, never code: the engine in this folder reads them,
 * in the studio and in a game made with it. `backend/app/services/parts.py` checks them.
 */
export interface Parts {
  motion?: Motion;
  light?: LightPart;
  item?: ItemPart;
  body?: BodyPart;
  sound?: SoundPart;
  foe?: FoePart;
  ally?: AllyPart;
  rules?: Rule[];
}

export interface Motion {
  way: "slide" | "swing" | "spin";
  /** Slide: metres to its right, up, and to its front. */
  by?: [number, number, number];
  /** Swing: degrees around one of its upright edges. */
  angle?: number;
  hinge?: "left" | "right";
  /** From one end to the other. A spin takes this long to go round once. */
  seconds?: number;
  /** Goes by itself. Otherwise it waits to be opened. */
  always?: boolean;
  /** Rests this long at each end. */
  wait?: number;
}

export interface LightPart {
  color?: string;
  reach?: number;
  power?: number;
  on?: boolean;
}

export interface ItemPart {
  name?: string;
  worth?: number;
}

/** It has weight: it falls, rolls, stacks and can be pushed. */
export interface BodyPart {
  /** Kilograms. A person can push about 140 of them over the ground. */
  weight?: number;
  /** 0 stops dead, 1 comes back up as far as it fell. */
  bounce?: number;
  shape?: "box" | "ball" | "barrel";
}

/** Sounds that go on and on where a thing stands. */
export type Lasting = "fire" | "fountain" | "machine" | "stream" | "wind" | "leaves" | "crickets";
/** Sounds that a rule can play, once. */
export type Noise = "bell" | "click" | "coin" | "win" | "door_open" | "door_close" | "knock_wood" | "knock_metal" | "knock_stone" | "splash" | "thunder";

export interface SoundPart {
  name?: Lasting;
  /** Metres from its walls where it can still be heard. */
  reach?: number;
  volume?: number;
  on?: boolean;
}

/** It's an enemy: it notices the player, comes for them and strikes. */
export interface FoePart {
  /** How much it takes before it falls. */
  health?: number;
  /** Metres per second. */
  speed?: number;
  /** What a blow takes from the player, who has 100. */
  strength?: number;
  /** Metres from which it sees the player. At 0 it is blind. */
  notice?: number;
  /** Metres from which it hears somebody walk. It hears them run from further away, and not at all while they stand still. At 0 it is deaf. */
  hears?: number;
  /** How it gets about. Without one it walks. */
  moves?: FoeMoves;
  /** What it does to whoever it goes for, the one it likes best first. Without any it strikes. */
  attacks?: FoeAttack[];
  /** How many metres it likes to stay away from whoever it fights. It circles them there. Without one it comes as close as its attacks need. */
  keeps?: number;
  /** What hurts it twice as much, and what hardly gets through. */
  weak?: Element[];
  tough?: Element[];
  /** What it sounds like. Without one it sounds like its body. */
  voice?: FoeVoice;
  /** How high that is: 1 is as it was recorded, lower numbers are deeper. */
  pitch?: number;
}
/** Grinding stone, cold glass, the throat of a beast, the hiss of a snake or an insect, somebody dead, slime, armor, a tree, a bird, or nothing. */
export type FoeVoice = "stone" | "glass" | "beast" | "hiss" | "dead" | "slime" | "metal" | "wood" | "bird" | "none";
export type FoeMoves = "walk" | "float" | "fly" | "crawl";
/** Striking close by, running at somebody, throwing a stone from afar, or casting a spell. */
export interface FoeAttack {
  how: "strike" | "charge" | "throw" | "cast";
  /** Only for a throw: what flies. Without one it's a stone. */
  thrown?: "stone" | "arrow";
  /** Only for a spell: what it is made of, how it gets there and how many there are. What all of them take together is the enemy's strength. */
  element?: "ice" | "fire" | "lightning" | "stone";
  moves?: Moves;
  count?: number;
  /** What its light is coloured in, such as fire that is cold and blue. */
  color?: string;
}

/** Somebody on the player's side. */
export interface AllyPart {
  /** They come along, or stay near where they stand. */
  stays?: "follow" | "guard";
  /** How much they take before they go down for a while. */
  health?: number;
  /** What a blow of theirs takes from an enemy. */
  strength?: number;
}

export type Act = "open" | "close" | "toggle" | "light_on" | "light_off" | "light_toggle" | "sound_on" | "sound_off" | "sound_toggle"
  | "take" | "show" | "hide" | "say" | "play" | "signal" | "send_player" | "win";

export interface Action {
  act: Act;
  /** Which object does it. Without one, the object the rule belongs to. */
  object?: string;
  text?: string;
  /** Where the player is sent, and which way they look then. Without a place, back to the start. */
  to?: [number, number, number, number?];
  /** What it plays. */
  sound?: Noise;
  /** Seconds to wait first. */
  after?: number;
}

export type When = "start" | "near" | "leave" | "touch" | "use" | "signal" | "every" | "all_items";

export interface Rule {
  when: When;
  /** Metres from its walls, for near, leave and use. */
  within?: number;
  signal?: string;
  /** Between two times of `every`. */
  seconds?: number;
  once?: boolean;
  /** Only when the player has picked up at least this much. */
  needs?: number;
  do: Action[];
}
