import * as THREE from "three";

/**
 * How a body swims: which way it lies in the water, and what its arms and legs do. Angles are in the
 * person's own space, with the person facing +z; a body that lies in the water has turned forward around X.
 */
export interface SwimPose {
  /** Radians the whole body leans forward from upright: about 1.4 is flat on the water, more goes head first. */
  tilt: number;
  /** Radians it rolls about its own length. */
  roll: number;
  /** Metres the hips are over where a standing body has them. */
  rise: number;
  /** Radians the head is lifted, and turned to breathe. */
  look: number;
  breath: number;
  legs: { thigh: number; knee: number; spread: number; toes: number }[];
  arms: { upper: THREE.Quaternion; lower: THREE.Quaternion }[];
}

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), TURN = Math.PI * 2;
const about = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
const mix = THREE.MathUtils.lerp, ease = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to);

/** A moment of a stroke: how far the arm is raised to the front and to the side, and how much the elbow bends, in radians. */
type Key = readonly [at: number, front: number, side: number, bend: number];
/** Reach ahead, pull down under the chest, push to the hip, and bring the elbow over the water. */
const CRAWL: readonly Key[] = [[0, 2.95, 0.10, 0.10], [0.08, 2.70, 0.12, 0.18], [0.28, 1.45, 0.18, 0.95], [0.46, 0.15, 0.14, 0.30], [0.54, -0.50, 0.40, 0.55], [0.67, -0.75, 1.05, 1.45], [0.79, -0.15, 1.75, 1.50], [0.95, 2.70, 0.32, 0.50]];
/** Both arms glide ahead, sweep apart, come together under the chin and shoot ahead again. */
const BREAST: readonly Key[] = [[0, 2.95, 0.10, 0.08], [0.24, 2.90, 0.14, 0.08], [0.48, 1.75, 0.95, 0.35], [0.66, 0.85, 0.50, 1.85], [0.84, 2.10, 0.20, 1.05]];

const arm = ([, front, side, bend]: Key, sign: number) => ({ upper: about(X, -front).multiply(about(Z, sign * side)), lower: about(X, -bend) });

/** The arm at a moment of its stroke, from 0 to 1. It never stops on the way from one moment to the next. */
function stroke(keys: readonly Key[], phase: number, sign: number) {
  const at = phase - Math.floor(phase);
  let i = keys.length - 1;
  while (keys[i][0] > at) i--;
  const from = keys[i], to = keys[(i + 1) % keys.length], end = i + 1 < keys.length ? to[0] : 1, share = (at - from[0]) / (end - from[0]), a = arm(from, sign), b = arm(to, sign);
  return { upper: a.upper.slerp(b.upper, share), lower: a.lower.slerp(b.lower, share) };
}

/** How much of a swimmer lies in the water at a speed. Whoever hardly moves is upright. */
export const goesAt = (speed: number, climb: number) => ease(0.35, 1.3, Math.hypot(speed, climb));

/** Strokes in a second, at a speed in metres per second. One is both arms. */
export const strokes = (speed: number) => 0.36 + Math.min(4, speed) * 0.155;

/**
 * The pose of somebody who swims at `speed`, and goes up at `climb`, metres per second. `under` is 1 when their head is under water.
 * `phase` counts strokes, `time` seconds, and `goes` is how much of them lies in the water, from 0 to 1.
 */
export function swimPose(speed: number, climb: number, under: number, phase: number, time: number, goes = goesAt(speed, climb)): SwimPose {
  const over = goes * (1 - under), dives = goes * under, still = 1 - goes;
  const rise = Math.atan2(climb, Math.max(speed, 0.001)), flat = Math.PI / 2 - rise, turn = phase * TURN;
  // Along the surface the chest is a little higher than the legs.
  const lies = mix(flat, 1.36, 1 - under), kick = Math.sin(turn * 3), glide = Math.sin(turn);
  const legs = [1, -1].map((sign) => {
    const beat = sign * kick, tread = turn * 1.0 + time * 3.4 + (sign > 0 ? 0 : Math.PI);
    // A frog's kick: heels up, feet apart, and together again while the arms glide.
    const at = phase - Math.floor(phase), draw = ease(0.52, 0.78, at) * (1 - ease(0.82, 0.98, at)), out = ease(0.70, 0.84, at) * (1 - ease(0.88, 1, at));
    return {
      thigh: over * beat * 0.24 + dives * (draw * 0.85 + 0.02) + still * (0.62 + Math.sin(tread) * 0.34),
      knee: over * (0.20 - beat * 0.16) + dives * (draw * 1.75 + 0.06) + still * (0.85 + Math.cos(tread) * 0.45),
      spread: sign * (over * 0.03 + dives * (0.05 + out * 0.50 + draw * 0.22) + still * 0.30),
      toes: over * 0.85 + dives * mix(0.80, -0.25, draw) + still * 0.45,
    };
  });
  const arms = [1, -1].map((sign) => {
    const crawl = stroke(CRAWL, phase + (sign > 0 ? 0 : 0.5), sign), breast = stroke(BREAST, phase, sign);
    // Hands that keep the head up: they sweep to and fro, just under the surface.
    const sweep = Math.sin(time * 2.6 + (sign > 0 ? 0 : 0.5)), scull = { upper: about(X, -(0.75 + sweep * 0.10)).multiply(about(Z, sign * (0.85 + sweep * 0.28))), lower: about(Y, -sign * (0.35 - sweep * 0.45)).multiply(about(X, -0.95)) };
    return { upper: scull.upper.slerp(breast.upper, dives / Math.max(0.001, still + dives)).slerp(crawl.upper, over), lower: scull.lower.slerp(breast.lower, dives / Math.max(0.001, still + dives)).slerp(crawl.lower, over) };
  });
  // Every second stroke the head turns to the side whose arm comes over the water.
  const breathes = Math.floor(phase + 0.5) % 2 ? 0 : ease(-0.12, 0.10, Math.sin(turn + 2.4)) * ease(0.3, 0.9, Math.sin(turn + 2.4) + 0.2);
  return {
    tilt: mix(0.16 + Math.sin(time * 1.3) * 0.03, lies, goes), roll: -over * glide * 0.45,
    rise: over * (0.24 + Math.sin(turn * 2) * 0.012) + still * (1 - under) * Math.sin(time * 2.6) * 0.025,
    look: over * 0.62 + dives * mix(0.42, 0.12, Math.abs(rise) / (Math.PI / 2)) + still * 0.10, breath: over * breathes * 0.75, legs, arms,
  };
}
