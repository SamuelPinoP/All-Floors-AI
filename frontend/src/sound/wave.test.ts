import { describe, expect, it } from "vitest";
import { cutOf, peaksOf, rounded, shaped, wavOf, type Samples } from "./wave";

const RATE = 1000;
const sound = (data: number[], channels = 1): Samples => ({ sampleRate: RATE, length: data.length, numberOfChannels: channels, getChannelData: () => Float32Array.from(data) });
const tone = (seconds: number, wave = 50) => sound(Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i / RATE * wave * Math.PI * 2) * 0.5));

describe("a sound that somebody edits", () => {
  it("is cut where they say, and higher sounds are shorter", () => {
    const steps = sound(Array.from({ length: 1000 }, (_, i) => i / 1000)), [part] = shaped(steps, cutOf({ file: "a", start: 0.2, end: 0.6 }));
    expect(part).toHaveLength(400);
    expect([part[0], part[399]].map((value) => +value.toFixed(3))).toEqual([0.2, 0.599]);
    const [high] = shaped(steps, cutOf({ file: "a", start: 0.2, end: 0.6 }, 0.5, 2));
    expect(high).toHaveLength(200);
    expect(high[100]).toBeCloseTo((0.2 + 0.2) * 0.5, 2);
  });

  it("fades in and out", () => {
    const [part] = shaped(sound(new Array<number>(1000).fill(1)), cutOf({ file: "a", end: 1, fade_in: 0.2, fade_out: 0.4 }));
    expect([part[0], part[100], part[400], part[800], part[999]].map((value) => +value.toFixed(1))).toEqual([0, 0.5, 1, 0.5, 0]);
  });

  it("goes round without a jump", () => {
    const wave = tone(2, 3.3), jump = (data: Float32Array) => Math.abs(data[0] - data[data.length - 1]), step = 0.5 * 3.3 * Math.PI * 2 / RATE;
    const [plain] = shaped(wave, cutOf({ file: "a", end: 1.93 })), [round] = rounded(wave, { start: 0, end: 1.93 }, 0.3);
    expect(jump(plain)).toBeGreaterThan(step * 5);
    expect(jump(round)).toBeLessThan(step * 2);
    expect(round).toHaveLength(1630);
  });

  it("is drawn by its loudest points", () => {
    expect(peaksOf(sound([0, 0.2, -0.8, 0.1, 0, 0]), 3).map((peak) => +peak.toFixed(1))).toEqual([0.2, 0.8, 0]);
  });

  it("is saved as a WAV file that says what is in it", () => {
    const file = wavOf([Float32Array.from([0, 1, -1, 2]), Float32Array.from([0, 0.5, 0, 0])], 44100), view = new DataView(file.buffer), word = (at: number) => String.fromCharCode(...file.slice(at, at + 4));
    expect([word(0), word(8), word(36)]).toEqual(["RIFF", "WAVE", "data"]);
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint32(40, true), file.length]).toEqual([2, 44100, 16, 60]);
    expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 4, true))).toEqual([0, 32767, -32767, 32767]);
  });
});
