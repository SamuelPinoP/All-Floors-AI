import type { Lasting, Noise } from "../engine/parts";
import type { Preview, Take } from "../types";
import { readSound } from "./files";
import { ownFile } from "./ownFile";
import { rateOf, rounded, shaped, type Cut } from "./wave";
import { fadeEnds } from "./worldSound";
import { changed, LOUDEST, loudness, MIX, MUSIC_MIX, SOUNDS, type Kind, type SoundName } from "./mix";
import { cutsOf, fileOf, LASTING, MUSIC, musicFile, NOISES, roundOf, SHOTS, type Loop, type Shot } from "./recordings";

/** One sound of a taste: when it starts, and how loud it is where it's heard in Play. */
interface Note { heard: Shot | Loop; at: number; loud: number; way?: number }
interface Part { file: string; start: number; length: number; at: number; loud: number; pitch: number; fades: boolean; ends?: [rise: number, fall: number]; buffer?: AudioBuffer }

/** Seconds that are enough to know a sound that goes on, and a piece of music. */
const TASTE = 4, PASSAGE = 14;
/** Steps as they follow each other on a walk. */
const walk = (heard: Shot): Note[] => [0, 0.56, 1.12, 1.68].map((at, way) => ({ heard, at, way, loud: 0.42 }));
/** A few sounds that stand for a whole kind. */
const KIND: Record<Kind, (world: Preview) => Note[]> = {
  steps: ({ terrain }) => walk(["canyon", "plateau", "island"].includes(terrain.preset) ? "step-sand" : "step-grass"),
  nature: () => [{ heard: "stream", at: 0, loud: 0.5 }, { heard: "bird", at: 0.7, loud: 0.3 }, { heard: "bird", at: 2.4, loud: 0.25, way: 2 }],
  things: () => [{ heard: "door-open", at: 0, loud: 0.8 }, { heard: "knock-wood", at: 1.4, loud: 0.6 }, { heard: "coin", at: 2.2, loud: 1 }],
  fights: () => [{ heard: "ice-fly", at: 0, loud: 0.9 }, { heard: "ice-hit", at: 0.5, loud: 1 }, { heard: "golem-step", at: 1.3, loud: 0.9 }],
};
const isShot = (heard: Shot | Loop): heard is Shot => (SHOTS as string[]).includes(heard);

let context: AudioContext | null = null, stop: (() => void) | null = null, asked = 0, now = "";

/** The way to the speakers, opened by the first press on Listen. */
function speak() {
  context ??= new AudioContext();
  void context.resume();
  return context;
}

/** Plays one or more sounds of the editor by themselves, each `loud` times as loud as it is. */
export function hearOne(key: string, sounds: Array<{ buffer: AudioBuffer; loud: number }>, volume: number) {
  let at = 0;
  return perform(key, sounds.map(({ buffer, loud }) => {
    const part = { file: "", buffer, start: 0, length: Math.min(buffer.duration, PASSAGE), at, loud, pitch: 1, fades: buffer.duration > PASSAGE };
    at += part.length + 0.25;
    return part;
  }), volume);
}

/** Reads a sound file with every sample that it has, for work that shouldn't lose any. */
export const decodeFine = (bytes: ArrayBuffer) => new OfflineAudioContext(2, 1, rateOf(bytes) ?? 48_000).decodeAudioData(bytes);

/** Reads a sound file. It fails when the browser can't play it. */
export const decode = (bytes: ArrayBuffer) => speak().decodeAudioData(bytes);

/** Plays something in the editor. Another sound takes its place, and pressing the same one again stops it. */
async function perform(key: string, parts: Part[], volume: number, again = false) {
  const mine = ++asked, same = now === key && stop;
  stop?.();
  stop = null;
  now = "";
  if (same && !again) return;
  try {
    const speakers = speak(), buffers = await Promise.all(parts.map(async ({ file, buffer }) => buffer ?? speakers.decodeAudioData(await readSound(file))));
    if (mine !== asked) return;
    const begin = speakers.currentTime + 0.02, playing = parts.map(({ start, length, at, loud, pitch, fades, ends }, i) => {
      const source = speakers.createBufferSource(), gain = speakers.createGain(), from = begin + at, level = Math.min(4, loud * LOUDEST * loudness(volume));
      source.buffer = buffers[i];
      source.playbackRate.value = pitch;
      source.connect(gain).connect(speakers.destination);
      gain.gain.value = level;
      if (fades) {
        const seconds = length / pitch;
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(level, from + 0.2);
        gain.gain.setValueAtTime(level, from + seconds - 1);
        gain.gain.linearRampToValueAtTime(0, from + seconds);
      }
      if (ends) fadeEnds(gain.gain, level, from, length / pitch, ends[0] / pitch, ends[1] / pitch);
      source.start(from, start, length);
      return source;
    });
    let left = playing.length;
    for (const source of playing) source.onended = () => { if (!--left && mine === asked) { stop = null; now = ""; } };
    stop = () => { for (const source of playing) source.stop(); };
    now = key;
  } catch {
    // Without speakers there is nothing to hear.
  }
}

const takeOf = ({ file, start = 0, end, fade_in = 0, fade_out = 0 }: Take) => ({ file: ownFile(file), start, length: end - start, ends: [fade_in, fade_out] as [number, number] });

const partOf = ({ heard, at, loud, way = 0 }: Note, sound: Preview["sound"]): Part => {
  const own = changed(sound, heard), shot = isShot(heard);
  if (own.takes.length) {
    const take = takeOf(own.takes[way % own.takes.length]);
    return { ...take, length: Math.min(take.length, shot ? 20 : TASTE), at, loud: loud * own.loud * (shot ? 1 : MIX[heard]), pitch: own.pitch, fades: !shot, ...(shot ? {} : { ends: undefined }) };
  }
  const cuts = shot ? cutsOf(heard, own.set) : [], [start, length] = shot ? cuts[way % cuts.length] : [roundOf(heard, own.set)[0], TASTE];
  return { file: fileOf(heard, own.set), start, length: shot ? length : length * own.pitch, at, loud: loud * own.loud * (shot ? 1 : MIX[heard]), pitch: own.pitch, fades: !shot };
};

/** Eight strides of a run over a meadow and onto a road. */
const run = (): Note[] => Array.from({ length: 8 }, (_, way) => ({ heard: way < 4 ? "run-grass" : "run-stone", at: way * 0.3, way, loud: 0.75 }));
/** A sound that somebody chooses for a thing or a rule. */
export function listen(name: Lasting | Noise, sound?: Preview["sound"], volume = 0.7) {
  const heard = name in LASTING ? LASTING[name as Lasting] : NOISES[name as Noise];
  return perform(name, [partOf({ heard, at: 0, loud: 0.9 }, sound)], volume);
}

/** What a kind of sounds, or a single one, is like in this world. `again` starts it once more instead of stopping it. */
export function taste(of: Kind | SoundName, world: Preview, volume: number, again = false) {
  const own = of in KIND ? null : SOUNDS[of as SoundName].heard as Array<Shot | Loop>;
  const notes = !own ? KIND[of as Kind](world) : of.startsWith("step-") ? walk(own[0] as Shot) : of === "run" ? run()
    : own.slice(0, 3).map((heard, i): Note => ({ heard, at: i * 1.3, loud: 0.8 }));
  return perform(of, notes.map((note) => partOf(note, world.sound)), volume, again);
}

/** The beginning of a piece of music. */
export function hear(music: NonNullable<Preview["music"]>, volume: number, again = false) {
  if (music.take) {
    const take = { ...takeOf(music.take), ends: undefined };
    return void perform(`music ${music.take.file}`, [{ ...take, length: Math.min(take.length, PASSAGE), at: 0, loud: MUSIC_MIX * loudness(music.volume ?? 1), pitch: 1, fades: take.length > 2 }], volume, again);
  }
  if (!(music.piece in MUSIC)) return;
  void perform(`music ${music.piece}`, [{ file: musicFile(music.piece), start: MUSIC[music.piece][0], length: PASSAGE, at: 0, loud: MUSIC_MIX * loudness(music.volume ?? 1), pitch: 1, fades: true }], volume, again);
}

/** A part of a file while somebody is choosing it. With `seam`, how it sounds where its end meets its beginning. */
export function hearCut(whole: AudioBuffer, cut: Cut, volume: number, seam?: number) {
  const speakers = speak(), channels = seam === undefined ? shaped(whole, cut) : rounded(whole, cut, seam), length = channels[0].length;
  const about = Math.min(length, Math.round(2.5 * whole.sampleRate)), made = speakers.createBuffer(channels.length, seam === undefined ? length : about * 2, whole.sampleRate);
  channels.forEach((data, channel) => {
    if (seam === undefined) return made.getChannelData(channel).set(data);
    made.getChannelData(channel).set(data.subarray(length - about), 0);
    made.getChannelData(channel).set(data.subarray(0, about), about);
  });
  void perform(`cut ${seam ?? ""}`, [{ file: "", buffer: made, start: 0, length: made.duration, at: 0, loud: 0.6, pitch: 1, fades: false }], volume);
}

/** Leaves the editor quiet. */
export function hushListening() {
  asked += 1;
  stop?.();
  stop = null;
  now = "";
}
