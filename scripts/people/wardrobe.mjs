// What the studio takes from the MakeHuman data, and which colour of a person's look dyes each piece of cloth.

/** Slots a piece of cloth can be dyed with. `own` keeps the colours of the picture. */
export const SLOTS = ["own", "jacket", "trim", "shirt", "trousers", "boots", "hair"];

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
  ...["eyes/l-eye-scale", "eyes/r-eye-scale", "eyes/l-eye-height2", "eyes/r-eye-height2", "cheek/l-cheek-bones", "cheek/r-cheek-bones", "cheek/l-cheek-volume", "cheek/r-cheek-volume", "cheek/l-cheek-inner", "cheek/r-cheek-inner", "chin/chin-jaw-drop", "chin/chin-bones", "head/head-scale-horiz", "head/head-scale-vert", "head/head-scale-depth",
    "neck/neck-scale-horiz", "neck/neck-scale-vert", "neck/neck-scale-depth", "armslegs/lowerlegs-height", "armslegs/upperlegs-height", "hip/hip-scale-horiz", "breast/breast-point", "torso/torso-muscle-pectoral", "torso/torso-scale-vert", "torso/torso-vshape", "torso/torso-scale-horiz",
    "armslegs/l-hand-scale", "armslegs/r-hand-scale", "mouth/mouth-cupidsbow", "mouth/mouth-lowerlip-height", "mouth/mouth-upperlip-height", "nose/nose-width2", "nose/nose-width3", "nose/nose-greek", "nose/nose-flaring", ...["upperarm-scale-horiz", "upperarm-scale-depth", "upperarm-muscle", "upperarm-fat", "upperarm-shoulder-muscle", "lowerarm-fat"].flatMap((n) => [`armslegs/l-${n}`, `armslegs/r-${n}`]), "torso/torso-muscle-dorsi"].flatMap(less),
  ...["eyes/l-eye-corner2", "eyes/r-eye-corner2", "eyes/l-eye-corner1", "eyes/r-eye-corner1", "eyebrows/eyebrows-trans", "eyebrows/eyebrows-angle"].flatMap(upDown),
  ...["eyes/l-eye-trans", "eyes/r-eye-trans"].flatMap((n) => [`${n}-in`, `${n}-out`]),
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
