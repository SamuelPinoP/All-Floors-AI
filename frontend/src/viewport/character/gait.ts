/** Where a walking body puts its feet, hips and arms. Pure numbers, so it can be tested without drawing. */

export interface Leg { upper: number; lower: number }

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Pick from values given for a stroll (1.4 m/s), a jog (4.2 m/s) and a sprint (7.5 m/s). */
function pace(speed: number, stroll: number, jog: number, sprint: number) {
  return speed < 4.2 ? mix(stroll, jog, ease(1.4, 4.2, speed)) : mix(jog, sprint, ease(4.2, 7.5, speed));
}

export interface Stride {
  /** Seconds for two steps. */
  cycle: number;
  /** Share of the cycle each foot is on the ground. */
  contact: number;
  /** Metres a foot travels under the body while it is down. */
  reach: number;
  lift: number;
}

export function stride(speed: number): Stride {
  const cycle = pace(speed, 1.04, 0.70, 0.56), contact = pace(speed, 0.62, 0.37, 0.255);
  return { cycle, contact, reach: speed * cycle * contact, lift: pace(speed, 0.10, 0.26, 0.40) * ease(0, 1.2, speed) };
}

export interface Step {
  /** Metres in front of the hip, and above the ground. */
  forward: number;
  up: number;
  /** Radians the toes point up. */
  pitch: number;
  /** 1 while the foot carries weight. */
  down: number;
}

/**
 * One foot at a moment of its cycle, from 0 to 1. While it is down it moves back exactly as
 * fast as the body moves on, so it never slides.
 */
export function step(speed: number, phase: number): Step {
  const { contact, reach, lift } = stride(speed), run = ease(2, 5, speed), p = phase - Math.floor(phase);
  const ahead = mix(0.5, 0.40, run);
  if (p < contact) {
    const t = p / contact, off = ease(0.62, 1, t);
    return {
      forward: reach * (ahead - t), up: off * mix(0.045, 0.075, run),
      pitch: mix(0.30, 0.06, run) * (1 - ease(0, 0.22, t)) - off * mix(0.55, 0.75, run), down: 1 - ease(0.85, 1, t),
    };
  }
  const t = (p - contact) / (1 - contact), away = ease(0, 1, t);
  const arc = Math.sin(Math.PI * Math.pow(t, mix(0.95, 0.72, run)));
  return {
    forward: reach * mix(ahead - 1, ahead, away) - Math.sin(Math.PI * t) * (1 - t) * mix(0.02, 0.20, run),
    up: mix(mix(0.045, 0.075, run), 0, ease(0, 0.4, t)) + arc * lift,
    pitch: mix(-mix(0.55, 0.75, run), mix(0.30, 0.06, run), ease(0.15, 0.9, t)), down: 0,
  };
}

/** How far the hips drop below standing height. */
export function hipDrop(speed: number, phase: number): number {
  const run = ease(2, 5, speed), moving = ease(0, 1, speed);
  // A walker is highest over the standing leg; a runner is lowest there and flies between steps.
  const wave = Math.cos((phase * 2 - stride(speed).contact) * Math.PI * 2);
  return moving * mix(0.022 - wave * 0.018, 0.065 + wave * 0.036, run);
}

/**
 * Bend a leg so its ankle reaches a point `forward`, `side` and `down` metres from the hip.
 * Angles are in radians: `thigh` and `knee` swing forward and back, `spread` goes sideways.
 */
export function bendLeg({ upper, lower }: Leg, forward: number, side: number, down: number) {
  const flat = Math.hypot(forward, down), full = Math.min(Math.hypot(flat, side), upper + lower - 0.004), safe = Math.max(full, Math.abs(upper - lower) + 0.02);
  const inner = Math.acos(clamp((upper * upper + lower * lower - safe * safe) / (2 * upper * lower), -1, 1));
  const lead = Math.acos(clamp((upper * upper + safe * safe - lower * lower) / (2 * upper * safe), -1, 1));
  return { thigh: Math.atan2(forward, down) + lead, knee: Math.PI - inner, spread: Math.atan2(side, flat) };
}
