import { dice } from "../viewport/treeShapes";

/**
 * Every sound of a world, worked out from noise and tones. There are no recordings: nothing to download,
 * no licence to carry, and an exported game needs no extra file.
 */
export const GROUNDS = ["grass", "sand", "stone", "snow", "wood", "water"] as const;
export type Ground = (typeof GROUNDS)[number];
/** Sounds that go on and on. Their end runs into their start. */
export const LOOPS = ["wind", "stream", "shore", "rain", "crickets"] as const;
export type Loop = (typeof LOOPS)[number];
/** Sounds that are heard once. */
export type Shot = `step-${Ground}` | `land-${Ground}` | "bird" | "thunder" | "coin" | "win" | "use" | "door-open" | "door-close" | "door-slide" | "gate";
export type Sample = Loop | Shot;

/** Samples a second that are enough for a sound that goes on. Fewer are ready sooner. */
export const LOOP_RATE: Record<Loop, number> = { wind: 11025, stream: 22050, shore: 22050, rain: 32000, crickets: 22050 };

/** How many ways a sound comes in, so that the same one isn't heard twice in a row. */
export const variants = (name: Sample) => (name.startsWith("step-") ? 4 : name === "bird" ? 6 : name === "thunder" ? 3 : name.startsWith("land-") ? 2 : 1);

const TAU = Math.PI * 2;

const noise = (length: number, roll: () => number) => Float32Array.from({ length }, () => roll() * 2 - 1);

/** Keeps what lies around a pitch. A high `sharp` leaves little else than that pitch. */
function around(input: Float32Array, rate: number, pitch: number, sharp: number): Float32Array {
  const w = TAU * Math.min(pitch, rate * 0.45) / rate, alpha = Math.sin(w) / (2 * sharp), a0 = 1 + alpha;
  const b = alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0, out = new Float32Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const y = b * input[i] - b * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = input[i]; y2 = y1; y1 = y;
    out[i] = y;
  }
  return out;
}

/** Keeps what lies below a pitch. */
function below(input: Float32Array, rate: number, pitch: number): Float32Array {
  const share = 1 - Math.exp(-TAU * pitch / rate), out = new Float32Array(input.length);
  let first = 0, second = 0;
  for (let i = 0; i < input.length; i++) {
    first += (input[i] - first) * share;
    second += (first - second) * share;
    out[i] = second;
  }
  return out;
}

/** As loud as `peak` at its loudest. */
function level(samples: Float32Array, peak: number): Float32Array {
  let most = 0;
  for (const value of samples) most = Math.max(most, Math.abs(value));
  if (most) for (let i = 0; i < samples.length; i++) samples[i] *= peak / most;
  return samples;
}

/** Runs the end over into the start, so that going round leaves no click. */
function round(samples: Float32Array, length: number): Float32Array {
  const over = samples.length - length, out = samples.slice(0, length);
  for (let i = 0; i < over; i++) {
    const turn = (i / over) * Math.PI / 2;
    out[i] = samples[i] * Math.sin(turn) + samples[length + i] * Math.cos(turn);
  }
  return out;
}

/** Adds a tone that glides from one pitch to another and dies away. */
function ring(out: Float32Array, rate: number, at: number, seconds: number, from: number, to: number, loud: number, fall = 5) {
  const start = Math.floor(at * rate), length = Math.min(Math.floor(seconds * rate), out.length - start), rise = Math.min(length / 4, rate * 0.004);
  let turn = 0;
  for (let i = 0; i < length; i++) {
    const t = i / length;
    turn += TAU * (from + (to - from) * t) / rate;
    out[start + i] += Math.sin(turn) * loud * Math.min(1, i / rise) * Math.exp(-fall * t) * Math.min(1, (length - i) / rise);
  }
}

const OVERLAP = 1.5;

/** One of the sounds that go on, as samples between -1 and 1. */
function lasting(name: Loop, rate: number): Float32Array {
  const roll = dice(LOOPS.indexOf(name) + 11), seconds = name === "wind" ? 16 : name === "shore" ? 14 : 8;
  const length = Math.floor(seconds * rate), whole = length + Math.floor(OVERLAP * rate), hiss = noise(whole, roll);
  /** Swells that fit the loop a whole number of times. */
  const swell = (i: number, times: number, shift = 0) => 0.5 + 0.5 * Math.sin(TAU * (i / length * times + shift));
  if (name === "wind") {
    const low = below(hiss, rate, 260), whistle = around(hiss, rate, 620, 5);
    for (let i = 0; i < whole; i++) {
      const gust = 0.45 + 0.3 * swell(i, 2) + 0.25 * swell(i, 5, 0.3);
      low[i] = low[i] * gust + whistle[i] * 0.16 * gust * swell(i, 3, 0.6) ** 2;
    }
    return level(round(low, length), 0.7);
  }
  if (name === "stream") {
    const rush = around(hiss, rate, 950, 0.7), out = below(hiss, rate, 420);
    for (let i = 0; i < whole; i++) out[i] = out[i] * 0.6 + rush[i] * (0.35 + 0.1 * swell(i, 7));
    level(out, 0.5);
    // Bubbles: short tones that rise.
    for (let n = 0; n < seconds * 26; n++) { const pitch = 380 + roll() * 900; ring(out, rate, roll() * seconds, 0.03 + roll() * 0.05, pitch, pitch * 1.5, 0.05 + roll() * 0.12, 3); }
    return level(round(out, length), 0.6);
  }
  if (name === "shore") {
    const wash = around(hiss, rate, 700, 0.5), deep = below(hiss, rate, 220);
    for (let i = 0; i < whole; i++) {
      // A wave comes up quickly and runs back slowly.
      const t = i / length * 3 % 1, wave = t < 0.25 ? (t / 0.25) ** 2 : (1 - (t - 0.25) / 0.75) ** 1.6;
      wash[i] = wash[i] * (0.12 + 0.88 * wave) + deep[i] * (0.3 + 0.7 * wave);
    }
    return level(round(wash, length), 0.6);
  }
  if (name === "rain") {
    const out = around(hiss, rate, 3800, 0.4);
    level(out, 0.35);
    for (let n = 0; n < seconds * 90; n++) { const pitch = 1400 + roll() * 3000; ring(out, rate, roll() * seconds, 0.008 + roll() * 0.012, pitch, pitch * 0.8, 0.05 + roll() ** 3 * 0.4, 4); }
    return level(round(out, length), 0.55);
  }
  // Crickets: a few of them, each with its own pitch and its own pace.
  const out = new Float32Array(length);
  for (let who = 0; who < 5; who++) {
    const pitch = 3900 + roll() * 900, chirps = 9 + Math.floor(roll() * 4), shift = roll(), loud = 0.25 + roll() * 0.6;
    for (let n = 0; n < chirps; n++) for (let pulse = 0; pulse < 3; pulse++) {
      const at = ((n + shift) / chirps * seconds + pulse * 0.032) % seconds;
      ring(out, rate, Math.min(at, seconds - 0.03), 0.026, pitch, pitch, loud, 1.2);
    }
  }
  return level(out, 0.4);
}

/** How a foot sounds on each ground: how long, where its pitch lies, what is too high to hear, and how much of a thud there is. */
const FEET: Record<Ground, { seconds: number; pitch: number; sharp: number; top: number; grains: number; thud: number; loud: number }> = {
  grass: { seconds: 0.17, pitch: 1900, sharp: 0.6, top: 9000, grains: 5, thud: 0.35, loud: 0.34 },
  sand: { seconds: 0.21, pitch: 1300, sharp: 0.5, top: 3000, grains: 9, thud: 0.3, loud: 0.34 },
  stone: { seconds: 0.09, pitch: 1500, sharp: 1.2, top: 7000, grains: 1, thud: 0.9, loud: 0.5 },
  snow: { seconds: 0.24, pitch: 1050, sharp: 1.1, top: 1900, grains: 14, thud: 0.25, loud: 0.42 },
  wood: { seconds: 0.13, pitch: 520, sharp: 2.2, top: 2500, grains: 1, thud: 1.2, loud: 0.5 },
  water: { seconds: 0.36, pitch: 900, sharp: 0.7, top: 5000, grains: 7, thud: 0.15, loud: 0.62 },
};

function foot(ground: Ground, rate: number, variant: number, landing: boolean): Float32Array {
  const { seconds, pitch, sharp, top, grains, thud, loud } = FEET[ground], roll = dice(GROUNDS.indexOf(ground) * 97 + variant * 7 + (landing ? 5000 : 0) + 3);
  const long = seconds * (landing ? 1.5 : 1), length = Math.floor(long * rate), brush = below(around(noise(length, roll), rate, pitch * (0.85 + roll() * 0.3), sharp), rate, top);
  // Loose ground gives way in many small bits, hard ground all at once.
  const bits = Array.from({ length: grains }, (_, n) => ({ at: grains === 1 ? 0 : (n + roll() * 0.8) / grains * 0.7, loud: 0.5 + roll() * 0.5 }));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / length;
    let up = 0;
    for (const bit of bits) if (t >= bit.at) up += bit.loud * Math.exp(-(t - bit.at) * (grains === 1 ? 14 : 5 + grains * 1.6));
    out[i] = brush[i] * up * Math.min(1, i / (rate * 0.002)) * (1 - t) ** 1.2;
  }
  level(out, 0.7);
  const deep = ground === "wood" ? 150 : 85;
  ring(out, rate, 0, Math.min(long, 0.12), deep * 1.5, deep * 0.8, thud * (landing ? 1.6 : 0.6), 4);
  if (ground === "water") for (let n = 0; n < 7; n++) { const tone = 500 + roll() * 700; ring(out, rate, 0.04 + roll() * (long - 0.12), 0.04 + roll() * 0.03, tone, tone * 1.6, 0.25, 3); }
  return level(out, Math.min(0.9, loud * (landing ? 1.5 : 1)));
}

/** A short song. Each variant is another bird. */
function bird(rate: number, variant: number): Float32Array {
  const roll = dice(variant + 401), notes = 2 + Math.floor(roll() * 5), home = 2300 + roll() * 1900, pace = 0.09 + roll() * 0.12;
  const same = roll() < 0.5, first = roll() * 0.5 - 0.2, out = new Float32Array(Math.ceil((notes * pace + 0.25) * rate));
  for (let n = 0; n < notes; n++) {
    const pitch = home * (same ? 1 + 0.12 * (n % 2) : 0.85 + roll() * 0.4), bend = same ? first : roll() * 0.6 - 0.3;
    ring(out, rate, n * pace, pace * 0.85, pitch, pitch * (1 + bend), 0.8, 1.6);
    ring(out, rate, n * pace, pace * 0.6, pitch * 2, pitch * 2 * (1 + bend), 0.1, 2);
  }
  return level(out, 0.4);
}

/** A crack, and a rumble that rolls away in a few swells. */
function thunder(rate: number, variant: number): Float32Array {
  const roll = dice(variant + 701), seconds = 4.5 + roll() * 1.5, length = Math.floor(seconds * rate), hiss = noise(length, roll);
  const deep = below(hiss, rate, 110), crack = below(around(hiss, rate, 500, 0.5), rate, 700), swells = Array.from({ length: 6 }, (_, n) => ({ at: n * 0.13 + roll() * 0.1, loud: 0.4 + roll() * 0.6, wide: 0.05 + roll() * 0.07 }));
  level(deep, 1);
  level(crack, 1);
  for (let i = 0; i < length; i++) {
    const t = i / length;
    let up = Math.exp(-t * 9);
    for (const { at, loud, wide } of swells) up += loud * Math.exp(-(((t - at) / wide) ** 2)) * (1 - at);
    deep[i] = (deep[i] * up + crack[i] * Math.exp(-t * 26) * 0.4) * Math.min(1, i / (rate * 0.01)) * (1 - t) ** 1.5;
  }
  return level(deep, 0.9);
}

/** A knock of wood or metal: noise around a pitch that dies away at once. */
function tap(out: Float32Array, rate: number, at: number, pitch: number, sharp: number, loud: number, roll: () => number, seconds = 0.05) {
  const start = Math.floor(at * rate), hit = level(around(noise(Math.floor(seconds * rate), roll), rate, pitch, sharp), 1);
  for (let i = 0; i < hit.length && start + i < out.length; i++) out[start + i] += hit[i] * loud * Math.exp(-7 * i / hit.length) * Math.min(1, i / (rate * 0.001));
}

/** A door: its latch, a little of its hinges, and the thud when it closes. Glass doors only slide, and gates rattle up. */
function door(name: "door-open" | "door-close" | "door-slide" | "gate", rate: number): Float32Array {
  const roll = dice(name.length * 31 + name.charCodeAt(name.length - 1)), seconds = { "door-open": 0.85, "door-close": 0.95, "door-slide": 0.9, gate: 2.1 }[name], out = new Float32Array(Math.ceil(seconds * rate));
  if (name === "door-slide") {
    const air = around(noise(out.length, roll), rate, 520, 0.8);
    for (let i = 0; i < out.length; i++) out[i] = air[i] * Math.sin(Math.PI * i / out.length) ** 1.4;
    level(out, 0.5);
    tap(out, rate, seconds - 0.09, 300, 1.5, 0.35, roll, 0.07);
    return level(out, 0.22);
  }
  if (name === "gate") {
    for (let at = 0; at < seconds - 0.1; at += 0.055 + roll() * 0.02) { tap(out, rate, at, 1300 + roll() * 1500, 5, 0.25 + roll() * 0.3, roll); tap(out, rate, at, 240, 1.4, 0.4, roll, 0.06); }
    return level(out, 0.4);
  }
  // Dry hinges stick and slip, many times a second.
  const from = name === "door-open" ? 0.1 : 0, to = name === "door-open" ? 0.75 : 0.5, squeak = new Float32Array(out.length);
  for (let at = from; at < to; at += 1 / (62 + 46 * Math.sin((at - from) / (to - from) * 2.6) + roll() * 14)) tap(squeak, rate, at, 760 + 420 * (at - from), 7, 0.5 + roll() * 0.5, roll, 0.02);
  for (let i = 0; i < out.length; i++) out[i] += squeak[i] * 0.10;
  const latch = name === "door-open" ? 0.01 : 0.62;
  tap(out, rate, latch, 2100, 4, 0.45, roll, 0.03);
  tap(out, rate, latch + 0.04, 900, 3, 0.4, roll, 0.04);
  if (name === "door-close") { tap(out, rate, latch, 170, 1.2, 1, roll, 0.2); ring(out, rate, latch, 0.16, 120, 70, 0.8, 5); }
  return level(out, name === "door-close" ? 0.55 : 0.36);
}

/** Bells at pitches, one after another. */
function bells(rate: number, pitches: number[], pace: number, last: number, peak: number): Float32Array {
  const out = new Float32Array(Math.ceil((pitches.length * pace + last) * rate));
  pitches.forEach((pitch, n) => {
    ring(out, rate, n * pace, last, pitch, pitch, 0.8, 6);
    ring(out, rate, n * pace, last * 0.6, pitch * 2, pitch * 2, 0.25, 7);
    ring(out, rate, n * pace, last * 0.3, pitch * 3.01, pitch * 3.01, 0.12, 8);
  });
  return level(out, peak);
}

/** The samples of a sound, between -1 and 1. The same name and variant always give the same ones. */
export function make(name: Sample, rate: number, variant = 0): Float32Array {
  if ((LOOPS as readonly string[]).includes(name)) return lasting(name as Loop, rate);
  if (name === "bird") return bird(rate, variant);
  if (name === "thunder") return thunder(rate, variant);
  if (name === "coin") return bells(rate, [987.77, 1318.51], 0.075, 0.5, 0.4);
  if (name === "win") return bells(rate, [523.25, 659.25, 783.99, 1046.5], 0.13, 1.3, 0.55);
  if (name === "use") return bells(rate, [392], 0, 0.14, 0.35);
  if (name === "door-open" || name === "door-close" || name === "door-slide" || name === "gate") return door(name, rate);
  const [what, ground] = name.split("-") as ["step" | "land", Ground];
  return foot(ground, rate, variant, what === "land");
}
