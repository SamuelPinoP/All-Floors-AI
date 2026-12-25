import type { Look } from "../character/look";
import type { Wearing } from "./extras";
import type { Kin, SkinFile } from "./library";

/** Everything needed to make somebody: how the body is shaped, what is worn and in which colours. */
export interface Recipe {
  /** Amounts of each move of the body, by name. */
  shapes: [name: string, amount: number][];
  /** Metres from the soles to the top of the head. */
  height: number;
  /** Size of the head: small children have big ones. */
  head: number;
  outfit: string; shoes: string; hair: string | null; beard: string | null; brows: string; lashes: string; eyes: string;
  skin: string;
  /** Colours as amounts of light, by slot. */
  colours: Record<string, Tone>;
  /** The layers of a designed character, by name. */
  costume?: string;
  /** Hats, scarves and packs. */
  wearing: Wearing;
}
export type Tone = [number, number, number];
export type Being = Look & { age?: "child" | "adult" | "elder"; face?: number; design?: string | null };

const channel = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
export const toneOf = (hex: string): Tone => [1, 3, 5].map((at) => channel(parseInt(hex.slice(at, at + 2), 16) / 255)) as Tone;
const light = ([r, g, b]: Tone) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Numbers from 0 to 1 that are always the same for the same name. */
export function dice(name: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < name.length; i++) state = Math.imul(state ^ name.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HAIRCUTS: Record<Look["body"], Record<Look["hairstyle"], readonly (string | null)[]>> = {
  man: { short: ["short", "buzz", "side", "short"], tousled: ["cropped", "short"], curly: ["afro"], long: ["long", "curled"], ponytail: ["ponytail"], bun: ["bun"], bald: [null] },
  woman: { short: ["blunt", "blunt-fringe", "cropped"], tousled: ["blunt-fringe", "curled"], curly: ["afro"], long: ["long", "curled"], ponytail: ["ponytail", "braid", "double-braid"], bun: ["bun", "braided-bun"], bald: [null] },
};
const OUTFITS: Record<Look["body"], Record<Look["top"], readonly string[]>> = {
  man: { shirt: ["plain-shirt", "shirt"], tee: ["tee", "loose-tee", "long-tee", "overalls"], jacket: ["jacket", "jumper"], coat: ["suit"], dress: ["tunic"] },
  woman: { shirt: ["skirt", "plain-shirt", "shirt"], tee: ["fitted-tee", "shorts"], jacket: ["jumper", "blazer", "jacket"], coat: ["blazer"], dress: ["tiered-dress", "halter-dress", "flapper-dress", "tunic"] },
};
/** Ways one face differs from the next, and how far each may go. */
const FACE: readonly [less: string, more: string, most: number][] = [
  ["head-fat-decr", "head-fat-incr", 0.45], ["chin-width-decr", "chin-width-incr", 0.6], ["chin-prominent-decr", "chin-prominent-incr", 0.5], ["chin-height-decr", "chin-height-incr", 0.5],
  ["nose-scale-vert-decr", "nose-scale-vert-incr", 0.5], ["nose-scale-horiz-decr", "nose-scale-horiz-incr", 0.5], ["nose-scale-depth-decr", "nose-scale-depth-incr", 0.4],
  ["nose-hump-decr", "nose-hump-incr", 0.6], ["nose-point-width-decr", "nose-point-width-incr", 0.6], ["nose-point-down", "nose-point-up", 0.5],
  ["mouth-scale-horiz-decr", "mouth-scale-horiz-incr", 0.5], ["mouth-lowerlip-volume-decr", "mouth-lowerlip-volume-incr", 0.6], ["mouth-upperlip-volume-decr", "mouth-upperlip-volume-incr", 0.6],
  ["mouth-trans-down", "mouth-trans-up", 0.4], ["mouth-angles-down", "mouth-angles-up", 0.4],
];
const HEADS = ["head-oval", "head-round", "head-rectangular", "head-square", "head-triangular", "head-invertedtriangular", "head-diamond"];
const EYES: readonly [id: string, colour: string][] = [
  ["blue", "#4f7fa8"], ["grey", "#8a949a"], ["green", "#5f8a58"], ["brownlight", "#8a5a30"], ["brown", "#5a3b22"], ["darkbrown", "#3a2416"], ["blackbrown", "#20140e"],
];
const apart = (a: Tone, b: Tone) => a.reduce((sum, value, i) => sum + (Math.cbrt(value) - Math.cbrt(b[i])) ** 2, 0);

export function recipeOf(look: Being, height: number, face: string, skins: readonly SkinFile[]): Recipe {
  const age = look.age ?? "adult", sex = look.body === "man" ? "male" : "female", skin = toneOf(look.skin), dark = light(skin);
  // Every part has dice of its own, so that new hair or another skin leaves the rest of somebody as it was.
  const about = (part: string) => dice(`${face}/${part}`), one = <T,>(part: string, list: readonly T[]) => list[Math.floor(about(part)() * list.length)];
  let roll = about("family");
  // Where somebody's family comes from shows in the bones of the face, a little of each.
  const kin: Record<Kin, number> = { african: 0, asian: 0, caucasian: 0 }, second = roll();
  if (dark < 0.17) { kin.african = 0.72 + second * 0.28; kin[roll() < 0.4 ? "asian" : "caucasian"] = 1 - kin.african; }
  else { const asian = light(toneOf(look.hair)) < 0.045 && roll() < 0.55 ? 0.65 + second * 0.35 : second * 0.35; kin.asian = asian; kin.caucasian = 1 - asian; }
  const shapes: Recipe["shapes"] = [], add = (name: string, amount: number) => { if (Math.abs(amount) > 0.001) shapes.push([name, amount]); };
  roll = about("body");
  const old = age === "elder" ? 0.55 + roll() * 0.4 : 0, young = age === "child" ? Math.min(0.9, Math.max(0, (height - 1.0) / 0.75)) : 1 - old;
  const ages = age === "child" ? { child: 1 - young, young } : { young, old }, heavy = Math.max(-1, Math.min(1, (look.build - 1) / 0.12 + (roll() - 0.5) * 0.7)), strong = roll() * (sex === "male" ? 0.45 : 0.25);
  for (const [years, share] of Object.entries(ages)) {
    for (const [from, amount] of Object.entries(kin)) add(`${from}-${sex}-${years}`, amount * share);
    const body = (kind: string, amount: number) => add(`universal-${sex}-${years}-${kind}`, amount * share), aside = Math.abs(heavy) * 0.8;
    body("maxmuscle-averageweight", strong * (1 - aside));
    body("averagemuscle-averageweight", (1 - strong) * (1 - aside));
    body(heavy > 0 ? "averagemuscle-maxweight" : "averagemuscle-minweight", aside);
    add(`${sex}-${years}-averagemuscle-averageweight-idealproportions`, share * (0.05 + roll() * 0.30));
  }
  roll = about("face");
  add(one("head", HEADS), 0.25 + roll() * 0.5);
  for (const [less, more, most] of FACE) { const to = (roll() + roll() - 1) * most; add(to < 0 ? less : more, Math.abs(to)); }
  add("mouth-corner-puller", 0.12 + roll() * 0.3);
  const years = age === "elder" ? "old" : about("years")() < 0.35 && age === "adult" ? "middleage" : "young", main = (Object.keys(kin) as Kin[]).reduce((a, b) => kin[b] > kin[a] ? b : a);
  const worn = skins.find((file) => file.age === years && file.kin === main && file.sex === sex) ?? skins[0], base = worn.tone.map((value) => channel(value / 255)) as Tone;
  const tint = skin.map((value, i) => Math.min(1.5, Math.max(0.45, (value * 0.8) / base[i]))) as Tone, hair = toneOf(look.hair), eyes = toneOf(look.eyes);
  return {
    wearing: look, shapes, height, head: age === "child" ? 1 + Math.max(0, 1.62 - height) * 0.38 : 1, skin: worn.id, outfit: one(look.top, OUTFITS[look.body][look.top]), shoes: look.shoes === "boots" ? "hiking" : look.top === "dress" && sex === "female" ? "slippers" : look.top === "coat" ? "brogues" : one("shoes", ["brogues", "trainers", "white-trainers"]),
    hair: one(look.hairstyle, HAIRCUTS[look.body][look.hairstyle]), beard: look.beard === "none" ? null : look.beard, brows: one("brows", look.body === "woman" ? ["1", "3", "5"] : ["1", "2", "4"]), lashes: sex === "female" ? "2" : "1",
    eyes: EYES.reduce((a, b) => apart(toneOf(b[1]), eyes) < apart(toneOf(a[1]), eyes) ? b : a)[0],
    colours: { own: [1, 1, 1], skin: tint, hair, jacket: toneOf(look.jacket), trim: toneOf(look.trim), shirt: toneOf(look.shirt), trousers: toneOf(look.trousers), boots: toneOf(look.boots) },
  };
}
