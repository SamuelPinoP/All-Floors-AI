import type { Skin, V3 } from "./clay";
import { crowned, headOn, HEADS, wing, mixed, shaded, type BeastPlan, type Body, type Coloured, type Hard, type HeadShape, type Ridge } from "./beast";
import { Maker, type How } from "./maker";

export type Weapon = "none" | "club" | "sword" | "axe" | "hammer" | "spear" | "dagger" | "bow" | "staff" | "scythe";

/** A body on two legs: an ogre, a goblin, a demon, a skeleton, a suit of armour, a machine, a walking tree. 1 is a grown man. */
export interface BipedPlan extends Coloured {
  mass: number;
  fat: number;
  shoulders: number;
  arms: number;
  legs: number;
  hands: number;
  feet: number;
  /** How far it bends over. */
  hunch: number;
  head: number;
  /** A face of its own, or the head of an animal. */
  face: "brute" | "skull" | "helm" | "machine" | "bark" | keyof typeof HEADS;
  ears: number;
  nose: number;
  tusks: number;
  made: "flesh" | "bones" | "plates" | "machine" | "wood";
  horns: BeastPlan["horns"];
  mane: number;
  tail: { long: number; thick: number };
  ridge: BeastPlan["ridge"];
  wings: BeastPlan["wings"];
  claws: number;
  weapon: Weapon;
  /** In its other hand. */
  /** How large its weapon is, next to what suits its hands. */
  reach: number;
  shield: boolean;
  /** Plates of metal over its shoulders, chest, arms and shins. */
  armour: number;
  metal: V3;
  /** The relief of that metal, which is how rusty it is. */
  rust?: number;
  cloth: V3;
  /** What shines in it, for machines and for those with a light inside. */
  light: V3;
}

export function biped(plan: BipedPlan): Body {
  const make = new Maker(plan), { colors } = plan, m = plan.mass, k = m ** 0.5, legs = plan.legs, bent = plan.hunch * 0.62, W = plan.shoulders;
  const hipY = 0.93 * legs;
  /** The upper body bends over in front of the hips. Places are given as on a man who stands straight. */
  const up = ([x, y, z]: V3): V3 => {
    const dy = y - 1.02, t = Math.min(1, Math.max(0, dy / 0.34)), turn = bent * t, c = Math.cos(turn), s = Math.sin(turn), base = hipY + 0.09;
    return [x * (1 + (W - 1) * t), base + dy * c - z * s, z * c + dy * s];
  };
  const low = ([x, y, z]: V3): V3 => [x, y > 0.93 ? y - 0.93 + hipY : y * legs, z];
  const flesh = plan.made === "flesh", bones = plan.made === "bones", plates = plan.made === "plates", machine = plan.made === "machine", wood = plan.made === "wood";
  const skin = (color = colors.body, more: Partial<Skin> = {}) => make.skin(color, more), pale = skin(colors.second), dim = skin(mixed(colors.body, colors.dark, 0.3));

  make.joint("hips", null, low([0, 0.98, 0]));
  make.joint("waist", "hips", up([0, 1.09, 0]));
  make.joint("chest", "waist", up([0, 1.24, -0.005]));
  make.joint("neck0", "chest", up([0, 1.50, -0.01]));
  const nape = up([0, 1.60, 0.005]);
  make.joint("neck1", "neck0", up([0, 1.55, 0]));
  const A = plan.arms, shoulder: V3 = [0.195, 1.445, -0.005], elbow: V3 = [0.195 + 0.085 * A, 1.445 - 0.262 * A, -0.02], wrist: V3 = [elbow[0] + 0.045 * A, elbow[1] - 0.245 * A, elbow[2] + 0.065 * A];
  // Arms hang down, whatever the back does.
  const S = up(shoulder), arm = (at: V3): V3 => [S[0] + (at[0] - shoulder[0]) * k ** 0.5, S[1] + at[1] - shoulder[1], S[2] + at[2] - shoulder[2]];
  const hand: V3 = [wrist[0] + 0.008, wrist[1] - 0.075 * plan.hands, wrist[2] + 0.018];
  make.pair("armA", "chest", S, false); make.pair("armB", "armA", arm(elbow)); make.pair("armC", "armB", arm(wrist));
  make.pair("legA", "hips", low([0.098, 0.915, 0]), false); make.pair("legB", "legA", low([0.112, 0.505, 0.012])); make.pair("legC", "legB", low([0.112, 0.092, -0.012])); make.pair("legD", "legC", low([0.118, 0.028, 0.095]));

  const trunk = (bone: string, a: V3, b: V3, ra: number, rb: number, how: How = {}) => make.add(bone, up(a), up(b), ra, rb, { way: [0, -1, -0.15], ...how });
  const limb = (bone: string, a: V3, b: V3, ra: number, rb: number, how: How = {}) => make.add(bone, bone.startsWith("arm") ? arm(a) : low(a), bone.startsWith("arm") ? arm(b) : low(b), ra, rb, how);
  const F = plan.fat;
  if (wood) timber(make, plan, { up, low, arm, shoulder, elbow, wrist, k });
  else if (flesh) {
    const soft = { soft: 0.05 };
    limb("hips", [0.050, 0.97, 0.005], [0.085, 0.93, -0.02], 0.105 * k, 0.098 * k, { ...soft, skin: dim });
    limb("hips", [0.085, 0.955, -0.060], [0.085, 0.89, -0.050], 0.082 * k, 0.070 * k, { ...soft, skin: dim });
    trunk("waist", [0, 1.04, 0.005], [0, 1.20, 0.0], 0.112 * k * (1 + 0.25 * F), 0.108 * k * (1 + 0.1 * F), { ...soft, wide: 1.22 });
    if (F > 0) trunk("waist", [0, 1.12, 0.045 + 0.055 * F], [0, 1.06, 0.050 + 0.06 * F], 0.125 * k * F ** 0.5, 0.115 * k * F ** 0.5, { wide: 1.15, soft: 0.07, skin: pale });
    if (F < 0.5) for (const y of [1.20, 1.13, 1.06]) trunk("waist", [0.032, y, 0.088 * k], [0.034, y - 0.025, 0.088 * k], 0.030 * k, 0.028 * k, { soft: 0.022, skin: pale });
    trunk("chest", [0, 1.23, -0.005], [0, 1.395, -0.015], 0.126 * k, 0.132 * k, { ...soft, wide: 1.28 });
    trunk("chest", [0.066, 1.375, 0.070 * k], [0.130, 1.405, 0.045 * k], 0.066 * k, 0.050 * k, { soft: 0.03, skin: pale });
    trunk("chest", [0.118, 1.35, -0.050], [0.085, 1.16, -0.030], 0.076 * k, 0.048 * k, soft);
    trunk("chest", [0.045, 1.505, -0.035], [0.145, 1.475, -0.025], 0.060 * k, 0.046 * k, soft);
    trunk("neck0", [0, 1.46, -0.015], [0, 1.585, 0.010], 0.070 * k, 0.058 * k ** 0.7, { soft: 0.05 });
    // Arms.
    const a = k * 0.96;
    limb("armA", [shoulder[0], 1.452, -0.005], mixed(shoulder, elbow, 0.34), 0.070 * a, 0.053 * a, { soft: 0.04 });
    const inA = (t: number, x: number, z: number): V3 => { const p = mixed(shoulder, elbow, t); return [p[0] + x, p[1], p[2] + z]; };
    limb("armA", inA(0.25, -0.004, 0.020), inA(0.85, 0, 0.014), 0.046 * a, 0.037 * a, { soft: 0.025 });
    limb("armA", inA(0.20, 0.008, -0.024), inA(0.85, 0.004, -0.014), 0.045 * a, 0.034 * a, { soft: 0.025 });
    const inB = (t: number, x = 0, z = 0): V3 => { const p = mixed(elbow, wrist, t); return [p[0] + x, p[1], p[2] + z]; };
    limb("armB", inB(0), inB(0.32, 0.006, 0), 0.040 * a, 0.047 * a, { soft: 0.02, skin: dim });
    limb("armB", inB(0.32, 0.006, 0), inB(0.98), 0.046 * a, 0.0255 * a, { soft: 0.02, skin: dim });
    // Legs.
    limb("legA", [0.092, 0.90, 0], [0.110, 0.56, 0.012], 0.096 * k, 0.060 * k, { soft: 0.05 });
    limb("legA", [0.108, 0.80, 0.036], [0.108, 0.575, 0.034], 0.060 * k, 0.041 * k, { soft: 0.03 });
    limb("legB", [0.112, 0.515, 0.022], [0.112, 0.475, 0.020], 0.050 * k, 0.045 * k, { soft: 0.03, skin: dim });
    limb("legB", [0.116, 0.425, -0.028], [0.112, 0.225, -0.018], 0.055 * k, 0.034 * k, { soft: 0.04 });
    limb("legB", [0.110, 0.46, 0.012], [0.112, 0.105, -0.010], 0.040 * k, 0.031 * k ** 0.7, { soft: 0.03 });
  } else if (bones) skeleton(make, plan, { up, low, arm, shoulder, elbow, wrist });
  else shells(make, plan, { up, low, arm, shoulder, elbow, wrist, k });

  // Hands that close around what they hold.
  const h = plan.hands * (bones ? 0.95 : 1);
  const palm = arm(hand), fleshy = bones ? 0.55 : machine ? 0.9 : 1, tone = plates || machine ? skin(shaded(plan.metal, 0.8), { hair: 0 }) : dim;
  make.add("armC", arm(wrist), [palm[0], palm[1] + 0.022 * h, palm[2]], 0.026 * h * fleshy * (bones ? 0.9 : k ** 0.5), 0.030 * h * fleshy, { soft: 0.02, skin: tone });
  make.add("armC", [palm[0], palm[1] + 0.026 * h, palm[2] - 0.016 * h], [palm[0], palm[1] - 0.006 * h, palm[2] + 0.014 * h], 0.029 * h * fleshy, 0.027 * h * fleshy, { wide: bones ? 0.5 : 0.72, soft: 0.014, skin: tone });
  for (let i = 0; i < 4; i++) {
    // Each finger bends in two places, towards the thumb.
    const z = (i - 1.5) * 0.0185 * h, r = 0.0108 * h * (bones ? 0.72 : 1) * (i === 3 ? 0.88 : 1), base: V3 = [palm[0] + 0.004 * h, palm[1] - 0.022 * h, palm[2] + 0.004 - z], mid: V3 = [base[0] - 0.006 * h, base[1] - 0.036 * h, base[2] + 0.004 * h], tip: V3 = [mid[0] - 0.026 * h, mid[1] - 0.012 * h, mid[2] + 0.003 * h];
    make.add("armC", base, mid, r * 1.06, r, { soft: 0.006, skin: tone }); make.add("armC", mid, tip, r, r * 0.84, { soft: 0.004, skin: tone });
    if (plan.claws) make.grow("armC", [mixed(mid, tip, 0.8), [tip[0] - 0.012 * h, tip[1] - 0.004 * h, tip[2]], [tip[0] - 0.026 * h * plan.claws, tip[1] - 0.018 * h * plan.claws, tip[2] + 0.004]], r * 0.62, 0.0008, colors.claw, shaded(colors.claw, 1.5));
  }
  const thumb: V3 = [palm[0] - 0.014 * h, palm[1] + 0.012 * h, palm[2] + 0.030 * h];
  make.add("armC", thumb, [thumb[0] - 0.018 * h, thumb[1] - 0.030 * h, thumb[2] + 0.012 * h], 0.0128 * h * fleshy, 0.0108 * h * fleshy, { soft: 0.008, skin: tone });
  make.add("armC", [thumb[0] - 0.018 * h, thumb[1] - 0.030 * h, thumb[2] + 0.012 * h], [thumb[0] - 0.032 * h, thumb[1] - 0.046 * h, thumb[2] - 0.002 * h], 0.0108 * h * fleshy, 0.0090 * h * fleshy, { soft: 0.004, skin: tone });

  // Feet.
  const f = plan.feet;
  if (wood) {
    // Roots that grip the ground.
    make.add("legC", low([0.112, 0.100, -0.012]), [0.112, 0.040 * f, 0], 0.058 * k ** 0.7, 0.062 * f, { soft: 0.04 });
    for (const [i, turn] of [-2.3, -1.1, -0.35, 0.35, 1.1, 2.2].entries()) {
      const long = (0.15 + 0.035 * ((i * 7) % 3)) * f, root = (t: number, y: number, bend = 0): V3 => [0.112 + Math.sin(turn + bend) * long * t, y, Math.cos(turn + bend) * long * t], bone = Math.cos(turn) > 0.4 ? "legD" : "legC";
      make.add(bone, root(0.15, 0.050 * f), root(0.60, 0.022 * f, 0.12), 0.030 * f, 0.020 * f, { soft: 0.025 }); make.add(bone, root(0.60, 0.022 * f, 0.12), root(1.15, 0.004, -0.08), 0.020 * f, 0.006, { soft: 0.010 });
    }
  } else if (!plates && !machine) {
    const sole = bones ? skin() : dim, q = bones ? 0.62 : 1;
    make.add("legC", low([0.112, 0.085, -0.014]), [0.112, 0.036 * f, -0.050 * f], 0.032 * k ** 0.5 * q, 0.031 * f * q, { soft: 0.03, skin: sole });
    make.add("legC", [0.112, 0.060 * f, 0.0], [0.119, 0.034 * f, 0.085 * f], 0.035 * f * q, 0.029 * f * q, { wide: 1.25, soft: 0.03, skin: sole });
    const toes = 4;
    for (let i = 0; i < toes; i++) {
      const x = 0.119 + (i - (toes - 1) / 2) * 0.023 * f, r = (i === 0 ? 0.0165 : 0.0138) * f * (bones ? 0.72 : 1), to: V3 = [x + (i - 1.5) * 0.004, 0.014 * f, (0.142 - 0.010 * i) * f];
      make.add("legD", [x, 0.026 * f, 0.090 * f], to, r * 1.06, r, { soft: 0.008, skin: sole });
      if (plan.claws) make.grow("legD", [to, [to[0], 0.016 * f, to[2] + 0.016 * f], [to[0], 0.003, to[2] + 0.030 * f * plan.claws]], r * 0.6, 0.0008, colors.claw, shaded(colors.claw, 1.5));
    }
  }
  for (const [side, sign] of [["L", 1], ["R", -1]] as const) make.limbs.push({ upper: `legA${side}`, lower: `legB${side}`, end: `legC${side}`, foot: `legD${side}`, side: sign, fore: false, steps: sign > 0 ? [0, 0, 0] : [0.5, 0.5, 0.5] });

  const head = crown(make, plan, nape);
  if (wood) branches(make, plan, { up, arm, shoulder });
  const tail: string[] = [];
  if (plan.tail.long) {
    const links = 6, long = 0.9 * plan.tail.long;
    let from = low([0, 0.965, -0.085 * k]), parent = "hips";
    for (let i = 0; i < links; i++) {
      const name = `tail${i}`, t = i / links, turn = -0.95 + 1.15 * t, to: V3 = [0, from[1] + Math.sin(turn) * long / links, from[2] - Math.cos(turn) * long / links], r = (u: number) => 0.050 * k * plan.tail.thick * (1 - u) + 0.008;
      make.joint(name, parent, from);
      make.add(name, from, to, r(t), r(t + 1 / links), { soft: i ? 0.01 : 0.05, skin: dim });
      tail.push(name); from = to; parent = name;
    }
  }
  const tips = plan.wings.kind === "none" ? undefined : wing(plan, up([0.075, 1.40, -0.105 * k]), up([0.060, 1.08, -0.085 * k]), { add: (bone, a, b, ra, rb, more) => make.add(bone, a, b, ra, rb, more), pair: (name, parent, place, own) => make.pair(name, parent, place, own), skin: (color, more) => make.skin(color, more), hard: make.hard, sails: make.sails }, true);
  const ridge: Ridge | null = plan.ridge ? { chain: ["head", "neck1", "neck0", "chest", "waist", "hips", ...tail], size: plan.ridge.size * 1.3, kind: plan.ridge.kind, color: mixed(colors.dark, colors.claw, 0.5), tip: colors.claw, along: [0.5, 1, 0.4] } : null;
  return make.body({ head, neck: ["neck0", "neck1", "head"], tail, ridge, tips, wings: Boolean(tips), tall: head[1][1] - 0.02, belly: hipY * 0.95, stance: "biped", fine: plates || machine ? 0.68 : bones ? 0.85 : 1, holds: plan.weapon, shield: plan.shield, layers: carried(plan, { up, low, arm, palm, elbow, wrist, shoulder, k }) });
}

/** A body of twisted trunks. */
function timber(make: Maker, { colors }: BipedPlan, { up, low, arm, shoulder, elbow, wrist, k }: Frame & { k: number }) {
  const dark = make.skin(mixed(colors.body, colors.dark, 0.5)), { sin, cos } = Math;
  // Strands that wind around a line from one place to the other.
  const twist = (bone: string, place: At, a: V3, b: V3, ra: number, rb: number, strands: number, turns: number, from = 0) => {
    make.add(bone, place(a), place(b), ra * 0.80, rb * 0.80, { soft: 0.03, skin: dark });
    for (let s = 0; s < strands; s++) for (let i = 0; i < 3; i++) {
      const at = (t: number): V3 => { const turn = from + s / strands * Math.PI * 2 + t * turns, r = (ra + (rb - ra) * t) * 0.58, p = mixed(a, b, t); return place([p[0] + cos(turn) * r, p[1], p[2] + sin(turn) * r]); }, thick = (t: number) => (ra + (rb - ra) * t) * (0.50 + 0.06 * sin(s * 2.4 + t * 5));
      make.add(bone, at(i / 3), at((i + 1) / 3), thick(i / 3), thick((i + 1) / 3), { soft: 0.014 });
    }
  };
  twist("hips", up, [0, 0.90, -0.005], [0, 1.06, 0], 0.150 * k, 0.132 * k, 6, 0.5);
  twist("waist", up, [0, 1.02, 0], [0, 1.25, 0], 0.132 * k, 0.150 * k, 6, 0.7, 0.5);
  twist("chest", up, [0, 1.20, -0.005], [0, 1.50, -0.02], 0.155 * k, 0.140 * k, 7, 0.6, 1.2);
  make.add("chest", up([0.07, 1.34, 0]), up([0.185, 1.46, -0.01]), 0.085 * k, 0.082 * k, { soft: 0.05 }); make.add("chest", up([0.05, 1.20, 0.03 * k]), up([0.15, 1.43, 0.045 * k]), 0.040 * k, 0.046 * k, { soft: 0.02 });
  twist("neck0", up, [0, 1.46, -0.015], [0, 1.64, 0.012], 0.092 * k ** 0.7, 0.070 * k ** 0.7, 5, 0.8);
  make.add("armA", arm([shoulder[0] + 0.012, shoulder[1] + 0.012, shoulder[2]]), arm(shoulder), 0.088 * k, 0.070 * k, { soft: 0.03 });
  twist("armA", arm, shoulder, elbow, 0.068 * k, 0.046 * k, 4, 1.6); make.add("armB", arm(elbow), arm([elbow[0] + 0.014, elbow[1] - 0.01, elbow[2] - 0.012]), 0.052 * k, 0.040 * k, { soft: 0.02 }); twist("armB", arm, elbow, wrist, 0.046 * k, 0.042 * k, 4, 1.8, 0.7);
  twist("legA", low, [0.092, 0.93, 0], [0.112, 0.52, 0.012], 0.110 * k, 0.074 * k, 5, 1.1); make.add("legB", low([0.112, 0.515, 0.030]), low([0.112, 0.49, 0.026]), 0.062 * k, 0.050 * k, { soft: 0.03 }); twist("legB", low, [0.112, 0.52, 0.012], [0.112, 0.09, -0.012], 0.072 * k, 0.058 * k, 5, 1.1, 0.4);
  // A hollow in its chest, and knots.
  make.add("chest", up([0.012, 1.285, 0.158 * k]), up([0, 1.325, 0.165 * k]), 0.030 * k, 0.036 * k, { cut: true, soft: 0.02 });
  for (const [x, y] of [[0.085, 1.16], [0.050, 1.05]]) make.add("waist", up([x, y, 0.112 * k]), up([x, y + 0.01, 0.128 * k]), 0.030 * k, 0.020 * k, { soft: 0.014, skin: dark });
}

/** Branches that grow from its shoulders and its head, with leaves at their ends. */
function branches(make: Maker, { colors }: BipedPlan, { up, arm, shoulder }: Pick<Frame, "up" | "arm" | "shoulder">) {
  let seed = 7;
  const roll = (from: number, to: number) => { seed = (seed * 16807) % 2147483647; return from + (to - from) * (seed / 2147483647); };
  const grow = (bone: string, at: V3, way: V3, long: number, r: number, left: number) => {
    const bent: V3 = [way[0] + roll(-0.3, 0.3), way[1] + roll(0, 0.3), way[2] + roll(-0.3, 0.3)], far = Math.hypot(...bent), to: V3 = [at[0] + bent[0] / far * long, at[1] + bent[1] / far * long, at[2] + bent[2] / far * long], half: V3 = [(at[0] + to[0]) / 2 + roll(-0.1, 0.1) * long, (at[1] + to[1]) / 2, (at[2] + to[2]) / 2 + roll(-0.1, 0.1) * long];
    make.grow(bone, [at, half, to], r, r * 0.55, colors.body, mixed(colors.body, colors.dark, 0.3), { rough: 0.9 });
    if (left) for (let i = 0; i < 2; i++) grow(bone, i ? half : to, [bent[0] / far + roll(-0.7, 0.7), bent[1] / far + roll(-0.1, 0.5), bent[2] / far + roll(-0.7, 0.7)], long * roll(0.55, 0.75), r * 0.55, left - 1);
    if (left < 2) for (let i = 0; i < 7; i++) {
      const from = mixed(half, to, roll(0.2, 1)), w: V3 = [roll(-1, 1), roll(-0.35, 0.9), roll(-1, 1)], l = roll(0.075, 0.120) / Math.hypot(...w), tip: V3 = [from[0] + w[0] * l, from[1] + w[1] * l, from[2] + w[2] * l], green = mixed(shaded(colors.second, 1.5), shaded(colors.second, 0.6), roll(0, 1));
      make.grow(bone, [from, mixed(from, tip, 0.5), tip], roll(0.022, 0.032), 0.004, green, shaded(green, 1.5), { rough: 0.55, flat: 0.08, lies: true, few: true });
    }
  };
  // A beard of roots and moss.
  for (let i = 0; i < 7; i++) { const x = 0.008 + i * 0.011, long = 0.20 - i * 0.018 + roll(-0.02, 0.02), from = up([x, 1.625, 0.075 - i * 0.008]), to = up([x + roll(-0.01, 0.02), 1.625 - long, 0.105 - i * 0.006]); make.grow("head", [from, [from[0] + roll(-0.01, 0.01), (from[1] + to[1]) / 2, to[2] + 0.012], to], 0.0085, 0.0015, mixed(colors.body, colors.second, 0.3 * (i % 3)), mixed(colors.body, colors.second, 0.6), { rough: 0.9, few: true }); }
  for (const [x, y, z] of [[0.05, 0.9, -0.5], [0.5, 0.8, -0.2], [0.35, 1, 0.1]] as V3[]) grow("head", up([x * 0.13, 1.80, -0.03 + z * 0.1]), [x, y, z], 0.16, 0.018, 2);
  for (const [x, y, z] of [[0.3, 1, -0.3], [0.8, 0.8, 0.2]] as V3[]) grow("armA", arm([shoulder[0] + x * 0.04, shoulder[1] + 0.05, shoulder[2] + z * 0.05]), [x, y, z], 0.15, 0.020, 2);
}

type At = (at: V3) => V3;
interface Frame { up: At; low: At; arm: At; shoulder: V3; elbow: V3; wrist: V3 }

/** Nothing but bones: each long bone has its two heads, and the ribs go round. */
function skeleton(make: Maker, { colors }: BipedPlan, { up, low, arm, shoulder, elbow, wrist }: Frame) {
  const bone = make.skin(colors.body), old = make.skin(mixed(colors.body, colors.dark, 0.18));
  const long = (name: string, a: V3, b: V3, r: number, heads: number, to: At, how: How = {}) => {
    make.add(name, to(mixed(a, b, 0.08)), to(mixed(a, b, 0.92)), r, r * 0.92, { soft: 0.012, skin: bone, ...how });
    make.add(name, to(mixed(a, b, 0.03)), to(mixed(a, b, 0.07)), heads, heads * 0.8, { soft: 0.018, skin: bone }); make.add(name, to(mixed(a, b, 0.94)), to(mixed(a, b, 0.98)), heads * 0.8, heads, { soft: 0.018, skin: bone });
  };
  // The spine, one vertebra after the other.
  for (let i = 0; i < 20; i++) {
    const y = 1.00 + i * 0.0335, z = -0.045 - 0.022 * Math.sin((y - 1.0) * 5.2) + 0.40 * Math.max(0, y - 1.50), name = y < 1.07 ? "hips" : y < 1.22 ? "waist" : y < 1.50 ? "chest" : y < 1.54 ? "neck0" : "neck1", r = y > 1.48 ? 0.0165 : 0.0225;
    make.add(name, up([0, y, z]), up([0, y + 0.016, z]), r, r, { wide: 1.15, soft: 0.006, skin: old });
    make.add(name, up([0, y, z - 0.014]), up([0, y - 0.010, z - 0.048]), 0.0085, 0.006, { soft: 0.010, skin: old });
  }
  // Ribs, which get wider and narrower again, and a breastbone.
  for (let i = 0; i < 9; i++) {
    const y = 1.455 - i * 0.031, wide = [0.078, 0.104, 0.122, 0.132, 0.138, 0.140, 0.138, 0.132, 0.120][i], deep = wide * 0.92, drop = 0.045 + i * 0.006, steps = 6, reach = i < 7 ? 1 : 0.72, ring = (t: number): V3 => { const turn = Math.PI * t * reach; return [Math.sin(turn) * wide, y - drop * t, -0.050 + (1 - Math.cos(turn)) * 0.5 * deep * 1.62]; };
    for (let n = 0; n < steps; n++) make.add("chest", up(ring(n / steps)), up(ring((n + 1) / steps)), 0.0094, 0.0094, { soft: 0.005, skin: bone });
  }
  make.add("chest", up([0, 1.42, 0.098]), up([0, 1.24, 0.120]), 0.0165, 0.0135, { wide: 1.5, soft: 0.012, skin: bone });
  make.add("chest", up([0.012, 1.452, 0.072]), up([0.178, 1.466, 0.004]), 0.0105, 0.0105, { soft: 0.008, skin: bone });
  make.add("chest", up([0.170, 1.445, -0.045]), up([0.085, 1.31, -0.082]), 0.020, 0.010, { wide: 2.1, soft: 0.02, skin: bone });
  // The pelvis is a bowl with two wings.
  make.add("hips", low([0, 0.985, -0.055]), low([0, 0.925, -0.060]), 0.030, 0.018, { wide: 1.4, soft: 0.02, skin: bone });
  make.add("hips", low([0.050, 1.005, -0.045]), low([0.118, 1.010, 0.020]), 0.022, 0.0155, { soft: 0.025, skin: bone });
  make.add("hips", low([0.100, 0.975, -0.005]), low([0.088, 0.915, 0.005]), 0.022, 0.028, { soft: 0.03, skin: bone });
  make.add("hips", low([0.085, 0.905, 0.010]), low([0, 0.895, 0.045]), 0.016, 0.014, { soft: 0.02, skin: bone });
  long("armA", shoulder, elbow, 0.0130, 0.0235, arm);
  long("armB", elbow, [wrist[0] + 0.006, wrist[1], wrist[2] + 0.008], 0.0092, 0.0150, arm); long("armB", [elbow[0] - 0.004, elbow[1], elbow[2] - 0.014], [wrist[0] - 0.006, wrist[1], wrist[2] - 0.012], 0.0085, 0.0130, arm);
  long("legA", [0.118, 0.905, 0], [0.112, 0.515, 0.010], 0.0175, 0.0315, low);
  make.add("legB", low([0.112, 0.515, 0.042]), low([0.112, 0.495, 0.042]), 0.0165, 0.0150, { soft: 0.006, skin: bone });
  long("legB", [0.108, 0.490, 0.010], [0.110, 0.095, -0.008], 0.0155, 0.0270, low); long("legB", [0.132, 0.470, -0.012], [0.130, 0.100, -0.020], 0.0075, 0.0125, low);
}

/** Shells of metal around a dark inside: a suit of armour, or a machine. */
function shells(make: Maker, { made, colors, metal, light, cloth }: BipedPlan, { up, low, arm, shoulder, elbow, wrist, k }: Frame & { k: number }) {
  const machine = made === "machine", steel = make.skin(metal, { hair: 0 }), worn = make.skin(shaded(metal, 0.72), { hair: 0 }), inner = make.skin(machine ? colors.dark : mixed(colors.dark, cloth, 0.25), { hair: 0, rough: 0.8, relief: 0, grain: 0.004 }), edge = { soft: 0.004 }, glow = make.skin(light, { hair: 0, glow: 2.4, relief: 0 });
  const core = (bone: string, a: V3, b: V3, ra: number, rb: number, wide = 1) => make.add(bone, a, b, ra, rb, { wide, soft: 0.03, skin: inner });
  core("waist", up([0, 1.00, 0]), up([0, 1.22, 0]), 0.098 * k, 0.100 * k, 1.2); core("neck0", up([0, 1.46, -0.01]), up([0, 1.60, 0.01]), 0.056 * k, 0.048);
  core("armA", arm(shoulder), arm(elbow), 0.046 * k, 0.036 * k); core("armB", arm(elbow), arm(wrist), 0.037 * k, 0.027 * k);
  core("legA", low([0.096, 0.915, 0]), low([0.112, 0.52, 0.01]), 0.078 * k, 0.050 * k); core("legB", low([0.112, 0.50, 0.01]), low([0.112, 0.10, -0.01]), 0.046 * k, 0.032 * k); core("hips", low([0.055, 0.96, 0]), low([0.08, 0.92, -0.01]), 0.100 * k, 0.090 * k);
  const plate = (bone: string, a: V3, b: V3, ra: number, rb: number, how: How = {}) => make.add(bone, a, b, ra, rb, { ...edge, skin: steel, ...how });
  // Breastplate with a ridge down its middle, a belly plate, a skirt of plates.
  plate("chest", up([0, 1.265, 0.008]), up([0, 1.405, -0.006]), 0.137 * k, 0.140 * k, { wide: machine ? 1.38 : 1.26 });
  plate("chest", up([0, 1.24, 0.096 * k]), up([0, 1.40, 0.088 * k]), 0.060 * k, 0.052 * k, { wide: 0.9, soft: 0.05 });
  plate("chest", up([0, 1.478, -0.006]), up([0, 1.500, -0.004]), 0.086 * k, 0.074 * k, { wide: 1.25, skin: worn });
  for (const [y, r] of [[1.155, 0.118], [1.095, 0.120]]) plate("waist", up([0, y, 0.004]), up([0, y - 0.022, 0.004]), r * k, r * 1.02 * k, { wide: 1.22, skin: worn });
  plate("hips", low([0, 1.005, 0]), low([0, 0.990, 0]), 0.126 * k, 0.130 * k, { wide: 1.20 });
  if (!machine) { plate("legA", low([0.112, 0.94, 0.040]), low([0.128, 0.80, 0.060]), 0.072 * k, 0.062 * k, { soft: 0.004, skin: worn }); plate("hips", low([0.10, 0.96, -0.062]), low([0.105, 0.87, -0.075]), 0.066 * k, 0.062 * k, { skin: worn }); }
  // Shoulders, one plate over the other.
  for (const [i, r] of [0.098, 0.082, 0.070].entries()) plate("armA", arm([shoulder[0] + 0.012 + i * 0.010, shoulder[1] + 0.022 - i * 0.042, shoulder[2]]), arm([shoulder[0] + 0.030 + i * 0.010, shoulder[1] - 0.004 - i * 0.042, shoulder[2]]), r * k, r * 0.94 * k, { skin: i % 2 ? worn : steel });
  plate("armA", arm(mixed(shoulder, elbow, 0.50)), arm(mixed(shoulder, elbow, 0.78)), 0.053 * k, 0.050 * k, { skin: worn });
  plate("armB", arm([elbow[0] + 0.004, elbow[1] + 0.008, elbow[2] - 0.012]), arm([elbow[0] + 0.004, elbow[1] - 0.018, elbow[2] - 0.010]), 0.054 * k, 0.050 * k);
  plate("armB", arm(mixed(elbow, wrist, 0.26)), arm(mixed(elbow, wrist, 0.92)), 0.050 * k, 0.038 * k);
  plate("armB", arm(mixed(elbow, wrist, 0.90)), arm(mixed(elbow, wrist, 0.98)), 0.046 * k, 0.050 * k, { skin: worn });
  // Thighs, knees, shins and shoes.
  plate("legA", low([0.108, 0.80, 0.012]), low([0.112, 0.60, 0.018]), 0.086 * k, 0.066 * k);
  plate("legB", low([0.112, 0.525, 0.034]), low([0.112, 0.490, 0.036]), 0.058 * k, 0.054 * k, { skin: worn });
  plate("legB", low([0.113, 0.425, -0.004]), low([0.112, 0.150, -0.004]), 0.062 * k, 0.047 * k);
  plate("legC", low([0.112, 0.095, -0.010]), [0.112, 0.042, -0.040], 0.048 * k, 0.044, { skin: worn });
  plate("legC", [0.113, 0.054, 0.020], [0.118, 0.042, 0.085], 0.048, 0.042, { wide: 1.2 }); plate("legD", [0.118, 0.040, 0.100], [0.119, 0.030, 0.155], 0.040, 0.028, { wide: 1.3, skin: worn });
  if (machine) {
    make.add("chest", up([0, 1.355, 0.142 * k]), up([0, 1.350, 0.146 * k]), 0.030, 0.030, { soft: 0.002, skin: glow });
    for (const y of [1.24, 1.215, 1.19]) make.add("chest", up([0.045, y, 0.140 * k]), up([0.085, y + 0.004, 0.128 * k]), 0.0062, 0.0062, { soft: 0.002, skin: glow });
    for (const at of [arm(elbow), low([0.112, 0.505, 0.012])]) make.add(at[1] > 0.6 ? "armB" : "legB", [at[0] - 0.050 * k, at[1], at[2]], [at[0] + 0.050 * k, at[1], at[2]], 0.030 * k, 0.030 * k, { soft: 0.003, skin: inner });
  }
}

/** The head. Gives the box that it's in. */
function crown(make: Maker, plan: BipedPlan, nape: V3): [V3, V3] {
  const { colors, hair, head: S, face } = plan, { add, grow } = { add: make.add.bind(make), grow: make.grow.bind(make) };
  if (face in HEADS) {
    // An animal's head sits lower and further ahead than a man's.
    const shape: HeadShape = HEADS[face], size = S * 1.02, at: V3 = [nape[0], nape[1] + 0.055 * size, nape[2] + 0.015];
    make.add("neck1", nape, at, 0.062 * plan.mass ** 0.35, 0.064 * size, { soft: 0.05, skin: make.skin(colors.body, { hair: hair * (1 + plan.mane) }) });
    return headOn(plan, shape, at, "neck1", { add: (bone, a, b, ra, rb, more) => make.add(bone, a, b, ra, rb, more), joint: (name, parent, place) => make.joint(name, parent, place), skin: (color, more) => make.skin(color, more), hard: make.hard, eyes: make.eyes, S: size });
  }
  // Measured on a man: his chin is at 1.60, the top of his head at 1.83.
  const at = (x: number, y: number, z: number): V3 => [x * S, nape[1] + (y - 1.60) * S, nape[2] + z * S], r = (value: number) => value * S;
  make.joint("head", "neck1", at(0, 1.60, 0));
  const skin = make.skin(mixed(colors.body, colors.second, 0.15), { hair: hair * 0.15 }), down: V3 = [0, -1, 0.1], wet = make.skin(colors.mouth, { hair: 0, rough: 0.3, relief: 0.2, mark: 0 }), ivory: V3 = [0.70, 0.62, 0.45], white: V3 = [0.84, 0.80, 0.68];
  const box: [V3, V3] = [at(-0.155, 1.555, -0.13), at(0.155, 1.875, 0.20)];
  const jawAt = at(0, 1.672, 0.012);
  if (face === "helm" || face === "machine") {
    const steel = make.skin(plan.metal, { hair: 0 }), worn = make.skin(shaded(plan.metal, 0.72), { hair: 0 }), dark = make.skin([0.004, 0.004, 0.005], { hair: 0, relief: 0, rough: 0.9 }), glow = make.skin(plan.light, { hair: 0, relief: 0, glow: 3 });
    if (face === "helm") {
      // A helmet with a visor that comes to a point, a slit to look through and holes to breathe.
      add("head", at(0, 1.735, -0.008), at(0, 1.700, 0.006), r(0.106), r(0.100), { wide: 0.90, soft: 0.01, skin: steel }); add("head", at(0, 1.690, 0.004), at(0, 1.630, 0.014), r(0.098), r(0.080), { wide: 0.90, soft: 0.02, skin: steel });
      add("head", at(0, 1.700, 0.070), at(0, 1.655, 0.082), r(0.050), r(0.038), { wide: 1.15, soft: 0.03, skin: steel });
      add("head", at(0, 1.825, -0.050), at(0, 1.80, 0.055), r(0.019), r(0.015), { wide: 0.6, soft: 0.018, skin: worn });
      add("head", at(0.018, 1.7255, 0.112), at(0.080, 1.729, 0.062), r(0.0068), r(0.0062), { cut: true, soft: 0.002 });
      for (const [x, y] of [[0.018, 1.690], [0.034, 1.684], [0.018, 1.672], [0.034, 1.667]]) add("head", at(x, y, 0.135), at(x, y, 0.090), r(0.0036), r(0.0036), { cut: true, soft: 0.001 });
      add("head", at(0.052, 1.727, 0.030), at(0, 1.727, 0.052), r(0.030), r(0.034), { soft: 0.002, skin: dark });
      add("head", at(0, 1.617, 0.005), at(0, 1.605, 0.005), r(0.090), r(0.098), { soft: 0.004, skin: worn });
      make.eye("head", at(0.034, 1.7275, 0.083), r(0.0085), [0.15, 0, 1]);
    } else {
      add("head", at(0, 1.755, -0.012), at(0, 1.690, 0.004), r(0.098), r(0.092), { wide: 0.94, soft: 0.01, skin: steel }); add("head", at(0.040, 1.650, 0.030), at(0.018, 1.636, 0.065), r(0.040), r(0.030), { soft: 0.008, skin: worn });
      add("head", at(0.036, 1.735, 0.086), at(0, 1.732, 0.098), r(0.0165), r(0.0165), { soft: 0.002, skin: glow });
      for (const y of [1.690, 1.676, 1.662]) add("head", at(0.030, y, 0.098), at(-0.030, y, 0.098), r(0.0032), r(0.0032), { cut: true, soft: 0.001 });
      add("head", at(0.094, 1.725, -0.010), at(0.108, 1.725, -0.010), r(0.030), r(0.026), { soft: 0.003, skin: worn }); grow("head", [at(0.108, 1.735, -0.014), at(0.113, 1.80, -0.020), at(0.114, 1.87, -0.026)], r(0.0052), r(0.0022), plan.metal, plan.light, { rough: 0.3 });
    }
    crowned(plan, (x, y, z) => at(x * 1.15, 1.800 + (y - 1.0), z - 0.645), [1.3, 1, 1], S, make.hard, at(0, 1.70, 0.11));
    return box;
  }
  make.joint("jaw", "head", jawAt);
  const open = (x: number, y: number, z: number): V3 => { const py = y - 1.672, pz = z - 0.012, c = Math.cos(0.36), s = Math.sin(0.36); return at(x, 1.672 + py * c - pz * s, 0.012 + pz * c + py * s); };
  const row = (bone: "head" | "jaw", many: number, size: number) => {
    for (let i = 0; i < many; i++) {
      const t = (i + 0.5) / many, turn = t * 1.25, x = Math.sin(turn) * 0.036, z = 0.062 + Math.cos(turn) * 0.034, y = bone === "head" ? 1.668 : 1.650, by = (bone === "head" ? -1 : 1) * 0.0115 * size * (i === 2 && plan.tusks ? 1.6 : 1), to = bone === "head" ? at : open;
      grow(bone, [to(x, y, z), to(x, y + by * 0.6, z), to(x, y + by, z - 0.001)], r(0.0054 * size ** 0.5), r(face === "skull" ? 0.0034 : 0.0010), ivory, white, { rough: 0.25 });
    }
  };
  if (face === "skull") {
    const bone = make.skin(colors.body);
    add("head", at(0, 1.765, -0.030), at(0, 1.755, 0.022), r(0.082), r(0.076), { wide: 0.92, soft: 0.03, skin: bone });
    add("head", at(0.032, 1.752, 0.078), at(0.058, 1.738, 0.052), r(0.0165), r(0.0140), { soft: 0.016, skin: bone });
    add("head", at(0.050, 1.700, 0.064), at(0.064, 1.706, 0.006), r(0.0150), r(0.0090), { soft: 0.014, skin: bone });
    add("head", at(0, 1.700, 0.066), at(0, 1.680, 0.074), r(0.036), r(0.031), { wide: 1.02, soft: 0.022, skin: bone });
    add("head", at(0, 1.728, 0.094), at(0, 1.718, 0.103), r(0.0098), r(0.0085), { soft: 0.010, skin: bone });
    add("head", at(0.0325, 1.7265, 0.094), at(0.0300, 1.7250, 0.066), r(0.0235), r(0.0200), { cut: true, soft: 0.006 });
    add("head", at(0.0075, 1.7000, 0.118), at(0.0045, 1.7080, 0.096), r(0.0085), r(0.0070), { cut: true, soft: 0.004 });
    add("head", at(0.075, 1.735, 0.030), at(0.072, 1.728, 0.018), r(0.016), r(0.014), { cut: true, soft: 0.02 });
    add("jaw", open(0.056, 1.690, 0.008), open(0.046, 1.636, 0.030), r(0.0120), r(0.0135), { soft: 0.014, skin: bone }); add("jaw", open(0.046, 1.636, 0.030), open(0.010, 1.624, 0.088), r(0.0135), r(0.0155), { soft: 0.012, skin: bone });
    add("jaw", open(0.040, 1.645, 0.060), open(0, 1.642, 0.088), r(0.0095), r(0.0105), { soft: 0.010, skin: bone });
    row("head", 6, 1); row("jaw", 6, 0.95);
    make.eye("head", at(0.0310, 1.7255, 0.060), r(0.0095), [0.1, 0, 1]);
  } else {
    const N = plan.nose, bark = face === "bark", brow = make.skin(mixed(colors.body, colors.dark, 0.3), { hair: hair * 0.3 });
    add("head", at(0, 1.755, -0.024), at(0, 1.745, 0.020), r(0.086), r(0.080), { wide: 0.92, soft: 0.04, skin, way: [0, 0.3, -1] });
    add("head", at(0.030, 1.742, 0.080), at(0.060, 1.735, 0.056), r(0.0205), r(0.0160), { soft: 0.020, skin: brow });
    add("head", at(0.050, 1.700, 0.056), at(0.058, 1.694, 0.028), r(0.0265), r(0.0240), { soft: 0.024, skin });
    add("head", at(0, 1.692, 0.056), at(0, 1.676, 0.066), r(0.044), r(0.037), { wide: 1.12, soft: 0.03, skin });
    add("head", at(0, 1.726, 0.088), at(0, 1.702, 0.104 + 0.016 * N), r(0.0125 * N ** 0.5), r(0.0175 * N), { soft: 0.014, skin }); add("head", at(0.0130 * N, 1.6985, 0.098 + 0.010 * N), at(0.0150 * N, 1.6975, 0.094 + 0.006 * N), r(0.0118 * N), r(0.0105 * N), { soft: 0.008, skin });
    add("head", at(0.0085 * N, 1.690, 0.112 + 0.012 * N), at(0.0100 * N, 1.694, 0.100 + 0.010 * N), r(0.0046 * N), r(0.0036 * N), { cut: true, soft: 0.003 });
    add("head", at(0.022, 1.6745, 0.096), at(0, 1.6765, 0.104), r(0.0105), r(0.0110), { soft: 0.008, skin: make.skin(mixed(colors.body, colors.mouth, 0.35), { hair: 0 }) });
    add("head", at(0, 1.670, 0.050), at(0, 1.668, 0.084), r(0.0200), r(0.0165), { wide: 1.5, soft: 0.006, skin: wet });
    // The jaw.
    const J = 1 + 0.12 * (plan.mass - 1);
    add("jaw", open(0.056, 1.676, 0.014), open(0.044, 1.634, 0.040), r(0.0255 * J), r(0.0255 * J), { soft: 0.02, skin, way: down }); add("jaw", open(0.040, 1.632, 0.048), open(0, 1.622, 0.084), r(0.0245 * J), r(0.0245 * J), { soft: 0.02, skin, way: down });
    add("jaw", open(0.022, 1.653, 0.094), open(0, 1.652, 0.102), r(0.0110), r(0.0115), { soft: 0.008, skin: make.skin(mixed(colors.body, colors.mouth, 0.35), { hair: 0 }) });
    add("jaw", open(0, 1.650, 0.050), open(0, 1.651, 0.082), r(0.0130), r(0.0110), { wide: 1.6, soft: 0.004, skin: wet });
    row("head", 5, 1); row("jaw", 5, 1);
    if (plan.tusks) for (const way of [1]) grow("jaw", [open(0.0300 * way, 1.650, 0.090), open(0.0385, 1.664, 0.102), open(0.0400, 1.690 + 0.016 * plan.tusks, 0.104)], r(0.0088 * plan.tusks), r(0.0010), ivory, white, { rough: 0.3 });
    if (plan.ears && !bark) {
      const e = plan.ears, root = at(0.080, 1.722, -0.008), tip: V3 = [root[0] + r(0.060 * e), root[1] + r(0.040 * e), root[2] - r(0.030 * e)];
      add("head", root, tip, r(0.0235), r(0.0060), { soft: 0.012, skin }); add("head", [root[0] + r(0.016), root[1] + r(0.004), root[2] + r(0.018)], [tip[0], tip[1], tip[2] + r(0.006)], r(0.0150), r(0.0032), { cut: true, soft: 0.006 });
    }
    const eye = at(0.0335, 1.7200, bark ? 0.0700 : 0.0800), size = r(bark ? 0.0150 : 0.0125);
    if (bark) { add("head", at(0.036, 1.722, 0.096), at(0.034, 1.719, 0.066), r(0.0250), r(0.0200), { cut: true, soft: 0.012 }); for (const [a, b] of [[[0.012, 1.738, 0.088], [0.075, 1.768, 0.050]], [[0.058, 1.700, 0.060], [0.066, 1.640, 0.044]], [[0.018, 1.790, 0.062], [0.014, 1.742, 0.090]]] as V3[][]) add("head", at(...a), at(...b), r(0.0165), r(0.0110), { soft: 0.014, skin: brow }); }
    add("head", [eye[0] + size * 0.3, eye[1], eye[2] + size * 0.9], [eye[0] + size * 0.4, eye[1], eye[2] + size * 1.6], size * 1.05, size * 1.1, { cut: true, soft: 0.006 });
    const lid = make.skin(mixed(colors.body, colors.dark, 0.55), { hair: 0 });
    for (const [y, w] of [[0.74, 0.34], [-0.78, 0.30]]) add("head", [eye[0] - size * 0.75, eye[1] + size * y * 0.75, eye[2] + size * 0.62], [eye[0] + size * 0.85, eye[1] + size * y, eye[2] + size * 0.42], size * w, size * w, { soft: size * 0.3, skin: lid });
    make.eye("head", eye, size, [0.12, 0, 1]);
  }
  crowned(plan, (x, y, z) => at(x * 1.2, 1.800 + (y - 1.0), z - 0.625), [1.15, 1, 1], S, make.hard, at(0, 1.72, 0.10));
  return box;
}

/** What it holds and wears, each in a material of its own. */
function carried(plan: BipedPlan, { up, low, arm, palm, elbow, wrist, shoulder, k }: Frame & { palm: V3; k: number }): Body["layers"] {
  const metal = new Maker({ ...plan, hair: 0, relief: plan.rust ?? 0.1 }), wood = new Maker({ ...plan, hair: 0, grain: 0.03 }), hide = new Maker({ ...plan, hair: 0, grain: 0.014 }), { weapon, armour } = plan, oak: V3 = [0.115, 0.062, 0.030], iron = plan.metal, large = plan.hands ** 0.5 * (0.6 + 0.4 * k), size = large * plan.reach;
  // The right hand holds it, upright, a little ahead. Only one side has it.
  const gripAt: V3 = [-(palm[0] - 0.020), palm[1] - 0.030 * plan.hands, palm[2] + 0.006];
  // Along its haft, `y` runs away from the hand and `z` towards its edge.
  const at = (along: number, edge = 0, side = 0): V3 => { const c = Math.cos(0.30), s = Math.sin(0.30); return [gripAt[0] + side * size, gripAt[1] + (along * s - edge * c) * size, gripAt[2] + (along * c + edge * s) * size]; };
  const one = (maker: Maker, line: V3[], ra: number, rb: number, color: V3, tip = color, more: Partial<Hard> = {}) => maker.grow("armCR", line, ra * size, rb * size, color, tip, { both: false, rough: 0.6, ...more });
  const haft = (from: number, to: number, r = 0.0145) => one(wood, [at(from), at((from + to) / 2), at(to)], r, r * 0.94, oak, oak, { rough: 0.7 });
  /** A blade between two lines. `edge` is 1 for the side that looks away from its bearer, and -1 for the other. */
  const forged = (back: [number, number][], edge: [number, number][], thick: number, ground = 0.7, flare = 1) => metal.blades.push({ bone: "armCR", back: back.map(([along, out]) => at(along, out)), edge: edge.map(([along, out]) => at(along, out)), side: [1, 0, 0], thick: thick * size, ground, flare, color: iron, relief: plan.rust ?? 0.1 });
  /** A blade with two edges: `wide` is half its width along it. */
  const double = (line: [number, number][], thick: number, ground = 0.28) => { for (const way of [1, -1]) forged(line.map(([along]) => [along, 0]), line.map(([along, wide]) => [along, wide * way]), thick, ground); };
  if (weapon === "club") {
    one(wood, [at(-0.10), at(0.20), at(0.50), at(0.74)], 0.018, 0.066, oak, shaded(oak, 0.8), { rough: 0.85, rings: 5 }); one(wood, [at(0.70), at(0.78), at(0.83)], 0.066, 0.030, shaded(oak, 0.8), shaded(oak, 0.7), { rough: 0.85 });
    for (let i = 0; i < 9; i++) { const a = 0.42 + 0.045 * i, turn = i * 2.4, r = 0.036 + 0.022 * (a - 0.3); one(metal, [at(a, Math.cos(turn) * r, Math.sin(turn) * r), at(a + 0.004, Math.cos(turn) * (r + 0.030), Math.sin(turn) * (r + 0.030)), at(a + 0.006, Math.cos(turn) * (r + 0.062), Math.sin(turn) * (r + 0.062))], 0.0125, 0.001, iron, shaded(iron, 1.3)); }
  } else if (weapon === "sword" || weapon === "dagger") {
    const long = weapon === "sword" ? 1.02 : 0.34, w = weapon === "sword" ? 0.030 : 0.021;
    one(hide, [at(-0.09), at(0), at(0.075)], 0.0135, 0.0135, [0.05, 0.028, 0.016], [0.05, 0.028, 0.016], { rings: 9 }); one(metal, [at(-0.095), at(-0.108), at(-0.124)], 0.021, 0.012, iron);
    one(metal, [at(0.085, -0.10), at(0.090, 0), at(0.085, 0.10)], 0.0125, 0.0125, iron);
    double([[0.085, w], [0.08 + long * 0.45, w * 0.94], [0.08 + long * 0.84, w * 0.78], [0.08 + long * 0.94, w * 0.48], [0.08 + long, 0.001]], 0.0058);
  } else if (weapon === "axe" || weapon === "hammer") {
    haft(-0.24, 0.66, 0.0165);
    if (weapon === "axe") {
      // A head that grips the haft, a wide blade, and a second one or a spike at its back.
      one(metal, [at(0.475), at(0.56), at(0.645)], 0.0250, 0.0250, shaded(iron, 0.8), shaded(iron, 0.8), { rough: 0.4 });
      for (const way of plan.mass >= 1.5 ? [1, -1] : [1]) forged([[0.505, 0.010 * way], [0.56, 0.010 * way], [0.615, 0.010 * way]], [[0.375, 0.150 * way], [0.445, 0.196 * way], [0.56, 0.214 * way], [0.675, 0.196 * way], [0.745, 0.150 * way]], 0.0125, 0.74, 2.1);
      if (plan.mass < 1.5) one(metal, [at(0.56, -0.02), at(0.565, -0.075), at(0.555, -0.145)], 0.0200, 0.001, iron, shaded(iron, 1.3), { flat: 0.7 });
      one(metal, [at(0.645), at(0.70), at(0.775)], 0.0185, 0.001, iron, shaded(iron, 1.3));
    } else { metal.add("armCR", at(0.62, -0.13), at(0.62, 0.13), 0.066 * size, 0.066 * size, { single: true, soft: 0.004, skin: metal.skin(iron) }); for (const e of [-0.13, 0.13]) metal.add("armCR", at(0.62, e), at(0.62, e * 1.25), 0.082 * size, 0.082 * size, { single: true, soft: 0.004, skin: metal.skin(shaded(iron, 0.8)) }); }
  } else if (weapon === "spear" || weapon === "staff" || weapon === "scythe") {
    haft(-0.70, 0.92, 0.0145);
    if (weapon === "spear") { double([[0.90, 0.012], [0.965, 0.040], [1.05, 0.032], [1.15, 0.016], [1.23, 0.001]], 0.0068, 0.2); one(metal, [at(0.84), at(0.88), at(0.93)], 0.021, 0.017, iron); }
    else if (weapon === "scythe") { one(metal, [at(0.84), at(0.885), at(0.93)], 0.0215, 0.0215, shaded(iron, 0.8), shaded(iron, 0.8), { rough: 0.4 }); forged([[0.925, 0.005], [0.985, 0.18], [0.965, 0.38], [0.875, 0.56], [0.735, 0.70]], [[0.855, 0.010], [0.890, 0.17], [0.865, 0.35], [0.800, 0.52], [0.730, 0.695]], 0.0075, 0.5); }
    else {
      // Roots that hold a light.
      for (const turn of [0, 2.1, 4.2]) one(wood, [at(0.88), at(0.97, Math.cos(turn) * 0.060, Math.sin(turn) * 0.060), at(1.06, Math.cos(turn) * 0.046, Math.sin(turn) * 0.046), at(1.10, Math.cos(turn) * 0.010, Math.sin(turn) * 0.010)], 0.0130, 0.005, oak, shaded(oak, 0.8), { rough: 0.8 });
      metal.add("armCR", at(1.00), at(1.01), 0.036 * size, 0.036 * size, { single: true, soft: 0.002, skin: metal.skin(plan.light, { glow: 3.5, relief: 0 }) });
    }
  } else if (weapon === "bow") {
    // It's held upright in the left hand.
    const p: V3 = [palm[0] - 0.018, palm[1] - 0.030 * plan.hands, palm[2] + 0.012], b = (y: number, z: number): V3 => [p[0], p[1] + y * size, p[2] + z * size];
    wood.grow("armCL", [b(-0.72, -0.16), b(-0.60, -0.02), b(-0.28, 0.045), b(0, 0.020), b(0.28, 0.045), b(0.60, -0.02), b(0.72, -0.16)], 0.0135 * size, 0.0085 * size, oak, oak, { both: false, rough: 0.6 });
    wood.grow("armCL", [b(-0.72, -0.16), b(0, -0.162), b(0.72, -0.16)], 0.0016 * size, 0.0016 * size, [0.6, 0.55, 0.45], [0.6, 0.55, 0.45], { both: false });
    // A quiver on its back.
    hide.add("chest", up([0.02, 1.16, -0.165 * k]), up([0.10, 1.46, -0.165 * k]), 0.046, 0.052, { single: true, soft: 0.004, skin: hide.skin([0.075, 0.040, 0.022]) });
    for (let i = 0; i < 6; i++) { const x = 0.085 + (i % 3) * 0.018, z = -0.150 * k - (i >> 1) * 0.014, root = up([x, 1.44, z]), end = up([x + 0.020, 1.60 + 0.012 * (i % 2), z]); wood.grow("chest", [root, mixed(root, end, 0.5), end], 0.0038, 0.0038, oak, oak, { both: false }); wood.grow("chest", [mixed(root, end, 0.66), mixed(root, end, 0.82), end], 0.0155, 0.004, [0.5, 0.06, 0.04], [0.6, 0.5, 0.4], { both: false, flat: 0.14 }); }
  }
  // A bow takes both hands.
  if (plan.shield && weapon !== "bow") {
    const c: V3 = [palm[0] + 0.050, arm(mixed(elbow, wrist, 0.62))[1], palm[2] + 0.030], r = 0.285 * large;
    for (let i = 0; i < 1; i++) wood.add("armBL", [c[0], c[1], c[2]], [c[0] + 0.006, c[1], c[2]], r, r, { single: true, wide: 0.14, soft: 0.004, skin: wood.skin(mixed(oak, plan.cloth, 0.55), { relief: 0.30 }) });
    metal.add("armBL", [c[0] + 0.030, c[1], c[2]], [c[0] + 0.050, c[1], c[2]], 0.062 * large, 0.040 * large, { single: true, soft: 0.01, skin: metal.skin(iron) });
    const ring = Array.from({ length: 17 }, (_, i): V3 => { const turn = i / 16 * Math.PI * 2; return [c[0] + 0.004, c[1] + Math.sin(turn) * r, c[2] + Math.cos(turn) * r]; });
    metal.grow("armBL", ring, 0.0165 * large, 0.0165 * large, iron, iron, { both: false });
  }
  if (armour > 0 && (plan.made === "flesh" || plan.made === "bones")) {
    // Pieces that somebody found and strapped on.
    const steel = metal.skin(iron), worn = metal.skin(shaded(iron, 0.75)), q = plan.made === "bones" ? 0.80 : k * 1.03;
    // Over each shoulder four plates, one under the other, with a rim along the lowest.
    const on = (x: number, y: number, z: number): V3 => arm([shoulder[0] + x * q, shoulder[1] + y * q, shoulder[2] + z * q]);
    for (const [i, [x, y, r, z]] of ([[-0.012, 0.034, 0.064, 0.040], [0.018, 0.008, 0.064, 0.044], [0.032, -0.030, 0.059, 0.043], [0.038, -0.068, 0.053, 0.040]] as const).entries()) metal.add("armA", on(x, y, -z), on(x, y, z), r * q, r * q, { soft: 0.003, skin: i % 2 ? worn : steel });
    metal.grow("armA", [on(0.030, -0.098, 0.082), on(0.082, -0.090, 0.046), on(0.094, -0.088, 0), on(0.082, -0.090, -0.046), on(0.030, -0.098, -0.082)], 0.0085 * q, 0.0085 * q, shaded(iron, 1.15), shaded(iron, 1.15), { rough: 0.3 });
    if (armour > 0.4) metal.grow("armA", [on(0.010, 0.085, 0), on(0.040, 0.135, 0), on(0.062, 0.190, 0)], 0.018 * q, 0.001, iron, shaded(iron, 1.3));
    if (armour > 0.4) { metal.add("armB", arm(mixed(elbow, wrist, 0.25)), arm(mixed(elbow, wrist, 0.90)), 0.054 * q, 0.042 * q, { soft: 0.004, skin: steel }); metal.add("legB", low([0.113, 0.425, 0.004]), low([0.112, 0.150, 0.002]), 0.066 * q, 0.050 * q, { soft: 0.004, skin: steel }); }
    if (armour > 0.7) metal.add("chest", up([0, 1.27, 0.012]), up([0, 1.40, 0.002]), 0.146 * q, 0.148 * q, { wide: 1.27, soft: 0.004, skin: steel });
  }
  if (plan.made === "flesh" || plan.made === "bones") {
    // A belt and a cloth that hangs from it, in front and behind.
    const q = plan.made === "bones" ? 0.88 : k * 1.05 * (1 + 0.12 * plan.fat), belt = hide.skin([0.060, 0.032, 0.018], { rough: 0.5 });
    // Around bones there's nothing for it to lie on, so it's a ring.
    if (plan.made === "bones") hide.grow("hips", Array.from({ length: 17 }, (_, i): V3 => { const turn = i / 16 * Math.PI * 2; return low([Math.sin(turn) * 0.150, 0.992 - 0.012 * Math.cos(turn), -0.005 + Math.cos(turn) * 0.116]); }), 0.0200, 0.0200, [0.060, 0.032, 0.018], [0.060, 0.032, 0.018], { both: false, rough: 0.5 });
    else hide.add("hips", low([0, 1.005, 0]), low([0, 0.975, 0]), 0.122 * q, 0.126 * q, { wide: 1.22, soft: 0.004, skin: belt });
    for (const [z, long] of [[0.112, 0.40], [-0.122, 0.46]]) {
      // Two strips that meet in the middle, each held by the leg that's next to it.
      const edge = (x: number) => Array.from({ length: 7 }, (_, i) => { const t = i / 6; return { at: low([x * q * (1 + 0.18 * t), 0.985 - long * t, z * q * (1 + 0.10 * t) + Math.sin(x * 60) * 0.008 * t]), bone: t < 0.45 ? "hips" : x < 0.02 ? "hips" : "legA" }; });
      for (const [from, to] of [[0, 0.036], [0.036, 0.072], [0.072, 0.108]]) hide.sails.push({ a: edge(from), b: edge(to), color: plan.cloth, edge: shaded(plan.cloth, 0.45), hollow: 0.06, sag: 0 });
    }
    metal.add("hips", low([0, 0.990, 0.125 * q]), low([0, 0.988, 0.130 * q]), 0.030 * q, 0.028 * q, { soft: 0.004, skin: metal.skin(shaded(iron, 0.9)) });
  }
  return ([["metal", metal], ["bark", wood], ["hide", hide]] as const).filter(([, { lumps, hard, sails, blades }]) => lumps.length + hard.length + sails.length + blades.length).map(([kind, { lumps, hard, sails, blades }]) => ({ kind, lumps, hard, sails, blades }));
}
