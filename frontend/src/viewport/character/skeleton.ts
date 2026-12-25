import { type Shape, type V3 } from "./sculpt";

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
export type Tone = readonly [number, number, number];
export type Weights = [JointName, number][];
/** What a point is made of, which decides how it shines: skin, cloth, leather, hair or eye. */
export const STUFF = { skin: 0, cloth: 1, leather: 2, hair: 3, eye: 4 };
export interface Part {
  shape: Shape; low: V3; high: V3; cell: number;
  /** Too small to put anything in shadow. */
  flat?: boolean;
  paint: (x: number, y: number, z: number) => [Tone, number];
  bones: (x: number, y: number, z: number) => Weights;
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
export const tone = (hex: string, light = 1): Tone => {
  const channel = (at: number) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * light;
  };
  return [channel(1), channel(3), channel(5)];
};
export const lit = (of: Tone, light: number): Tone => [of[0] * light, of[1] * light, of[2] * light];
export const blend = (a: Tone, b: Tone, t: number): Tone => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const between = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
/** How far along the line from a to b a point lies: 0 at a, 1 at b. */
export const along = (a: V3, b: V3, x: number, y: number, z: number) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  return ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz);
};

export function spineBones(y: number): Weights {
  if (y < 1.08) { const t = ease(0.96, 1.08, y); return [["hips", 1 - t], ["spine", t]]; }
  const t = ease(1.10, 1.26, y);
  return [["spine", 1 - t], ["chest", t]];
}

export function armBones(x: number, y: number, z: number): Weights {
  const side = x > 0 ? "L" : "R", ax = Math.abs(x), { armL, foreL, handL } = JOINTS;
  const upper = along(armL, foreL, ax, y, z), lower = along(foreL, handL, ax, y, z);
  const elbow = ease(-0.14, 0.14, lower), wrist = ease(0.86, 1.08, lower);
  // The line between the sleeve and the side of the chest runs outwards as it goes down.
  const shoulder = ease(-0.10, 0.36, upper) * ease(-0.030, 0.040, ax - 0.152 - Math.max(0, 1.440 - y) * 0.40);
  const body = spineBones(y).map(([name, weight]) => [name, weight * (1 - shoulder)] as [JointName, number]);
  return [...body, [`arm${side}`, shoulder * (1 - elbow)], [`fore${side}`, shoulder * elbow * (1 - wrist)], [`hand${side}`, shoulder * elbow * wrist]];
}

export function legBones(x: number, y: number, z: number): Weights {
  const side = x > 0 ? "L" : "R", ax = Math.abs(x), { shinL, footL } = JOINTS;
  const hip = ease(0.96, 0.80, y) * mix(0.5, 1, ease(0, 0.035, ax)), knee = ease(-0.13, 0.13, along(shinL, footL, ax, y, z));
  const other = side === "L" ? "R" : "L", shared = hip * (1 - ease(0, 0.03, ax)) * 0.5;
  return [["hips", 1 - hip], [`leg${side}`, (hip - shared) * (1 - knee)], [`leg${other}`, shared * (1 - knee)], [`shin${side}`, hip * knee]];
}

/** Skirts and long coats: the cloth follows both thighs, and a little of the shins further down. */
export function skirtBones(x: number, y: number): Weights {
  const hang = ease(0.99, 0.66, y) * 0.80, left = ease(-0.11, 0.11, x), low = ease(0.58, 0.36, y) * 0.40;
  return [["hips", 1 - hang], ["legL", hang * left * (1 - low)], ["legR", hang * (1 - left) * (1 - low)], ["shinL", hang * left * low], ["shinR", hang * (1 - left) * low]];
}
