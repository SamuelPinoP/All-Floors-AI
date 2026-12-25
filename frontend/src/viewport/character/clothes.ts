import type { Look } from "./look";
import { ball, block, carve, inside, join, limb, mirrored, ring, squash, type Shape, type V3 } from "./sculpt";
import { along, armBones, between, blend, ease, JOINTS, legBones, lit, mix, skirtBones, spineBones, STUFF, tone, type Part, type Weights } from "./skeleton";

const J = JOINTS, WRIST = between(J.foreL, J.handL, 0.93);
const both = (shape: Shape) => mirrored(shape);
/** Edges are as soft as the points are far apart, or they would come out jagged. */
const band = (from: number, to: number, value: number, soft: number) => ease(from - soft, from + soft, value) * (1 - ease(to - soft, to + soft, value));
/** Where sleeves begin: a little below the joint, so that shoulders slope. */
const SHOULDER: V3 = [0.158, 1.416, -0.016];
const above = (height: number): Shape => (_x, y) => height - y;
const below = (height: number): Shape => (_x, y) => y - height;

function torso(look: Look, ease = 0): Shape {
  const b = look.build;
  if (look.body === "man") {
    return join(0.05,
      squash(limb([0, 1.02, 0.002], [0, 1.335, -0.010], 0.132 * b - ease, 0.158 * b - ease), 0.74),
      both(limb([0.030, 1.446, -0.024], [0.138, 1.412, -0.020], 0.064 * b - ease, 0.056 * b - ease)),
      both(ball([0.070, 1.335, 0.052], [0.072, 0.066, 0.045])),
    );
  }
  return join(0.05,
    squash(limb([0, 1.00, 0.002], [0, 1.110, 0], 0.138 * b - ease, 0.120 * b - ease), 0.76),
    squash(limb([0, 1.110, 0], [0, 1.340, -0.012], 0.118 * b - ease, 0.142 * b - ease), 0.74),
    both(limb([0.026, 1.444, -0.024], [0.128, 1.410, -0.020], 0.058 * b - ease, 0.051 * b - ease)),
    both(ball([0.058, 1.316, 0.052], [0.062, 0.062, 0.050])),
  );
}

/** Creases where cloth bends or bunches up. */
const crease: Shape = (x, y, z) => {
  const arm = along(J.armL, J.foreL, Math.abs(x), y, z), near = Math.exp(-((arm - 1) ** 2) * 14) * ease(0.24, 0.30, Math.abs(x));
  return near * Math.sin(arm * 46 + z * 40) * 0.0026 + band(1.03, 1.12, y, 0.03) * ease(0.24, 0.16, Math.abs(x)) * Math.sin(y * 105 + Math.sin(x * 26) * 1.6) * 0.0030;
};

/** Cloth that hangs from the waist and widens towards its hem, with folds that deepen on the way down. */
function skirt(top: number, hem: number, rTop: number, rHem: number, deep: number, folds: number): Shape {
  const slope = Math.cos(Math.atan2(rHem - rTop, top - hem));
  return (x, y, z) => {
    const t = Math.min(1, Math.max(0, (top - y) / (top - hem))), wide = mix(0.80, 0.94, t);
    const angle = Math.atan2(x, z / wide), fold = (Math.sin(angle * folds) + Math.sin(angle * (folds - 4) + 1.3) * 0.5) * deep * t * t;
    return Math.max((Math.hypot(x, z / wide) - mix(rTop, rHem, t ** 0.85) - fold) * slope * 0.92, hem - y - 0.03, y - top - 0.03);
  };
}

function jacketParts(look: Look): Part[] {
  const b = look.build, long = look.top === "coat", elbow = J.foreL;
  const sleeve = join(0.018, limb(SHOULDER, elbow, 0.058 * b, 0.049 * b), limb(elbow, WRIST, 0.050 * b, 0.041), limb(between(J.foreL, J.handL, 0.80), WRIST, 0.0445, 0.0465));
  const hem = squash(limb([0, 0.915, 0.002], [0, 1.06, 0], 0.176 * b, 0.142 * b), 0.80);
  const collar = carve(ring([0, 1.512, -0.012], 0.066, 0.064, 0.022, 0.0125), block([0, 1.53, 0.075], [0.028, 0.06, 0.05], 0.012), 0.012);
  const base = join(0.012, join(0.032, join(0.030, torso(look), long ? skirt(1.07, 0.52, 0.150 * b, 0.215 * b, 0.006, 9) : hem), both(sleeve)), collar);
  const low = long ? 0.53 : 0.905, open = ball([0, 1.60, 0.035], [0.058, 0.135, 0.066]);
  const jacket = tone(look.jacket), trim = tone(look.trim), dark = lit(jacket, 0.62), belt = long;
  const creased: Shape = (x, y, z) => base(x, y, z) + crease(x, y, z), neckline: Shape = (x, y, z) => -open(x, y, z);
  return [{
    shape: inside(0.016, creased, above(low), neckline), low: [-0.53, low - 0.02, long ? -0.26 : -0.20], high: [0.53, 1.56, long ? 0.26 : 0.20], cell: 0.0115,
    paint: (x, y, z) => {
      const ax = Math.abs(x), cuff = along(J.foreL, J.handL, ax, y, z), arm = along(J.armL, J.foreL, ax, y, z), body = ease(0.20, 0.17, ax);
      const edge = long ? 0 : ease(0.955, 0.940, y), yoke = long ? 0 : ease(1.366, 1.382, y) * body;
      let paint = blend(jacket, dark, Math.max(edge, ease(0.77, 0.82, cuff) * ease(0.27, 0.30, ax), yoke));
      if (belt) paint = blend(paint, lit(trim, 0.45), band(1.050, 1.085, y, 0.008) * ease(0.24, 0.20, ax));
      else paint = blend(paint, trim, Math.max(band(0.32, 0.43, arm, 0.022) * ease(0.17, 0.20, ax), ease(1.480, 1.492, y) * ease(0.11, 0.095, ax)));
      return [blend(paint, lit(trim, 0.5), ease(0.013, 0.004, ax) * ease(0.02, 0.05, z)), STUFF.cloth];
    },
    bones: (x, y, z) => {
      if (y > 0.99 || Math.abs(x) > 0.3 - (long ? ease(0.75, 0.55, y) * -0.2 : 0)) return armBones(x, y, z);
      if (long) return skirtBones(x, y);
      const side = x > 0 ? "L" : "R", swing = ease(0.99, 0.90, y) * 0.42 * ease(0, 0.06, Math.abs(x));
      return [["hips", 1 - swing], [`leg${side}`, swing]];
    },
  }];
}

/** Shirts, T-shirts and dresses: thinner cloth, closer to the body, with bare arms where the sleeve ends. */
function shirtParts(look: Look): Part[] {
  const b = look.build * (look.body === "woman" ? 0.94 : 1), dress = look.top === "dress", short = look.top !== "shirt", elbow = J.foreL;
  const whole = join(0.018, limb(SHOULDER, elbow, 0.052 * b, 0.047 * b), limb(elbow, WRIST, 0.046 * b, 0.036));
  const reach = Math.hypot(elbow[0] - J.armL[0], elbow[1] - J.armL[1]), end = dress ? 0.46 : 0.60;
  const sleeve: Shape = short ? inside(0.014, whole, (x, y, z) => (along(J.armL, elbow, x, y, z) - end) * reach) : whole;
  const hem = squash(limb([0, 0.945, 0.002], [0, 1.06, 0], 0.158 * b, 0.140 * b), 0.80);
  const lower = dress ? skirt(1.085, 0.44, 0.124 * b, 0.285, 0.016, 11) : hem, low = dress ? 0.45 : 0.925;
  const neckline = ball([0, 1.565, dress ? 0.045 : 0.030], [dress ? 0.082 : 0.066, dress ? 0.115 : 0.088, 0.075]);
  const collar = look.top === "shirt" ? join(0.004, ring([0, 1.503, -0.012], 0.060, 0.058, 0.010, 0.0085), both(limb([0.022, 1.494, 0.046], [0.050, 1.468, 0.056], 0.0095, 0.0060))) : ring([0, 1.492, -0.014], 0.064, 0.062, 0.001, 0.0065);
  const base = join(0.010, join(0.028, join(0.030, torso(look, 0.008), lower), both(sleeve)), ...(dress ? [] : [collar]));
  const cloth = tone(look.jacket), trim = tone(look.trim), dark = lit(cloth, 0.7), skin = tone(look.skin), pattern = look.top === "shirt" && look.shirt !== look.jacket;
  const parts: Part[] = [{
    shape: inside(0.014, (x, y, z) => base(x, y, z) + crease(x, y, z) * 0.8, above(low), (x, y, z) => -neckline(x, y, z)), low: [-0.53, low - 0.02, dress ? -0.34 : -0.19], high: [0.53, 1.53, dress ? 0.34 : 0.19], cell: 0.0115,
    paint: (x, y, z) => {
      const ax = Math.abs(x), arm = along(J.armL, elbow, ax, y, z), cuff = along(elbow, J.handL, ax, y, z), front = ease(0.02, 0.05, z);
      let paint = cloth;
      // Stripes, or a sash around the waist.
      if (look.top === "shirt") {
        if (pattern) paint = blend(cloth, tone(look.shirt), ease(0.1, 0.9, Math.sin((ax > 0.2 ? arm * 0.28 : y) * 74)));
        paint = blend(paint, dark, Math.max(ease(0.82, 0.86, cuff) * ease(0.27, 0.30, ax), ease(0.012, 0.004, ax) * front * 0.6));
      } else if (dress) {
        paint = blend(paint, trim, Math.max(band(1.075, 1.115, y, 0.008) * ease(0.24, 0.20, ax), band(0.46, 0.485, y, 0.008) * 0.8));
        paint = lit(paint, 1 - 0.5 * ease(0.452, 0.446, y));
      } else paint = blend(paint, dark, Math.max(ease(end - 0.09, end - 0.05, arm) * ease(0.2, 0.22, ax), ease(1.478, 1.488, y) * ease(0.11, 0.095, ax)) * 0.8);
      return [paint, STUFF.cloth];
    },
    bones: (x, y, z) => {
      if (y > 0.99 || (!dress && Math.abs(x) > 0.3)) return armBones(x, y, z);
      if (dress) return skirtBones(x, y);
      const side = x > 0 ? "L" : "R", swing = ease(0.99, 0.90, y) * 0.42 * ease(0, 0.06, Math.abs(x));
      return [["hips", 1 - swing], [`leg${side}`, swing]];
    },
  }, {
    // The skin a neckline shows.
    shape: join(0.03, limb([0, 1.36, -0.004], [0, 1.480, -0.014], 0.088 * b, 0.052), both(limb([0.03, 1.440, -0.020], [0.120, 1.424, -0.020], 0.050 * b, 0.040 * b))), low: [-0.17, 1.36, -0.10], high: [0.17, 1.53, 0.10], cell: 0.010,
    paint: () => [skin, STUFF.skin], bones: armBones,
  }];
  if (short) {
    const arm = join(0.012, limb(SHOULDER, elbow, 0.045 * b, 0.037 * b), limb(elbow, WRIST, 0.0385 * b, 0.0270), ball(between(J.foreL, J.handL, 0.25), [0.040 * b, 0.060, 0.040 * b]));
    const bare: Shape = (x, y, z) => Math.max(arm(x, y, z), (end - 0.14 - along(J.armL, elbow, x, y, z)) * reach);
    for (const side of [1, -1]) parts.push({
      shape: both(bare), low: side > 0 ? [0.19, 0.98, -0.08] : [-0.47, 0.98, -0.08], high: side > 0 ? [0.47, 1.42, 0.08] : [-0.19, 1.42, 0.08], cell: 0.0095,
      paint: () => [skin, STUFF.skin], bones: armBones,
    });
  }
  return parts;
}

function handParts(look: Look): Part[] {
  const hand = J.handL, way: V3 = [0.42, -0.90, 0.10], palmEnd: V3 = [hand[0] + way[0] * 0.075, hand[1] + way[1] * 0.075, hand[2] + way[2] * 0.075];
  const fingers: Shape[] = [];
  for (let i = 0; i < 4; i++) {
    const spread = (i - 1.5) * 0.0165, long = [0.064, 0.073, 0.069, 0.054][i], root: V3 = [palmEnd[0] - 0.004, palmEnd[1] + 0.004, palmEnd[2] + spread];
    const middle: V3 = [root[0] + 0.012, root[1] - long * 0.55, root[2] + spread * 0.12], end: V3 = [middle[0] - 0.012, middle[1] - long * 0.46, middle[2] + spread * 0.05];
    fingers.push(limb(root, middle, 0.0086, 0.0078), limb(middle, end, 0.0078, 0.0062));
  }
  const thumb: V3 = [hand[0] + 0.012, hand[1] - 0.030, hand[2] + 0.028];
  const shape = both(join(0.007, squash(limb([hand[0] - 0.012, hand[1] + 0.03, hand[2]], hand, 0.030, 0.027), 0.92, hand[2]),
    join(0.02, limb([hand[0] + 0.008, hand[1] - 0.02, hand[2] - 0.016], [palmEnd[0], palmEnd[1], palmEnd[2] - 0.020], 0.0165, 0.0130), limb([hand[0] + 0.008, hand[1] - 0.02, hand[2] + 0.014], [palmEnd[0], palmEnd[1], palmEnd[2] + 0.020], 0.0165, 0.0130)),
    limb(thumb, [thumb[0] + 0.004, thumb[1] - 0.030, thumb[2] + 0.022], 0.0125, 0.0100), limb([thumb[0] + 0.004, thumb[1] - 0.030, thumb[2] + 0.022], [thumb[0] - 0.002, thumb[1] - 0.056, thumb[2] + 0.027], 0.0098, 0.0074), ...fingers));
  const skin = tone(look.skin), glove = tone(look.boots, 0.9), gloved = look.top === "jacket" || look.top === "coat";
  return [1, -1].map((side) => ({
    shape, low: side > 0 ? [0.385, 0.825, -0.05] : [-0.545, 0.825, -0.05], high: side > 0 ? [0.545, 1.035, 0.085] : [-0.385, 1.035, 0.085], cell: 0.0058,
    paint: (_x, y) => gloved && y > palmEnd[1] - 0.026 ? [glove, STUFF.leather] : [skin, STUFF.skin],
    bones: (x, y, z) => armBones(x, y, z).slice(-2) as Weights,
  }));
}

function legParts(look: Look): Part[] {
  const boots = look.shoes === "boots", bare = look.top === "dress", b = look.build * (look.body === "woman" ? 0.96 : 1);
  const thigh = limb(J.legL, J.shinL, (bare ? 0.078 : 0.088) * b, (bare ? 0.052 : 0.063) * b);
  const calf = join(0.02, bare ? limb(J.shinL, [0.103, 0.09, -0.016], 0.050 * b, 0.034) : limb(J.shinL, [0.103, boots ? 0.17 : 0.09, -0.014], 0.061 * b, boots ? 0.050 : 0.056), ball([0.103, 0.39, -0.022], [(bare ? 0.047 : 0.052) * b, 0.10, (bare ? 0.052 : 0.056) * b]));
  const base = join(0.035, squash(limb([-0.042, 0.940, 0], [0.042, 0.940, 0], 0.102 * b, 0.102 * b), 0.95), both(join(0.03, thigh, calf)));
  const wrinkled: Shape = (x, y, z) => base(x, y, z) + Math.exp(-((y - 0.50) ** 2) * 130) * Math.sin(y * 150 + x * 30) * 0.0026
    + (boots ? ease(0.34, 0.20, y) * Math.sin(y * 118 + z * 30) * 0.0042 : ease(0.22, 0.10, y) * Math.sin(y * 110 + z * 30) * 0.0030);
  const cloth = tone(look.trousers), seam = lit(cloth, 0.72), skin = tone(look.skin);
  const low = boots ? 0.13 : bare ? 0.05 : 0.068;
  return [{
    shape: bare ? inside(0.01, base, above(0.06), below(0.80)) : boots ? wrinkled : inside(0.012, wrinkled, above(0.075)), low: [-0.22, low, -0.16], high: [0.22, bare ? 0.82 : 1.05, 0.16], cell: 0.0115,
    paint: (x, y, z) => {
      if (bare) return [skin, STUFF.skin];
      const ax = Math.abs(x), knee = boots ? ease(0.425, 0.445, y) * (1 - ease(0.585, 0.605, y)) * ease(0.01, 0.03, z) : 0;
      return [blend(cloth, seam, Math.max(knee, ease(0.013, 0.004, Math.abs(z + 0.002)) * ease(0.12, 0.14, ax), boots ? 0 : ease(0.098, 0.088, y))), STUFF.cloth];
    },
    bones: legBones,
  }];
}

function shoeParts(look: Look): Part[] {
  const tall = look.shoes === "boots", slim = look.top === "dress";
  const boot = join(0.022, limb([0.103, tall ? 0.250 : 0.110, -0.016], [0.103, 0.075, -0.018], tall ? 0.0600 : 0.0440, tall ? 0.0500 : 0.0470), limb([0.103, 0.052, -0.046], [0.109, tall ? 0.044 : 0.038, 0.112], tall ? 0.0440 : 0.0410, tall ? 0.0410 : 0.0350), ball([0.106, tall ? 0.075 : 0.062, 0.045], [0.042, tall ? 0.042 : 0.036, 0.070]));
  const rim = tall ? ring([0.103, 0.246, -0.016], 0.060, 0.060, 0.010, 0.0085) : ring([0.103, 0.104, -0.018], 0.042, 0.046, 0.002, 0.0060);
  const sole = join(0.01, block([0.104, 0.015, -0.034], [0.043, 0.015, 0.050], 0.012), block([0.109, 0.014, 0.082], [0.049, 0.014, 0.074], 0.013));
  const laces = slim ? [] : (tall ? [0, 1, 2, 3] : [0, 1]).map((i) => limb([0.082, (tall ? 0.105 : 0.088) + i * (tall ? 0.030 : 0.012), 0.050 - i * (tall ? 0.012 : 0.022)], [0.126, (tall ? 0.105 : 0.088) + i * (tall ? 0.030 : 0.012), 0.050 - i * (tall ? 0.012 : 0.022)], 0.0042, 0.0042));
  // Slippers under a dress leave the top of the foot free.
  const foot = slim ? carve(boot, ball([0.106, 0.112, 0.030], [0.040, 0.055, 0.062]), 0.006) : boot;
  const shape = both((x, y, z) => Math.min(Math.max(join(0.008, foot, rim)(x, y, z), 0.010 - y, y - (tall ? 0.262 : 0.112)), sole(x, y, z), ...laces.map((lace) => lace(x, y, z))));
  const leather = tone(look.boots), rubber = tone(tall ? "#1f1b18" : "#d8d3c8"), string = tone(look.trim, 0.8);
  const parts: Part[] = [1, -1].map((side) => ({
    shape, low: side > 0 ? [0.03, -0.01, -0.12] : [-0.18, -0.01, -0.12], high: side > 0 ? [0.18, tall ? 0.275 : 0.125, 0.18] : [-0.03, tall ? 0.275 : 0.125, 0.18], cell: 0.0085,
    paint: (x, y, z) => {
      if (y < 0.029) return [slim ? lit(leather, 0.6) : rubber, STUFF.leather];
      if (laces.some((lace) => lace(Math.abs(x), y, z) < 0.0025)) return [string, STUFF.cloth];
      return [tall && y > 0.232 ? lit(leather, 1.35) : z > 0.118 ? lit(leather, 0.7) : leather, STUFF.leather];
    },
    bones: (x, y) => { const name = x > 0 ? "L" : "R", t = ease(0.155, 0.085, y); return [[`shin${name}`, 1 - t], [`foot${name}`, t]]; },
  }));
  if (slim) {
    const skin = tone(look.skin);
    parts.push({
      shape: both(join(0.02, limb([0.103, 0.130, -0.016], [0.103, 0.070, -0.016], 0.034, 0.036), limb([0.104, 0.060, 0], [0.108, 0.040, 0.095], 0.034, 0.026))), low: [-0.17, 0.02, -0.08], high: [0.17, 0.15, 0.14], cell: 0.0095,
      paint: () => [skin, STUFF.skin], bones: (x, y) => { const name = x > 0 ? "L" : "R", t = ease(0.155, 0.085, y); return [[`shin${name}`, 1 - t], [`foot${name}`, t]]; },
    });
  }
  return parts;
}

function packParts(look: Look): Part[] {
  const trim = tone(look.trim), shirt = tone(look.shirt), pack = tone(look.pack), packDark = lit(pack, 0.55);
  const strapPath: V3[] = [[0.078, 1.462, -0.110], [0.084, 1.508, -0.040], [0.088, 1.482, 0.044], [0.094, 1.390, 0.093], [0.104, 1.250, 0.096], [0.128, 1.135, 0.052], [0.132, 1.105, -0.060]];
  const strap = both((x, y, z) => {
    let best = 1;
    for (let i = 1; i < strapPath.length; i++) best = Math.min(best, limb(strapPath[i - 1], strapPath[i], 0.0125, 0.0125)(x, y, z));
    return best;
  });
  const bag = join(0.012, block([0, 1.265, -0.192], [0.132, 0.178, 0.076], 0.048), block([0, 1.425, -0.190], [0.140, 0.048, 0.086], 0.034), block([0, 1.215, -0.268], [0.092, 0.085, 0.026], 0.022));
  const roll = join(0.004, limb([-0.165, 1.048, -0.190], [0.165, 1.048, -0.190], 0.058, 0.058));
  const buckles = both((x, y, z) => Math.min(block([0.062, 1.27, -0.282], [0.011, 0.15, 0.010], 0.005)(x, y, z), Math.hypot(Math.max(0, Math.abs(x - 0.085) - 0.010), Math.hypot(y - 1.048, z + 0.190) - 0.0605) - 0.003));
  return [{
    shape: (x, y, z) => Math.min(bag(x, y, z), roll(x, y, z), buckles(x, y, z)), low: [-0.24, 0.97, -0.32], high: [0.24, 1.50, -0.08], cell: 0.0105,
    paint: (x, y, z) => buckles(x, y, z) < 0.003 ? [packDark, STUFF.leather] : roll(x, y, z) < 0.004 ? [blend(trim, shirt, 0.35), STUFF.cloth] : y > 1.385 ? [lit(pack, 0.82), STUFF.leather] : [pack, STUFF.cloth],
    bones: () => [["chest", 1]],
  }, { shape: strap, low: [-0.17, 1.08, -0.14], high: [0.17, 1.545, 0.135], cell: 0.0085, paint: () => [packDark, STUFF.leather], bones: (_x, y) => spineBones(y) }];
}

function scarfPart(look: Look): Part {
  const folds = (x: number, y: number, z: number) => Math.sin(Math.atan2(x, z) * 7 + y * 90) * 0.0045;
  const shape = join(0.02, ring([0, 1.505, -0.008], 0.082, 0.082, 0.016, 0.030), ring([0, 1.472, 0.004], 0.098, 0.092, 0.006, 0.026), limb([0.045, 1.455, 0.095], [0.062, 1.255, 0.142], 0.030, 0.034));
  const trim = tone(look.trim), jacket = tone(look.jacket);
  return {
    shape: (x, y, z) => shape(x, y, z) + folds(x, y, z), low: [-0.16, 1.20, -0.14], high: [0.16, 1.57, 0.19], cell: 0.0095,
    paint: (_x, y) => [blend(trim, lit(jacket, 0.8), ease(0.45, 0.85, Math.sin(y * 150))), STUFF.cloth], bones: (_x, y) => { const t = ease(1.45, 1.53, y) * 0.7; return [["chest", 1 - t], ["neck", t]]; },
  };
}

/** Everything below the chin. */
export function clothesParts(look: Look): Part[] {
  const over = look.top === "jacket" || look.top === "coat", shirt = tone(look.shirt);
  const under: Part = {
    shape: join(0.02, limb([0, 1.40, 0.000], [0, 1.488, -0.008], 0.085, 0.062), ring([0, 1.492, -0.012], 0.051, 0.052, 0.004, 0.008)), low: [-0.10, 1.38, -0.10], high: [0.10, 1.515, 0.10], cell: 0.009,
    paint: () => [shirt, STUFF.cloth], bones: (_x, y) => { const t = ease(1.46, 1.52, y) * 0.6; return [["chest", 1 - t], ["neck", t]]; },
  };
  return [
    ...(over ? [...jacketParts(look), under] : shirtParts(look)), ...handParts(look), ...legParts(look), ...shoeParts(look),
    ...(look.carries === "pack" ? packParts(look) : look.carries === "scarf" ? [scarfPart(look)] : []),
  ];
}
