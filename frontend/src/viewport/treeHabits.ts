/** Trees that somebody can ask for by name. Every other broad-leaved one is a plain "broadleaf". */
export type NamedTree = "oak" | "birch" | "willow" | "poplar" | "apple";
export const NAMED_TREES: readonly NamedTree[] = ["oak", "birch", "willow", "poplar", "apple"];
export type Age = "young" | "grown" | "old";
export const AGES: readonly Age[] = ["young", "grown", "old"];
/** Different trees of one kind and age. */
export const EACH = 3;

type Range = [from: number, more: number];

/** How a kind of tree grows at an age, in metres where nothing else is said. */
export interface Habit {
  height: number; width: number;
  /** How thick the trunk is at its foot and where its limbs leave it, and how high that is, as a share of its height. */
  trunk: [foot: number, neck: number]; fork: Range;
  /** How far the trunk bends on its way up, and how many roots show. */
  bend: number; roots: number;
  /** The trunk goes on to the top with limbs along it, or parts into some main limbs. */
  through: number | null; limbs: number;
  /** The middle of the crown and half its height, as shares of the tree's height. */
  crown: [at: number, tall: number];
  /** Its leafy masses: how many, how low and how high, how far out, how large, and how much slimmer the crown gets at its top. */
  masses: { count: number; level: [number, number]; out: Range; size: Range; slim: number };
  /** How many twigs it grows, how long each step is, and how thick its limbs begin and end. */
  grow: { buds: number; step: number; stem: [number, number]; wander: number };
  /** How large a sprig is, how far it opens from its twig, and how much it hangs (below 0, it stands up). */
  sprig: { size: Range; open: number; hang: number; most: number };
  /** Shoots that hang from the ends of its branches: how many, how long in metres, and how near the ground they come, as a share of its height. */
  strands?: { count: number; long: Range; low: Range };
  /** Dead limbs that stick out of the crown of an old one, and one side that is missing. */
  bare?: number; gap?: number;
  fruit?: number;
}

const habit = (grown: Habit, young: Partial<Habit>, old: Partial<Habit>): Record<Age, Habit> => ({ young: { ...grown, ...young }, grown, old: { ...grown, ...old } });

export const HABITS: Record<NamedTree, Record<Age, Habit>> = {
  // As wide as it is tall, on a short thick trunk, with limbs that go out level and crooked.
  oak: habit({
    height: 12, width: 13, trunk: [0.52, 0.40], fork: [0.20, 0.05], bend: 0.35, roots: 8, through: null, limbs: 5, crown: [0.60, 0.37],
    masses: { count: 14, level: [-0.62, 0.62], out: [0.60, 0.18], size: [0.29, 0.11], slim: 0 },
    grow: { buds: 640, step: 0.37, stem: [0.27, 0.009], wander: 1.5 }, sprig: { size: [0.56, 0.26], open: 0.75, hang: 0.06, most: 6 },
  }, {
    height: 4.6, width: 3.4, trunk: [0.085, 0.055], fork: [0.24, 0.06], bend: 0.16, roots: 4, through: 0.86, limbs: 0, crown: [0.62, 0.36],
    masses: { count: 8, level: [-0.7, 0.7], out: [0.34, 0.24], size: [0.36, 0.12], slim: 0.3 },
    grow: { buds: 190, step: 0.21, stem: [0.050, 0.007], wander: 0.5 }, sprig: { size: [0.38, 0.16], open: 0.7, hang: 0.02, most: 5 },
  }, {
    height: 13, width: 17, trunk: [0.92, 0.66], fork: [0.15, 0.04], bend: 0.55, roots: 10, limbs: 5, crown: [0.56, 0.39],
    masses: { count: 20, level: [-0.66, 0.66], out: [0.62, 0.20], size: [0.25, 0.10], slim: 0 },
    grow: { buds: 900, step: 0.40, stem: [0.36, 0.009], wander: 2.1 }, bare: 3, gap: 0.34,
  }),
  // A slender white stem to the very top, fine branches that go up, and twigs that hang from their ends.
  birch: habit({
    height: 14, width: 6.2, trunk: [0.175, 0.125], fork: [0.24, 0.05], bend: 0.35, roots: 5, through: 0.95, limbs: 0, crown: [0.62, 0.37],
    masses: { count: 20, level: [-0.88, 0.94], out: [0.46, 0.20], size: [0.33, 0.13], slim: 0.55 },
    grow: { buds: 680, step: 0.28, stem: [0.120, 0.005], wander: 0.55 }, sprig: { size: [0.46, 0.22], open: 0.5, hang: 0.62, most: 5 },
    strands: { count: 90, long: [0.6, 1.1], low: [0.20, 0.10] },
  }, {
    height: 5.2, width: 2.3, trunk: [0.050, 0.034], fork: [0.20, 0.05], bend: 0.18, roots: 3, crown: [0.60, 0.38],
    masses: { count: 9, level: [-0.8, 0.9], out: [0.40, 0.20], size: [0.34, 0.12], slim: 0.5 },
    grow: { buds: 200, step: 0.19, stem: [0.032, 0.004], wander: 0.4 }, sprig: { size: [0.34, 0.14], open: 0.5, hang: 0.25, most: 5 }, strands: undefined,
  }, {
    height: 17, width: 8.4, trunk: [0.31, 0.20], fork: [0.26, 0.05], bend: 0.75, roots: 7, through: null, limbs: 3, crown: [0.60, 0.39],
    masses: { count: 20, level: [-0.82, 0.90], out: [0.50, 0.22], size: [0.29, 0.13], slim: 0.4 },
    grow: { buds: 720, step: 0.33, stem: [0.185, 0.005], wander: 0.9 }, strands: { count: 170, long: [1.0, 1.9], low: [0.14, 0.12] }, bare: 1,
  }),
  // A round crown that pours down to the ground like water.
  willow: habit({
    height: 10.5, width: 12, trunk: [0.44, 0.33], fork: [0.22, 0.05], bend: 0.9, roots: 8, through: null, limbs: 4, crown: [0.64, 0.31],
    masses: { count: 16, level: [-0.16, 0.86], out: [0.46, 0.24], size: [0.28, 0.11], slim: 0 },
    grow: { buds: 460, step: 0.36, stem: [0.17, 0.007], wander: 1.1 }, sprig: { size: [0.86, 0.34], open: 0.62, hang: 0.62, most: 9 },
    strands: { count: 320, long: [2.2, 5.0], low: [0.04, 0.24] },
  }, {
    height: 4.4, width: 3.6, trunk: [0.075, 0.050], fork: [0.30, 0.06], bend: 0.35, roots: 4, limbs: 3, crown: [0.68, 0.26],
    masses: { count: 9, level: [-0.2, 0.8], out: [0.38, 0.22], size: [0.31, 0.10], slim: 0 },
    grow: { buds: 130, step: 0.22, stem: [0.040, 0.005], wander: 0.7 }, sprig: { size: [0.52, 0.20], open: 0.6, hang: 0.5, most: 5 }, strands: { count: 80, long: [0.7, 1.5], low: [0.12, 0.3] },
  }, {
    height: 12, width: 15, trunk: [0.86, 0.60], fork: [0.17, 0.05], bend: 1.7, roots: 10, limbs: 4,
    masses: { count: 17, level: [-0.20, 0.84], out: [0.50, 0.26], size: [0.24, 0.10], slim: 0 },
    grow: { buds: 520, step: 0.42, stem: [0.26, 0.008], wander: 1.8 }, strands: { count: 360, long: [2.4, 5.6], low: [0.03, 0.24] }, bare: 2, gap: 0.4,
  }),
  // A column: every branch goes straight up beside the trunk.
  poplar: habit({
    height: 18, width: 4, trunk: [0.29, 0.22], fork: [0.10, 0.04], bend: 0.18, roots: 7, through: 0.95, limbs: 0, crown: [0.54, 0.45],
    masses: { count: 30, level: [-0.94, 0.97], out: [0.34, 0.20], size: [0.48, 0.14], slim: 0.55 },
    grow: { buds: 1000, step: 0.27, stem: [0.20, 0.006], wander: 0.3 }, sprig: { size: [0.48, 0.22], open: 0.36, hang: -0.85, most: 6 },
  }, {
    height: 6, width: 1.5, trunk: [0.050, 0.036], fork: [0.10, 0.04], bend: 0.10, roots: 3,
    masses: { count: 18, level: [-0.92, 0.95], out: [0.28, 0.20], size: [0.54, 0.16], slim: 0.5 },
    grow: { buds: 300, step: 0.17, stem: [0.034, 0.004], wander: 0.2 }, sprig: { size: [0.32, 0.14], open: 0.34, hang: -0.8, most: 5 },
  }, {
    height: 22, width: 5.6, trunk: [0.50, 0.36], fork: [0.12, 0.04], bend: 0.4, roots: 9, through: 0.90, crown: [0.52, 0.43],
    masses: { count: 30, level: [-0.92, 0.90], out: [0.36, 0.24], size: [0.42, 0.15], slim: 0.45 },
    grow: { buds: 1150, step: 0.33, stem: [0.20, 0.006], wander: 0.5 }, bare: 3, gap: 0.3,
  }),
  // A low round head on a short crooked trunk, and apples in it.
  apple: habit({
    height: 5, width: 5.8, trunk: [0.17, 0.135], fork: [0.24, 0.05], bend: 0.35, roots: 6, through: null, limbs: 4, crown: [0.62, 0.34],
    masses: { count: 15, level: [-0.60, 0.76], out: [0.50, 0.18], size: [0.33, 0.11], slim: 0 },
    grow: { buds: 480, step: 0.19, stem: [0.095, 0.006], wander: 1.0 }, sprig: { size: [0.33, 0.16], open: 0.75, hang: 0.10, most: 5 }, fruit: 62,
  }, {
    height: 2.5, width: 1.7, trunk: [0.032, 0.024], fork: [0.34, 0.06], bend: 0.10, roots: 2, limbs: 3, crown: [0.68, 0.28],
    masses: { count: 8, level: [-0.5, 0.7], out: [0.36, 0.20], size: [0.38, 0.12], slim: 0 },
    grow: { buds: 110, step: 0.13, stem: [0.020, 0.004], wander: 0.6 }, sprig: { size: [0.26, 0.10], open: 0.65, hang: 0, most: 4 }, fruit: 7,
  }, {
    height: 5.6, width: 7.8, trunk: [0.33, 0.25], fork: [0.19, 0.05], bend: 1.1, roots: 8, limbs: 4, crown: [0.60, 0.36],
    masses: { count: 17, level: [-0.46, 0.80], out: [0.54, 0.22], size: [0.27, 0.11], slim: 0 },
    grow: { buds: 540, step: 0.22, stem: [0.17, 0.007], wander: 2.0 }, bare: 2, gap: 0.3, fruit: 54,
  }),
};

export const isNamed = (kind: string): kind is NamedTree => kind in HABITS;
/** How old a tree of this size is. An old one is hardly taller than a grown one, but it is a good deal wider. */
export const ageOf = (kind: NamedTree, height: number, width: number): Age => {
  const { grown } = HABITS[kind], share = Math.sqrt(height * width / (grown.height * grown.width));
  return share < 0.58 ? "young" : share > 1.1 ? "old" : "grown";
};
/** A kind's shapes are its young ones first, then the grown and the old ones. */
export const habitOf = (kind: NamedTree, variant: number): Habit => HABITS[kind][AGES[Math.floor(variant / EACH) % AGES.length]];
