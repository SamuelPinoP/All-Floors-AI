import { describe, expect, it } from "vitest";
import { cutsOf, fileOf, LOOPS, roundOf, SHOTS } from "./recordings";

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
    for (const name of SHOTS.filter((shot) => shot.startsWith("step-"))) expect(cutsOf(name).length).toBeGreaterThanOrEqual(8);
  });

  it.each(LOOPS)("%s goes round for a while, with more of it on both sides", async (name) => {
    const [start, end] = roundOf(name);
    expect(end - start).toBeGreaterThan(20);
    // A browser may put a few hundredths of a second before what it reads.
    expect(start).toBeGreaterThanOrEqual(0.1);
    expect(await secondsOf(fileOf(name))).toBeGreaterThan(end + 0.1);
  });

  it("are all used, and small enough to take along in every game", async () => {
    const used = new Set([...SHOTS, ...LOOPS].map(fileOf)), there = (await readdir(FOLDER)).filter((file) => file !== "LICENSE.txt");
    expect(there.sort()).toEqual([...used].sort());
    const sizes = await Promise.all(there.map(async (file) => (await readFile(`${FOLDER}/${file}`)).length));
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(6_000_000);
  });
});
