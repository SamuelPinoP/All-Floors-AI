import type { V3 } from "./clay";
import { mixed, shaded, type BeastPlan, type Body, type Coloured } from "./beast";
import { Maker } from "./maker";

/** A body with a hard skin and many legs: a spider, a scorpion, an ant, a beetle, a crab. */
export interface BugPlan extends Coloured {
  legs: 6 | 8 | 10;
  /** How far its legs reach, and how thick they are. */
  span: number;
  stout: number;
  /** How high it carries itself. */
  stands: number;
  /** Front body: how large, and how wide next to how long. */
  front: number;
  broad: number;
  /** Rear body: how large, how long, and how far it's raised. */
  rear: number;
  long: number;
  raised: number;
  /** How large its pincers are. */
  pincers: number;
  /** A tail over its back with a sting. */
  sting: number;
  fangs: number;
  feelers: number;
  eyes: number;
  /** A horn on its head, and how large. */
  horn: number;
  /** Shut wing cases over its rear body. */
  cased: boolean;
  ridge: BeastPlan["ridge"];
}

export function bug(plan: BugPlan): Body {
  const make = new Maker(plan), { colors, hair, stout } = plan, H = 0.34 * plan.stands, F = plan.front, W = plan.broad, R = plan.rear;
  const hull = make.skin(), pale = make.skin(colors.second), joint_ = make.skin(mixed(colors.body, colors.dark, 0.45), { hair: hair * 0.5 });
  make.joint("hips", null, [0, H, 0]);
  make.joint("chest", "hips", [0, H, 0.02]);
  // The front body carries the legs, the eyes and the mouth.
  make.add("chest", [0, H + 0.012, 0.10 * F], [0, H + 0.005, -0.06 * F], 0.122 * F, 0.105 * F, { wide: 1.08 * W, soft: 0.05, skin: hull, way: [0, 0.1, -1] });
  make.add("chest", [0, H + 0.045 * F, 0.15 * F], [0, H + 0.025 * F, 0.20 * F], 0.066 * F, 0.050 * F, { wide: 1.15 * W, soft: 0.05, skin: hull, way: [0, 0.1, -1] });
  make.add("chest", [0, H - 0.05 * F, 0.08 * F], [0, H - 0.045 * F, -0.06 * F], 0.062 * F, 0.058 * F, { wide: 1.25 * W, soft: 0.05, skin: pale });
  // The rear body hangs on a thin waist.
  const waist: V3 = [0, H + 0.02, -0.135 * F], up = plan.raised, L = 0.30 * plan.long * R, end: V3 = [0, waist[1] + Math.sin(up) * L * 1.5, waist[2] - Math.cos(up) * L * 1.5];
  make.joint("rear", "chest", waist);
  make.add("rear", [0, H + 0.018, -0.07 * F], waist, 0.044 * F, 0.034 * F, { soft: 0.03, skin: joint_ });
  const belly = (t: number): V3 => mixed(waist, end, t), tone = make.skin(mixed(colors.body, colors.second, 0.18));
  if (plan.sting) {
    // Flat plates, one over the next, which get narrower towards its tail, with pale skin under them.
    make.add("rear", belly(0.06), belly(0.90), 0.066 * R, 0.046 * R, { wide: 1.55, soft: 0.03, skin: pale, way: [0, 0.15, -1] });
    for (let i = 0; i < 6; i++) { const t = 0.04 + i * 0.150, k = [0.90, 1.02, 1.06, 1.02, 0.90, 0.70][i], from = belly(t), to = belly(t + 0.085); make.add("rear", [0, from[1] + 0.020 * R, from[2]], [0, to[1] + 0.026 * R, to[2]], 0.070 * k * R, 0.077 * k * R, { wide: 1.75, soft: 0.004, skin: tone, way: [0, 0.15, -1] }); }
  } else {
    make.add("rear", belly(0.20), belly(0.62), 0.105 * R, 0.158 * R, { wide: plan.cased ? 1.18 : 1.04, soft: 0.05, skin: tone, way: [0, 0.15, -1] });
    make.add("rear", belly(0.62), belly(0.98), 0.158 * R, 0.060 * R, { wide: plan.cased ? 1.18 : 1.04, soft: 0.04, skin: tone, way: [0, 0.15, -1] });
  }
  const tail: string[] = ["rear"];
  if (plan.cased) {
    // Two cases, with a seam between them and a ridge at their rim.
    make.add("rear", [0.07 * R, belly(0.3)[1] + 0.060 * R, belly(0.3)[2]], [0.050 * R, belly(0.85)[1] + 0.030 * R, belly(0.85)[2]], 0.118 * R, 0.088 * R, { soft: 0.004, skin: make.skin(shaded(colors.body, 1.25), { rough: plan.rough * 0.7 }), way: [0, 0.15, -1] });
    make.add("chest", [0, H + 0.065 * F, -0.01 * F], [0, H + 0.055 * F, -0.05 * F], 0.096 * F, 0.088 * F, { wide: 1.5 * W, soft: 0.008, skin: make.skin(colors.body, { rough: plan.rough * 0.7 }) });
  } else if (!plan.sting) {
    for (const x of [0.018, 0.045]) make.add("rear", [x * R, belly(0.97)[1] - 0.01, belly(0.97)[2] - 0.035 * R], [x * 1.1 * R, belly(0.97)[1], belly(0.97)[2] - 0.085 * R], 0.014 * R, 0.007 * R, { soft: 0.012, skin: joint_ });
  }
  if (plan.sting) {
    // Six links that rise over its back, and a bulb with a sting.
    const s = plan.sting, links = 7;
    let from: V3 = belly(0.95), parent = "rear";
    for (let i = 0; i < links; i++) {
      const name = `tail${i}`, turn = 0.35 + i * 0.40, to: V3 = [0, from[1] + Math.sin(turn) * 0.125 * s, from[2] - Math.cos(turn) * 0.125 * s], r = (0.050 - i * 0.0028) * s;
      make.joint(name, parent, from);
      tail.push(name);
      if (i < links - 1) make.add(name, mixed(from, to, 0.18), mixed(from, to, 0.82), r, r * 0.96, { wide: 1.12, soft: 0.010, skin: tone });
      else {
        make.add(name, mixed(from, to, 0.25), mixed(from, to, 0.60), r * 1.15, r * 1.0, { soft: 0.010, skin: make.skin(mixed(colors.body, colors.second, 0.5)) });
        const tip = (along: number, down: number): V3 => [0, to[1] + along * s * Math.sin(turn) - down * s, to[2] - along * s * Math.cos(turn)];
        make.grow(name, [mixed(from, to, 0.7), tip(0.035, 0.0), tip(0.070, 0.045), tip(0.072, 0.105)], r * 0.62, 0.0012, mixed(colors.claw, colors.dark, 0.3), colors.dark, { both: false });
      }
      from = to;
      parent = name;
    }
  }

  // Legs, in pairs from front to back, which step two by two.
  const pairs = plan.legs / 2, reach = 0.56 * plan.span;
  for (let i = 0; i < pairs; i++) {
    const t = pairs === 1 ? 0.5 : i / (pairs - 1), turn = (pairs === 3 ? [0.62, 1.52, 2.42] : plan.pincers ? [0.98, 1.42, 1.95, 2.50, 2.8] : [0.55, 1.15, 1.85, 2.55, 2.8])[i], out = Math.sin(turn), ahead = Math.cos(turn), size = (pairs === 3 ? [0.9, 0.92, 1.18] : [1.08, 0.96, 0.92, 1.16, 1])[i] * reach, r = 0.021 * stout * (1.06 - 0.1 * t);
    const root: V3 = [0.088 * F * W, H - 0.008, (0.125 - 0.215 * t) * F], hip: V3 = [root[0] + out * 0.045 * F, H + 0.012, root[2] + ahead * 0.045 * F];
    const knee: V3 = [hip[0] + out * size * 0.44, H + size * (plan.sting ? 0.30 : 0.42), hip[2] + ahead * size * 0.44], ankle: V3 = [hip[0] + out * size * 1.04, 0.105 * plan.stands + 0.02, hip[2] + ahead * size * 1.04], foot: V3 = [ankle[0] + out * size * 0.10, 0.008, ankle[2] + ahead * size * 0.10];
    const limb = `leg${i}`;
    make.pair(`${limb}a`, "chest", hip, false); make.pair(`${limb}b`, `${limb}a`, knee); make.pair(`${limb}c`, `${limb}b`, ankle); make.pair(`${limb}d`, `${limb}c`, foot);
    const shin = make.skin(mixed(colors.body, colors.dark, 0.25), { hair: hair * 0.8 }), band = make.skin(colors.second, { hair: hair * 0.7 });
    make.add("chest", root, hip, r * 1.55, r * 1.25, { soft: 0.02, skin: joint_ });
    make.add(`${limb}a`, hip, mixed(hip, knee, 0.55), r * 1.15, r * 1.42, { soft: 0.014, skin: shin });
    make.add(`${limb}a`, mixed(hip, knee, 0.55), knee, r * 1.42, r * 0.98, { soft: 0.014, skin: shin });
    make.add(`${limb}b`, knee, mixed(knee, ankle, 0.22), r * 1.02, r * 1.12, { soft: 0.008, skin: band });
    make.add(`${limb}b`, mixed(knee, ankle, 0.22), ankle, r * 1.10, r * 0.56, { soft: 0.012, skin: shin });
    make.add(`${limb}c`, ankle, foot, r * 0.58, r * 0.34, { soft: 0.008, skin: joint_ });
    make.grow(`${limb}c`, [mixed(ankle, foot, 0.85), foot, [foot[0] + out * 0.016, -0.004, foot[2] + ahead * 0.016]], r * 0.32, 0.0008, colors.claw, shaded(colors.claw, 1.5));
    for (const [side, sign] of [["L", 1], ["R", -1]] as const) { const late = (i + (sign > 0 ? 0 : 1)) % 2 ? 0.5 : 0; make.limbs.push({ upper: `${limb}a${side}`, lower: `${limb}b${side}`, end: `${limb}c${side}`, foot: `${limb}d${side}`, side: sign, fore: i < pairs / 2, steps: [late + i * 0.06, late + i * 0.03, late] }); }
  }

  // The head: jaws, fangs, feelers, pincers and eyes.
  const mouth: V3 = [0, H - 0.010 * F, 0.225 * F], J = plan.fangs;
  make.pair("fang", "chest", [0.026 * F, mouth[1] + 0.022 * F, mouth[2] - 0.01], false);
  if (J) {
    make.add("fang", [0.027 * F, mouth[1] + 0.024 * F, mouth[2] - 0.004], [0.030 * F, mouth[1] - 0.030 * F * J, mouth[2] + 0.030 * F], 0.026 * F, 0.021 * F, { soft: 0.010, skin: hull });
    make.grow("fang", [[0.030 * F, mouth[1] - 0.030 * F * J, mouth[2] + 0.034 * F], [0.033 * F, mouth[1] - 0.064 * F * J, mouth[2] + 0.042 * F], [0.018 * F, mouth[1] - 0.100 * F * J, mouth[2] + 0.020 * F]], 0.0105 * F, 0.0008, mixed(colors.claw, colors.dark, 0.5), colors.dark, { rough: 0.15 });
  }
  if (plan.feelers) for (const [x, z] of [[0.045, 0.20]]) {
    const q = plan.feelers, root: V3 = [x * F, H + 0.030 * F, z * F];
    make.pair("feeler", "chest", root, false);
    make.grow("feeler", [root, [root[0] + 0.05 * q, root[1] + 0.12 * q, root[2] + 0.10 * q], [root[0] + 0.11 * q, root[1] + 0.13 * q, root[2] + 0.25 * q], [root[0] + 0.16 * q, root[1] + 0.05 * q, root[2] + 0.36 * q]], 0.0085 * F, 0.0022, mixed(colors.body, colors.dark, 0.4), colors.dark, { rings: 22, rough: 0.5 });
  }
  if (plan.horn) make.grow("chest", [[0, H + 0.060 * F, 0.20 * F], [0, H + 0.13 * plan.horn, 0.30 * F + 0.05 * plan.horn], [0, H + 0.30 * plan.horn, 0.30 * F + 0.11 * plan.horn]], 0.030 * F, 0.004, colors.body, colors.dark, { both: false, rough: plan.rough * 0.7 });
  if (plan.pincers) {
    const c = plan.pincers, hip: V3 = [0.095 * F * W, H + 0.005, 0.165 * F], elbow: V3 = [hip[0] + 0.20 * c, H + 0.085 * c, hip[2] + 0.10 * c], wrist: V3 = [elbow[0] - 0.015 * c, H + 0.055 * c, elbow[2] + 0.20 * c], palm: V3 = [wrist[0] - 0.030 * c, wrist[1] - 0.004, wrist[2] + 0.115 * c];
    make.pair("claw0", "chest", hip, false); make.pair("claw1", "claw0", elbow); make.pair("claw2", "claw1", wrist); make.pair("claw3", "claw2", [palm[0] - 0.022 * c, palm[1], palm[2] - 0.010 * c]);
    make.add("claw0", hip, elbow, 0.030 * c, 0.036 * c, { soft: 0.02, skin: hull }); make.add("claw1", elbow, wrist, 0.036 * c, 0.032 * c, { soft: 0.012, skin: hull });
    make.add("claw2", mixed(wrist, palm, 0.25), palm, 0.050 * c, 0.062 * c, { wide: 1.15, soft: 0.014, skin: hull });
    const finger = mixed(colors.body, colors.dark, 0.35);
    make.grow("claw2", [[palm[0] + 0.030 * c, palm[1], palm[2] + 0.020 * c], [palm[0] + 0.058 * c, palm[1], palm[2] + 0.095 * c], [palm[0] + 0.022 * c, palm[1] - 0.006, palm[2] + 0.190 * c]], 0.034 * c, 0.003, colors.body, finger, { rough: plan.rough });
    make.grow("claw3", [[palm[0] - 0.026 * c, palm[1], palm[2] + 0.010 * c], [palm[0] - 0.052 * c, palm[1], palm[2] + 0.080 * c], [palm[0] + 0.004 * c, palm[1] - 0.006, palm[2] + 0.175 * c]], 0.027 * c, 0.003, colors.body, finger, { rough: plan.rough });
  }
  const spots: [V3, number][] = [[[0.022, 0.062, 0.232], 0.0165], [[0.050, 0.064, 0.212], 0.0115], [[0.030, 0.090, 0.200], 0.0098], [[0.062, 0.088, 0.172], 0.0090]];
  for (const [[x, y, z], r] of spots.slice(0, Math.max(1, Math.round(plan.eyes / 2)))) make.eye("chest", [x * F * W, H + y * F, z * F], r * F * (plan.eyes <= 2 ? 1.6 : 1), [x * 9, 0.35, 0.9]);
  const ridge: Body["ridge"] = plan.ridge ? { chain: ["chest", ...tail.slice(0, -1)], size: plan.ridge.size * 0.9, kind: plan.ridge.kind, color: colors.body, tip: shaded(colors.second, 1.15), along: [0.7, 1, 0.45] } : null;
  return make.body({ ridge, head: [[-0.17 * F * W - 0.02, H - 0.11 * F, 0.06 * F], [0.17 * F * W + 0.02, H + 0.17 * F, 0.31 * F]], tail, tall: Math.max(H + 0.17 * F, ...make.joints.filter(({ name }) => /^leg\db/.test(name)).map(({ at }) => at[1])), belly: H, stance: "bug" });
}
