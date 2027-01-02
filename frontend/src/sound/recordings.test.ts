import { describe, expect, it } from "vitest";
import { MUSIC as CHOICES } from "../lib/music";
import { nameOf } from "./mix";
import { CRIES, THROATS, AMBIENCE, cutsOf, fileOf, LASTING, LOOPS, MUSIC, musicFile, NOISES, roundOf, SETS, SHOTS, type Loop, type Shot, type SoundSet } from "./recordings";

const { readFile, readdir } = await import("node:fs/promises" as string) as { readFile: (path: string) => Promise<Uint8Array>; readdir: (path: string) => Promise<string[]> };
const FOLDER = "public/sounds";
/** Kilobits a second of each kind of MP3 frame that the files use (MPEG 1, layer 3). */
const RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

/** How long an MP3 is, by counting its frames. */
async function secondsOf(file: string): Promise<number> {
  const bytes = await readFile(`${FOLDER}/${file}`);
  let at = 0, frames = 0;
  while (at + 4 < bytes.length) {
    if (bytes[at] !== 0xff || (bytes[at + 1] & 0xfe) !== 0xfa || (bytes[at + 2] >> 2 & 3) !== 0) throw new Error(`${file} isn't an MP3 at 44.1 kHz at byte ${at}`);
    at += Math.floor(144_000 * RATES[bytes[at + 2] >> 4] / 44_100) + (bytes[at + 2] >> 1 & 1);
    frames++;
  }
  return frames * 1152 / 44_100;
}

describe("the files of sounds", () => {
  it.each(SHOTS)("%s lies inside its file, with silence between its ways", async (name) => {
    const seconds = await secondsOf(fileOf(name)), cuts = cutsOf(name);
    expect(cuts.length).toBeGreaterThan(name === "win" ? 0 : 1);
    cuts.forEach(([start, length], i) => {
      expect(length).toBeGreaterThan(0.1);
      expect(start).toBeGreaterThan(i ? cuts[i - 1][0] + cuts[i - 1][1] : 0);
      expect(start + length).toBeLessThan(seconds);
    });
  });

  it("steps come in many ways, because they are heard all the time", () => {
    for (const name of SHOTS.filter((shot) => /^(step|run)-/.test(shot))) expect(cutsOf(name).length).toBeGreaterThanOrEqual(8);
  });

  it.each(LOOPS)("%s goes round for a while, with more of it on both sides", async (name) => {
    const [start, end] = roundOf(name);
    expect(end - start).toBeGreaterThan((AMBIENCE as readonly string[]).includes(name) ? 20 : 10);
    // A browser may put a few hundredths of a second before what it reads.
    expect(start).toBeGreaterThanOrEqual(0.1);
    expect(await secondsOf(fileOf(name))).toBeGreaterThan(end + 0.1);
  });

  it.each(Object.keys(MUSIC))("the music for %s goes round for more than a minute", async (piece) => {
    const [start, end] = MUSIC[piece];
    expect(end - start).toBeGreaterThan(75);
    expect(await secondsOf(musicFile(piece))).toBeGreaterThan(end + 0.1);
  });

  it("can each be changed by itself in the panel", () => {
    expect([...SHOTS, ...LOOPS].filter((heard) => !nameOf(heard))).toEqual([]);
  });

  it("can all be chosen in the panel", () => {
    expect(CHOICES.map(({ value }) => value)).toEqual(["none", ...Object.keys(MUSIC)]);
  });

  it("are behind every name that a world may be saved with", () => {
    for (const shot of Object.values(NOISES)) expect(SHOTS).toContain(shot);
    for (const loop of Object.values(LASTING)) expect(LOOPS).toContain(loop);
  });

  it("three sets of running and of wind have the same sounds in files of their own", () => {
    for (const [name, all] of [["run-wood", SETS.run], ["run-snow", SETS.run]] as const) {
      expect(new Set(all.map((set) => fileOf(name, set))).size).toBe(3);
      for (const set of all) expect(cutsOf(name, set)).toHaveLength(cutsOf(name).length);
    }
    expect(SETS.wind.map((set) => fileOf("wind", set))).toEqual(["wind-breeze.mp3", "wind-open.mp3", "wind-gusts.mp3"]);
    for (const set of SETS.wind) expect(roundOf("wind", set)[1] - roundOf("wind", set)[0]).toBeGreaterThan(45);
  });

  it("are all used, and small enough to take along in every game", async () => {
    const sets: Array<[Shot | Loop, readonly SoundSet[]]> = [["water-fall", SETS.swim], ["run-grass", SETS.run], ["wind", SETS.wind]];
    const used = new Set([...[...SHOTS, ...LOOPS].map((name) => fileOf(name)), ...sets.flatMap(([name, all]) => all.map((set) => fileOf(name, set)))]), there = (await readdir(FOLDER)).filter((file) => file.endsWith(".mp3"));
    expect(there.sort()).toEqual([...used].sort());
    const size = async (files: string[]) => (await Promise.all(files.map(async (file) => (await readFile(`${FOLDER}/${file}`)).length))).reduce((sum, one) => sum + one, 0);
    // Only a game with spells or enemies takes these (`sounds_in` in the backend's game_export.py).
    const fight = there.filter((file) => /^(ice|fire|bolt|golem)-/.test(file));
    expect(fight.length).toBeGreaterThan(10);
    // And of the creatures' voices only those of the kinds that are in it.
    const voices = there.filter((file) => THROATS.some((throat) => file.startsWith(`${throat}-`)) || file.startsWith("arrow-"));
    expect(voices).toHaveLength(THROATS.length * CRIES.length + 2);
    expect(await size(voices)).toBeLessThan(1_200_000);
    // A game takes one set of each: the one that its world chose.
    const other = sets.flatMap(([name, all]) => all.slice(1).map((set) => fileOf(name, set)));
    expect(await size(there.filter((file) => !fight.includes(file) && !voices.includes(file) && !other.includes(file)))).toBeLessThan(6_000_000);
    expect(await size(other)).toBeLessThan(2_000_000);
    expect(await size(fight)).toBeLessThan(1_500_000);
  });
});
