/** The leaves of trees that have broad ones. An elm's stand for every tree whose kind nobody named. */
export type BroadLeaf = "broadleaf" | "oak" | "birch" | "willow" | "poplar" | "apple";

/** How one kind's leaf is cut, and how its leaves sit on a sprig that is one tall. */
export interface LeafPlan {
  /** A leaf is `sin(pi * t ^ swell) ^ round` wide at `t` along it: below 0.69 its widest part is nearer its stalk. */
  swell: number; round: number;
  /** How many lobes each side has, and how deep the bays between them are. */
  lobes: number; bays: number;
  /** How deep the teeth at its edge are and how many there are. */
  teeth: [deep: number, many: number];
  /** Its width next to its length, from and how much more at most. */
  wide: [number, number];
  /** Corners along it, for one that is photographed. */
  along: number;
  /** Side shoots, how long they are next to an elm's, and how far they open. */
  shoots: number; reach: number; open: number;
  /** How much shorter than the longest a side shoot can be. Without it a sprig looks like one large leaf from far away. */
  ragged?: number;
  /** Leaves on a shoot and on the stem, where they begin on each, and how long they are. */
  leaves: [count: number, from: number, long: number]; stem: [count: number, from: number, long: number];
  /** How far a leaf opens from its twig, how long its stalk is, and how much it hangs. */
  turn: number; stalk: number; hang: number;
}

const ELM: LeafPlan = {
  swell: 0.78, round: 0.85, lobes: 0, bays: 0, teeth: [0.10, 17], wide: [0.52, 0.14], along: 9, shoots: 9, reach: 1, open: 1.12,
  leaves: [7, 0.18, 0.130], stem: [8, 0.40, 0.135], turn: 0.75, stalk: 0.16, hang: 0.10,
};

export const LEAVES: Record<BroadLeaf, LeafPlan> = {
  broadleaf: ELM,
  // Round lobes, widest beyond the middle, in bunches at the end of each shoot.
  oak: { ...ELM, swell: 1.18, round: 0.70, lobes: 4.2, bays: 0.46, teeth: [0, 1], wide: [0.54, 0.12], along: 20, shoots: 9, ragged: 0.55, leaves: [7, 0.26, 0.150], stem: [9, 0.36, 0.150], turn: 0.62, stalk: 0.06, hang: 0.04 },
  // Small and pointed, with a broad foot and sharp teeth, on twigs as thin as hair.
  birch: { ...ELM, swell: 0.54, round: 1.02, teeth: [0.16, 13], wide: [0.66, 0.12], along: 10, shoots: 11, reach: 0.86, open: 0.80, ragged: 0.5, leaves: [7, 0.16, 0.090], stem: [12, 0.20, 0.090], turn: 0.72, stalk: 0.34, hang: 0.28 },
  // Long and narrow on a whip of a shoot.
  willow: { ...ELM, swell: 0.80, round: 0.92, teeth: [0.05, 31], wide: [0.13, 0.05], along: 8, shoots: 5, reach: 0.34, open: 0.42, ragged: 0.4, leaves: [6, 0.10, 0.128], stem: [25, 0.04, 0.132], turn: 0.42, stalk: 0.05, hang: 0.02 },
  // A broad triangle on a long stalk, which is why poplars rustle first.
  poplar: { ...ELM, swell: 0.47, round: 0.82, teeth: [0.06, 23], wide: [0.84, 0.14], along: 10, shoots: 10, reach: 0.72, open: 0.56, ragged: 0.5, leaves: [6, 0.20, 0.104], stem: [12, 0.18, 0.108], turn: 0.66, stalk: 0.44, hang: 0.02 },
  apple: { ...ELM, swell: 0.86, round: 0.74, teeth: [0.06, 26], wide: [0.56, 0.12], along: 9, shoots: 9, reach: 0.86, open: 0.92, ragged: 0.5, leaves: [6, 0.26, 0.128], stem: [10, 0.28, 0.13], turn: 0.70, stalk: 0.20, hang: 0.12 },
};

/** How wide a leaf is at `t` along it, next to its widest place. */
export function outline({ swell, round, lobes, bays }: LeafPlan, t: number): number {
  const wide = Math.sin(Math.PI * Math.min(1, t * 0.985 + 0.015) ** swell) ** round;
  return lobes ? wide * (1 - bays * (1 - Math.abs(Math.sin(Math.PI * t * lobes))) ** 2.2) : wide;
}

/** The same for a program on the graphics card: `leafWide(t)`. */
export const outlineGlsl = ({ swell, round, lobes, bays }: LeafPlan) => /* glsl */ `
  float leafWide(float t) {
    float wide = pow(max(0.0, sin(3.14159 * pow(min(1.0, t * 0.985 + 0.015), ${swell.toFixed(3)}))), ${round.toFixed(3)});
    ${lobes ? `wide *= 1.0 - ${bays.toFixed(3)} * pow(1.0 - abs(sin(3.14159 * t * ${lobes.toFixed(3)})), 2.2);` : ""}
    return wide;
  }
`;
