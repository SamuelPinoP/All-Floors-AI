import type { Preview, SceneObject } from "../types";
import { stride } from "../viewport/character/gait";
import { readSound } from "./files";
import { Hearing, sideOf, stuffOf, type Ambience, type Ear } from "./hearing";
import { cutsOf, fileOf, LOOPS, roundOf, SHOTS, type Ground, type Loop, type Shot } from "./recordings";

/** What the player's body does. */
export interface Feet {
  /** Metres a second. */
  pace: number;
  /** Metres above what they stand on. */
  height: number;
  /** What a foot comes down on now. */
  ground: () => Ground;
  /** How far through two steps the body on screen is, or null when there is none. */
  stepping: number | null;
}

/** How loud each sound is next to the others. */
const MIX: Record<Loop, number> = { wind: 1.2, leaves: 0.55, stream: 0.75, shore: 0.7, rain: 0.75, crickets: 0.55 };
/** With the volume all the way up, a river and a landing together are about as loud as speakers go. */
const LOUDEST = 1.8;
/** Seconds between two looks at what can be heard. */
const LISTEN = 0.2;
/** Milliseconds a chime gets to ring out in a pause. */
const RING_OUT = 5000;
/** How much of the weather and the water is heard in a room. */
const THROUGH_WALLS = 0.3;
const CHIMES: Shot[] = ["coin", "win", "use"];

interface Playing { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode }

/**
 * What a world sounds like while it's played. It never throws: a PC without sound, or a browser that keeps it
 * from playing, only stays quiet.
 */
export class WorldSound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  /** The world itself. A pause silences this, while a chime may still ring out. */
  private around: GainNode | null = null;
  /** What was read from each file, or null until it is there. */
  private files = new Map<string, AudioBuffer | null>();
  /** Which of its ways each sound came in last. */
  private last = new Map<Shot, number>();
  private loops = new Map<Loop, Playing>();
  private hearing: Hearing | null = null;
  private heard: Ambience | null = null;
  private ear: Ear | null = null;
  private world: Preview | null = null;
  private volume = 0.7;
  private paused = false;
  /** A pause that has lasted long enough to stop the speakers. */
  private resting = false;
  private rest: ReturnType<typeof setTimeout> | undefined;
  private wait = 0;
  private nextBird = 2;
  private phase = 0;
  private foot = 0;
  private fell = 0;

  constructor(
    private readonly open: () => AudioContext = () => new AudioContext(), private readonly roll: () => number = Math.random,
    private readonly read: (file: string) => Promise<ArrayBuffer> = readSound,
  ) {}

  /** From 0, which is off, to 1. */
  setVolume(volume: number) {
    this.volume = Math.min(1, Math.max(0, volume));
    if (this.world) this.ready();
    // Half of the slider sounds half as loud when the number behind it is squared.
    if (this.context) this.master?.gain.setTargetAtTime(LOUDEST * this.volume ** 2, this.context.currentTime, 0.03);
    this.settle();
  }

  /** Play begins. The press on Play is what lets a browser make sound. */
  start(world: Preview) {
    this.stop();
    this.world = world;
    this.wait = this.phase = this.fell = this.foot = 0;
    this.nextBird = 2;
    this.ready();
    this.pause(false);
    document.addEventListener("visibilitychange", this.settle);
    // Where a browser wants another press first, the first key or click in Play is one.
    for (const press of ["keydown", "pointerdown"]) window.addEventListener(press, this.settle);
  }

  pause(on: boolean) {
    this.paused = on;
    clearTimeout(this.rest);
    this.resting = false;
    if (this.context) this.around?.gain.setTargetAtTime(on ? 0 : 1, this.context.currentTime, 0.08);
    if (on) this.rest = setTimeout(() => { this.resting = true; this.settle(); }, RING_OUT);
    this.settle();
  }

  stop() {
    this.world = this.hearing = this.heard = this.ear = null;
    for (const { source } of this.loops.values()) source.stop();
    this.loops.clear();
    clearTimeout(this.rest);
    document.removeEventListener("visibilitychange", this.settle);
    for (const press of ["keydown", "pointerdown"]) window.removeEventListener(press, this.settle);
    this.settle();
  }

  dispose() {
    this.stop();
    void this.context?.close().catch(() => {});
    this.context = null;
    this.files.clear();
  }

  /** Opens the way to the speakers the first time something is to be heard. */
  private ready() {
    if (this.context || !this.volume) return;
    try {
      const context = this.open(), master = context.createGain(), around = context.createGain();
      master.gain.value = LOUDEST * this.volume ** 2;
      // A whole wall of crates that comes down at once is held back here instead of crackling.
      const limit = context.createDynamicsCompressor();
      limit.threshold.value = -9;
      limit.knee.value = 6;
      limit.ratio.value = 12;
      limit.attack.value = 0.002;
      limit.release.value = 0.15;
      around.connect(master).connect(limit).connect(context.destination);
      this.context = context;
      this.master = master;
      this.around = around;
      // A step must be there when the first foot comes down. What goes on and on may come in a moment later.
      for (const name of SHOTS) this.file(name);
    } catch {
      this.context = null;
    }
  }

  /** Runs only while there is something to hear. */
  private settle = () => {
    const on = this.world !== null && !this.resting && this.volume > 0 && !document.hidden, { context } = this;
    if (!context || context.state === "closed" || on === (context.state === "running")) return;
    void (on ? context.resume() : context.suspend()).catch(() => {});
  };

  /** The sounds in a file, once they were read. Without them the world only stays quiet. */
  private file(name: Shot | Loop): AudioBuffer | null {
    const file = fileOf(name), known = this.files.get(file), context = this.context!;
    if (known !== undefined) return known;
    this.files.set(file, null);
    this.read(file).then((bytes) => context.decodeAudioData(bytes))
      .then((buffer) => { if (this.context === context) this.files.set(file, buffer); }).catch(() => {});
    return null;
  }

  private send(buffer: AudioBuffer, volume: number, side: number, to: GainNode): Playing {
    const context = this.context!, source = context.createBufferSource(), gain = context.createGain(), pan = context.createStereoPanner();
    source.buffer = buffer;
    gain.gain.value = volume;
    pan.pan.value = side;
    source.connect(gain).connect(pan).connect(to);
    return { source, gain, pan };
  }

  /** Something that is heard once. `side` goes from -1, left, to 1, right. */
  play(name: Shot, volume = 1, side = 0, pitch = 1, later = 0) {
    if (!this.context || !this.world || this.paused || !this.volume) return;
    const buffer = this.file(name), cuts = cutsOf(name);
    if (!buffer) return;
    let way = Math.floor(this.roll() * cuts.length);
    if (way === this.last.get(name)) way = (way + 1) % cuts.length;
    this.last.set(name, way);
    // No two steps are quite as loud or as high.
    const vary = cuts.length > 1 ? this.roll() - 0.5 : 0, [start, length] = cuts[way];
    const { source } = this.send(buffer, volume * (1 + vary * 0.3), side, CHIMES.includes(name) ? this.master! : this.around!);
    source.playbackRate.value = pitch * (1 + vary * 0.09);
    source.start(later ? this.context.currentTime + later : 0, start, length);
  }

  /** Lightning struck. Its thunder comes a little later, and softer the longer it takes. `storm` goes from 0 to 1. */
  thunder(storm: number) {
    const later = 0.4 + this.roll() * 3.2;
    this.play("thunder", (0.5 + storm * 1.1) * (1 - later / 6), this.roll() * 1.2 - 0.6, 1, later);
  }

  /** Something falls onto something. Large things sound deeper, and far ones softer. */
  knock(object: SceneObject, force: number) {
    if (!this.ear) return;
    const away = Math.hypot(object.position[0] - this.ear.x, object.position[2] - this.ear.z), size = Math.cbrt(object.size[0] * object.size[1] * object.size[2]);
    const loud = Math.min(1, force / 6) / (1 + (away / 9) ** 2);
    if (loud > 0.02) this.play(`knock-${stuffOf(object)}`, loud, sideOf(object.position[0], object.position[2], this.ear), Math.min(1.7, Math.max(0.55, 1 / Math.max(0.1, size) ** 0.5)));
  }

  /** A door of a building starts to open, or has closed. */
  door(door: SceneObject, open: boolean) {
    if (!this.ear) return;
    const away = Math.hypot(door.position[0] - this.ear.x, door.position[2] - this.ear.z), loud = 1 / (1 + (away / 6) ** 2), by = door.parts?.motion?.by;
    const name: Shot = !by ? (open ? "door-open" : "door-close") : by[1] ? "gate" : "door-slide";
    // What slides or rolls sounds while it moves, which is when it starts.
    if (loud > 0.05 && (open || !by)) this.play(name, loud, sideOf(door.position[0], door.position[2], this.ear));
  }

  /** One frame of Play. */
  update(delta: number, ear: Ear, feet: Feet) {
    if (!this.context || !this.world || this.paused || !this.volume) return;
    this.ear = ear;
    this.walk(delta, feet);
    if ((this.wait -= delta) <= 0) {
      this.wait = LISTEN;
      this.heard = (this.hearing ??= new Hearing(this.world)).at(ear);
      this.surround(this.heard);
    }
    if (this.heard?.birds && (this.nextBird -= delta) <= 0) {
      this.nextBird = 60 / this.heard.birds * (0.3 + this.roll() * 1.4);
      this.play("bird", (0.12 + this.roll() * 0.24) * (ear.indoors ? 0.3 : 1), this.roll() * 1.6 - 0.8);
    }
  }

  /** Steps in time with the body on screen, and the thud after a jump. */
  private walk(delta: number, { pace, height, ground, stepping }: Feet) {
    if (height > 0.05) { this.fell = Math.max(this.fell, height); return; }
    if (this.fell) {
      this.play(`land-${ground()}`, Math.min(1, 0.4 + this.fell * 0.4));
      this.fell = 0;
    }
    this.phase = stepping ?? (this.phase + delta / stride(pace).cycle) % 1;
    const foot = this.phase < 0.5 ? 0 : 1;
    if (foot === this.foot) return;
    this.foot = foot;
    if (pace > 0.6) this.play(`step-${ground()}`, Math.min(1, 0.28 + pace * 0.07), foot ? 0.12 : -0.12);
  }

  private surround(heard: Ambience) {
    const now = this.context!.currentTime;
    for (const name of LOOPS) {
      const { volume, side } = heard[name], loud = volume * MIX[name] * (this.ear?.indoors ? THROUGH_WALLS : 1);
      let playing = this.loops.get(name);
      if (!playing) {
        const buffer = loud < 0.01 ? null : this.file(name);
        if (!buffer) continue;
        const [start, end] = roundOf(name);
        playing = this.send(buffer, 0, side, this.around!);
        Object.assign(playing.source, { loop: true, loopStart: start, loopEnd: end });
        // Two rivers, or two games, don't start with the same wave.
        playing.source.start(0, start + this.roll() * (end - start));
        this.loops.set(name, playing);
      }
      playing.gain.gain.setTargetAtTime(loud, now, 0.4);
      playing.pan.pan.setTargetAtTime(side, now, 0.15);
    }
  }
}
