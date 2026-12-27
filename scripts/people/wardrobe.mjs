// What the studio takes from the MakeHuman data, and which colour of a person's look dyes each piece of cloth.

/** Slots a piece of cloth can be dyed with. `own` keeps the colours of the picture. */
export const SLOTS = ["own", "jacket", "trim", "shirt", "trousers", "boots", "hair", "hat"];

/** Joints of the studio's skeleton: whose parent they have, where they start and which bones of the MakeHuman rig they take over. A star stands for any letters. */
export const BONES = [
  ["hips", null, "root", ["root", "spine05", "pelvis"]],
  ["spine", "hips", "spine04", ["spine04", "spine03"]],
  ["chest", "spine", "spine02", ["spine02", "spine01", "breast*"]],
  ["neck", "chest", "neck01", ["neck01", "neck02", "neck03"]],
  ["head", "neck", "head", ["head"]],
  ["jaw", "head", "jaw", ["jaw", "tongue*"]],
  ...["L", "R"].flatMap((s) => [
    [`eye${s}`, "head", `eye.${s}`, [`eye.${s}`]],
    [`collar${s}`, "chest", `clavicle.${s}`, [`clavicle.${s}`, `shoulder01.${s}`]],
    [`arm${s}`, `collar${s}`, `upperarm01.${s}`, [`upperarm01.${s}`, `upperarm02.${s}`]],
    [`fore${s}`, `arm${s}`, `lowerarm01.${s}`, [`lowerarm01.${s}`, `lowerarm02.${s}`]],
    [`hand${s}`, `fore${s}`, `wrist.${s}`, [`wrist.${s}`, `metacarpal*.${s}`]],
    ...["thumb", "index", "middle", "ring", "little"].flatMap((finger, f) => [1, 2, 3].map((k) =>
      [`${finger}${k}${s}`, k === 1 ? `hand${s}` : `${finger}${k - 1}${s}`, `finger${f + 1}-${k}.${s}`, [`finger${f + 1}-${k}.${s}`]])),
    [`leg${s}`, "hips", `upperleg01.${s}`, [`upperleg01.${s}`, `upperleg02.${s}`]],
    [`shin${s}`, `leg${s}`, `lowerleg01.${s}`, [`lowerleg01.${s}`, `lowerleg02.${s}`]],
    [`foot${s}`, `shin${s}`, `foot.${s}`, [`foot.${s}`]],
    [`toes${s}`, `foot${s}`, `toe2-1.${s}`, [`toe*.${s}`]],
  ]),
  // Eyelids turn around the middle of the eye.
  ...["L", "R"].flatMap((s) => [[`lid${s}`, "head", `orbicularis03.${s}`, [`orbicularis03.${s}`]], [`under${s}`, "head", `orbicularis04.${s}`, [`orbicularis04.${s}`]]]),
];

const upDown = (n) => [`${n}-down`, `${n}-up`], less = (n) => [`${n}-decr`, `${n}-incr`];
/** Moves of the body that make people differ: from thin to heavy, from young to old, and every face its own. */
export const SHAPES = [
  ...["african", "asian", "caucasian"].flatMap((r) => ["female", "male"].flatMap((g) => ["child", "young", "old"].map((a) => `macrodetails/${r}-${g}-${a}`))),
  ...["female", "male"].flatMap((g) => ["child", "young", "old"].flatMap((a) =>
    ["averagemuscle-averageweight", "maxmuscle-averageweight", "averagemuscle-minweight", "averagemuscle-maxweight"].map((b) => `macrodetails/universal-${g}-${a}-${b}`))),
  ...["female", "male"].flatMap((g) => ["child", "young", "old"].map((a) => `macrodetails/proportions/${g}-${a}-averagemuscle-averageweight-idealproportions`)),
  ...["oval", "round", "rectangular", "square", "triangular", "invertedtriangular", "diamond"].map((s) => `head/head-${s}`),
  ...["head/head-fat", "head/head-age", "chin/chin-width", "chin/chin-prominent", "chin/chin-height", "nose/nose-scale-vert", "nose/nose-scale-horiz", "nose/nose-scale-depth", "nose/nose-hump",
    "nose/nose-point-width", "nose/nose-volume", "nose/nose-width1", "mouth/mouth-scale-horiz", "mouth/mouth-lowerlip-volume", "mouth/mouth-upperlip-volume"].flatMap(less),
  ...["nose/nose-point", "nose/nose-base", "mouth/mouth-trans", "mouth/mouth-angles"].flatMap(upDown),
];
/** Moves of a face that speaks, smiles and blinks. */
export const FACES = ["eye-left-closure", "eye-right-closure", "eyebrows-left-up", "eyebrows-right-up", "eyebrows-left-down", "eyebrows-right-down",
  "mouth-open", "mouth-corner-puller", "mouth-pursing", "mouth-part-later", "mouth-depression", "mouth-compression", "mouth-elevation"].map((n) => `expression/units/caucasian/${n}`);

const legs = ({ high }) => high < 2.4;
const pale = ([r, g, b]) => Math.min(r, g, b) > 150;
/** Everything on the legs is dyed as trousers, and everything else as the jacket. */
const plain = (over = () => null) => (part) => over(part) ?? (legs(part) ? "trousers" : "jacket");
const file = (list, folder) => list.map((item) => ({ folder, ...item }));

export const OUTFITS = file([
  { id: "jumper", from: "male_casualsuit01", slot: plain() },
  { id: "long-tee", from: "male_casualsuit02", slot: plain(), plain: (p) => !legs(p) },
  { id: "shirt", from: "male_casualsuit03", slot: plain() },
  { id: "plain-shirt", from: "male_casualsuit03", slot: plain(), plain: (p) => !legs(p) },
  { id: "tee", from: "male_casualsuit04", slot: plain(), plain: (p) => !legs(p) },
  { id: "loose-tee", from: "male_casualsuit06", slot: plain(), plain: (p) => !legs(p) },
  { id: "jacket", from: "male_casualsuit05", slot: plain(({ mean: [r, g] }) => r > g + 8 ? "shirt" : null) },
  { id: "overalls", from: "male_worksuit01", slot: ({ mean }) => pale(mean) ? "shirt" : mean[2] < 90 ? "own" : "trousers" },
  { id: "suit", from: "toigo_male_double-breasted_suit", slot: plain(({ mean, high, low }) => mean[1] > 180 ? "shirt" : mean[1] > 100 ? "trim" : null) },
  { id: "fitted-tee", from: "female_casualsuit01", slot: plain(), plain: (p) => !legs(p) },
  { id: "shorts", from: "female_casualsuit02", slot: plain(), plain: (p) => !legs(p) },
  { id: "skirt", from: "female_elegantsuit01", slot: plain() },
  { id: "blazer", from: "toigo_female_double-breasted_suit", slot: plain(({ mean }) => pale(mean) ? "shirt" : mean[0] > mean[1] + 25 ? "trim" : null) },
  { id: "tiered-dress", from: "toigo_dress_with_tiered_skirt", slot: ({ mean }) => mean[1] < 120 ? "trim" : mean[0] > 225 ? "shirt" : "jacket" },
  { id: "halter-dress", from: "toigo_halter_dress_midi", slot: () => "jacket" },
  { id: "flapper-dress", from: "aethelraed_flapper_dress", slot: ({ mean }) => mean[1] > 60 ? "jacket" : "trim" },
  { id: "tunic", from: "wdg_mycenaean_tunic", slot: () => "jacket" },
], "outfit");

export const SHOES = file([
  { id: "brogues", from: "shoes01" }, { id: "hiking", from: "shoes02" }, { id: "slippers", from: "shoes03" }, { id: "trainers", from: "shoes06" }, { id: "white-trainers", from: "shoes05" },
].map((shoe) => ({ ...shoe, slot: () => /trainers/.test(shoe.id) ? "own" : "boots" })), "shoes");

/** Haircuts whose strands are drawn anew, and how uneven their ends are, in tenths of a metre. */
const ENDS = { long: 0.9, blunt: 0.22, "blunt-fringe": 0.22, curled: 0.28, ponytail: 0.5, bun: 0, side: 0, braid: 0, "double-braid": 0, "braided-bun": 0 };
export const HAIR = file([
  ["afro", "afro01"], ["braid", "braid01"], ["cropped", "culturalibre_hair_02"],
  ["double-braid", "elvs_double_mh_braid"], ["braided-bun", "elvs_reverse_french_braid_bun"], ["long", "long01"], ["ponytail", "ponytail01"], ["bun", "rehmanpolanski_hair_bun_brown"],
  ["short", "short01"], ["buzz", "short02"], ["side", "short04"], ["blunt", "toigo_blunt_bob"], ["blunt-fringe", "toigo_blunt_bob_with_bangs"], ["curled", "toigo_curled_under_bob"],
].map(([id, from]) => ({ id, from, wide: ["short", "side", "ponytail", "long", "blunt", "blunt-fringe", "curled", "bun", "braid", "double-braid", "braided-bun"].includes(id) ? 2048 : 1024, ends: ENDS[id] })), "hair");
export const BROWS = file(["eyebrow001", "eyebrow004", "eyebrow008", "eyebrow009", "eyebrow002"].map((from, i) => ({ id: `${i + 1}`, from })), "brows");
export const LASHES = file([{ id: "1", from: "eyelashes01" }, { id: "2", from: "eyelashes02" }], "lashes");
export const EYES = ["blue", "brown", "darkbrown", "blackbrown", "brownlight", "green", "grey"];

export const SKINS = ["young", "middleage", "old"].flatMap((age) => ["african", "asian", "caucasian"].flatMap((kin) => ["female", "male"].map((sex) =>
  ({ id: `${age}-${kin}-${sex}`, from: `${age}_${kin}_${sex}`, who: { age, kin, sex } }))));

/**
 * What came later. Each of these is a file of its own that hangs on the body as it is, so that adding one leaves every other file alone.
 * `node bake.mjs <data> <folder> --more` makes only these.
 */
export const MORE = [
  ...file([
    { id: "robe", from: "mindfront_kimono", slot: ({ mean }) => mean[0] < 190 ? "own" : mean[1] > 175 ? "trim" : "jacket" },
    { id: "lace-dress", from: "toigo_bodice_dress_with_lace_ruffle_skirt", slot: ({ mean }) => mean[2] > 130 ? "trim" : "jacket" },
    { id: "ruffle-dress", from: "toigo_strapless_ruffle_top_dress", slot: ({ mean }) => mean[0] > 100 ? "trim" : "jacket" },
    { id: "skirt-suit", from: "toigo_female_suit", slot: ({ mean }) => pale(mean) ? "shirt" : mean[0] > mean[2] + 40 ? "own" : "jacket" },
    { id: "bow-tie-suit", from: "toigo_suit_with_jacket_and_bowtie", slot: plain(({ mean }) => pale(mean) ? "shirt" : mean[2] > mean[1] + 20 ? "trim" : null) },
    // The same jacket as above, with pockets in its own colour.
    { id: "jacket", from: "male_casualsuit05", slot: ({ mean: [r, g], low }) => low < -5 ? "trousers" : r > g + 8 ? "shirt" : "jacket" },
    // Sewn onto the jackets by coats.mjs. Lengths are in decimetres from the hips.
    { id: "long-coat", from: "toigo_male_double-breasted_suit", coat: { long: -4.7, flare: 0.42, folds: 1.5 }, plain: ({ high }) => high > 1.9, slot: ({ mean, low }) => low < -5 ? "trousers" : low < -2 ? "jacket" : mean[1] > 180 ? "shirt" : mean[1] > 100 ? "trim" : "jacket" },
    { id: "raincoat", from: "male_casualsuit05", coat: { long: -3.4, flare: 0.5, folds: 1.1, hood: true, open: true }, lift: 0.55, slot: ({ mean: [r, g], low }) => low < -5 ? "trousers" : r > g + 8 ? "shirt" : "jacket" },
    { id: "black-suit", from: "male_elegantsuit01", slot: plain(({ mean }) => pale(mean) ? "shirt" : mean[1] > 70 ? "own" : null) },
  ], "outfit"),
  ...file([["wavy-bob", "bob01"], ["bob", "bob02"], ["pixie", "short03"], ["french-braid", "elvs_french_braid_variation"], ["inverted-bob", "toigo_inverted_bob"], ["curled-fringe", "toigo_curled_under_bob_with_bangs"]].map(([id, from]) => ({ id, from })), "hair"),
  ...file([{ id: "fedora", from: "fedora01", slot: () => "hat" }], "felt"),
];

const sides = (name) => ["l", "r"].map((side) => name.replaceAll("*", side));
/**
 * What somebody can be shaped by, one thing at a time: the moves of the body that make it less, and those that make it more.
 * The studio's names and limits for them are in `viewport/people/figure.ts`.
 */
export const FEATURES = Object.fromEntries(Object.entries({
  faceWidth: ["head/head-scale-horiz-decr", "head/head-scale-horiz-incr"], faceLength: ["head/head-scale-vert-decr", "head/head-scale-vert-incr"],
  forehead: ["forehead/forehead-scale-vert-decr", "forehead/forehead-scale-vert-incr"], browRidge: ["eyebrows/eyebrows-trans-backward", "eyebrows/eyebrows-trans-forward"],
  cheekbones: ["cheek/*-cheek-bones-decr", "cheek/*-cheek-bones-incr"], cheeks: ["cheek/*-cheek-volume-decr", "cheek/*-cheek-volume-incr"],
  jaw: ["chin/chin-bones-decr", "chin/chin-bones-incr"], cleft: ["chin/chin-cleft-decr", "chin/chin-cleft-incr"], underbite: ["chin/chin-prognathism-decr", "chin/chin-prognathism-incr"],
  eyeSize: ["eyes/*-eye-scale-decr", "eyes/*-eye-scale-incr"], eyeOpen: ["eyes/*-eye-height2-decr", "eyes/*-eye-height2-incr"], eyeApart: ["eyes/*-eye-trans-in", "eyes/*-eye-trans-out"],
  eyeSlant: ["eyes/*-eye-corner2-down", "eyes/*-eye-corner2-up"], eyeBags: ["eyes/*-eye-bag-decr", "eyes/*-eye-bag-incr"], eyeFold: ["eyes/*-eye-epicanthus-out", "eyes/*-eye-epicanthus-in"],
  browHeight: ["eyebrows/eyebrows-trans-down", "eyebrows/eyebrows-trans-up"], browAngle: ["eyebrows/eyebrows-angle-down", "eyebrows/eyebrows-angle-up"],
  nostrils: ["nose/nose-flaring-decr", "nose/nose-flaring-incr"], bridge: ["nose/nose-width1-decr", "nose/nose-width1-incr"], noseCurve: ["nose/nose-curve-concave", "nose/nose-curve-convex"],
  laughLines: ["mouth/mouth-laugh-lines-in", "mouth/mouth-laugh-lines-out"], cupidsBow: ["mouth/mouth-cupidsbow-decr", "mouth/mouth-cupidsbow-incr"],
  earSize: ["ears/*-ear-scale-decr", "ears/*-ear-scale-incr"], earsOut: ["ears/*-ear-wing-decr", "ears/*-ear-wing-incr"], earPoint: [null, "ears/*-ear-shape-pointed"],
  neckWidth: ["neck/neck-scale-horiz-decr", "neck/neck-scale-horiz-incr"], neckLength: ["neck/neck-scale-vert-decr", "neck/neck-scale-vert-incr"], doubleChin: ["neck/neck-double-decr", "neck/neck-double-incr"],
  shoulders: ["torso/torso-scale-horiz-decr", "torso/torso-scale-horiz-incr"], taper: ["torso/torso-vshape-decr", "torso/torso-vshape-incr"], belly: ["stomach/stomach-pregnant-decr", "stomach/stomach-pregnant-incr"],
  hips: ["hip/hip-scale-horiz-decr", "hip/hip-scale-horiz-incr"], arms: ["armslegs/*-upperarm-muscle-decr", "armslegs/*-upperarm-muscle-incr"], hands: ["armslegs/*-hand-scale-decr", "armslegs/*-hand-scale-incr"],
  legLength: ["armslegs/upperlegs-height-decr+armslegs/lowerlegs-height-decr", "armslegs/upperlegs-height-incr+armslegs/lowerlegs-height-incr"],
}).map(([name, ways]) => [name, ways.map((way) => way ? way.split("+").flatMap((one) => one.includes("*") ? sides(one) : [one]) : [])]));
