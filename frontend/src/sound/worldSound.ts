import type { Preview, SceneObject, Take } from "../types";
import { stride } from "../viewport/character/gait";
import type { Sounding } from "../engine/gameWorld";
import type { Noise } from "../engine/parts";
import type { Happened } from "../viewport/waters/traces";
import { reachOf } from "../engine/runners";
import { readSound } from "./files";
import { Hearing, sideOf, stuffOf, type Ambience, type Ear } from "./hearing";
import { ownFile } from "./ownFile";
import { rounded } from "./wave";
import { changed, LOUDEST, loudness, MIX, MUSIC_MIX } from "./mix";
import { AMBIENCE, cutsOf, fileOf, LASTING, MUSIC, musicFile, NOISES, roundOf, SHOTS, type Ambient, type Ground, type Loop, type Shot } from "./recordings";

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
  /** Whether they are in water over their knees, which has sounds of its own. */
  wades?: boolean;
}

/** Metres a second from which feet throw the water up. */
const RUNS = 4.6;
/** Things that go on sounding at once. More can't be told apart. */
const MOST_THINGS = 8;
/** What is left of the music while somebody talks or a menu is open. */
const MUSIC_UNDER = 0.45;
/** Seconds between two looks at what can be heard. */
const LISTEN = 0.2;
/** Milliseconds a chime gets to ring out in a pause. */
const RING_OUT = 5000;
/** How much of the weather and the water is heard in a room. */
const THROUGH_WALLS = 0.3;
const CHIMES: Shot[] = ["coin", "win", "use"];

/** Lets a sound come and go as softly as somebody asked. */
export function fadeEnds(gain: AudioParam, loud: number, from: number, seconds: number, rise: number, fall: number) {
  if (rise) {
    gain.setValueAtTime(0, from);
    gain.linearRampToValueAtTime(loud, from + Math.min(rise, seconds));
  }
  if (fall) {
    gain.setValueAtTime(loud, from + Math.max(rise, seconds - fall));
    gain.linearRampToValueAtTime(0, from + seconds);
  }
}

/** Seconds over which the end of somebody's own recording runs into its beginning. Music is cut on the beat, so it only needs to be saved from a click. */
export const SEAM = 0.8, MUSIC_SEAM = 0.03;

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
  private loops = new Map<Ambient, Playing>();
  /** Fires, fountains and motors that are heard now, each where it is. */
  private placed = new Map<string, Playing>();
  private things: () => Sounding[] = () => [];
  private hearing: Hearing | null = null;
  private heard: Ambience | null = null;
  private ear: Ear | null = null;
  private world: Preview | null = null;
  /** Music has a volume of its own, and goes on in a pause. */
  private band: GainNode | null = null;
  private tune: Playing | null = null;
  private volume = 0.7;
  private musicVolume = 0.7;
  private paused = false;
  /** Somebody talks to the player, so the rest steps back. */
  private hushed = false;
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
  setVolume(volume: number, music = volume) {
    this.volume = Math.min(1, Math.max(0, volume));
    this.musicVolume = Math.min(1, Math.max(0, music));
    if (this.world) this.ready();
    if (this.context) this.master?.gain.setTargetAtTime(LOUDEST * loudness(this.volume), this.context.currentTime, 0.03);
    this.fade(0.05);
    this.settle();
  }

  /** Play begins. The press on Play is what lets a browser make sound. `things` says what goes on sounding by itself, and where. */
  start(world: Preview, things: () => Sounding[] = () => []) {
    this.stop();
    this.world = world;
    this.things = things;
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
    this.fade(0.08);
    // With music, the speakers go on: it plays softly under the menu.
    if (on && !this.playsMusic) this.rest = setTimeout(() => { this.resting = true; this.settle(); }, RING_OUT);
    this.settle();
  }

  /** Somebody talks to the player: the world goes on, but softer. */
  hush(on: boolean) {
    this.hushed = on;
    this.fade(0.35);
  }

  private fade(seconds: number) {
    if (!this.context) return;
    this.around?.gain.setTargetAtTime(this.paused ? 0 : this.hushed ? 0.3 : 1, this.context.currentTime, seconds);
    this.band?.gain.setTargetAtTime(LOUDEST * MUSIC_MIX * loudness(this.musicVolume) * (this.paused || this.hushed ? MUSIC_UNDER : 1), this.context.currentTime, Math.max(0.3, seconds));
  }

  stop() {
    this.hushed = false;
    this.world = this.hearing = this.heard = this.ear = null;
    for (const { source } of [...this.loops.values(), ...this.placed.values(), ...(this.tune ? [this.tune] : [])]) source.stop();
    this.tune = null;
    this.loops.clear();
    this.placed.clear();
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
    if (this.context || !this.audible) return;
    try {
      const context = this.open(), master = context.createGain(), around = context.createGain();
      master.gain.value = LOUDEST * loudness(this.volume);
      // A whole wall of crates that comes down at once is held back here instead of crackling.
      const limit = context.createDynamicsCompressor();
      limit.threshold.value = -9;
      limit.knee.value = 6;
      limit.ratio.value = 12;
      limit.attack.value = 0.002;
      limit.release.value = 0.15;
      around.connect(master).connect(limit).connect(context.destination);
      const band = context.createGain();
      band.gain.value = 0;
      band.connect(limit);
      this.band = band;
      this.context = context;
      this.master = master;
      this.around = around;
      // A step must be there when the first foot comes down. What goes on and on may come in a moment later.
      for (const name of SHOTS) this.file(name);
      for (const { file } of Object.values(this.world?.sound ?? {}).flatMap((own) => own?.takes ?? [])) this.buffer(ownFile(file));
    } catch {
      this.context = null;
    }
  }

  /** Runs only while there is something to hear. */
  private settle = () => {
    const on = this.world !== null && !this.resting && this.audible && !document.hidden, { context } = this;
    if (!context || context.state === "closed" || on === (context.state === "running")) return;
    void (on ? context.resume() : context.suspend()).catch(() => {});
  };

  /** The sounds in a file, once they were read. Without them the world only stays quiet. */
  private file(name: Shot | Loop): AudioBuffer | null { return this.buffer(fileOf(name, changed(this.world?.sound, name).set)); }

  private buffer(file: string): AudioBuffer | null {
    const known = this.files.get(file), context = this.context!;
    if (known !== undefined) return known;
    this.files.set(file, null);
    this.read(file).then((bytes) => context.decodeAudioData(bytes))
      .then((buffer) => { if (this.context === context) this.files.set(file, buffer); }).catch(() => {});
    return null;
  }

  /** A part of somebody's own recording that can go round. */
  private round({ file, start = 0, end }: Take, seam: number): AudioBuffer | null {
    const key = `${file} ${start} ${end} ${seam}`, known = this.files.get(key);
    if (known) return known;
    const whole = this.buffer(ownFile(file));
    if (!whole) return null;
    const channels = rounded(whole, { start, end }, seam), made = this.context!.createBuffer(channels.length, channels[0].length, whole.sampleRate);
    channels.forEach((data, channel) => made.getChannelData(channel).set(data));
    this.files.set(key, made);
    return made;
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
    const own = changed(this.world.sound, name), { takes } = own, cuts = takes.length ? takes.map(({ start = 0, end }): [number, number] => [start, end - start]) : cutsOf(name, own.set);
    if (!own.loud) return;
    let way = Math.floor(this.roll() * cuts.length);
    if (way === this.last.get(name)) way = (way + 1) % cuts.length;
    const take: Take | undefined = takes[way], buffer = take ? this.buffer(ownFile(take.file)) : this.file(name);
    if (!buffer) return;
    this.last.set(name, way);
    // No two steps are quite as loud or as high.
    const vary = cuts.length > 1 ? this.roll() - 0.5 : 0, [start, length] = cuts[way];
    const loud = volume * own.loud * (1 + vary * 0.3), rate = pitch * own.pitch * (1 + vary * 0.09), { source, gain } = this.send(buffer, loud, side, CHIMES.includes(name) ? this.master! : this.around!);
    source.playbackRate.value = rate;
    if (take) fadeEnds(gain.gain, loud, this.context.currentTime + later, length / rate, (take.fade_in ?? 0) / rate, (take.fade_out ?? 0) / rate);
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

  /** Something is heard once, from where an object is. */
  noise(name: Noise | "lift_stop", object: SceneObject) {
    if (!this.ear) return;
    const [x, , z] = object.position, { flat } = reachOf(object, { ...this.ear, y: 0, on: null }), loud = 1 / (1 + (flat / 7) ** 2);
    if (loud > 0.02) this.play(NOISES[name], loud, sideOf(x, z, this.ear));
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
    if (!this.context || !this.world) return;
    this.sing();
    if (this.paused || !this.volume) return;
    this.ear = ear;
    this.walk(delta, feet);
    if ((this.wait -= delta) <= 0) {
      this.wait = LISTEN;
      this.heard = (this.hearing ??= new Hearing(this.world)).at(ear);
      this.surround(this.heard);
      this.place(ear);
    }
    if (this.heard?.birds && (this.nextBird -= delta) <= 0) {
      this.nextBird = 60 / this.heard.birds * (0.3 + this.roll() * 1.4);
      this.play("bird", (0.12 + this.roll() * 0.24) * (ear.indoors ? 0.3 : 1), this.roll() * 1.6 - 0.8);
    }
  }

  /** What somebody does in the water, as it happens. Shallow steps are steps like any others. */
  splash(happened: readonly Happened[]) {
    for (const { what, strength } of happened) {
      // A step is heard with the foot that makes it (walk).
      if (what === "step" || what === "run") continue;
      this.play(what === "tread" || what === "surface" ? "water-stroke" : `water-${what}`, what === "tread" ? 0.45 : 0.45 + strength * 0.55);
    }
  }

  /** Steps in time with the body on screen, and the thud after a jump. */
  private walk(delta: number, { pace, height, ground, stepping, wades }: Feet) {
    if (height > 0.05) { this.fell = Math.max(this.fell, height); return; }
    // Deep water has sounds of its own.
    if (wades) { this.fell = 0; return; }
    if (this.fell) {
      this.play(`land-${ground()}`, Math.min(1, 0.4 + this.fell * 0.4));
      this.fell = 0;
    }
    this.phase = stepping ?? (this.phase + delta / stride(pace).cycle) % 1;
    const foot = this.phase < 0.5 ? 0 : 1;
    if (foot === this.foot) return;
    this.foot = foot;
    if (pace <= 0.6) return;
    const on = ground();
    this.play(`${pace <= RUNS ? "step" : on === "water" ? "water-run" : "run"}${on === "water" && pace > RUNS ? "" : `-${on}`}` as Shot, Math.min(1, 0.28 + pace * 0.07), foot ? 0.12 : -0.12);
  }

  private get playsMusic() {
    const music = this.world?.music;
    return Boolean(music && (music.take || music.piece in MUSIC) && this.musicVolume && music.volume !== 0);
  }
  /** Whether there is anything to hear at all. */
  private get audible() { return this.volume > 0 || this.playsMusic; }

  /** Starts the music as soon as its file is there. It comes in slowly and goes round. */
  private sing() {
    const { world, context } = this, music = world?.music;
    if (!context || !music || !this.playsMusic || this.tune) return;
    const buffer = music.take ? this.round(music.take, MUSIC_SEAM) : this.buffer(musicFile(music.piece));
    if (!buffer) return;
    const [start, end] = music.take ? [0, buffer.duration] : MUSIC[music.piece], tune = this.tune = this.send(buffer, 0, 0, this.band!);
    Object.assign(tune.source, { loop: true, loopStart: start, loopEnd: end });
    tune.source.start(0, start);
    tune.gain.gain.setTargetAtTime(loudness(music.volume ?? 1), context.currentTime, 0.8);
    this.fade(0.3);
  }

  /** Starts something that goes on, in silence. Its file may still be on its way. */
  private goOn(name: Loop, side: number): Playing | undefined {
    const { takes: [take], pitch, set } = changed(this.world!.sound, name), buffer = take ? this.round(take, SEAM) : this.file(name);
    if (!buffer) return;
    const [start, end] = take ? [0, buffer.duration] : roundOf(name, set), playing = this.send(buffer, 0, side, this.around!);
    Object.assign(playing.source, { loop: true, loopStart: start, loopEnd: end });
    playing.source.playbackRate.value = pitch;
    // Two rivers, or two fires, don't start at the same moment of the recording.
    playing.source.start(0, start + this.roll() * (end - start));
    return playing;
  }

  /** Things that sound where they stand: louder close by, from their side, and gone when they are too far or fall silent. */
  private place({ x, z, yaw }: Ear) {
    const now = this.context!.currentTime, near = new Map<string, Sounding & { loud: number }>(this.things().map((thing) => {
      const { flat } = reachOf(thing.object, { x, y: 0, z, on: null });
      return [`${thing.id} ${thing.name}`, { ...thing, loud: thing.volume * Math.max(0, 1 - flat / thing.reach) ** 2 }] as const;
    }).filter(([, { loud }]) => loud > 0.01).sort(([, one], [, other]) => other.loud - one.loud).slice(0, MOST_THINGS));
    for (const [key, { source, gain }] of this.placed) {
      if (near.has(key)) continue;
      gain.gain.setTargetAtTime(0, now, 0.12);
      source.stop(now + 0.8);
      this.placed.delete(key);
    }
    for (const [key, { name, object, loud }] of near) {
      const side = sideOf(object.position[0], object.position[2], { x, z, yaw }), playing = this.placed.get(key) ?? this.goOn(LASTING[name], side);
      if (!playing) continue;
      this.placed.set(key, playing);
      playing.gain.gain.setTargetAtTime(loud * MIX[LASTING[name]] * changed(this.world!.sound, LASTING[name]).loud, now, 0.15);
      playing.pan.pan.setTargetAtTime(side, now, 0.15);
    }
  }

  private surround(heard: Ambience) {
    const now = this.context!.currentTime;
    for (const name of AMBIENCE) {
      const { volume, side } = heard[name], loud = volume * MIX[name] * changed(this.world!.sound, name).loud * (this.ear?.indoors ? THROUGH_WALLS : 1);
      let playing = this.loops.get(name);
      if (!playing) {
        playing = loud < 0.01 ? undefined : this.goOn(name, side);
        if (!playing) continue;
        this.loops.set(name, playing);
      }
      playing.gain.gain.setTargetAtTime(loud, now, 0.4);
      playing.pan.pan.setTargetAtTime(side, now, 0.15);
    }
  }
}
