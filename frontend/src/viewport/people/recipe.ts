import type { Look } from "../character/look";
import type { Wearing } from "./extras";
import { ages as agesOf, DRAWN, features, moves, skinAge, type Cut, type Feature, type Figure, type OutfitName } from "./figure";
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
  /** Hats, scarves and packs. */
  wearing: Wearing;
  /** How much each part of the body and the face is of its own. */
  shape: Record<Feature, number>;
  figure: Figure;
  /** What the dice of the skin are thrown by. */
  face: string;
}
export type Tone = [number, number, number];
export type Being = Look & { age?: "child" | "adult" | "elder"; face?: number; figure?: Figure | null };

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

const HAIRCUTS: Record<Look["body"], Record<Look["hairstyle"], readonly (Cut | null)[]>> = {
  man: { short: ["short", "buzz", "side", "short"], tousled: ["cropped", "short", "swept"], curly: ["afro", "dreads"], long: ["swept", "long"], ponytail: ["ponytail"], bun: ["bun"], bald: [null] },
  woman: { short: ["blunt", "blunt-fringe", "cropped"], tousled: ["blunt-fringe", "curled"], curly: ["afro"], long: ["long", "swept", "curled"], ponytail: ["ponytail", "braid", "double-braid"], bun: ["bun", "braided-bun"], bald: [null] },
};
const OUTFITS: Record<Look["body"], Record<Look["top"], readonly OutfitName[]>> = {
  man: { shirt: ["plain-shirt", "shirt"], tee: ["tee", "loose-tee", "long-tee", "overalls"], jacket: ["jacket", "jumper"], coat: ["suit"], dress: ["tunic"] },
  woman: { shirt: ["skirt", "plain-shirt", "shirt"], tee: ["fitted-tee", "shorts"], jacket: ["jumper", "blazer", "jacket"], coat: ["blazer"], dress: ["tiered-dress", "halter-dress", "flapper-dress", "tunic"] },
};
const HEADS = ["head-oval", "head-round", "head-rectangular", "head-square", "head-triangular", "head-invertedtriangular", "head-diamond"];
const EYES: readonly [id: string, colour: string][] = [
  ["blue", "#4f7fa8"], ["grey", "#8a949a"], ["green", "#5f8a58"], ["brownlight", "#8a5a30"], ["brown", "#5a3b22"], ["darkbrown", "#3a2416"], ["blackbrown", "#20140e"],
];
const apart = (a: Tone, b: Tone) => a.reduce((sum, value, i) => sum + (Math.cbrt(value) - Math.cbrt(b[i])) ** 2, 0);

const ROOTS: Record<NonNullable<Figure["roots"]>, Record<Kin, number>> = {
  african: { african: 0.95, asian: 0, caucasian: 0.05 }, asian: { african: 0, asian: 0.95, caucasian: 0.05 }, european: { african: 0, asian: 0.05, caucasian: 0.95 },
};

/** Every part of somebody has dice of its own, so that new hair or another skin leaves the rest of them as it was. */
const pickOne = <T,>(face: string, part: string, list: readonly T[]) => list[Math.floor(dice(`${face}/${part}`)() * list.length)];

/** The haircut, clothes, shoes and eyebrows of somebody: those that were picked, and the dice's choice for the others. */
export function chosen(look: Being, face: string) {
  const figure = look.figure ?? {};
  return {
    outfit: figure.outfit ?? pickOne(face, look.top, OUTFITS[look.body][look.top]),
    shoes: figure.footwear ?? (look.shoes === "boots" ? "hiking" : look.top === "dress" && look.body === "woman" ? "slippers" : look.top === "coat" ? "brogues" : pickOne(face, "shoes", ["brogues", "trainers", "white-trainers"] as const)),
    hair: look.hairstyle === "bald" ? null : figure.cut ?? pickOne(face, look.hairstyle, HAIRCUTS[look.body][look.hairstyle]),
    brows: figure.brows ?? pickOne(face, "brows", look.body === "woman" ? [1, 3, 5] as const : [1, 2, 4] as const),
  };
}

/** The data's heaviest body is only stout, so the last half of the sliders goes on past it, and the dice stay before it. */
const PAST = { heavy: 3.8, thin: 2, strong: 1.8 };
const beyond = (value: number, by: number) => value <= 0.5 ? value : 0.5 + (value - 0.5) * by;
const mass = (weight: number) => Math.sign(weight) * beyond(Math.abs(weight), weight > 0 ? PAST.heavy : PAST.thin);

/** How old, heavy and strong somebody is, whether it was set or thrown by the dice, which go on for the rest of the body. */
function build(look: Being, face: string) {
  const roll = dice(`${face}/body`), figure = look.figure ?? {}, old = look.age === "elder" ? 0.55 + roll() * 0.4 : 0;
  const heavy = Math.max(-1, Math.min(1, (look.build - 1) / 0.12 + (roll() - 0.5) * 0.7)) * 0.8, strong = roll() * (look.body === "man" ? 0.45 : 0.25) * (1 - Math.abs(heavy));
  return { roll, old, weight: figure.weight ?? Math.sign(heavy) * beyond(Math.abs(heavy), 1 / (heavy > 0 ? PAST.heavy : PAST.thin)), muscle: figure.muscle ?? strong };
}

/** The body and face somebody has now, for whoever wants to change them. `now` in describe.py says the same. */
export function shapeNow(look: Being, face: string) {
  const roll = dice(`${face}/face`), { weight, muscle, old } = build(look, face), age = look.age ?? "adult";
  roll();
  return { shape: features(look.figure, roll), weight, muscle, years: look.figure?.years ?? (age === "child" ? 9 : age === "elder" ? Math.round(25 + old * 62) : 25) };
}

export function recipeOf(look: Being, height: number, face: string, skins: readonly SkinFile[]): Recipe {
  const figure = look.figure ?? {}, age = look.age ?? "adult", sex = look.body === "man" ? "male" : "female", skin = toneOf(look.skin), dark = light(skin);
  let roll = dice(`${face}/family`);
  // Where somebody's family comes from shows in the bones of the face, a little of each.
  const kin: Record<Kin, number> = { african: 0, asian: 0, caucasian: 0 }, second = roll();
  if (dark < 0.17) { kin.african = 0.72 + second * 0.28; kin[roll() < 0.4 ? "asian" : "caucasian"] = 1 - kin.african; }
  else { const asian = light(toneOf(look.hair)) < 0.045 && roll() < 0.55 ? 0.65 + second * 0.35 : second * 0.35; kin.asian = asian; kin.caucasian = 1 - asian; }
  if (figure.roots) Object.assign(kin, ROOTS[figure.roots]);
  const shapes: Recipe["shapes"] = [], add = (name: string, amount: number) => { if (Math.abs(amount) > 0.001) shapes.push([name, amount]); };
  const { roll: more, old, weight, muscle } = build(look, face);
  const young = age === "child" ? Math.min(0.9, Math.max(0, (height - 1.0) / 0.75)) : 1 - old;
  const ages: Record<string, number> = figure.years ? agesOf(figure.years) : age === "child" ? { child: 1 - young, young } : { young, old };
  const pounds = mass(weight), power = beyond(muscle, PAST.strong);
  for (const [years, share] of Object.entries(ages)) {
    const proportion = 0.05 + more() * 0.30;
    if (!share) continue;
    for (const [from, amount] of Object.entries(kin)) add(`${from}-${sex}-${years}`, amount * share);
    const body = (kind: string, amount: number) => add(`universal-${sex}-${years}-${kind}`, amount * share);
    body("maxmuscle-averageweight", power);
    body("averagemuscle-averageweight", 1 - Math.abs(pounds) - power);
    body(pounds > 0 ? "averagemuscle-maxweight" : "averagemuscle-minweight", Math.abs(pounds));
    add(`${sex}-${years}-averagemuscle-averageweight-idealproportions`, share * proportion);
  }
  roll = dice(`${face}/face`);
  add(pickOne(face, "head", HEADS), 0.25 + roll() * 0.5);
  const shape = features(figure, roll);
  shapes.push(...moves(shape));
  const drawn = figure.drawn ?? 0;
  if (drawn) shapes.push(...moves(Object.fromEntries(Object.entries(DRAWN).map(([name, amount]) => [name, amount * drawn]))));
  // Weight shows in the face and round the middle first.
  const extra = Math.max(0, Math.abs(weight) - 0.5) * 2;
  if (extra) shapes.push(...moves(weight > 0 ? { belly: extra * 0.55, fullness: extra * 0.5, doubleChin: extra * 0.45, neckWidth: extra * 0.4 } : { fullness: extra * -0.5, cheeks: extra * -0.4 }));
  add("mouth-corner-puller", 0.12 + roll() * 0.3);
  const years = figure.years ? skinAge(figure.years) : age === "elder" ? "old" : dice(`${face}/years`)() < 0.35 && age === "adult" ? "middleage" : "young", main = (Object.keys(kin) as Kin[]).reduce((a, b) => kin[b] > kin[a] ? b : a);
  const worn = skins.find((file) => file.age === years && file.kin === main && file.sex === sex) ?? skins[0], base = worn.tone.map((value) => channel(value / 255)) as Tone;
  const tint = skin.map((value, i) => Math.min(1.5, Math.max(0.45, (value * 0.8) / base[i]))) as Tone, hair = toneOf(look.hair), eyes = toneOf(look.eyes), choices = chosen(look, face);
  return {
    wearing: look, shapes, shape, figure, face, height, head: age === "child" || (figure.years ?? 30) < 18 ? 1 + Math.max(0, 1.62 - height) * 0.38 : 1 + drawn * 0.05, skin: worn.id,
    ...choices, brows: `${choices.brows}`, beard: look.beard === "none" ? null : look.beard, lashes: sex === "female" ? "2" : "1",
    eyes: EYES.reduce((a, b) => apart(toneOf(b[1]), eyes) < apart(toneOf(a[1]), eyes) ? b : a)[0],
    colours: { own: [1, 1, 1], skin: tint, hair, beard: (figure.beardColor ? toneOf(figure.beardColor) : hair).map((value) => Math.min(0.95, value * 1.7)) as Tone, jacket: toneOf(look.jacket), trim: toneOf(look.trim), shirt: toneOf(look.shirt), trousers: toneOf(look.trousers), boots: toneOf(look.boots), hat: toneOf(look.hatColor) },
  };
}
