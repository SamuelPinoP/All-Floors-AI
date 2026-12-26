/**
 * What is set exactly about somebody: their body, every part of their face, and the very haircut and clothes they have.
 * Whatever isn't set goes by the number of their face, so a person is never half made. The backend checks it (backend/app/engines/figure.py).
 */
export interface Figure {
  /** How old they are, in years. */
  years?: number | null;
  /** From -1, thin, to 1, heavy. */
  weight?: number | null;
  /** From 0 to 1, which is a body builder. */
  muscle?: number | null;
  /** Where their family comes from, which shows in the bones of a face. */
  roots?: Roots | null;
  /** Parts of the body and the face, from -1 to 1. */
  shape?: Partial<Record<Feature, number>>;
  cut?: Cut | null;
  outfit?: OutfitName | null;
  footwear?: Footwear | null;
  brows?: 1 | 2 | 3 | 4 | 5 | null;
  glasses?: Glasses | null;
  /** How far a full beard hangs down, from 0 to 1, which reaches the chest. */
  beardLength?: number | null;
  /** The colour of the beard, when it isn't that of the hair. */
  beardColor?: string | null;
  marks?: Marks | null;
  /** From 0, like a real person, to 1, like a drawing. */
  drawn?: number | null;
}
/** What a drawing does to a face and a body: large eyes, a small nose and mouth, a narrow chin, long legs. */
export const DRAWN: Partial<Record<Feature, number>> = {
  eyeSize: 1.7, eyeOpen: 0.7, eyeBags: -0.8, eyeApart: 0.15, browRidge: -1, browHeight: 0.25, noseLength: -0.35, noseWidth: -0.8, noseDepth: -0.4, noseHump: -0.5, nostrils: -0.9, bridge: -0.4,
  mouthWidth: -0.6, laughLines: -1, jaw: -0.7, chinWidth: -0.9, cheekbones: -0.2, cheeks: 0.1, faceLength: -0.25, forehead: 0.2, neckWidth: -0.7, neckLength: 0.2, legLength: 0.7, hands: -0.3, earSize: -0.3, shoulders: -0.15,
};
export type Roots = "african" | "asian" | "european";
export type Glasses = "none" | "round" | "square" | "sun";
/** What is on the skin, from 0 to 1, and colours for make-up. */
export interface Marks {
  freckles?: number; wrinkles?: number; stubble?: number; dirt?: number;
  scar?: "none" | "cheek" | "eye" | "lip";
  lipstick?: string | null; shadow?: string | null; paint?: string | null;
}

type Move = readonly [less: string, more: string];
interface Trait {
  label: string;
  group: FeatureGroup;
  /** What the ends of its slider say. */
  ends: readonly [less: string, more: string];
  move: Move;
  /** How far the dice take it either way. */
  dice?: number;
}
export type FeatureGroup = "Body" | "Head" | "Eyes" | "Nose" | "Mouth and chin" | "Ears and neck";

const own = (name: string): Move => [`${name}-`, `${name}+`], less = (name: string): Move => [`${name}-decr`, `${name}-incr`], down = (name: string): Move => [`${name}-down`, `${name}-up`];
const SIZE = ["Smaller", "Larger"] as const, WIDTH = ["Narrower", "Wider"] as const, LENGTH = ["Shorter", "Longer"] as const, HEIGHT = ["Lower", "Higher"] as const, FULL = ["Thinner", "Fuller"] as const;

/** Every part that can be shaped, in the order the studio shows them. The dice keep the order in which they were first thrown. */
export const FEATURES = {
  shoulders: { label: "Shoulders", group: "Body", ends: WIDTH, move: own("shoulders") },
  taper: { label: "Chest to waist", group: "Body", ends: ["Straight", "V shape"], move: own("taper") },
  arms: { label: "Arms", group: "Body", ends: ["Slim", "Strong"], move: own("arms") },
  belly: { label: "Belly", group: "Body", ends: ["Flat", "Round"], move: own("belly") },
  hips: { label: "Hips", group: "Body", ends: WIDTH, move: own("hips") },
  legLength: { label: "Legs", group: "Body", ends: LENGTH, move: own("legLength") },
  hands: { label: "Hands", group: "Body", ends: SIZE, move: own("hands") },
  fullness: { label: "Fullness", group: "Head", ends: ["Lean", "Full"], move: less("head-fat"), dice: 0.45 },
  faceWidth: { label: "Width", group: "Head", ends: WIDTH, move: own("faceWidth") },
  faceLength: { label: "Length", group: "Head", ends: LENGTH, move: own("faceLength") },
  forehead: { label: "Forehead", group: "Head", ends: HEIGHT, move: own("forehead") },
  browRidge: { label: "Brow ridge", group: "Head", ends: ["Flat", "Heavy"], move: own("browRidge") },
  cheekbones: { label: "Cheekbones", group: "Head", ends: ["Soft", "Strong"], move: own("cheekbones") },
  cheeks: { label: "Cheeks", group: "Head", ends: ["Hollow", "Round"], move: own("cheeks") },
  eyeSize: { label: "Size", group: "Eyes", ends: SIZE, move: own("eyeSize") },
  eyeOpen: { label: "Opening", group: "Eyes", ends: ["Narrow", "Wide open"], move: own("eyeOpen") },
  eyeApart: { label: "Distance", group: "Eyes", ends: ["Closer", "Further apart"], move: own("eyeApart") },
  eyeSlant: { label: "Outer corners", group: "Eyes", ends: HEIGHT, move: own("eyeSlant") },
  eyeFold: { label: "Inner fold", group: "Eyes", ends: ["Less", "More"], move: own("eyeFold") },
  eyeBags: { label: "Bags", group: "Eyes", ends: ["Less", "More"], move: own("eyeBags") },
  browHeight: { label: "Eyebrow height", group: "Eyes", ends: HEIGHT, move: own("browHeight") },
  browAngle: { label: "Eyebrow angle", group: "Eyes", ends: ["Stern", "Soft"], move: own("browAngle") },
  noseLength: { label: "Length", group: "Nose", ends: LENGTH, move: less("nose-scale-vert"), dice: 0.5 },
  noseWidth: { label: "Width", group: "Nose", ends: WIDTH, move: less("nose-scale-horiz"), dice: 0.5 },
  noseDepth: { label: "Stands out", group: "Nose", ends: ["Less", "More"], move: less("nose-scale-depth"), dice: 0.4 },
  noseHump: { label: "Bump", group: "Nose", ends: ["Less", "More"], move: less("nose-hump"), dice: 0.6 },
  noseCurve: { label: "Curve", group: "Nose", ends: ["Hollow", "Hooked"], move: own("noseCurve") },
  bridge: { label: "Bridge", group: "Nose", ends: WIDTH, move: own("bridge") },
  noseTip: { label: "Tip", group: "Nose", ends: ["Down", "Up"], move: down("nose-point"), dice: 0.5 },
  noseTipWidth: { label: "Tip width", group: "Nose", ends: WIDTH, move: less("nose-point-width"), dice: 0.6 },
  nostrils: { label: "Nostrils", group: "Nose", ends: WIDTH, move: own("nostrils") },
  mouthWidth: { label: "Mouth width", group: "Mouth and chin", ends: WIDTH, move: less("mouth-scale-horiz"), dice: 0.5 },
  mouthHeight: { label: "Mouth height", group: "Mouth and chin", ends: HEIGHT, move: down("mouth-trans"), dice: 0.4 },
  mouthCorners: { label: "Corners", group: "Mouth and chin", ends: ["Down", "Up"], move: down("mouth-angles"), dice: 0.4 },
  upperLip: { label: "Upper lip", group: "Mouth and chin", ends: FULL, move: less("mouth-upperlip-volume"), dice: 0.6 },
  lowerLip: { label: "Lower lip", group: "Mouth and chin", ends: FULL, move: less("mouth-lowerlip-volume"), dice: 0.6 },
  cupidsBow: { label: "Cupid's bow", group: "Mouth and chin", ends: ["Flat", "Sharp"], move: own("cupidsBow") },
  laughLines: { label: "Laugh lines", group: "Mouth and chin", ends: ["Less", "More"], move: ["laughLines+", "laughLines-"] },
  jaw: { label: "Jaw", group: "Mouth and chin", ends: ["Soft", "Square"], move: own("jaw") },
  chinWidth: { label: "Chin width", group: "Mouth and chin", ends: WIDTH, move: less("chin-width"), dice: 0.6 },
  chinHeight: { label: "Chin length", group: "Mouth and chin", ends: LENGTH, move: less("chin-height"), dice: 0.5 },
  chin: { label: "Chin stands out", group: "Mouth and chin", ends: ["Less", "More"], move: less("chin-prominent"), dice: 0.5 },
  underbite: { label: "Lower jaw", group: "Mouth and chin", ends: ["Back", "Forward"], move: own("underbite") },
  cleft: { label: "Cleft", group: "Mouth and chin", ends: ["Less", "More"], move: own("cleft") },
  earSize: { label: "Ears", group: "Ears and neck", ends: SIZE, move: own("earSize") },
  earsOut: { label: "Ears stand out", group: "Ears and neck", ends: ["Less", "More"], move: own("earsOut") },
  earPoint: { label: "Ear tips", group: "Ears and neck", ends: ["Round", "Pointed"], move: ["", "earPoint+"] },
  neckWidth: { label: "Neck", group: "Ears and neck", ends: ["Slim", "Thick"], move: own("neckWidth") },
  neckLength: { label: "Neck length", group: "Ears and neck", ends: LENGTH, move: own("neckLength") },
  doubleChin: { label: "Double chin", group: "Ears and neck", ends: ["Less", "More"], move: own("doubleChin") },
} as const satisfies Record<string, Trait>;
export type Feature = keyof typeof FEATURES;
export const FEATURE_NAMES = Object.keys(FEATURES) as Feature[];
export const GROUPS: readonly FeatureGroup[] = ["Body", "Head", "Eyes", "Nose", "Mouth and chin", "Ears and neck"];

/** The order in which a face number throws its dice. Changing it would give everybody another face. */
const THROWN: readonly Feature[] = ["fullness", "chinWidth", "chin", "chinHeight", "noseLength", "noseWidth", "noseDepth", "noseHump", "noseTipWidth", "noseTip", "mouthWidth", "lowerLip", "upperLip", "mouthHeight", "mouthCorners"];

/** Every part of a face as its number has it, with what was set exactly in place of the dice. */
export function features(figure: Figure | null | undefined, roll: () => number): Record<Feature, number> {
  const out = Object.fromEntries(FEATURE_NAMES.map((name) => [name, 0])) as Record<Feature, number>;
  for (const name of THROWN) out[name] = (roll() + roll() - 1) * (FEATURES[name] as Trait).dice!;
  return Object.assign(out, figure?.shape);
}

/** The moves of the body that make the parts so. */
export function moves(shape: Partial<Record<Feature, number>>): [name: string, amount: number][] {
  return FEATURE_NAMES.map((name): [string, number] => { const amount = shape[name] ?? 0; return [FEATURES[name].move[amount < 0 ? 0 : 1], Math.abs(amount)]; }).filter(([name, amount]) => name && amount > 0.001);
}

/** How much of a child, of a young grown-up and of an old one there is in somebody. */
export function ages(years: number): Record<"child" | "young" | "old", number> {
  const old = Math.max(0, Math.min(1, (years - 25) / 62)), young = years < 25 ? Math.max(0, Math.min(1, (years - 9) / 16)) : 1 - old;
  return { child: Math.max(0, 1 - young - old), young, old };
}
/** Which photo of skin suits an age. */
export const skinAge = (years: number) => (years < 38 ? "young" : years < 61 ? "middleage" : "old");

type Choice<T> = { value: T; label: string };
export const CUTS = [
  { value: "short", label: "Short and textured" }, { value: "buzz", label: "Short, combed forward" }, { value: "cropped", label: "Short with a quiff" }, { value: "side", label: "Combed back" }, { value: "pixie", label: "Pixie with a side fringe" },
  { value: "swept", label: "Long, over the shoulders" }, { value: "long", label: "Long, down the back" }, { value: "bob", label: "Side-parted bob" }, { value: "wavy-bob", label: "Bob over one eye" }, { value: "blunt", label: "Blunt bob" },
  { value: "blunt-fringe", label: "Blunt bob with a fringe" }, { value: "inverted-bob", label: "Bob, longer in front" }, { value: "curled", label: "Bob curled under" }, { value: "curled-fringe", label: "Curled under with a fringe" },
  { value: "ponytail", label: "Ponytail" }, { value: "braid", label: "Braid" }, { value: "double-braid", label: "Two braids" }, { value: "french-braid", label: "French braid" }, { value: "bun", label: "Low bun" },
  { value: "braided-bun", label: "Braided bun" }, { value: "afro", label: "Afro" }, { value: "dreads", label: "Thick, wild locks" },
] as const satisfies readonly Choice<string>[];
export type Cut = (typeof CUTS)[number]["value"];

export const OUTFITS = [
  { value: "plain-shirt", label: "Shirt and jeans" }, { value: "shirt", label: "Striped shirt and jeans" }, { value: "jumper", label: "Work shirt tucked in" }, { value: "long-tee", label: "Jumper and jeans" },
  { value: "tee", label: "T-shirt and jeans" }, { value: "loose-tee", label: "Loose T-shirt and jeans" }, { value: "fitted-tee", label: "Fitted T-shirt and jeans" }, { value: "shorts", label: "T-shirt and shorts" },
  { value: "jacket", label: "Field jacket" }, { value: "overalls", label: "Dungarees" }, { value: "skirt", label: "Striped blouse and skirt" }, { value: "suit", label: "Double-breasted suit" },
  { value: "long-coat", label: "Long coat" }, { value: "raincoat", label: "Raincoat" }, { value: "blazer", label: "Double-breasted trouser suit" }, { value: "black-suit", label: "Suit and tie" }, { value: "bow-tie-suit", label: "Suit with a bow tie" }, { value: "skirt-suit", label: "Skirt suit" },
  { value: "tiered-dress", label: "Tiered dress" }, { value: "halter-dress", label: "Halter dress" }, { value: "flapper-dress", label: "Patterned long dress" }, { value: "lace-dress", label: "Short dress with a lace hem" },
  { value: "ruffle-dress", label: "Strapless short dress" }, { value: "robe", label: "Long robe with a belt" }, { value: "tunic", label: "Ancient tunic" },
] as const satisfies readonly Choice<string>[];
export type OutfitName = (typeof OUTFITS)[number]["value"];

export const FOOTWEAR = [
  { value: "brogues", label: "Leather shoes" }, { value: "hiking", label: "Boots" }, { value: "trainers", label: "Trainers" }, { value: "white-trainers", label: "White trainers" }, { value: "slippers", label: "Flat shoes" },
] as const satisfies readonly Choice<string>[];
export type Footwear = (typeof FOOTWEAR)[number]["value"];
/** Shoes that keep the colours of their picture. */
export const DYED_SHOES: readonly Footwear[] = ["brogues", "hiking", "slippers"];

export const GLASSES: readonly Choice<Glasses>[] = [{ value: "none", label: "None" }, { value: "round", label: "Round" }, { value: "square", label: "Square" }, { value: "sun", label: "Sunglasses" }];
export const BROWS: readonly Choice<1 | 2 | 3 | 4 | 5>[] = [{ value: 1, label: "Natural" }, { value: 2, label: "Straight" }, { value: 3, label: "Arched" }, { value: 4, label: "Bushy" }, { value: 5, label: "Thin" }];
export const ROOTS: readonly Choice<Roots>[] = [{ value: "african", label: "African" }, { value: "asian", label: "Asian" }, { value: "european", label: "European" }];

/** How tall children are by their years. The backend's `_GROWING` says the same. */
const GROWING = [1.02, 1.09, 1.15, 1.21, 1.27, 1.33, 1.38, 1.43, 1.49, 1.56, 1.63, 1.68, 1.71];
/** How tall somebody is at another age: children grow, and grown-ups stay as they are. */
export function tallAt(years: number, body: "man" | "woman", height: number): number {
  const grown = body === "man" ? 1.77 : 1.65;
  if (years > 16) return height > 1.45 ? height : grown;
  return Number((GROWING[Math.max(0, years - 4)] * (body === "man" ? 1 : 0.985)).toFixed(2));
}

/** The simple hairstyle and top that go with an exact haircut and outfit, for whatever only knows the simple ones. */
export const styleOf = (cut: Cut): "short" | "tousled" | "long" | "ponytail" | "bun" | "curly" =>
  cut === "afro" || cut === "dreads" ? "curly" : cut.includes("bun") ? "bun" : cut.includes("braid") || cut === "ponytail" ? "ponytail" : cut === "swept" || cut === "long" ? "long" : cut === "cropped" ? "tousled" : "short";
export const topOf = (outfit: OutfitName): "jacket" | "coat" | "shirt" | "tee" | "dress" =>
  /dress|robe|tunic/.test(outfit) ? "dress" : /suit|blazer|coat/.test(outfit) ? "coat" : /tee|shorts|overalls/.test(outfit) ? "tee" : outfit === "jacket" ? "jacket" : "shirt";
/** Which colours of a look an outfit shows, and what they are called on it. */
export function dyes(outfit: OutfitName): [slot: "jacket" | "shirt" | "trim" | "trousers", label: string][] {
  const main = topOf(outfit) === "dress" ? /robe/.test(outfit) ? "Robe" : "Dress" : /-coat|raincoat/.test(outfit) ? "Coat" : outfit === "overalls" ? "Shirt" : /suit|blazer|jacket/.test(outfit) ? "Jacket" : "Top";
  const list: ReturnType<typeof dyes> = outfit === "overalls" ? [["shirt", main], ["trousers", "Dungarees"]] : [["jacket", main]];
  if (/^(jacket|long-coat|raincoat|suit|blazer|bow-tie-suit|skirt-suit|tiered-dress)$/.test(outfit)) list.push(["shirt", outfit === "tiered-dress" ? "Lining" : "Shirt"]);
  if (/^(suit|long-coat|blazer|bow-tie-suit|robe|tiered-dress|flapper-dress|lace-dress|ruffle-dress)$/.test(outfit)) list.push(["trim", /suit|blazer|coat/.test(outfit) ? "Tie" : "Belt and edges"]);
  if (topOf(outfit) !== "dress" && outfit !== "overalls" && outfit !== "skirt-suit") list.push(["trousers", outfit === "skirt" ? "Skirt" : outfit === "shorts" ? "Shorts" : "Trousers"]);
  return list;
}
