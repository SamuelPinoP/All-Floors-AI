import type { Handover, SentFile } from "../api";
import type { EditCommand } from "../lib/edits";
import type { Preview, SoundFile, SoundVersion, Take } from "../types";
import { changed, SOUNDS, type SoundName } from "./mix";
import { ownFile } from "./ownFile";
import { cutsOf, fileOf, LOOPS, MUSIC, musicFile, roundOf, type Loop, type Shot } from "./recordings";
import { cutOf, loudnessOf, type Cut, type Samples } from "./wave";

/** What can go to another program: a single sound, or the music. */
export type Of = SoundName | "music";
/** A file on its way out, and the part of a recording that it is made from. */
export interface Going { name: string; heard?: string; file: string; cut: Cut }

const isLoop = (heard: Shot | Loop): heard is Loop => (LOOPS as readonly string[]).includes(heard);
const numbered = (name: string, all: unknown[], i: number) => `${all.length > 1 ? `${name}-${i + 1}` : name}.wav`;

/**
 * The files that a sound goes out as, one for each way it's heard. The cut, the fades and the pitch are in them.
 * The volume isn't: it still counts when they are back, and would count twice.
 */
export function goingOut(of: Of, { music, sound }: Pick<Preview, "music" | "sound">): Going[] {
  if (of === "music") {
    if (!music) return [];
    const [start, end] = music.take ? [0, 0] : MUSIC[music.piece];
    return [{ name: "music.wav", file: music.take ? ownFile(music.take.file) : musicFile(music.piece), cut: music.take ? cutOf(music.take) : { start, end, fadeIn: 0, fadeOut: 0, loud: 1, pitch: 1 } }];
  }
  const all: readonly (Shot | Loop)[] = SOUNDS[of].heard, pitch = sound?.[of]?.pitch ?? 1, own = sound?.[of]?.takes ?? [];
  const anywhere = own.filter((take) => !take.heard);
  // A recording that is heard for all of them goes out once.
  if (anywhere.length) return anywhere.map((take, i) => ({ name: numbered(of, anywhere, i), file: ownFile(take.file), cut: cutOf(take, 1, pitch) }));
  return all.flatMap((heard): Going[] => {
    const { takes, set } = changed(sound, heard), which = all.length > 1 ? { heard } : {};
    if (takes.length) return takes.map((take, i) => ({ ...which, name: numbered(heard, takes, i), file: ownFile(take.file), cut: cutOf(take, 1, pitch) }));
    const cuts = isLoop(heard) ? [roundOf(heard, set)] : cutsOf(heard, set).map(([start, length]) => [start, start + length]);
    return cuts.map(([start, end], i) => ({ ...which, name: numbered(heard, cuts, i), file: fileOf(heard, set), cut: { start, end, fadeIn: 0, fadeOut: 0, loud: 1, pitch } }));
  });
}

const stem = (name: string) => name.replace(/\.[^.]+$/, "").toLowerCase();
/** A file that somebody saved for one that went out, also as `door-open-1.flac` or `door-open-1 better.wav`. */
const isFor = (found: string, sent: string) => {
  const rest = stem(found).slice(stem(sent).length);
  return stem(found).startsWith(stem(sent)) && !/^\d/.test(rest);
};

export interface Returned { back: Array<{ sent: SentFile; name: string }>; strangers: string[] }
/** Which files came back changed, and which ones nobody can place. */
export function returned({ files, found }: Pick<Handover, "files" | "found">): Returned {
  const fresh = found.filter(({ state }) => state === "new"), taken = new Set<string>(), back: Returned["back"] = [];
  for (const sent of files) {
    const changedOne = found.find(({ name, state }) => name === sent.name && state === "changed");
    // Of names that fit, the longest is the one it was saved for: "music-2" before "music".
    const added = fresh.find(({ name }) => !taken.has(name) && (files.length === 1 || (isFor(name, sent.name) && !files.some((other) => other.name.length > sent.name.length && isFor(name, other.name)))));
    const name = added?.name ?? changedOne?.name;
    if (!name) continue;
    taken.add(name);
    back.push({ sent, name });
  }
  return { back, strangers: fresh.map(({ name }) => name).filter((name) => !taken.has(name)) };
}

/** How much a volume has to change for something to stay as loud as it was. A volume is squared when it's heard. */
export const evened = (volume: number, before: number, after: number) =>
  before > 0 && after > 0 ? Math.min(2, Math.max(0.05, Math.round(volume * Math.sqrt(before / after) * 20) / 20)) : volume;

/** The version that is heard now, which is the one with the same files. */
export function versionNow(of: Of, { music, sound, sound_versions }: Pick<Preview, "music" | "sound" | "sound_versions">): SoundVersion | undefined {
  const takes = of === "music" ? (music?.take ? [music.take] : []) : sound?.[of]?.takes ?? [], piece = of === "music" && !music?.take ? music?.piece : undefined;
  const said = (list: Take[]) => JSON.stringify(list.map(({ file, start = 0, end, fade_in = 0, fade_out = 0, heard = "" }) => [file, start, end, fade_in, fade_out, heard]));
  return sound_versions?.[of]?.find((version) => version.piece === piece && said(version.takes) === said(takes));
}

/** A world in which one version is what is heard, to listen to it before choosing it. */
export function withVersion(of: Of, preview: Preview, { takes, volume, pitch, piece }: SoundVersion): Preview {
  if (of === "music") return { ...preview, music: takes[0] ? { piece: "own", volume, take: takes[0] } : { piece: piece ?? "", volume } };
  return { ...preview, sound: { ...preview.sound, [of]: { volume, pitch, takes } } };
}

export interface Kept { sent: SentFile; file: string; sound: Samples; changed: boolean }
/**
 * The changes that make what came back a new version. `kept` holds every file of a recording that has a changed one:
 * those that nobody touched are heard as before, among the better ones.
 */
export function asVersion(of: Of, preview: Preview, kept: Kept[], { name, program }: { name: string; program: string }): EditCommand[] {
  const own = of === "music" ? undefined : preview.sound?.[of], before = of === "music" ? (preview.music?.take ? [preview.music.take] : []) : own?.takes ?? [];
  const first = preview.sound_files?.[before[0]?.file ?? ""], from = first ?? { license: "CC0", source: "All Floors AI" };
  // Several files of one version are told apart by the recording that each stands in for.
  const about = (seconds: number, sent: SentFile): SoundFile => ({
    name: kept.length > 1 ? `${name.slice(0, 48)}, ${sent.name.replace(/\.wav$/, "").slice(0, 30)}` : name.slice(0, 80), seconds: Math.min(3600, seconds), license: from.license ?? "",
    source: `${from.source || "Your own file"}${program ? `, improved in ${program}` : ", improved"}`.slice(0, 200),
  });
  const seconds = ({ length, sampleRate }: Samples) => Math.max(0.02, Math.floor(length / sampleRate * 1000) / 1000);
  const loud = (all: Kept[], one: (item: Kept) => number) => all.reduce((sum, item) => sum + one(item), 0) / Math.max(1, all.length);
  const better = kept.filter((item) => item.changed), covered = new Set(kept.map(({ sent }) => sent.heard));
  const heard = ({ sound }: Kept) => loudnessOf(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)), sound.sampleRate);
  const volume = evened((of === "music" ? preview.music?.volume : own?.volume) ?? 1, loud(better, ({ sent }) => sent.loud), loud(better, heard));
  const takes: Take[] = [
    // What stands in for other recordings of this sound, and wasn't changed, stays.
    ...before.filter((take) => take.heard && !covered.has(take.heard)),
    ...kept.map(({ sent, file, sound }) => ({ file, start: 0, end: seconds(sound), ...(sent.heard ? { heard: sent.heard } : {}) })),
  ];
  const files = [...new Map(kept.map((item) => [item.file, item])).values()];
  return [
    ...files.map(({ file, sound, sent }): EditCommand => ({ type: "add_sound_file", file, about: about(seconds(sound), sent) })),
    { type: "add_sound_version", of, version: { name: name.slice(0, 80), program, takes, volume, pitch: 1 } },
  ];
}
