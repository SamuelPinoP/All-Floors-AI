import type { Lump, Skin, V3 } from "./clay";

/** A joint, by where it is while the creature stands. */
export interface Joint { name: string; parent: string | null; at: V3 }

/** Something hard that grows out of the skin: a claw, a tooth, a horn, a spike. */
export interface Hard {
  bone: string;
  /** The middle line, from its root to its tip. */
  line: V3[];
  /** How thick at the root and at the tip. */
  ra: number;
  rb: number;
  color: V3;
  tip: V3;
  rough: number;
  /** Rings that grew around it, like on a ram's horn. */
  rings: number;
  /** On both sides of the body. */
  both: boolean;
  /** How flat it is, from side to side. */
  flat?: number;
  /** It lies flat like a feather, and doesn't stand like a fin. */
  lies?: boolean;
  /** One of very many: it gets few corners. */
  few?: boolean;
}

/** A blade: a thick back, and an edge that it gets thin towards. */
export interface Blade {
  bone: string;
  back: V3[];
  edge: V3[];
  /** Which way its side looks. */
  side: V3;
  thick: number;
  /** From where on it's ground down to its edge, from its back at 0 to its edge at 1. */
  ground: number;
  /** How late it gets as long as its edge: 1 is straight from the back to the edge. */
  flare: number;
  color: V3;
  /** How much of it is rust, as the metal's surface takes it. */
  relief: number;
}

export interface Eye { bone: string; at: V3; r: number; look: V3; both: boolean }

/** A leg: two bones that bend, what comes after them, and what stands on the ground. */
export interface Limb { upper: string; lower: string; end: string; foot: string; side: 1 | -1; fore: boolean; /** When in its round it steps, for a walk, a trot and a run. */ steps: V3 }

export interface Body {
  joints: Joint[];
  lumps: Lump[];
  hard: Hard[];
  eyes: Eye[];
  /** The box around its head, which is made finer. */
  head: [V3, V3];
  limbs: Limb[];
  /** From the root to the end. */
  neck: string[];
  tail: string[];
  sails: Sail[];
  blades?: Blade[];
  ridge: Ridge | null;
  wings: boolean;
  /** Its wings are made of feathers. */
  feathered?: boolean;
  /** Where the fingers of a wing end. */
  tips?: V3[];
  /** How high it stands, without ears and horns. */
  tall: number;
  /** How high its belly is over the ground. */
  belly: number;
  /** How it holds itself: each has a way to move of its own. */
  stance: "beast" | "bug" | "biped" | "snake" | "blob";
  /** What it has in its hands. */
  holds?: string;
  shield?: boolean;
  /** What it wears or carries, in another material. */
  layers?: { kind: "metal" | "bark" | "bone" | "hide" | "shell"; lumps: Lump[]; hard: Hard[]; sails: Sail[]; blades: Blade[] }[];
  /** How much finer than usual it is made, for bodies with sharp edges. */
  fine?: number;
}

/** A skin stretched between two lines, such as a wing's. Each line goes out from its root, and every corner of it is held by a joint. */
export interface Sail { a: { at: V3; bone: string }[]; b: { at: V3; bone: string }[]; color: V3; edge: V3; /** How deep its free edge is cut in between. */ hollow: number; /** How far it hangs through. */ sag: number }

/** Spikes or plates along the middle of its back, from joint to joint. */
export interface Ridge { chain: string[]; size: number; kind: "spikes" | "plates" | "fins"; color: V3; tip: V3; /** How large they are at the start, in the middle and at the end. */ along: V3 }

/** What kind of head, by its measures. All next to the wolf's. */
export interface HeadShape {
  /** Skull: how wide, high and long. */
  skull: V3;
  /** Muzzle: how wide and deep at its root, how long, and how much narrower at its tip. */
  muzzle: V3;
  taper: number;
  /** How far the bridge of the nose drops from the forehead. */
  stop: number;
  cheek: number;
  jaw: number;
  ear: { kind: "none" | "point" | "round" | "flop"; size: number };
  eye: { size: number; ahead: number };
  /** Large teeth at the corners, and how large. */
  fangs: number;
  tusks: number;
  /** A beak in place of a muzzle, and how far it hooks over. */
  beak: number;
  /** How large the pads are that its whiskers grow from, and its nose. */
  pads: number;
  nose: number;
}

export const mixed = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const shaded = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];

/** What every body has, whatever it's built like. */
export interface Coloured {
  colors: { body: V3; second: V3; dark: V3; claw: V3; nose: V3; mouth: V3 };
  /** Metres of hair along its flanks. */
  hair: number;
  relief: number;
  grain: number;
  rough: number;
  /** What is drawn on its coat, and how strongly. */
  pattern: "plain" | "saddle" | "stripes" | "spots" | "patches";
  marks: number;
}

/** What a body on four legs is built from. All measures are next to a wolf's, where 1 is the wolf. */
export interface BeastPlan extends Coloured {
  /** How heavy its muscles are. */
  mass: number;
  legs: number;
  trunk: number;
  neck: number;
  /** How high it carries its head: 0 is level with its back. */
  rise: number;
  tail: { long: number; thick: number; up: number; bare?: boolean };
  /** How large the head is. */
  head: number;
  face: HeadShape;
  /** How much more hair its neck has. */
  mane: number;
  paws: number;
  /** How deep its chest and belly are. A crocodile's are flat. */
  deep?: number;
  /** Whether it has front legs. */
  fores: boolean;
  horns: { kind: HornKind; size: number };
  wings: { kind: "none" | "skin" | "feathers"; size: number; color: V3 };
  ridge: { kind: Ridge["kind"]; size: number } | null;
}

export type HornKind = "none" | "short" | "curved" | "ram" | "long" | "antlers" | "crown" | "nose";

/** Smooth noise from 0 to 1. */
function noise(x: number, y: number, z: number): number {
  const hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), e = (t: number) => t * t * (3 - 2 * t), u = e(x - i), v = e(y - j), w = e(z - k), m = (a: number, b: number, t: number) => a + (b - a) * t;
  return m(m(m(hash(i, j, k), hash(i + 1, j, k), u), m(hash(i, j + 1, k), hash(i + 1, j + 1, k), u), v), m(m(hash(i, j, k + 1), hash(i + 1, j, k + 1), u), m(hash(i, j + 1, k + 1), hash(i + 1, j + 1, k + 1), u), v), w);
}
export const ease = (from: number, to: number, value: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Draws the coat's marks: darker above and paler below, as most animals are, and what its kind has on top. */
export function marked({ colors, pattern, marks }: Coloured, head: readonly [V3, V3]) {
  return ([x, y, z]: V3, [, ny]: V3, skin: { color: V3; mark: number }) => {
    if (skin.mark < 0.02) return;
    const rough = noise(x * 26, y * 26, z * 26) - 0.5, broad = noise(x * 5 + 9, y * 5, z * 5), ax = Math.abs(x);
    const put = (color: V3, much: number) => { skin.color = mixed(skin.color, color, Math.min(1, Math.max(0, much * skin.mark))); };
    put(colors.second, 0.75 * ease(0.15, 0.85, -ny + rough * 0.5) * marks);
    if (pattern === "saddle") put(colors.dark, 0.82 * ease(0.30, 0.86, ny + rough * 0.7 + (broad - 0.5) * 0.5) * marks);
    else if (pattern === "stripes") {
      // On the face they are fine, and run around the eyes.
      const face = ease(head[0][2], head[0][2] + 0.06, z) * ease(head[0][1], head[0][1] + 0.05, y), along = (z * 1.0 + y * 0.22) * 46 + (broad - 0.5) * 9 + Math.sin(ax * 30) * 0.8, line = Math.abs(Math.sin(along));
      const fine = Math.abs(Math.sin((y * 1.0 - z * 0.75 + ax * 0.9) * 105 + (noise(x * 12, y * 12, z * 12) - 0.5) * 5)), shown = face > 0.5 ? fine : line;
      put(colors.dark, 0.94 * (1 - 0.25 * face) * ease(0.66 + 0.12 * rough + 0.10 * face, 0.86 + 0.06 * face, shown) * ease(-0.75, 0.05, ny) * marks);
    } else if (pattern === "spots") {
      let least = 9, own = 0;
      const s = 15, [px, py, pz] = [ax * s, y * s, z * s], [i, j, k] = [Math.floor(px), Math.floor(py), Math.floor(pz)];
      for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
        const far = Math.hypot(i + a + 0.2 + 0.6 * noise((i + a) * 3.1, (j + b) * 5.3, (k + c) * 7.7) - px, j + b + 0.2 + 0.6 * noise((i + a) * 9.1, (j + b) * 2.3, (k + c) * 4.7) - py, k + c + 0.2 + 0.6 * noise((i + a) * 6.1, (j + b) * 8.3, (k + c) * 1.7) - pz);
        if (far < least) { least = far; own = noise((i + a) * 2.7, (j + b) * 3.9, (k + c) * 5.1); }
      }
      // A ring with a darker middle, broken in places.
      const ring = ease(0.20, 0.27, least) * (1 - ease(0.36, 0.43, least)) * ease(0.15, 0.3, noise(x * 40, y * 40, z * 40));
      put(mixed(colors.body, colors.dark, 0.35), 0.8 * (1 - ease(0.2, 0.3, least)) * ease(-0.5, 0, ny) * marks);
      put(colors.dark, (own > 0.2 ? ring : 1 - ease(0.2, 0.28, least)) * ease(-0.8, -0.1, ny) * marks);
    } else if (pattern === "patches") put(colors.dark, 0.9 * ease(0.52, 0.58, noise(x * 6 + 3, y * 6, z * 6) + rough * 0.10) * marks);
  };
}

const WOLF: HeadShape = { skull: [1, 1, 1], muzzle: [1, 1, 1], taper: 1, stop: 1, cheek: 1, jaw: 1, ear: { kind: "point", size: 1 }, eye: { size: 1, ahead: 1 }, fangs: 1, tusks: 0, beak: 0, pads: 0, nose: 1 };
export const HEADS: Record<string, HeadShape> = {
  wolf: WOLF,
  cat: { skull: [1.12, 1.10, 0.92], muzzle: [1.22, 1.12, 0.46], taper: 1.25, stop: 0.9, cheek: 1.15, jaw: 1.15, ear: { kind: "round", size: 0.86 }, eye: { size: 1.25, ahead: 1.5 }, fangs: 1.5, tusks: 0, beak: 0, pads: 1, nose: 0.62 },
  bear: { skull: [1.25, 1.22, 1.05], muzzle: [1.25, 1.25, 0.78], taper: 1.25, stop: 1.5, cheek: 1.1, jaw: 1.25, ear: { kind: "round", size: 0.92 }, eye: { size: 0.82, ahead: 1.2 }, fangs: 1.2, tusks: 0, beak: 0, pads: 0, nose: 1.1 },
  dragon: { skull: [1.02, 0.92, 1.25], muzzle: [1.18, 1.12, 1.22], taper: 1.12, stop: 0.55, cheek: 1.05, jaw: 1.12, ear: { kind: "none", size: 1 }, eye: { size: 1.1, ahead: 0.8 }, fangs: 1.7, tusks: 0, beak: 0, pads: 0, nose: 0.9 },
  bat: { skull: [1.15, 1.10, 0.86], muzzle: [1.05, 1.05, 0.42], taper: 1.1, stop: 0.9, cheek: 1, jaw: 0.95, ear: { kind: "point", size: 1.75 }, eye: { size: 0.9, ahead: 1.3 }, fangs: 1.6, tusks: 0, beak: 0, pads: 0, nose: 1.25 },
  rat: { skull: [0.90, 0.92, 1.02], muzzle: [0.86, 0.90, 1.05], taper: 0.72, stop: 0.4, cheek: 0.95, jaw: 0.8, ear: { kind: "round", size: 1.25 }, eye: { size: 1.0, ahead: 0.7 }, fangs: 0.8, tusks: 0, beak: 0, pads: 0.7, nose: 0.9 },
  bird: { skull: [0.98, 1.02, 0.95], muzzle: [0.80, 0.86, 0.34], taper: 0.9, stop: 0.6, cheek: 0.9, jaw: 0.75, ear: { kind: "none", size: 1 }, eye: { size: 1.35, ahead: 0.9 }, fangs: 0, tusks: 0, beak: 1, pads: 0, nose: 0.55 },
  snake: { skull: [1.20, 0.74, 1.22], muzzle: [1.55, 0.86, 1.05], taper: 1.45, stop: 0.25, cheek: 1.1, jaw: 1.05, ear: { kind: "none", size: 1 }, eye: { size: 1.1, ahead: 0.6 }, fangs: 2.0, tusks: 0, beak: 0, pads: 0, nose: 0.7 },
  bull: { skull: [1.15, 1.12, 1.25], muzzle: [1.32, 1.42, 1.12], taper: 1.55, stop: 0.2, cheek: 1, jaw: 1.25, ear: { kind: "flop", size: 1.1 }, eye: { size: 0.95, ahead: 0.6 }, fangs: 0, tusks: 0, beak: 0, pads: 0, nose: 1.25 },
  boar: { skull: [0.98, 1.12, 1.25], muzzle: [1.05, 1.28, 1.35], taper: 1.45, stop: 0.2, cheek: 1.1, jaw: 1.2, ear: { kind: "point", size: 0.95 }, eye: { size: 0.75, ahead: 0.7 }, fangs: 0.6, tusks: 1, beak: 0, pads: 0, nose: 1.5 },
};

/** A body on four legs: a wolf, a bear, a boar, a big cat, and everything between. */
export function beast(plan: BeastPlan): Body {
  const { mass: m, legs, trunk, face, colors, hair, deep = 1 } = plan, H = 0.47 * legs, wide = 0.62 + 0.38 * m;
  const joints: Joint[] = [], lumps: Lump[] = [], hard: Hard[] = [], eyes: Eye[] = [];
  const ahead = (trunk - 1) * 0.26, behind = -(trunk - 1) * 0.40;
  /** From a place on the wolf to the same place on this one. */
  const at = ([x, y, z]: V3): V3 => [x * wide, y < 0.47 ? y * H / 0.47 : (y - 0.47) * deep + H, z + (z > 0 ? Math.min(1, z / 0.22) * ahead : Math.min(1, -z / 0.36) * behind)];
  const skin = (color: V3, more: Partial<Skin> = {}): Skin => ({ color, hair, rough: plan.rough, relief: plan.relief, grain: plan.grain, glow: 0, mark: 1, ...more });
  const add = (bone: string, a: V3, b: V3, ra: number, rb: number, more: { soft?: number; wide?: number; cut?: boolean; skin?: Skin; way?: V3 } = {}) => {
    lumps.push({ bone, a, b, ra, rb, soft: more.soft ?? 0.05, wide: more.wide ?? 1, cut: more.cut ?? false, skin: more.skin ?? skin(colors.body), way: more.way ?? [b[0] - a[0], b[1] - a[1], b[2] - a[2]] });
  };
  const joint = (name: string, parent: string | null, place: V3) => { joints.push({ name, parent, at: place }); return place; };
  const pair = (name: string, parent: string, place: V3, sided = true) => {
    for (const [side, sign] of [["L", 1], ["R", -1]] as const) joints.push({ name: name + side, parent: sided ? parent + side : parent, at: [place[0] * sign, place[1], place[2]] });
    return place;
  };
  const body = (bone: string, a: V3, b: V3, ra: number, rb: number, more: Parameters<typeof add>[5] = {}) => add(bone, at(a), at(b), ra * m ** 0.6 * deep, rb * m ** 0.6 * deep, { way: [0, -0.35, -1], ...more, wide: (more.wide ?? 1) / deep });

  // The spine.
  joint("hips", null, at([0, 0.72, -0.36]));
  joint("waist", "hips", at([0, 0.74, -0.14]));
  joint("chest", "waist", at([0, 0.74, 0.12]));
  const flank = skin(colors.body), pale = skin(colors.second, { hair: hair * 1.15 });
  body("chest", [0, 0.645, 0.27], [0, 0.675, -0.06], 0.182, 0.158, { wide: 0.70, skin: flank, soft: 0.06 });
  body("waist", [0, 0.692, -0.04], [0, 0.708, -0.30], 0.147, 0.131, { wide: 0.74, skin: flank, soft: 0.07 });
  body("hips", [0, 0.706, -0.32], [0, 0.690, -0.44], 0.128, 0.104, { wide: 0.84, skin: flank, soft: 0.05 });
  body("chest", [0, 0.755, 0.22], [0, 0.745, 0.02], 0.10, 0.085, { wide: 0.62, skin: flank, soft: 0.06 });
  body("chest", [0, 0.62, 0.385], [0, 0.545, 0.33], 0.092, 0.095, { wide: 0.86, skin: pale, soft: 0.06, way: [0, -1, -0.2] });
  body("chest", [0, 0.505, 0.24], [0, 0.55, -0.06], 0.050, 0.055, { wide: 1.3, skin: pale, soft: 0.07 });
  body("waist", [0, 0.585, -0.08], [0, 0.61, -0.32], 0.050, 0.045, { wide: 1.3, skin: pale, soft: 0.07 });

  // The front legs.
  const limb = (bone: string, a: V3, b: V3, ra: number, rb: number, more: Parameters<typeof add>[5] = {}) => add(bone, at(a), at(b), ra * m ** 0.85, rb * m ** 0.85, more);
  const short = skin(mixed(colors.body, colors.second, 0.45), { hair: hair * 0.38 }), foot = skin(mixed(colors.body, colors.second, 0.6), { hair: hair * 0.20 }), sock = { ...foot, hair: hair * 0.26 };
  pair("blade", "chest", at([0.095, 0.76, 0.20]), false);
  pair("arm", "blade", at([0.112, 0.60, 0.315]));
  pair("fore", "arm", at([0.118, 0.465, 0.195]));
  pair("wrist", "fore", at([0.112, 0.235, 0.228]));
  pair("paw", "wrist", at([0.112, 0.062, 0.262]));
  limb("blade", [0.088, 0.735, 0.19], [0.108, 0.60, 0.31], 0.078, 0.074, { wide: 0.60, soft: 0.06, skin: skin(colors.body, { hair: hair * 0.9 }), way: [0, -1, -0.5] });
  limb("arm", [0.110, 0.595, 0.30], [0.120, 0.475, 0.205], 0.076, 0.056, { wide: 0.72, skin: skin(mixed(colors.body, colors.second, 0.2), { hair: hair * 0.7 }), way: [0, -1, -0.3] });
  limb("arm", [0.108, 0.62, 0.20], [0.118, 0.49, 0.175], 0.062, 0.040, { wide: 0.60, soft: 0.05, skin: skin(mixed(colors.body, colors.second, 0.2), { hair: hair * 0.7 }), way: [0, -1, -0.3] });
  limb("fore", [0.118, 0.468, 0.195], [0.1145, 0.345, 0.212], 0.050, 0.036, { skin: short });
  limb("fore", [0.1145, 0.36, 0.210], [0.112, 0.245, 0.226], 0.037, 0.0255, { soft: 0.03, skin: short });
  limb("fore", [0.116, 0.475, 0.160], [0.115, 0.445, 0.170], 0.026, 0.022, { soft: 0.03, skin: short });
  limb("wrist", [0.112, 0.238, 0.230], [0.112, 0.205, 0.234], 0.0295, 0.027, { soft: 0.025, skin: sock });
  limb("wrist", [0.112, 0.205, 0.233], [0.112, 0.085, 0.252], 0.0245, 0.0245, { soft: 0.025, skin: sock });

  // The back legs.
  pair("thigh", "hips", at([0.080, 0.695, -0.385]), false);
  pair("shin", "thigh", at([0.112, 0.50, -0.275]));
  pair("hock", "shin", at([0.101, 0.275, -0.490]));
  pair("toes", "hock", at([0.100, 0.062, -0.440]));
  const ham = skin(mixed(colors.body, colors.second, 0.12), { hair: hair * 0.85 });
  limb("thigh", [0.066, 0.70, -0.385], [0.100, 0.545, -0.325], 0.112, 0.082, { wide: 0.58, soft: 0.06, skin: ham, way: [0, -1, -0.35] });
  limb("thigh", [0.064, 0.675, -0.445], [0.096, 0.515, -0.395], 0.082, 0.052, { wide: 0.66, soft: 0.06, skin: ham, way: [0, -1, -0.35] });
  limb("thigh", [0.100, 0.55, -0.30], [0.110, 0.495, -0.285], 0.066, 0.052, { wide: 0.72, skin: ham, way: [0, -1, -0.35] });
  limb("shin", [0.111, 0.495, -0.295], [0.105, 0.375, -0.395], 0.056, 0.038, { soft: 0.045, skin: skin(mixed(colors.body, colors.second, 0.3), { hair: hair * 0.6 }) });
  limb("shin", [0.106, 0.39, -0.385], [0.1015, 0.285, -0.480], 0.038, 0.0235, { soft: 0.03, skin: short });
  limb("shin", [0.107, 0.43, -0.420], [0.101, 0.290, -0.503], 0.020, 0.0125, { soft: 0.03, skin: short });
  limb("hock", [0.101, 0.285, -0.506], [0.101, 0.255, -0.492], 0.0195, 0.0225, { soft: 0.02, skin: short });
  limb("hock", [0.101, 0.262, -0.488], [0.100, 0.085, -0.448], 0.0245, 0.0220, { soft: 0.025, skin: sock });

  // Paws: four toes side by side, with a claw each.
  const P = plan.paws * m ** 0.4;
  const paw = (bone: string, [x, , z]: V3, large: number) => {
    const s = large * P, [px, , pz] = at([x, 0, z]), low = (dx: number, y: number, dz: number): V3 => [px + dx * s, y * s, pz + dz * s];
    add(bone, low(0, 0.052, 0), low(0.001, 0.034, 0.045), 0.030 * s, 0.027 * s, { wide: 1.15, soft: 0.02, skin: foot });
    add(bone, low(0, 0.022, -0.004), low(0, 0.016, 0.03), 0.018 * s, 0.018 * s, { wide: 1.3, soft: 0.02, skin: foot });
    for (const [dx, dz] of [[-0.0305, 0.040], [-0.0112, 0.056], [0.0112, 0.056], [0.0305, 0.040]]) {
      add(bone, low(dx * 0.9, 0.026, dz - 0.004), low(dx, 0.0175, dz + 0.022), 0.0150 * s, 0.0135 * s, { soft: 0.007, skin: { ...foot, hair: foot.hair * 0.7 } });
      hard.push({ bone, line: [low(dx, 0.022, dz + 0.030), low(dx * 1.03, 0.020, dz + 0.043), low(dx * 1.05, 0.005, dz + 0.055)], ra: 0.0056 * s, rb: 0.0006, color: colors.claw, tip: shaded(colors.claw, 1.6), rough: 0.35, rings: 0, both: true });
    }
  };
  paw("paw", [0.112, 0, 0.262], 1.04);
  if (plan.fores) paw("toes", [0.100, 0, -0.440], 0.96);
  else {
    // The foot of a bird: three long toes ahead and one behind, each with a talon.
    const s = 0.96 * P, [px, , pz] = at([0.100, 0, -0.440]);
    for (const [dx, dz] of [[-0.045, 0.085], [0, 0.105], [0.045, 0.085], [0, -0.075]]) {
      const to = (t: number, y: number): V3 => [px + dx * t * s, y * s, pz + dz * t * s];
      add("toes", to(0, 0.050), to(0.45, 0.034), 0.0190 * s, 0.0150 * s, { soft: 0.02, skin: { ...foot, hair: 0, relief: 1 } });
      add("toes", to(0.45, 0.034), to(1, 0.015), 0.0150 * s, 0.0120 * s, { soft: 0.006, skin: { ...foot, hair: 0, relief: 1 } });
      hard.push({ bone: "toes", line: [to(0.96, 0.020), to(1.30, 0.030), to(1.58, 0.003)], ra: 0.0088 * s, rb: 0.0006, color: shaded(colors.dark, 0.7), tip: shaded(colors.dark, 1.4), rough: 0.25, rings: 0, both: true });
    }
  }

  // The tail.
  const T = plan.tail, links = Math.min(9, Math.max(4, Math.round(3.4 + T.long * 1.9))), long = 0.60 * T.long;
  let parent = "hips", from = at([0, 0.755, -0.50]);
  for (let i = 0; i < links; i++) {
    joint(`tail${i}`, parent, from);
    parent = `tail${i}`;
    const t = (i + 0.5) / links, turn = (-0.62 - 0.55 * t) / Math.max(1, T.long * 0.75) + T.up * 1.5 - (T.long > 1.8 ? 0.35 * Math.sin(Math.PI * t) - 0.55 * ease(0.5, 1, t) : 0), to: V3 = [0, from[1] + Math.sin(turn) * long / links, from[2] - Math.cos(turn) * long / links];
    const thick = (u: number) => (T.long > 1.8 ? 0.060 * (1 - u) ** 0.9 + 0.008 : (0.030 + 0.012 * Math.sin(Math.PI * u)) * (1 - 0.62 * u ** 3)) * T.thick * m ** 0.4;
    add(parent, from, to, thick(i / links), thick((i + 1) / links), { soft: i ? 0.010 : 0.05, skin: T.bare ? skin(mixed(colors.nose, colors.dark, 0.3 * t), { hair: i ? 0 : hair * 0.4 }) : skin(mixed(colors.body, colors.dark, 0.25 + 0.6 * t), { hair: hair * (1.5 + 0.5 * Math.sin(Math.PI * t)) }) });
    // A bird spreads a fan of feathers behind it.
    if (plan.wings.kind === "feathers" && !plan.fores && i === 1) for (let k = 0; k < 6; k++) {
      const out = (k + 0.5) * 0.085, far = 0.44 * plan.wings.size * (1 - 0.02 * k), at_ = (u: number): V3 => [Math.sin(out) * far * u + 0.006, from[1] + 0.012 + k * 0.004 - 0.20 * far * u, from[2] - Math.cos(out) * far * u];
      hard.push({ bone: parent, line: [at_(0), at_(0.35), at_(0.7), at_(1)], ra: 0.050 * plan.wings.size, rb: 0.026 * plan.wings.size, color: shaded(plan.wings.color, 1 + 0.08 * (k % 2)), tip: mixed(plan.wings.color, colors.dark, 0.7), rough: 0.7, rings: 0, both: true, flat: 0.07, lies: true });
    }
    from = to;
  }

  // The neck rises from between the shoulders. A long one is bent like an S.
  const N = 0.30 * plan.neck, bones_ = Math.min(5, Math.max(2, Math.round(plan.neck * 1.6))), root = at([0, 0.755, 0.27]), points: V3[] = [root], arch = Math.max(0, plan.neck - 1) * 0.42;
  for (let i = 0; i < bones_; i++) {
    const t = (i + 0.5) / bones_, lift = 0.72 + plan.rise * 0.62 + arch * Math.cos(Math.PI * t), last = points[i];
    points.push([0, last[1] + Math.sin(lift) * N / bones_, last[2] + Math.cos(lift) * N / bones_]);
  }
  const nape = points[bones_], neck: string[] = [];
  for (let i = 0; i < bones_; i++) { const name = `neck${i}`; joint(name, i ? neck[i - 1] : "chest", points[i]); neck.push(name); }
  const ruff = skin(colors.body, { hair: hair * (1 + plan.mane) }), fall: V3 = [0, -0.8, -0.8], S = plan.head, slim = Math.max(1, plan.neck) ** 0.5, thick_ = (t: number) => ((0.130 - 0.022 * Math.min(1, t * 2)) * (1 - t) + 0.080 * (0.5 * m ** 0.5 + 0.5 * S) / m ** 0.5 * t) * m ** 0.5 * (deep + (1 - deep) * t) / (1 + (slim - 1) * t);
  const under = (at_: V3, by: number): V3 => [at_[0], at_[1] - by, at_[2] + by * 0.4];
  add("chest", at([0, 0.69, 0.28]), under(points[1], 0.045 / slim), 0.145 * m ** 0.5 * deep, 0.122 * m ** 0.5 * deep / slim, { wide: 0.80 / deep, soft: 0.07, skin: ruff, way: fall });
  for (let i = 0; i < bones_; i++) add(neck[i], i ? under(points[i], 0.02 / slim) : [0, root[1] - 0.03, root[2] + 0.03], under(points[i + 1], i === bones_ - 1 ? 0.012 : 0.02 / slim), thick_(i / bones_), thick_((i + 1) / bones_), { wide: 0.83, soft: 0.07 / slim, skin: ruff, way: fall });
  add(neck[bones_ - 1], under(points[bones_ - 1], 0.085 / slim), under(nape, 0.060), 0.062 / slim, 0.050, { wide: 0.95, soft: 0.06 / slim, skin: { ...pale, hair: hair * (1 + plan.mane * 0.8) }, way: [0, -1, -0.5] });

  // A lion's mane: long dark hair all around its head, its neck and its chest.
  if (plan.mane > 2) {
    const long = { hair: Math.min(0.085, hair * plan.mane) }, dusk = skin(mixed(colors.body, colors.dark, 0.72), long), gold = skin(mixed(colors.body, colors.dark, 0.35), long), k = m ** 0.5;
    add("chest", at([0, 0.70, 0.22]), under(points[1], 0.03), 0.178 * k, 0.168 * k, { wide: 0.86, soft: 0.06, skin: dusk, way: [0, -0.9, -0.5] });
    add("chest", at([0, 0.58, 0.30]), under(points[1], 0.11), 0.120 * k, 0.130 * k, { wide: 0.9, soft: 0.06, skin: dusk, way: [0, -1, -0.15] });
    add(neck[bones_ - 1], under(points[bones_ - 1], 0.0), [0, nape[1] - 0.010, nape[2] - 0.035], 0.160 * k, 0.128 * S, { wide: 0.98, soft: 0.05, skin: dusk, way: [0, -0.8, -0.7] });
    add("head", [0, nape[1] + 0.050 * S, nape[2] - 0.030 * S], [0, nape[1] - 0.045 * S, nape[2] - 0.010 * S], 0.094 * S, 0.112 * S, { wide: 1.14, soft: 0.04, skin: gold, way: [0, -0.3, -1] });
  }
  const head = headOn(plan, face, nape, neck[bones_ - 1], { add, joint, skin, hard, eyes, S });
  const sails: Sail[] = [];
  let tips: V3[] | undefined;
  if (plan.wings.kind !== "none") tips = wing(plan, at([0.055, 0.80, 0.13]), at([0.075, 0.72, -0.36]), { add, pair, skin, hard, sails });
  const ridge: Ridge | null = plan.ridge ? { chain: ["head", ...[...neck].reverse(), "chest", "waist", "hips", ...Array.from({ length: links }, (_, i) => `tail${i}`)], size: plan.ridge.size, kind: plan.ridge.kind, color: mixed(colors.dark, colors.claw, 0.5), tip: colors.claw, along: [0.55, 1, 0.25] } : null;
  if (!plan.fores) for (let i = lumps.length - 1; i >= 0; i--) if (FORES.test(lumps[i].bone)) lumps.splice(i, 1);
  const claws = plan.fores ? hard : hard.filter(({ bone }) => !FORES.test(bone));
  const limbs: Limb[] = ([["L", 1], ["R", -1]] as const).flatMap(([side, sign]): Limb[] => [
    { upper: `thigh${side}`, lower: `shin${side}`, end: `hock${side}`, foot: `toes${side}`, side: sign, fore: false, steps: sign > 0 ? [0, 0, 0] : [0.5, 0.5, 0.12] },
    { upper: `arm${side}`, lower: `fore${side}`, end: `wrist${side}`, foot: `paw${side}`, side: sign, fore: true, steps: sign > 0 ? [0.25, 0.5, 0.52] : [0.75, 1, 0.64] },
  ]);
  return { joints, lumps, hard: claws, eyes, head, limbs: limbs.filter(({ fore }) => plan.fores || !fore), neck: [...neck, "head"], sails, ridge, tips, wings: plan.wings.kind !== "none", feathered: plan.wings.kind === "feathers", tail: Array.from({ length: links }, (_, i) => `tail${i}`), tall: Math.max(at([0, 0.86, 0])[1], nape[1] + 0.06 * S), belly: at([0, 0.47, 0])[1], stance: "beast" };
}

/** The joints of its front legs. */
const FORES = /^(blade|arm|fore|wrist|paw)$/;

/** A wing of skin: an arm, and fingers that hold the skin out. It's made spread, and folds in the pose. */
export function wing(plan: Coloured & Pick<BeastPlan, "wings" | "mass">, root: V3, side: V3, { add, pair, skin, hard, sails }: Pick<Hands, "add" | "skin" | "hard"> & { pair: (name: string, parent: string, place: V3, sided?: boolean) => V3; sails: Sail[] }, upright = false): V3[] {
  // On somebody who stands upright they hang down behind the back.
  const { size, color } = plan.wings, { colors } = plan, w = (x: number, y: number, z: number): V3 => (upright ? [root[0] + x * size * 0.9, root[1] + (y * 0.9 + z * 0.92 + 0.12) * size, root[2] + (-0.10 - y * 0.35 + z * 0.10) * size] : [root[0] + x * size, root[1] + y * size, root[2] + z * size]);
  const elbow = w(0.34, 0.20, -0.20), wrist = w(0.74, 0.36, 0.10), arm = skin(colors.body, { mark: 0.3 });
  pair("wing", "chest", root, false); pair("wingArm", "wing", elbow); pair("wingHand", "wingArm", wrist);
  const r = 0.030 * Math.sqrt(size) * plan.mass ** 0.5;
  add("wing", root, elbow, r * 1.9, r * 1.05, { soft: 0.05, skin: arm });
  add("wingArm", elbow, wrist, r * 1.15, r * 0.72, { soft: 0.02, skin: arm });
  if (plan.wings.kind === "skin") hard.push({ bone: "wingHand", line: [wrist, w(0.78, 0.42, 0.20), w(0.76, 0.40, 0.29)], ra: r * 0.55, rb: 0.001, color: colors.claw, tip: shaded(colors.claw, 1.6), rough: 0.35, rings: 0, both: true });
  const ends: V3[] = plan.wings.kind === "feathers" ? [w(1.80, 0.36, -0.10), w(1.66, 0.28, -0.46), w(1.26, 0.20, -0.66), w(0.70, 0.12, -0.66)] : [w(1.72, 0.36, -0.12), w(1.52, 0.22, -0.66), w(1.12, 0.13, -0.96), w(0.66, 0.06, -1.02)], rays = ends.map((end, i) => {
    pair(`finger${i}`, "wingHand", wrist);
    if (plan.wings.kind === "feathers") return [];
    const line = Array.from({ length: 9 }, (_, k): V3 => { const t = k / 8, bowed = Math.sin(Math.PI * t) * 0.075 * size; return [wrist[0] + (end[0] - wrist[0]) * t, wrist[1] + (end[1] - wrist[1]) * t + bowed, wrist[2] + (end[2] - wrist[2]) * t]; });
    hard.push({ bone: `finger${i}`, line: [wrist, line[2], line[4], line[6], end], ra: r * 0.46, rb: r * 0.07, color: mixed(colors.body, color, 0.4), tip: colors.claw, rough: 0.6, rings: 0, both: true });
    return line.map((at) => ({ at, bone: `finger${i}` }));
  });
  const edge = mixed(color, colors.dark, 0.65);
  if (plan.wings.kind === "feathers") {
    // Long ones at the hand, shorter ones along the arm, and small ones over their roots.
    const flank = mixed(ends[3], side, 0.5), fan = [...ends, flank], row = (many: number, long: number, wide: number, lift: number, tone: number) => {
      for (let i = 0; i < many; i++) {
        const u = i / (many - 1) * 4, n = Math.min(3, Math.floor(u)), to = mixed(fan[n], fan[n + 1], u - n), t = Math.min(1, Math.max(0, (u - 2.2) / 1.8)), from = mixed(wrist, mixed(elbow, root, Math.max(0, t * 2 - 1)), Math.min(1, t * 2)), bone = u < 3.2 ? `finger${Math.min(3, Math.round(u))}` : t < 0.5 ? "wingArm" : "wing";
        const end = mixed(from, to, long * (1 - 0.06 * (i % 2))), up: V3 = [0, lift * size + (i % 2) * 0.004, 0], put = (q: number, bow: number): V3 => { const at = mixed(from, end, q); return [at[0] + up[0], at[1] + up[1] + bow * size, at[2] + up[2]]; };
        hard.push({ bone, line: [put(0.02, 0), put(0.35, 0.03), put(0.72, 0.03), put(1, 0)], ra: wide * size, rb: wide * size * 0.30, color: shaded(color, tone), tip: mixed(shaded(color, tone), colors.dark, 0.7), rough: 0.7, rings: 0, both: true, flat: 0.07, lies: true, few: wide < 0.07 });
      }
    };
    row(21, 0.98, 0.080, 0, 1); row(17, 0.58, 0.066, 0.016, 1.15); row(14, 0.32, 0.055, 0.030, 1.3);
    return ends;
  }
  for (let i = 0; i < 3; i++) sails.push({ a: rays[i], b: rays[i + 1], color, edge, hollow: 0.20, sag: 0.05 * size });
  // From the last finger to the body, and in front of the elbow.
  const flank = Array.from({ length: 9 }, (_, k) => { const t = k / 8, along = mixed(elbow, side, Math.min(1, t * 1.25)); return { at: along, bone: t < 0.25 ? "wing" : t < 0.5 ? "chest" : t < 0.75 ? "waist" : "hips" }; });
  sails.push({ a: rays[3].map((ray, k) => (k === 0 ? { at: wrist, bone: "wingHand" } : ray)), b: flank, color, edge, hollow: 0.16, sag: 0.07 * size });
  const front = Array.from({ length: 9 }, (_, k) => ({ at: mixed(root, wrist, k / 8), bone: k < 3 ? "chest" : k < 6 ? "wing" : "wingHand" })), bent = Array.from({ length: 9 }, (_, k) => ({ at: k < 4 ? mixed(root, elbow, k / 4) : mixed(elbow, wrist, (k - 4) / 4), bone: k < 4 ? "wing" : "wingArm" }));
  sails.push({ a: front, b: bent, color, edge: color, hollow: 0, sag: 0 });
  return ends;
}

/** Horns of a kind, from above the brow. */
export function crowned({ horns: { kind, size }, colors }: Pick<Headed, "horns" | "colors">, at: (x: number, y: number, z: number) => V3, [sw, sh]: V3, S: number, hard: Hard[], nose: V3) {
  if (kind === "none") return;
  const k = size, top = 1.000 + (sh - 1) * 0.06, h = (dx: number, dy: number, dz: number): V3 => at(0.034 * sw + dx * k, top + dy * k, 0.645 + dz * k);
  const grown = (line: V3[], ra: number, rings = 0, both = true) => hard.push({ bone: "head", line, ra: ra * S * Math.sqrt(k), rb: 0.0016 * S, color: mixed(colors.claw, colors.dark, 0.35), tip: shaded(colors.claw, 1.7), rough: 0.5, rings, both });
  if (kind === "short") grown([h(0, -0.014, 0), h(0.010, 0.030, 0.004), h(0.014, 0.062, 0.022)], 0.0125, 3);
  else if (kind === "curved") grown([h(0, -0.016, -0.004), h(0.060, 0.010, 0.006), h(0.105, 0.058, 0.030), h(0.098, 0.130, 0.062)], 0.0175, 5);
  else if (kind === "long") grown([h(0, -0.018, -0.012), h(0.014, 0.040, -0.060), h(0.034, 0.072, -0.145), h(0.052, 0.124, -0.240)], 0.0175, 9);
  else if (kind === "ram") grown(Array.from({ length: 13 }, (_, i): V3 => { const t = i / 12, turn = 1.9 - t * 7.2, r = 0.072 * (1 - 0.52 * t); return h(0.010 + 0.088 * Math.sqrt(t) + 0.01 * Math.sin(turn), -0.030 + Math.sin(turn) * r, -0.030 + Math.cos(turn) * -r); }), 0.0215, 15);
  else if (kind === "antlers") {
    const beam = [h(0, -0.014, -0.004), h(0.050, 0.070, -0.046), h(0.112, 0.155, -0.040), h(0.128, 0.260, 0.018), h(0.100, 0.335, 0.062)];
    grown(beam, 0.0115);
    for (const [from, dx, dy, dz] of [[0, 0.012, 0.052, 0.082], [1, 0.030, 0.062, 0.064], [2, 0.055, 0.070, 0.040], [3, 0.048, 0.062, -0.020]] as const) { const [x, y, z] = beam[from]; grown([[x, y, z], [x + dx * 0.5 * k * S, y + dy * 0.35 * k * S, z + dz * 0.6 * k * S], [x + dx * k * S, y + dy * k * S, z + dz * k * S]], 0.0078); }
  } else if (kind === "nose") grown([[nose[0], nose[1] + 0.004 * S, nose[2] - 0.030 * S], [nose[0], nose[1] + 0.060 * k * S, nose[2] - 0.014 * S], [nose[0], nose[1] + 0.130 * k * S, nose[2] - 0.050 * k * S]], 0.0200, 4, false);
  else for (const [i, [dx, dy, dz]] of ([[0, 0.10, -0.030], [0.016, 0.075, -0.055], [0.036, 0.040, -0.062], [0.044, -0.004, -0.060]] as V3[]).entries()) grown([h(dx * 0.35 - 0.012, -0.014 - i * 0.012, -0.014), h(dx * 0.7, dy * 0.45 - i * 0.008, dz * 0.55), h(dx, dy * 0.9, dz * 1.7)], 0.0110, 2);
}

/** What a head needs to know about the body that it's on. */
export type Headed = Coloured & Pick<BeastPlan, "mane" | "horns">;

export interface Hands {
  add: (bone: string, a: V3, b: V3, ra: number, rb: number, more?: { soft?: number; wide?: number; cut?: boolean; skin?: Skin; way?: V3 }) => void;
  joint: (name: string, parent: string | null, place: V3) => V3;
  skin: (color: V3, more?: Partial<Skin>) => Skin;
  hard: Hard[];
  eyes: Eye[];
  S: number;
}

/** The head, with its mouth open: the pose shuts it. Gives the box that it's in. */
export function headOn(plan: Headed, face: HeadShape, nape: V3, holds: string, { add, joint, skin, hard, eyes, S }: Hands): [V3, V3] {
  const { colors, hair } = plan, [sw, sh, sl] = face.skull, [mw, md, ml] = face.muzzle;
  // Measured from where the neck ends; the wolf's nape is at 0.945, 0.60.
  const at = (x: number, y: number, z: number): V3 => [x * S, nape[1] + (y - 0.945) * S, nape[2] + (z - 0.595) * S], r = (value: number) => value * S;
  const muzzle = (z: number) => 0.715 * (1 + 0) + (z - 0.715) * ml + (sl - 1) * 0.05, soft = (value: number) => value * S;
  joint("head", holds, at(0, 0.945, 0.610));
  joint("jaw", "head", at(0, 0.902, 0.648));
  const top = skin(mixed(colors.body, colors.dark, 0.25), { hair: hair * 0.36 }), cheek = skin(mixed(colors.body, colors.second, 0.5), { hair: hair * 0.75 }), snout = skin(mixed(colors.body, colors.second, 0.35), { hair: hair * 0.13, mark: 0.25 }), lip = skin(colors.second, { hair: hair * 0.12, mark: 0 });
  const back: V3 = [0, 0.25, -1], wet = skin(colors.mouth, { hair: 0, rough: 0.28, relief: 0.15, mark: 0 });
  // Skull, brow and cheekbones.
  add("head", at(0, 0.952 + (sh - 1) * 0.02, 0.612), at(0, 0.950 + (sh - 1) * 0.02, 0.672 + (sl - 1) * 0.05), r(0.070 * sh), r(0.060 * sh), { wide: 1.05 * sw / sh, soft: soft(0.04), skin: top, way: back });
  add("head", at(0.040 * sw, 0.922, 0.655), at(0.031 * sw, 0.914, 0.715), r(0.037 * face.cheek), r(0.024 * face.cheek), { soft: soft(0.03), skin: cheek, way: [0.35, -0.1, -1] });
  add("head", at(0.030 * sw, 0.974, 0.690), at(0.017 * sw, 0.958, 0.738), r(0.0175), r(0.0135), { soft: soft(0.02), skin: top, way: back });
  // The ruff on its cheeks.
  add("head", at(0.050 * sw, 0.915, 0.625), at(0.052 * sw, 0.885, 0.600), r(0.036 * face.cheek), r(0.030 * face.cheek), { soft: soft(0.04), skin: { ...cheek, hair: hair * (0.9 + 0.5 * plan.mane) }, way: [0.5, -0.5, -1] });
  // Muzzle: a bridge, the lips hanging at its sides, the roof of the mouth.
  const drop = 0.016 * face.stop, tip = (value: number) => value * face.taper;
  add("head", at(0, 0.928 - drop * 0.2, 0.715), at(0, 0.907 - drop * 0.3, muzzle(0.848)), r(0.036 * md), r(tip(0.0225 * md)), { wide: 0.98 * mw / md, soft: soft(0.022), skin: snout, way: back });
  add("head", at(0, 0.945 - drop * 0.4, 0.722), at(0, 0.922 - drop * 0.3, muzzle(0.852)), r(0.0175 * mw), r(tip(0.0145 * mw)), { soft: soft(0.02), skin: { ...snout, color: mixed(snout.color, colors.dark, 0.35) }, way: back });
  add("head", at(0.0195 * mw, 0.904, 0.722), at(tip(0.0125 * mw), 0.894, muzzle(0.843)), r(0.0190 * md), r(tip(0.0140 * md)), { soft: soft(0.014), skin: lip, way: back });
  add("head", at(0, 0.898, 0.700), at(0, 0.8895, muzzle(0.835)), r(0.0165), r(tip(0.0105)), { wide: 1.25 * mw, soft: soft(0.008), skin: wet });
  const nose = skin(colors.nose, { hair: 0, rough: 0.34, relief: 0.5, grain: 0.004, mark: 0 }), end_ = tip(0.0225 * md), nz = muzzle(0.848) + end_ * 0.72, ny = 0.9095 - drop * 0.3 + end_ * (0.34 + 0.35 * Math.max(0, 1 - face.nose)), nr = Math.max(0.0135, end_ * 0.62) * face.nose;
  add("head", at(0, ny, nz - nr * 0.25), at(0, ny - nr * 0.28, nz), r(nr), r(nr * 0.88), { wide: 1.14, soft: soft(0.006), skin: nose });
  add("head", at(nr * 0.50, ny - nr * 0.10, nz + nr * 0.86), at(nr * 0.80, ny - nr * 0.30, nz + nr * 0.50), r(nr * 0.29), r(nr * 0.20), { cut: true, soft: soft(0.003) });
  if (face.pads) {
    add("head", at(0.0165 * mw * face.pads, 0.9020, nz - end_ * 0.55), at(0.0205 * mw * face.pads, 0.9010, nz - end_ * 1.25), r(0.0185 * face.pads), r(0.0170 * face.pads), { soft: soft(0.007), skin: { ...lip, hair: hair * 0.3 }, way: [0.6, -0.1, -1] });
    for (let i = 0; i < 7; i++) {
      const a = i % 4, b = i >> 2, root: V3 = at((0.026 + 0.004 * a) * mw, 0.905 - 0.007 * b + 0.002 * a, nz - end_ * (0.35 + 0.33 * a)), out: V3 = [root[0] + S * (0.075 + 0.012 * a), root[1] + S * (0.006 - 0.022 * b - 0.004 * a), root[2] - S * (0.005 + 0.016 * a)];
      hard.push({ bone: "head", line: [root, [root[0] + (out[0] - root[0]) * 0.5, root[1] + (out[1] - root[1]) * 0.5 + S * 0.008, root[2] + (out[2] - root[2]) * 0.4], out], ra: S * 0.0007, rb: S * 0.0002, color: [0.8, 0.78, 0.74], tip: [0.9, 0.88, 0.85], rough: 0.5, rings: 0, both: true });
    }
  }
  // The lower jaw hangs open by a third of a radian.
  const J = face.jaw, open = (y: number, z: number): [number, number] => { const py = y - 0.902, pz = muzzle(z) - 0.648, c = Math.cos(OPEN), s = Math.sin(OPEN); return [0.902 + py * c - pz * s, 0.648 + pz * c + py * s]; };
  const low = (x: number, y: number, z: number) => at(x, ...open(y, z));
  add("jaw", low(0.033 * sw, 0.893, 0.662), low(0.0095 * mw, 0.8745, 0.826), r(0.0205 * J), r(0.0115 * J), { soft: soft(0.012), skin: lip, way: back });
  add("jaw", low(0, 0.872, 0.70), low(0, 0.872, 0.826), r(0.0165 * J), r(0.0120 * J), { wide: 1.1 * mw, soft: soft(0.015), skin: { ...lip, hair: hair * 0.25 }, way: back });
  add("jaw", low(0, 0.8825, 0.690), low(0, 0.8815, 0.815), r(0.0115), r(0.0080), { wide: 1.45 * mw, soft: soft(0.005), skin: { ...wet, color: mixed(colors.mouth, [0.75, 0.33, 0.30], 0.6) } });
  // Teeth.
  const ivory: V3 = [0.74, 0.68, 0.53], white: V3 = [0.86, 0.83, 0.74];
  const tooth = (bone: string, root: V3, end: V3, thick: number) => hard.push({ bone, line: [root, mixed(root, end, 0.55), end], ra: thick, rb: 0.0004 * S, color: ivory, tip: white, rough: 0.22, rings: 0, both: true });
  const F = face.fangs;
  if (F > 0) {
    tooth("head", at(tip(0.0140 * mw), 0.8930, muzzle(0.838)), at(tip(0.0150 * mw), 0.8930 - 0.0225 * F, muzzle(0.833)), r(0.0045 * Math.sqrt(F)));
    tooth("jaw", low(tip(0.0105 * mw), 0.880, 0.834), low(tip(0.0125 * mw), 0.880 + 0.0190 * F, 0.836), r(0.0040 * Math.sqrt(F)));
    for (let i = 0; i < 6; i++) {
      const t = i / 5, large = 0.55 + 0.6 * Math.sin(Math.PI * Math.min(1, t * 1.2)) , x = (0.0150 + 0.0085 * t) * mw, z = 0.820 - 0.095 * t;
      tooth("head", at(tip(x), 0.890 + 0.002 * t, muzzle(z)), at(tip(x * 1.03), 0.890 - 0.0095 * large * Math.sqrt(F), muzzle(z)), r(0.0040 * large));
      tooth("jaw", low(tip(x * 0.86), 0.883, z - 0.006), low(tip(x * 0.90), 0.883 + 0.0085 * large * Math.sqrt(F), z - 0.006), r(0.0036 * large));
    }
    for (const x of [0.0022, 0.0068]) {
      tooth("head", at(x * mw, 0.8895, muzzle(0.853)), at(x * mw, 0.8800, muzzle(0.853)), r(0.0023));
      tooth("jaw", low(x * mw * 0.9, 0.880, 0.842), low(x * mw * 0.9, 0.8885, 0.843), r(0.0020));
    }
  }
  // Ears: a leaf that is hollow in front.
  const E = face.ear.size, ear = skin(mixed(colors.body, colors.dark, 0.35), { hair: hair * 0.16 }), within = skin(mixed(colors.second, [0.55, 0.36, 0.32], 0.35), { hair: hair * 0.12 });
  if (face.ear.kind === "point" || face.ear.kind === "round") {
    const round = face.ear.kind === "round", up = round ? 0.040 : 0.100;
    add("head", at(0.046 * sw, 0.992, 0.615), at(0.046 * sw + 0.014 * E, 0.992 + up * E, 0.608), r(0.031 * E), r((round ? 0.024 : 0.0095) * E), { soft: soft(0.014), skin: ear, way: [0, 1, 0] });
    add("head", at(0.050 * sw, 1.004, 0.642), at(0.049 * sw + 0.014 * E, 0.998 + up * 0.94 * E, 0.626), r(0.0235 * E), r((round ? 0.018 : 0.0040) * E), { cut: true, soft: soft(0.006) });
    add("head", at(0.047 * sw, 0.996, 0.617), at(0.046 * sw + 0.0135 * E, 0.992 + up * 0.75 * E, 0.610), r(0.0100 * E), r(0.0050 * E), { soft: soft(0.004), skin: within, way: [0, 1, 0] });
  }
  if (face.ear.kind === "flop") add("head", at(0.058 * sw, 0.985, 0.628), at(0.058 * sw + 0.075 * E, 0.962, 0.606), r(0.0200 * E), r(0.0085 * E), { soft: soft(0.014), skin: ear, way: [1, -0.2, 0] });
  if (face.beak) {
    const q = face.beak, horn = mixed(colors.claw, colors.second, 0.35), z = muzzle(0.80);
    hard.push({ bone: "head", line: [at(0, 0.922, z - 0.030), at(0, 0.927, z + 0.030 * q), at(0, 0.910, z + 0.088 * q), at(0, 0.868, z + 0.108 * q)], ra: r(0.0265), rb: r(0.0022), color: horn, tip: shaded(horn, 0.35), rough: 0.3, rings: 0, both: false, flat: 0.72 });
    hard.push({ bone: "jaw", line: [low(0, 0.886, 0.770), low(0, 0.886, 0.840), low(0, 0.890, 0.770 + (0.145 * q) / ml)], ra: r(0.0190), rb: r(0.0022), color: shaded(horn, 0.8), tip: shaded(horn, 0.35), rough: 0.3, rings: 0, both: false, flat: 0.8 });
  }
  crowned(plan, at, face.skull, S, hard, at(0, ny, nz));
  if (face.tusks) hard.push({ bone: "jaw", line: [low(0.018 * mw, 0.880, 0.815), low(0.030 * mw, 0.896, 0.832), low(0.031 * mw, 0.930 + 0.02 * face.tusks, 0.834)], ra: r(0.0066 * face.tusks), rb: r(0.0008), color: ivory, tip: white, rough: 0.3, rings: 0, both: true });
  // Eyes in their sockets, with lids over them.
  const Ey = face.eye.size, eye = at(0.0335 * sw, 0.9510, 0.7115), size = r(0.0128 * Ey), look: V3 = [0.62 - 0.35 * (face.eye.ahead - 1), 0.05, 0.85];
  add("head", [eye[0] + look[0] * size * 0.75, eye[1], eye[2] + look[2] * size * 0.75], [eye[0] + look[0] * size * 1.6, eye[1], eye[2] + look[2] * size * 1.6], size * 1.04, size * 1.15, { cut: true, soft: soft(0.006) });
  const rim = skin(mixed(colors.dark, colors.nose, 0.6), { hair: hair * 0.06, rough: 0.5, mark: 0 }), lid = (up: number, r_: number, out: number, paint: Skin) => {
    const inner: V3 = [eye[0] - size * 0.62, eye[1] + size * (up * 0.55 - 0.18), eye[2] + size * (0.92 + out)], outer: V3 = [eye[0] + size * 1.02, eye[1] + size * (up * 0.55 + 0.22), eye[2] + size * (0.30 + out)], middle: V3 = [eye[0] + size * 0.34, eye[1] + size * up, eye[2] + size * (0.80 + out)];
    add("head", inner, middle, size * r_, size * r_ * 1.15, { soft: size * 0.3, skin: paint, way: back });
    add("head", middle, outer, size * r_ * 1.15, size * r_ * 0.9, { soft: size * 0.3, skin: paint, way: back });
  };
  lid(0.92, 0.30, 0.02, rim); lid(-0.78, 0.24, 0, rim);
  eyes.push({ bone: "head", at: eye, r: size, look, both: true });
  const end = at(0, 0.945, nz + nr * 1.6), ears = 0.992 + 0.11 * E;
  return [[-r(0.11 * sw) - 0.02, at(0, 0.945 - 0.155 * Math.max(1, ml), 0)[1], at(0, 0, 0.625)[2]], [r(0.11 * sw) + 0.02, at(0, ears, 0)[1], end[2]]];
}

/** How far the mouth stands open in the clay, in radians. */
export const OPEN = 0.36;
