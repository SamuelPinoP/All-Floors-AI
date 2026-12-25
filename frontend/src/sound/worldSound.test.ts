import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Preview, SceneObject } from "../types";
import type { Ear } from "./hearing";
import { cutsOf, roundOf } from "./recordings";
import { WorldSound, type Feet } from "./worldSound";

/** Stands in for the browser's speakers and writes down what is sent to them. */
class Speakers {
  state: AudioContextState = "suspended";
  sampleRate = 8000;
  currentTime = 0;
  destination = { connect: () => null };
  sources: { when: number; from: number; file: string; loop: boolean; loopEnd: number; stopped: boolean; into: { gain: { value: number } } }[] = [];
  /** A file that is read is the name of the file here. */
  decodeAudioData = async (bytes: ArrayBuffer) => ({ file: new TextDecoder().decode(bytes) });
  private dial = (value = 1) => ({ value, setTargetAtTime(to: number) { this.value = to; } });
  private node = <T extends object>(more: T) => ({ ...more, connect: (to: unknown) => to });
  createGain = () => this.node({ gain: this.dial() });
  createDynamicsCompressor = () => this.node({ threshold: this.dial(), knee: this.dial(), ratio: this.dial(), attack: this.dial(), release: this.dial() });
  createStereoPanner = () => this.node({ pan: this.dial(0) });
  createBufferSource = () => {
    const known = this.sources, source = {
      buffer: null as null | { file: string }, loop: false, loopEnd: 0, playbackRate: this.dial(), into: null as never as { gain: { value: number } }, stopped: false,
      connect(to: { gain: { value: number } }) { source.into = to; return to; },
      start(when = 0, from = 0) { known.push({ when, from, file: source.buffer!.file, loop: source.loop, loopEnd: source.loopEnd, get stopped() { return source.stopped; }, into: source.into }); },
      stop() { source.stopped = true; },
    };
    return source;
  };
  resume = () => { this.state = "running"; return Promise.resolve(); };
  suspend = () => { this.state = "suspended"; return Promise.resolve(); };
  close = () => { this.state = "closed"; return Promise.resolve(); };
  get loops() { return this.sources.filter(({ loop, stopped }) => loop && !stopped); }
  get once() { return this.sources.filter(({ loop }) => !loop); }
}

const world = {
  terrain: { size_m: 100, resolution: 2, heights: [0, 0, 0, 0], water_level_m: -9 }, water: { visible: false, kind: "none" }, rivers: [], objects: [],
} as unknown as Preview;
const ear: Ear = { x: 0, z: 0, yaw: 0, hour: 12, wind: 0.6, rain: 0 };
const still: Feet = { pace: 0, height: 0, ground: () => "grass", stepping: null };

const bytes = (file: string) => Promise.resolve(new TextEncoder().encode(file).buffer as ArrayBuffer);
/** Time for the files to be read. */
const read = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

function setup(speakers = new Speakers(), from: (file: string) => Promise<ArrayBuffer> = bytes) {
  const open = vi.fn(() => speakers as unknown as AudioContext), sound = new WorldSound(open, () => 0.5, vi.fn(from));
  const go = (seconds: number, feet: Partial<Feet> = {}, where: Partial<Ear> = {}) => {
    for (let t = 0; t < seconds; t += 1 / 60) sound.update(1 / 60, { ...ear, ...where }, { ...still, ...feet });
  };
  return { speakers, open, sound, go };
}

describe("the sound of a world in Play", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false }));
    vi.stubGlobal("window", new EventTarget());
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("the wind blows once Play starts and stops with it", async () => {
    const { speakers, sound, go } = setup();
    go(1);
    expect(speakers.sources).toHaveLength(0);
    sound.start(world);
    await read();
    go(1);
    await read();
    go(1);
    expect(speakers.state).toBe("running");
    expect(speakers.loops.map(({ file }) => file)).toEqual(["wind.mp3"]);
    // The file goes on after the part that goes round.
    expect(speakers.loops[0].loopEnd).toBe(roundOf("wind")[1]);
    sound.stop();
    expect(speakers.loops).toHaveLength(0);
    expect(speakers.state).toBe("suspended");
  });

  it("steps keep the pace, and nobody who stands still makes one", async () => {
    const { speakers, sound, go } = setup();
    sound.start(world);
    await read();
    go(3);
    expect(speakers.once).toHaveLength(0);
    go(3, { pace: 4.2 });
    const jogged = speakers.once.length;
    go(3, { pace: 7.5 });
    expect(jogged).toBeGreaterThanOrEqual(7);
    expect(speakers.once.length - jogged).toBeGreaterThan(jogged);
  });

  it("follows the feet of the body on screen", async () => {
    const { speakers, sound } = setup();
    sound.start(world);
    await read();
    for (const stepping of [0.1, 0.3, 0.49, 0.51, 0.9, 0.02]) sound.update(1 / 60, ear, { ...still, pace: 4, stepping });
    expect(speakers.once).toHaveLength(2);
  });

  it("makes no steps in the air and one thud on landing", async () => {
    const { speakers, sound, go } = setup();
    sound.start(world);
    await read();
    go(0.8, { pace: 4, height: 0.9 });
    expect(speakers.once).toHaveLength(0);
    go(1 / 60, { ground: () => "wood" });
    expect(speakers.once).toHaveLength(1);
  });

  it("what falls nearby is louder than what falls far away", async () => {
    const { speakers, sound, go } = setup(), crate = (x: number) => ({ kind: "prop", label: "Crate", position: [x, 0, 0], size: [1, 1, 1] }) as unknown as SceneObject;
    sound.start(world);
    await read();
    sound.knock(crate(2), 6);
    expect(speakers.once).toHaveLength(0);
    go(1 / 60);
    sound.knock(crate(2), 6);
    sound.knock(crate(20), 6);
    sound.knock(crate(400), 6);
    expect(speakers.once).toHaveLength(2);
    expect(speakers.once[0].into.gain.value).toBeGreaterThan(speakers.once[1].into.gain.value * 3);
  });

  it("thunder follows a flash of lightning", async () => {
    const { speakers, sound } = setup();
    sound.start(world);
    await read();
    sound.thunder(1);
    expect(speakers.once).toHaveLength(1);
    expect(speakers.once[0].when).toBeGreaterThan(0.3);
  });

  it("a pause hushes the world, lets a chime ring out and then stops", async () => {
    const { speakers, sound, go } = setup();
    sound.start(world);
    await read();
    go(1);
    sound.play("win");
    sound.pause(true);
    expect(speakers.state).toBe("running");
    sound.play("coin");
    expect(speakers.once).toHaveLength(1);
    vi.advanceTimersByTime(6000);
    expect(speakers.state).toBe("suspended");
    sound.pause(false);
    expect(speakers.state).toBe("running");
  });

  it("volume 0 opens nothing, and turning it up in Play brings the sound back", async () => {
    const { speakers, open, sound, go } = setup();
    sound.setVolume(0);
    sound.start(world);
    await read();
    go(1);
    expect(open).not.toHaveBeenCalled();
    sound.setVolume(0.5);
    go(1);
    await read();
    go(1);
    expect(speakers.loops).toHaveLength(1);
    sound.setVolume(0);
    expect(speakers.state).toBe("suspended");
  });

  it("is quiet while the page is hidden", async () => {
    const { speakers, sound } = setup();
    sound.start(world);
    await read();
    (document as { hidden: boolean }).hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(speakers.state).toBe("suspended");
  });

  it("a browser that wants a press first gets sound with the first key", async () => {
    const speakers = new Speakers(), resume = speakers.resume, { sound } = setup(speakers);
    speakers.resume = () => Promise.reject(new Error("not allowed"));
    sound.start(world);
    await read();
    expect(speakers.state).toBe("suspended");
    speakers.resume = resume;
    window.dispatchEvent(new Event("keydown"));
    expect(speakers.state).toBe("running");
  });

  it("no two steps in a row are the same recording", async () => {
    const { speakers, sound, go } = setup();
    sound.start(world);
    await read();
    go(4, { pace: 4.2 });
    const from = speakers.once.map(({ from: at }) => at);
    expect(from.length).toBeGreaterThan(5);
    expect(from.every((at, i) => at !== from[i - 1])).toBe(true);
    expect(from.every((at) => cutsOf("step-grass").some(([start]) => start === at))).toBe(true);
  });

  it("each file is read once, and the sounds stay for the next time in Play", async () => {
    const from = vi.fn(bytes), { speakers, sound, go } = setup(new Speakers(), from);
    for (let time = 0; time < 2; time++) {
      sound.start(world);
      await read();
      go(2, { pace: 4 });
      await read();
      go(1);
      sound.stop();
    }
    expect(new Set(from.mock.calls.map(([file]) => file)).size).toBe(from.mock.calls.length);
    expect(speakers.once.length).toBeGreaterThan(4);
  });

  it("a crate, a boulder and a ball don't sound alike", async () => {
    const { speakers, sound, go } = setup();
    sound.start(world);
    await read();
    go(1 / 60);
    for (const label of ["Crate", "Boulder", "Ball", "Steel drum"]) sound.knock({ kind: "prop", label, position: [1, 0, 0], size: [1, 1, 1] } as unknown as SceneObject, 6);
    expect(speakers.once.map(({ file }) => file)).toEqual(["knock-wood.mp3", "knock-stone.mp3", "knock-soft.mp3", "knock-metal.mp3"]);
  });

  it("a world without its sound files is quiet and still plays", async () => {
    const { speakers, sound, go } = setup(new Speakers(), () => Promise.reject(new Error("gone")));
    sound.start(world);
    await read();
    go(2, { pace: 4 });
    sound.play("coin");
    expect(speakers.sources).toHaveLength(0);
  });

  it("a PC without sound still plays", async () => {
    const sound = new WorldSound(() => { throw new Error("no speakers"); });
    sound.start(world);
    await read();
    sound.update(1 / 60, ear, still);
    sound.play("coin");
    sound.pause(true);
    sound.stop();
    sound.dispose();
  });
});
