import { describe, expect, it } from "vitest";
import { GROUNDS, LOOP_RATE, LOOPS, make, variants, type Sample } from "./recipes";

const RATE = 44100;
const ONCE: Sample[] = [...GROUNDS.flatMap((ground) => [`step-${ground}`, `land-${ground}`] as Sample[]), "bird", "thunder", "coin", "win", "use", "door-open", "door-close", "door-slide", "gate"];
const rateOf = (name: Sample) => LOOP_RATE[name as keyof typeof LOOP_RATE] ?? RATE;
const loudest = (samples: Float32Array) => samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** How much of a sound is at a pitch (Goertzel). */
function at(samples: Float32Array, rate: number, pitch: number): number {
  const turn = 2 * Math.cos(2 * Math.PI * pitch / rate);
  let one = 0, two = 0;
  for (const value of samples) [one, two] = [value + turn * one - two, one];
  return Math.sqrt(Math.max(0, one * one + two * two - turn * one * two)) / samples.length;
}
/** Where most of a sound lies. */
function middle(samples: Float32Array, rate: number): number {
  let sum = 0, all = 0;
  for (let pitch = 60; pitch < rate * 0.45; pitch *= 1.06) { const loud = at(samples, rate, pitch) * pitch; sum += Math.log(pitch) * loud; all += loud; }
  return Math.exp(sum / all);
}

describe("the sounds of a world", () => {
  it.each([...LOOPS, ...ONCE])("%s can be heard and never crackles", (name) => {
    for (let variant = 0; variant < variants(name); variant++) {
      const samples = make(name, rateOf(name), variant), loud = loudest(samples);
      expect(samples.every(Number.isFinite)).toBe(true);
      expect(loud).toBeGreaterThan(0.2);
      expect(loud).toBeLessThan(0.95);
    }
  });

  it.each(LOOPS)("%s goes round without a click", (name) => {
    const samples = make(name, rateOf(name));
    let step = 0;
    for (let i = 1; i < samples.length; i++) step = Math.max(step, Math.abs(samples[i] - samples[i - 1]));
    expect(Math.abs(samples[0] - samples[samples.length - 1])).toBeLessThanOrEqual(step);
    expect(samples.length / rateOf(name)).toBeGreaterThan(7);
  });

  it.each(ONCE)("%s starts and ends in silence", (name) => {
    const samples = make(name, RATE);
    expect(Math.abs(samples[0])).toBeLessThan(0.02);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.02);
    expect(samples.length / RATE).toBeLessThan(name === "thunder" ? 7 : 2.5);
  });

  it("wind is low, water is brighter and rain is the brightest", () => {
    const [wind, stream, rain] = (["wind", "stream", "rain"] as const).map((name) => middle(make(name, LOOP_RATE[name]).slice(0, 40_000), LOOP_RATE[name]));
    expect(wind).toBeLessThan(700);
    expect(stream).toBeGreaterThan(wind * 1.5);
    expect(rain).toBeGreaterThan(stream);
  });

  it("thunder is the lowest sound of all", () => {
    const deep = make("thunder", RATE).slice(0, 80_000);
    expect(at(deep, RATE, 60)).toBeGreaterThan(at(deep, RATE, 600) * 3);
    expect(middle(deep, RATE)).toBeLessThan(middle(make("wind", LOOP_RATE.wind).slice(0, 40_000), LOOP_RATE.wind));
  });

  it("a coin rings at its two notes", () => {
    const coin = make("coin", RATE);
    for (const note of [987.77, 1318.51]) expect(at(coin, RATE, note)).toBeGreaterThan(at(coin, RATE, note * 1.12) * 5);
  });

  it("grass is brighter than snow, and wood lower than both", () => {
    const [grass, snow, wood] = (["step-grass", "step-snow", "step-wood"] as const).map((name) => middle(make(name, RATE), RATE));
    expect(grass).toBeGreaterThan(snow);
    expect(snow).toBeGreaterThan(wood);
  });

  it("is the same every time, and each variant is another one", () => {
    expect(make("step-grass", RATE, 1)).toEqual(make("step-grass", RATE, 1));
    expect(make("step-grass", RATE, 1)).not.toEqual(make("step-grass", RATE, 2));
  });
});
