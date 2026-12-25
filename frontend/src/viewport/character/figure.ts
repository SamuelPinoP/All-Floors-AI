import { ball, block, carve, join, limb, mesh, mirrored, ring, squash, type Shape, type V3 } from "./sculpt";

/** How one person looks. Colours are ordinary web colours. */
export interface Look {
  skin: string; lips: string; hair: string; eyes: string;
  jacket: string; trim: string; shirt: string; trousers: string; boots: string; pack: string;
  hairstyle: "tousled" | "bun";
  /** A backpack, or a scarf in the trim colour. */
  carries: "pack" | "scarf";
  /** 1 is an average build. */
  build: number;
}

export const EXPLORER: Look = {
  skin: "#c98d68", lips: "#a65f4d", hair: "#3a2418", eyes: "#4d7a8c", jacket: "#2f6f78", trim: "#d98e3f", shirt: "#e7dcc6",
  trousers: "#4a4338", boots: "#5a3a24", pack: "#8a6236", hairstyle: "tousled", carries: "pack", build: 1,
};
export const GUIDE: Look = {
  skin: "#8d5a3c", lips: "#7a3f37", hair: "#1d1512", eyes: "#5a3b22", jacket: "#b5482f", trim: "#efd9a7", shirt: "#f2e8d5",
  trousers: "#2f3a4d", boots: "#33261e", pack: "#6b4a2c", hairstyle: "bun", carries: "scarf", build: 0.93,
};

/** Joints, as metres from the ground with the person facing +z and arms held away from the body. */
export const JOINTS = {
  hips: [0, 0.95, 0], spine: [0, 1.08, 0], chest: [0, 1.26, -0.012], neck: [0, 1.495, -0.018], head: [0, 1.575, -0.004],
  armL: [0.166, 1.440, -0.016], foreL: [0.326, 1.208, -0.016], handL: [0.446, 0.992, 0.012],
  armR: [-0.166, 1.440, -0.016], foreR: [-0.326, 1.208, -0.016], handR: [-0.446, 0.992, 0.012],
  legL: [0.092, 0.925, 0], shinL: [0.100, 0.505, 0.010], footL: [0.103, 0.092, -0.018],
  legR: [-0.092, 0.925, 0], shinR: [-0.100, 0.505, 0.010], footR: [-0.103, 0.092, -0.018],
} satisfies Record<string, V3>;
export type JointName = keyof typeof JOINTS;
export const PARENTS: Record<JointName, JointName | null> = {
  hips: null, spine: "hips", chest: "spine", neck: "chest", head: "neck", armL: "chest", foreL: "armL", handL: "foreL",
  armR: "chest", foreR: "armR", handR: "foreR", legL: "hips", shinL: "legL", footL: "shinL", legR: "hips", shinR: "legR", footR: "shinR",
};
export const JOINT_NAMES = Object.keys(JOINTS) as JointName[];

/** Red, green and blue as amounts of light. */
type Tone = readonly [number, number, number];
type Weights = [JointName, number][];
/** What a point is made of, which decides how it shines: skin, cloth, leather, hair or eye. */
const STUFF = { skin: 0, cloth: 1, leather: 2, hair: 3, eye: 4 };
interface Part {
  shape: Shape; low: V3; high: V3; cell: number;
  paint: (x: number, y: number, z: number) => [Tone, number];
  bones: (x: number, y: number, z: number) => Weights;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const tone = (hex: string, light = 1): Tone => {
  const channel = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * light;
  };
  return [channel(1), channel(3), channel(5)];
};
const lit = (of: Tone, light: number): Tone => [of[0] * light, of[1] * light, of[2] * light];
const blend = (a: Tone, b: Tone, t: number): Tone => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const between = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** How far along the line from a to b a point lies: 0 at a, 1 at b. */
const along = (a: V3, b: V3, x: number, y: number, z: number) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  return ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz);
};

function spineBones(y: number): Weights {
  if (y < 1.08) { const t = ease(0.96, 1.08, y); return [["hips", 1 - t], ["spine", t]]; }
  const t = ease(1.10, 1.26, y);
  return [["spine", 1 - t], ["chest", t]];
}

function armBones(x: number, y: number, z: number): Weights {
  const side = x > 0 ? "L" : "R", ax = Math.abs(x), { armL, foreL, handL } = JOINTS;
  const upper = along(armL, foreL, ax, y, z), lower = along(foreL, handL, ax, y, z);
  const elbow = ease(-0.14, 0.14, lower), wrist = ease(0.86, 1.08, lower);
  // The line between the sleeve and the side of the chest runs outwards as it goes down.
  const shoulder = ease(-0.10, 0.36, upper) * ease(-0.030, 0.040, ax - 0.152 - Math.max(0, 1.440 - y) * 0.40);
  const body = spineBones(y).map(([name, weight]) => [name, weight * (1 - shoulder)] as [JointName, number]);
  return [...body, [`arm${side}`, shoulder * (1 - elbow)], [`fore${side}`, shoulder * elbow * (1 - wrist)], [`hand${side}`, shoulder * elbow * wrist]];
}

function legBones(x: number, y: number, z: number): Weights {
  const side = x > 0 ? "L" : "R", ax = Math.abs(x), { shinL, footL } = JOINTS;
  const hip = ease(0.96, 0.80, y) * mix(0.5, 1, ease(0, 0.035, ax)), knee = ease(-0.13, 0.13, along(shinL, footL, ax, y, z));
  const other = side === "L" ? "R" : "L", shared = hip * (1 - ease(0, 0.03, ax)) * 0.5;
  return [["hips", 1 - hip], [`leg${side}`, (hip - shared) * (1 - knee)], [`leg${other}`, shared * (1 - knee)], [`shin${side}`, hip * knee]];
}

function parts(look: Look): Part[] {
  const J = JOINTS, b = look.build, both = (shape: Shape) => mirrored(shape);

  // Head and neck
  const eye: V3 = [0.0315, 1.649, 0.0755], eyeball = 0.0128;
  const lid = carve(ball(eye, [0.0152, 0.0144, 0.0143]), block([0.0315, 1.6478, 0.0905], [0.0140, 0.0060, 0.014], 0.0055), 0.0022);
  const face = join(0.030,
    ball([0, 1.676, -0.008], [0.0765, 0.0935, 0.0935]),
    limb([0, 1.612, 0.018], [0, 1.564, 0.056], 0.0530, 0.0250),
    both(ball([0.037, 1.614, 0.043], [0.025, 0.026, 0.029])),
  );
  const brow = both(limb([0.014, 1.6665, 0.0820], [0.048, 1.6680, 0.0640], 0.0085, 0.0075));
  const nose = join(0.010, limb([0, 1.655, 0.0870], [0, 1.622, 0.1015], 0.0066, 0.0098), both(ball([0.0092, 1.6185, 0.0930], [0.0068, 0.0060, 0.0085])));
  const sockets = both(ball([0.0320, 1.6490, 0.0960], [0.0200, 0.0125, 0.0190]));
  const lips = join(0.003, both(limb([0, 1.5862, 0.0805], [0.0205, 1.5872, 0.0700], 0.0044, 0.0018)), both(limb([0, 1.5778, 0.0790], [0.0160, 1.5815, 0.0720], 0.0056, 0.0024)));
  const ear = both(carve(ball([0.0790, 1.640, -0.010], [0.0105, 0.0290, 0.0185]), ball([0.0890, 1.643, -0.004], [0.0070, 0.0170, 0.0100]), 0.004));
  const skull = join(0.006, carve(join(0.014, face, brow), sockets, 0.012), both(lid), ear);
  const neck = limb([0, 1.46, -0.020], [0, 1.600, -0.012], 0.0530, 0.0480);
  const head = join(0.022, join(0.009, join(0.012, skull, nose), lips), neck);
  const skin = tone(look.skin), lip = tone(look.lips), blush = blend(skin, tone("#c4563f"), 0.28);
  const headPart: Part = {
    shape: head, low: [-0.10, 1.45, -0.11], high: [0.10, 1.785, 0.125], cell: 0.0045,
    paint: (x, y, z) => {
      const mouth = Math.max(0, 1 - Math.hypot(x / 0.0225, (y - 1.5828) / 0.0088)) * ease(0.066, 0.074, z);
      const cheek = Math.max(0, 1 - Math.hypot((Math.abs(x) - 0.043) / 0.026, (y - 1.610) / 0.022)) * ease(0.02, 0.05, z);
      const tip = Math.max(0, 1 - Math.hypot(x / 0.016, (y - 1.622) / 0.014, (z - 0.108) / 0.02));
      return [blend(blend(skin, blush, Math.min(1, cheek * 1.1 + tip * 0.7)), lip, Math.min(1, mouth * 1.7)), STUFF.skin];
    },
    bones: (_x, y) => { const t = ease(1.535, 1.590, y), low = ease(1.46, 1.515, y); return [["chest", (1 - t) * (1 - low)], ["neck", (1 - t) * low], ["head", t]]; },
  };
  const white = tone("#ece8e2"), iris = tone(look.eyes), pupil = tone("#0c0a0a");
  const eyesPart: Part = {
    shape: both(ball(eye, [eyeball, eyeball, eyeball])), low: [-0.048, 1.632, 0.06], high: [0.048, 1.666, 0.092], cell: 0.0024,
    paint: (x, y, z) => {
      const off = Math.hypot(Math.abs(x) - eye[0], y - eye[1] - 0.0005) / eyeball;
      return [z < eye[2] ? white : off < 0.27 ? pupil : off < 0.60 ? lit(iris, off > 0.53 ? 0.4 : 0.75 + off * 0.8) : white, STUFF.eye];
    },
    bones: () => [["head", 1]],
  };

  // Hair
  const locks: Shape[] = [];
  const lock = (a: V3, m: V3, c: V3, ra: number, rb: number) => locks.push(limb(a, m, ra, (ra + rb) / 2), limb(m, c, (ra + rb) / 2, rb));
  if (look.hairstyle === "tousled") {
    for (let i = 0; i < 9; i++) {
      const t = i / 8, x = mix(-0.062, 0.066, t), wave = Math.sin(i * 2.7) * 0.007;
      lock([x * 0.62 - 0.014, 1.768 + wave, 0.022], [x * 0.94 + 0.006, 1.790 - Math.abs(x) * 0.30 + wave * 1.6, 0.066], [x * 1.05 + 0.026, 1.738 - Math.abs(x) * 0.36 + wave * 2.2, 0.098 - Math.abs(x) * 0.42], 0.0190, 0.0040);
    }
    for (let i = 0; i < 12; i++) {
      const angle = i / 12 * Math.PI * 2, back = Math.max(0, -Math.cos(angle)), rise = Math.sin(i * 3.3) * 0.010;
      lock([Math.sin(angle) * 0.026, 1.776, Math.cos(angle) * 0.026 - 0.012], [Math.sin(angle) * 0.062, 1.784 + rise * 1.3, Math.cos(angle) * 0.062 - 0.018],
        [Math.sin(angle + 0.45) * 0.098, 1.728 - back * 0.03 + rise * 1.6, Math.cos(angle + 0.45) * 0.098 - 0.018], 0.0210, 0.0042);
    }
    for (let i = 0; i < 9; i++) {
      const angle = mix(-1.35, 1.35, i / 8) + Math.PI, dip = Math.sin(i * 1.9) * 0.008;
      lock([Math.sin(angle) * 0.080, 1.700, Math.cos(angle) * 0.088 - 0.012], [Math.sin(angle) * 0.089, 1.640 + dip, Math.cos(angle) * 0.098 - 0.012],
        [Math.sin(angle) * 0.075, 1.565 + dip + Math.abs(i - 4) * 0.006, Math.cos(angle) * 0.086 - 0.020], 0.0200, 0.0050);
    }
    for (const side of [-1, 1]) lock([side * 0.079, 1.690, 0.024], [side * 0.083, 1.652, 0.022], [side * 0.080, 1.612, 0.016], 0.0110, 0.0030);
  } else {
    for (let i = 0; i < 13; i++) {
      const angle = mix(-1.9, 1.9, i / 12);
      lock([Math.sin(angle) * 0.076, 1.712 + Math.cos(angle) * 0.032, Math.cos(angle) * 0.076 - 0.004], [Math.sin(angle) * 0.060, 1.762, Math.cos(angle) * 0.040 - 0.030], [0, 1.758, -0.088], 0.0125, 0.0165);
    }
    locks.push(ball([0, 1.782, -0.092], [0.046, 0.043, 0.044]), ring([0, 1.768, -0.084], 0.030, 0.030, 0.003, 0.007));
    for (const side of [-1, 1]) lock([side * 0.070, 1.715, 0.050], [side * 0.082, 1.660, 0.040], [side * 0.077, 1.590, 0.034], 0.0075, 0.0022);
  }
  const cap = carve(ball([0, 1.682, -0.014], [0.0850, 0.0985, 0.1000]),
    join(0.02, block([0, 1.612, 0.082], [0.066, 0.096, 0.072], 0.03), both(block([0.088, 1.612, 0.020], [0.035, 0.052, 0.044], 0.02)), block([0, 1.52, 0], [0.2, 0.052, 0.2], 0.01)), 0.012);
  const hairShape = join(0.012, cap, ...locks);
  const eyebrows = both(join(0.004, limb([0.0165, 1.6700, 0.0905], [0.0340, 1.6748, 0.0842], 0.0034, 0.0034), limb([0.0340, 1.6748, 0.0842], [0.0500, 1.6690, 0.0695], 0.0034, 0.0016)));
  const lashes = both(limb([0.0200, 1.6570, 0.0885], [0.0445, 1.6560, 0.0815], 0.0014, 0.0018));
  const hair = tone(look.hair), tips = blend(hair, tone("#a9713c"), 0.30);
  const hairPart: Part = {
    shape: hairShape, low: [-0.125, 1.53, -0.150], high: [0.125, 1.838, 0.125], cell: 0.0058,
    paint: (x, y, z) => {
      const strand = Math.sin(Math.atan2(x, z + 0.01) * 46 + y * 60) * 0.5 + 0.5;
      return [lit(blend(hair, tips, strand * 0.55 * ease(1.62, 1.78, y)), 0.82 + strand * 0.30), STUFF.hair];
    },
    bones: () => [["head", 1]],
  };
  const browPart: Part = { shape: (x, y, z) => Math.min(eyebrows(x, y, z), lashes(x, y, z)), low: [-0.056, 1.648, 0.060], high: [0.056, 1.686, 0.100], cell: 0.0022, paint: () => [lit(hair, 0.8), STUFF.hair], bones: () => [["head", 1]] };

  // Jacket, shirt and hands
  const elbow = J.foreL, wrist = between(J.foreL, J.handL, 0.93);
  const torso = join(0.05,
    squash(limb([0, 1.02, 0.002], [0, 1.335, -0.010], 0.132 * b, 0.158 * b), 0.74),
    both(limb([0.030, 1.448, -0.024], [0.140, 1.424, -0.020], 0.066 * b, 0.060 * b)),
    both(ball([0.070, 1.335, 0.052], [0.072, 0.066, 0.045])),
  );
  const sleeve = join(0.018, limb(J.armL, elbow, 0.060 * b, 0.049 * b), limb(elbow, wrist, 0.050 * b, 0.041), limb(between(J.foreL, J.handL, 0.80), wrist, 0.0445, 0.0465));
  const hem = squash(limb([0, 0.915, 0.002], [0, 1.06, 0], 0.176 * b, 0.142 * b), 0.80);
  // Creases where cloth bends or bunches up.
  const crease = (x: number, y: number, z: number) => {
    const arm = along(J.armL, J.foreL, Math.abs(x), y, z), near = Math.exp(-((arm - 1) ** 2) * 14) * ease(0.24, 0.30, Math.abs(x));
    return near * Math.sin(arm * 46 + z * 40) * 0.0026 + ease(1.16, 1.04, y) * ease(0.24, 0.16, Math.abs(x)) * Math.sin(y * 105 + Math.sin(x * 26) * 1.6) * 0.0030;
  };
  const collar = carve(ring([0, 1.512, -0.012], 0.066, 0.064, 0.022, 0.0125), block([0, 1.53, 0.075], [0.028, 0.06, 0.05], 0.012), 0.012);
  const jacketBase = join(0.012, join(0.032, join(0.030, torso, hem), both(sleeve)), collar);
  const jacketShape: Shape = (x, y, z) => Math.max(jacketBase(x, y, z) + crease(x, y, z), 0.905 - y, ball([0, 1.60, 0.035], [0.058, 0.135, 0.066])(x, y, z) * -1);
  const jacket = tone(look.jacket), trim = tone(look.trim), dark = lit(jacket, 0.62);
  const jacketPart: Part = {
    shape: jacketShape, low: [-0.53, 0.89, -0.20], high: [0.53, 1.56, 0.20], cell: 0.0115,
    paint: (x, y, z) => {
      const ax = Math.abs(x), cuff = along(J.foreL, J.handL, ax, y, z), arm = along(J.armL, J.foreL, ax, y, z);
      // Edges are as soft as the points are far apart, or they would come out jagged.
      const band = (from: number, to: number, value: number, soft: number) => ease(from - soft, from + soft, value) * (1 - ease(to - soft, to + soft, value));
      let paint = blend(jacket, dark, Math.max(ease(0.955, 0.940, y), ease(0.77, 0.82, cuff) * ease(0.27, 0.30, ax), ease(1.366, 1.382, y) * ease(0.20, 0.17, ax)));
      paint = blend(paint, trim, Math.max(band(0.32, 0.43, arm, 0.022) * ease(0.17, 0.20, ax), ease(1.480, 1.492, y) * ease(0.11, 0.095, ax)));
      return [blend(paint, lit(trim, 0.5), ease(0.013, 0.004, ax) * ease(0.02, 0.05, z)), STUFF.cloth];
    },
    bones: (x, y, z) => {
      if (y > 0.99) return armBones(x, y, z);
      const side = x > 0 ? "L" : "R", swing = ease(0.99, 0.90, y) * 0.42 * ease(0, 0.06, Math.abs(x));
      return Math.abs(x) > 0.3 ? armBones(x, y, z) : [["hips", 1 - swing], [`leg${side}`, swing]];
    },
  };
  const shirt = tone(look.shirt);
  const shirtPart: Part = {
    shape: join(0.02, limb([0, 1.40, 0.000], [0, 1.488, -0.008], 0.085, 0.062), ring([0, 1.492, -0.012], 0.051, 0.052, 0.004, 0.008)), low: [-0.10, 1.38, -0.10], high: [0.10, 1.515, 0.10], cell: 0.009,
    paint: () => [shirt, STUFF.cloth], bones: (_x, y) => { const t = ease(1.46, 1.52, y) * 0.6; return [["chest", 1 - t], ["neck", t]]; },
  };
  const hand = J.handL, way: V3 = [0.42, -0.90, 0.10], palmEnd: V3 = [hand[0] + way[0] * 0.075, hand[1] + way[1] * 0.075, hand[2] + way[2] * 0.075];
  const fingers: Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const spread = (i - 1.5) * 0.0165, long = [0.064, 0.073, 0.069, 0.054][i], root: V3 = [palmEnd[0] - 0.004, palmEnd[1] + 0.004, palmEnd[2] + spread];
    const middle: V3 = [root[0] + 0.012, root[1] - long * 0.55, root[2] + spread * 0.12], end: V3 = [middle[0] - 0.012, middle[1] - long * 0.46, middle[2] + spread * 0.05];
    fingers.push(limb(root, middle, 0.0086, 0.0078), limb(middle, end, 0.0078, 0.0062));
  }
  const thumb: V3 = [hand[0] + 0.012, hand[1] - 0.030, hand[2] + 0.028];
  const handShape = both(join(0.007, squash(limb([hand[0] - 0.012, hand[1] + 0.03, hand[2]], hand, 0.030, 0.027), 0.92, hand[2]),
    join(0.02, limb([hand[0] + 0.008, hand[1] - 0.02, hand[2] - 0.016], [palmEnd[0], palmEnd[1], palmEnd[2] - 0.020], 0.0165, 0.0130), limb([hand[0] + 0.008, hand[1] - 0.02, hand[2] + 0.014], [palmEnd[0], palmEnd[1], palmEnd[2] + 0.020], 0.0165, 0.0130)),
    limb(thumb, [thumb[0] + 0.004, thumb[1] - 0.030, thumb[2] + 0.022], 0.0125, 0.0100), limb([thumb[0] + 0.004, thumb[1] - 0.030, thumb[2] + 0.022], [thumb[0] - 0.002, thumb[1] - 0.056, thumb[2] + 0.027], 0.0098, 0.0074), ...fingers));
  const glove = tone(look.boots, 0.9);
  const handPart = (side: 1 | -1): Part => ({
    shape: handShape, low: side > 0 ? [0.385, 0.825, -0.05] : [-0.545, 0.825, -0.05], high: side > 0 ? [0.545, 1.035, 0.085] : [-0.385, 1.035, 0.085], cell: 0.0058,
    paint: (_x, y) => y > palmEnd[1] - 0.026 ? [glove, STUFF.leather] : [skin, STUFF.skin],
    bones: (x, y, z) => armBones(x, y, z).slice(-2) as Weights,
  });

  // Trousers and boots
  const thigh = limb(J.legL, J.shinL, 0.088 * b, 0.063 * b), calf = join(0.02, limb(J.shinL, [0.103, 0.17, -0.014], 0.061 * b, 0.050), ball([0.103, 0.39, -0.022], [0.052 * b, 0.10, 0.056 * b]));
  const trousersBase = join(0.035, squash(limb([-0.042, 0.940, 0], [0.042, 0.940, 0], 0.102 * b, 0.102 * b), 0.95), both(join(0.03, thigh, calf)));
  const trousersShape: Shape = (x, y, z) => trousersBase(x, y, z) + Math.exp(-((y - 0.50) ** 2) * 130) * Math.sin(y * 150 + x * 30) * 0.0026
    + ease(0.34, 0.20, y) * Math.sin(y * 118 + z * 30) * 0.0042;
  const trousers = tone(look.trousers), seam = lit(trousers, 0.72);
  const trousersPart: Part = {
    shape: trousersShape, low: [-0.22, 0.13, -0.16], high: [0.22, 1.05, 0.16], cell: 0.0115,
    paint: (x, y, z) => {
      const ax = Math.abs(x);
      const knee = ease(0.425, 0.445, y) * (1 - ease(0.585, 0.605, y)) * ease(0.01, 0.03, z);
      return [blend(trousers, seam, Math.max(knee, ease(0.013, 0.004, Math.abs(z + 0.002)) * ease(0.12, 0.14, ax))), STUFF.cloth];
    },
    bones: legBones,
  };
  const boot = join(0.022, limb([0.103, 0.250, -0.016], [0.103, 0.075, -0.018], 0.0600, 0.0500), limb([0.103, 0.052, -0.046], [0.109, 0.044, 0.112], 0.0440, 0.0410), ball([0.106, 0.075, 0.045], [0.042, 0.042, 0.070]));
  const bootTop = ring([0.103, 0.246, -0.016], 0.060, 0.060, 0.010, 0.0085), sole = join(0.01, block([0.104, 0.015, -0.034], [0.043, 0.015, 0.050], 0.012), block([0.109, 0.014, 0.082], [0.049, 0.014, 0.074], 0.013));
  const laces = [0, 1, 2, 3].map((i) => limb([0.078, 0.105 + i * 0.030, 0.050 - i * 0.012], [0.130, 0.105 + i * 0.030, 0.050 - i * 0.012], 0.0042, 0.0042));
  const bootShape = both((x, y, z) => Math.min(Math.max(join(0.008, boot, bootTop)(x, y, z), 0.010 - y, y - 0.262), sole(x, y, z), ...laces.map((lace) => lace(x, y, z))));
  const leather = tone(look.boots), rubber = tone("#1f1b18"), string = tone(look.trim, 0.8);
  const bootPart = (side: 1 | -1): Part => ({
    shape: bootShape, low: side > 0 ? [0.03, -0.01, -0.12] : [-0.18, -0.01, -0.12], high: side > 0 ? [0.18, 0.275, 0.18] : [-0.03, 0.275, 0.18], cell: 0.0085,
    paint: (x, y, z) => {
      if (y < 0.029) return [rubber, STUFF.leather];
      if (laces.some((lace) => lace(Math.abs(x), y, z) < 0.0025)) return [string, STUFF.cloth];
      return [y > 0.232 ? lit(leather, 1.35) : z > 0.118 ? lit(leather, 0.7) : leather, STUFF.leather];
    },
    bones: (x, y) => { const name = x > 0 ? "L" : "R", t = ease(0.155, 0.085, y); return [[`shin${name}`, 1 - t], [`foot${name}`, t]]; },
  });

  // What they carry
  const pack = tone(look.pack), packDark = lit(pack, 0.55), chestOnly = (): Weights => [["chest", 1]];
  const strapPath: V3[] = [[0.078, 1.462, -0.110], [0.084, 1.508, -0.040], [0.088, 1.482, 0.044], [0.094, 1.390, 0.093], [0.104, 1.250, 0.096], [0.128, 1.135, 0.052], [0.132, 1.105, -0.060]];
  const strap = both((x, y, z) => {
    let best = 1;
    for (let i = 1; i < strapPath.length; i++) best = Math.min(best, limb(strapPath[i - 1], strapPath[i], 0.0125, 0.0125)(x, y, z));
    return best;
  });
  const bag = join(0.012, block([0, 1.265, -0.192], [0.132, 0.178, 0.076], 0.048), block([0, 1.425, -0.190], [0.140, 0.048, 0.086], 0.034), block([0, 1.215, -0.268], [0.092, 0.085, 0.026], 0.022));
  const roll = join(0.004, limb([-0.165, 1.048, -0.190], [0.165, 1.048, -0.190], 0.058, 0.058));
  const buckles = both((x, y, z) => Math.min(block([0.062, 1.27, -0.282], [0.011, 0.15, 0.010], 0.005)(x, y, z), Math.hypot(Math.max(0, Math.abs(x - 0.085) - 0.010), Math.hypot(y - 1.048, z + 0.190) - 0.0605) - 0.003));
  const packPart: Part = {
    shape: (x, y, z) => Math.min(bag(x, y, z), roll(x, y, z), buckles(x, y, z)), low: [-0.24, 0.97, -0.32], high: [0.24, 1.50, -0.08], cell: 0.0105,
    paint: (x, y, z) => buckles(x, y, z) < 0.003 ? [packDark, STUFF.leather] : roll(x, y, z) < 0.004 ? [blend(trim, shirt, 0.35), STUFF.cloth] : y > 1.385 ? [lit(pack, 0.82), STUFF.leather] : [pack, STUFF.cloth],
    bones: chestOnly,
  };
  const strapPart: Part = { shape: strap, low: [-0.17, 1.08, -0.14], high: [0.17, 1.545, 0.135], cell: 0.0085, paint: () => [packDark, STUFF.leather], bones: (_x, y) => spineBones(y) };
  const folds = (x: number, y: number, z: number) => Math.sin(Math.atan2(x, z) * 7 + y * 90) * 0.0045;
  const scarfShape = join(0.02, ring([0, 1.505, -0.008], 0.082, 0.082, 0.016, 0.030), ring([0, 1.472, 0.004], 0.098, 0.092, 0.006, 0.026), limb([0.045, 1.455, 0.095], [0.062, 1.255, 0.142], 0.030, 0.034));
  const scarfPart: Part = {
    shape: (x, y, z) => scarfShape(x, y, z) + folds(x, y, z), low: [-0.16, 1.20, -0.14], high: [0.16, 1.57, 0.19], cell: 0.0095,
    paint: (_x, y) => [blend(trim, lit(jacket, 0.8), ease(0.45, 0.85, Math.sin(y * 150))), STUFF.cloth], bones: (_x, y) => { const t = ease(1.45, 1.53, y) * 0.7; return [["chest", 1 - t], ["neck", t]]; },
  };

  return [headPart, eyesPart, hairPart, browPart, jacketPart, shirtPart, handPart(1), handPart(-1), trousersPart, bootPart(1), bootPart(-1),
    ...(look.carries === "pack" ? [packPart, strapPart] : [scarfPart])];
}

/** A person as plain numbers, ready to hand from a worker to the page. */
export interface Figure {
  position: Float32Array; normal: Float32Array; color: Float32Array; stuff: Float32Array;
  skinIndex: Uint16Array; skinWeight: Float32Array; index: Uint32Array;
}

/** Model a person: one mesh with colours, bone weights and soft shading in its folds. `coarse` above 1 saves triangles. */
export function sculptFigure(look: Look, coarse = 1): Figure {
  const list = parts(look), position: number[] = [], normal: number[] = [], color: number[] = [], stuff: number[] = [], index: number[] = [];
  const skinIndex: number[] = [], skinWeight: number[] = [];
  // Eyes and brows are too small to put anything in shadow.
  const solid = list.filter((_, i) => i !== 1 && i !== 3);
  const nearest = (x: number, y: number, z: number) => {
    let best = 1;
    for (const { shape, low, high } of solid) {
      const gap = Math.max(low[0] - x, x - high[0], low[1] - y, y - high[1], low[2] - z, z - high[2]);
      if (gap < best) best = Math.min(best, shape(x, y, z));
    }
    return best;
  };
  for (const part of list) {
    const clay = mesh(part.shape, part.low, part.high, part.cell * coarse), start = position.length / 3;
    for (let i = 0; i < clay.positions.length; i += 3) {
      const x = clay.positions[i], y = clay.positions[i + 1], z = clay.positions[i + 2];
      const nx = clay.normals[i], ny = clay.normals[i + 1], nz = clay.normals[i + 2];
      position.push(x, y, z);
      normal.push(nx, ny, nz);
      let open = 0;
      for (const [reach, share] of [[0.018, 0.40], [0.05, 0.35], [0.11, 0.25]]) open += share * Math.min(1, Math.max(0, nearest(x + nx * reach, y + ny * reach, z + nz * reach) / reach));
      const [paint, kind] = part.paint(x, y, z);
      color.push(...lit(paint, mix(0.36, 1, Math.min(1, open * 1.12))));
      stuff.push(kind);
      const bones = part.bones(x, y, z).filter(([, weight]) => weight > 0.002).sort((a, b) => b[1] - a[1]).slice(0, 4), total = bones.reduce((sum, [, weight]) => sum + weight, 0) || 1;
      for (let k = 0; k < 4; k++) {
        skinIndex.push(bones[k] ? JOINT_NAMES.indexOf(bones[k][0]) : 0);
        skinWeight.push(bones[k] ? bones[k][1] / total : 0);
      }
    }
    for (const value of clay.indices) index.push(value + start);
  }
  return {
    position: Float32Array.from(position), normal: Float32Array.from(normal), color: Float32Array.from(color), stuff: Float32Array.from(stuff),
    skinIndex: Uint16Array.from(skinIndex), skinWeight: Float32Array.from(skinWeight), index: Uint32Array.from(index),
  };
}
