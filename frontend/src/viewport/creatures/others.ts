import type { V3 } from "./clay";
import { headOn, HEADS, mixed, shaded, type BeastPlan, type Body, type Coloured, type HeadShape } from "./beast";
import { Maker } from "./maker";

/** A long body without legs: a snake, a sea serpent, a worm. */
export interface SnakePlan extends Coloured {
  /** How thick and how long it is. 1 is a python. */
  mass: number;
  long: number;
  /** How high it raises its head. */
  raised: number;
  head: number;
  /** An animal's head, or a worm's round mouth full of teeth. */
  face: "maw" | keyof typeof HEADS;
  hood: number;
  rattle: boolean;
  mane: number;
  horns: BeastPlan["horns"];
  ridge: BeastPlan["ridge"];
}

/** How many links of it lie on the ground. */
export const LINKS = 11;

export function snake(plan: SnakePlan): Body {
  const make = new Maker(plan), { colors } = plan, R = 0.085 * plan.mass, link = 0.19 * plan.long, back = make.skin(), pale = make.skin(colors.second);
  make.joint("hips", null, [0, R, 0]);
  const tail: string[] = [], neck: string[] = [], r = (u: number) => R * (u < 0.3 ? 0.86 + 0.14 * u / 0.3 : Math.max(0.10, (1 - (u - 0.3) / 0.7) ** 0.72));
  let parent = "hips";
  for (let i = 0; i < LINKS; i++) {
    const name = `tail${i}`, a = i / LINKS, b = (i + 1) / LINKS, from: V3 = [0, r(a) * 0.92, -i * link], to: V3 = [0, r(b) * 0.92, -(i + 1) * link];
    make.joint(name, parent, from);
    make.add(name, from, to, r(a), r(b), { wide: 1.10, soft: 0.006, skin: back, way: [0, 0, -1] });
    make.add(name, [0, from[1] - r(a) * 0.45, from[2]], [0, to[1] - r(b) * 0.45, to[2]], r(a) * 0.68, r(b) * 0.68, { wide: 1.2, soft: 0.03, skin: pale, way: [0, 0, -1] });
    tail.push(name); parent = name;
  }
  if (plan.rattle) for (let i = 0; i < 6; i++) make.grow(parent, [[0, 0.02 + i * 0.004, -LINKS * link - i * 0.028], [0, 0.022 + i * 0.004, -LINKS * link - i * 0.028 - 0.016], [0, 0.024 + i * 0.004, -LINKS * link - i * 0.028 - 0.030]], R * (0.30 - i * 0.022), R * 0.10, shaded(colors.second, 0.8), shaded(colors.second, 0.5), { both: false });
  // Its front rises in an S.
  const ups = 5, high = 0.20 * plan.raised * Math.max(0.7, plan.mass ** 0.5);
  let from: V3 = [0, R * 0.92, 0];
  parent = "hips";
  const turns = [0.35, 1.05, 1.62, 1.50, 0.72], spots: V3[] = [from];
  for (let i = 0; i < ups; i++) {
    const name = `neck${i}`, turn = turns[i] * Math.min(1, 0.25 + 0.75 * plan.raised), to: V3 = [0, from[1] + Math.sin(turn) * high, from[2] + Math.cos(turn) * high];
    make.joint(name, parent, from);
    const thick = R * (0.94 - 0.07 * i);
    make.add(name, from, to, thick, R * (0.94 - 0.07 * (i + 1)), { wide: 1.06, soft: 0.02, skin: back, way: [0, -Math.sin(turn), -Math.cos(turn)] });
    make.add(name, [0, from[1] - Math.cos(turn) * thick * 0.35, from[2] + Math.sin(turn) * thick * 0.35], [0, to[1] - Math.cos(turn) * thick * 0.35, to[2] + Math.sin(turn) * thick * 0.35], thick * 0.74, thick * 0.70, { wide: 1.2, soft: 0.03, skin: pale });
    neck.push(name); spots.push(to); parent = name; from = to;
  }
  // A hood: its ribs spread out flat on both sides.
  if (plan.hood) for (const [i, w] of [[1, 0.25], [2, 0.85], [3, 1.2], [4, 0.75]] as const) for (const [t, more] of [[0.15, 0.85], [0.65, 1]]) { const at = mixed(spots[i], spots[i + 1], t), to = mixed(spots[i], spots[i + 1], t + 0.25); make.add(`neck${i}`, at, to, R * 0.40, R * 0.40, { wide: 1.6 + 2.9 * w * more * plan.hood, soft: 0.05, skin: back }); make.add(`neck${i}`, [0, at[1], at[2] + R * 0.30], [0, to[1], to[2] + R * 0.30], R * 0.30, R * 0.30, { wide: 1.4 + 2.9 * w * more * plan.hood, soft: 0.04, skin: pale }); }
  let head: [V3, V3];
  if (plan.face === "maw") {
    // A round mouth, with rings of teeth that point inwards.
    const at = make.joint("head", parent, from), turn = turns[4], ahead = (d: number, out: number, round: number): V3 => [Math.cos(round) * out, at[1] + Math.sin(turn) * d + Math.sin(round) * out * Math.cos(turn), at[2] + Math.cos(turn) * d - Math.sin(round) * out * Math.sin(turn)], S = R * 1.25;
    make.add("head", at, ahead(S * 0.9, 0, 0), R * 0.66, S * 0.98, { soft: 0.02, skin: back });
    make.add("head", ahead(S * 0.75, 0, 0), ahead(S * 2.4, 0, 0), S * 0.55, S * 0.98, { cut: true, soft: 0.01 });
    make.add("head", ahead(S * 0.20, 0, 0), ahead(S * 0.45, 0, 0), S * 0.56, S * 0.62, { soft: 0.004, skin: make.skin(colors.mouth, { hair: 0, rough: 0.25, mark: 0 }) });
    for (const [ring, many, size] of [[0, 16, 1], [1, 12, 0.8], [2, 9, 0.6]]) for (let i = 0; i < many; i++) { const round = (i + ring * 0.5) / many * Math.PI * 2, d = S * (1.66 - 0.34 * ring), out = S * (0.90 - 0.16 * ring); make.grow("head", [ahead(d, out, round), ahead(d + S * 0.06, out * 0.84, round), ahead(d - S * 0.02, out * (0.62 - 0.05 * size), round)], S * 0.075 * size, 0.0008, [0.74, 0.66, 0.50], [0.88, 0.84, 0.72], { both: false, rough: 0.2 }); }
    head = [[-S * 1.3, at[1] - S * 1.1, at[2] - S * 0.2], [S * 1.3, at[1] + S * 2.4, at[2] + S * 2.4]];
  } else {
    const shape: HeadShape = HEADS[plan.face];
    head = headOn(plan, shape, [from[0], from[1] + 0.012, from[2] + 0.01], parent, { add: (bone, a, b, ra, rb, more) => make.add(bone, a, b, ra, rb, more), joint: (name, up, place) => make.joint(name, up, place), skin: (color, more) => make.skin(color, more), hard: make.hard, eyes: make.eyes, S: plan.head * 1.1 * Math.max(0.8, plan.mass ** 0.8) });
    // A tongue with two tips.
    const tip = (x: number, out: number): V3 => [x, head[0][1] + (head[1][1] - head[0][1]) * 0.42 - out * 0.3, head[1][2] - 0.02 + out];
    make.joint("tongue", "head", tip(0, -0.06));
    make.grow("tongue", [tip(0, -0.06), tip(0, 0), tip(0.002, 0.03), tip(0.012, 0.062)], 0.0042 * plan.head, 0.001, [0.16, 0.012, 0.016], [0.05, 0.005, 0.008]);
  }
  const ridge = plan.ridge ? { chain: ["head", ...[...neck].reverse(), ...tail], size: plan.ridge.size, kind: plan.ridge.kind, color: mixed(colors.dark, colors.claw, 0.5), tip: colors.claw, along: [0.5, 1, 0.25] as V3 } : null;
  return make.body({ head, neck: [...neck, "head"], tail, ridge, tall: from[1] + 0.07 * plan.head, belly: R * 1.6, stance: "snake", fine: plan.mass > 1.6 ? 1.5 : 1 });
}

/** A body that is soft all through: a slime, a blob. */
export interface BlobPlan extends Coloured {
  /** How flat it lies. */
  flat: number;
  eyes: number;
  mouth: boolean;
  /** What it swallowed and carries about. */
  holds: "nothing" | "bones" | "stones";
  drips: number;
}

export function blob(plan: BlobPlan): Body {
  const make = new Maker(plan), { colors } = plan, skin = make.skin(colors.body, { hair: 0 }), low = 1 - 0.45 * plan.flat;
  make.joint("hips", null, [0, 0, 0]);
  make.joint("chest", "hips", [0, 0.24 * low, 0]);
  make.joint("head", "chest", [0, 0.44 * low, 0]);
  make.add("hips", [0, 0.085, 0], [0, 0.10, 0.02], 0.10, 0.10, { wide: 1, soft: 0.1, skin });
  for (let i = 0; i < 7; i++) { const turn = i / 7 * Math.PI, out = 0.20 + 0.05 * Math.sin(i * 2.3); make.add("hips", [Math.sin(turn) * out * 0.5, 0.075, Math.cos(turn) * out * 0.5], [Math.sin(turn) * out * 1.25, 0.052, Math.cos(turn) * out * 1.25], 0.105, 0.060 + 0.014 * Math.sin(i * 1.7), { soft: 0.10, skin }); }
  make.add("chest", [0, 0.17 * low, 0], [0, 0.30 * low, 0.01], 0.245, 0.225, { soft: 0.12, skin }); make.add("head", [0, 0.36 * low, 0.01], [0, 0.44 * low, 0.02], 0.175, 0.125, { soft: 0.12, skin });
  for (let i = 0; i < Math.round(plan.drips * 5); i++) { const turn = 0.5 + i * 0.62, x = Math.sin(turn) * 0.20, z = Math.cos(turn) * 0.20; make.add("chest", [x, 0.30 * low, z], [x * 1.16, (0.30 - 0.10 - 0.03 * (i % 3)) * low, z * 1.16], 0.030, 0.040, { soft: 0.05, skin }); }
  if (plan.mouth) {
    make.add("head", [0.06, 0.265 * low, 0.225], [0, 0.245 * low, 0.245], 0.032, 0.040, { cut: true, soft: 0.02 });
    for (let i = 0; i < 4; i++) { const x = 0.012 + i * 0.022, z = 0.232 - i * 0.010; make.grow("head", [[x, (0.300 - i * 0.006) * low, z], [x, (0.282 - i * 0.006) * low, z + 0.004], [x, (0.262 - i * 0.005) * low, z]], 0.0100, 0.001, [0.75, 0.7, 0.55], [0.9, 0.88, 0.8]); }
  }
  const spots: [V3, number][] = [[[0.075, 0.385, 0.165], 0.034], [[0.030, 0.470, 0.120], 0.022], [[0.135, 0.445, 0.080], 0.018], [[0.145, 0.330, 0.150], 0.015]];
  for (const [[x, y, z], r] of spots.slice(0, Math.max(1, Math.round(plan.eyes / 2)))) make.eye("head", [x, y * low, z], r, [x * 2.4, 0.2, 0.9]);
  const inside = new Maker({ ...plan, hair: 0, grain: 0.03 }), bone = inside.skin([0.50, 0.44, 0.32]);
  if (plan.holds === "bones") {
    const c: V3 = [0.04, 0.17 * low, 0.05];
    inside.add("chest", [c[0], c[1] + 0.03, c[2] - 0.02], [c[0], c[1] + 0.028, c[2] + 0.015], 0.052, 0.048, { single: true, soft: 0.02, skin: bone }); inside.add("chest", [c[0], c[1] - 0.012, c[2] + 0.034], [c[0], c[1] - 0.022, c[2] + 0.04], 0.026, 0.024, { single: true, soft: 0.02, skin: bone });
    for (const x of [-0.021, 0.021]) inside.add("chest", [c[0] + x, c[1] + 0.012, c[2] + 0.075], [c[0] + x, c[1] + 0.012, c[2] + 0.04], 0.015, 0.012, { single: true, cut: true, soft: 0.004 });
    for (const [a, b] of [[[-0.13, 0.10, -0.03], [0.02, 0.06, 0.10]], [[-0.10, 0.21, 0.04], [-0.02, 0.27, -0.10]], [[0.10, 0.09, -0.12], [0.13, 0.20, -0.02]]] as [V3, V3][]) { inside.add("chest", a, b, 0.0085, 0.0085, { single: true, soft: 0.01, skin: bone }); for (const end of [a, b]) inside.add("chest", end, [end[0] + 0.006, end[1] + 0.004, end[2]], 0.0155, 0.0155, { single: true, soft: 0.01, skin: bone }); }
  } else if (plan.holds === "stones") for (let i = 0; i < 6; i++) { const turn = i * 2.1, at: V3 = [Math.sin(turn) * 0.12, (0.08 + 0.04 * i) * low, Math.cos(turn) * 0.11]; inside.add("chest", at, [at[0] + 0.02, at[1] + 0.01, at[2]], 0.030 + 0.008 * (i % 3), 0.024, { single: true, soft: 0.01, skin: inside.skin([0.16, 0.15, 0.14]) }); }
  return make.body({ head: [[-0.30, 0.20 * low, 0.02], [0.30, 0.64 * low, 0.36]], neck: [], tail: [], tall: 0.56 * low, belly: 0.25, stance: "blob", layers: inside.lumps.length ? [{ kind: "bone", lumps: inside.lumps, hard: [], sails: [], blades: [] }] : [] });
}
