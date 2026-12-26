import { describe, expect, it } from "vitest";
import type { Preview } from "../types";
import { asVersion, evened, goingOut, returned, versionNow, withVersion } from "./further";
import { changed } from "./mix";
import { fineWavOf, loudnessOf, rateOf, shaped, wavOf, type Samples } from "./wave";

const tone = (loud: number, seconds = 1, rate = 1000): Samples => {
  const data = Float32Array.from({ length: seconds * rate }, (_, i) => loud * Math.sin(i));
  return { sampleRate: rate, length: data.length, numberOfChannels: 1, getChannelData: () => data };
};
const world = (more: Partial<Preview>) => more as Preview;

describe("a sound on its way out", () => {
  it("is one file for each way it's heard, and says which recording each is", () => {
    const going = goingOut("door", {}), names = going.map(({ name }) => name);
    expect(names).toContain("door-open-1.wav");
    expect(names).toContain("door-close-1.wav");
    expect(new Set(names).size).toBe(names.length);
    expect(going[0]).toMatchObject({ heard: "door-open", file: "door-open.mp3" });
    expect(goingOut("step-grass", {})[0]).not.toHaveProperty("heard");
    expect(goingOut("wind", {}).map(({ name }) => name)).toEqual(["wind.wav"]);
  });

  it("has the pitch and the cut in it, and the volume not, which still counts when it's back", () => {
    const take = { file: "s1.wav", start: 1, end: 2, fade_out: 0.1 };
    const [own] = goingOut("bell", { sound: { things: { pitch: 2, volume: 0.1 }, bell: { volume: 0.2, pitch: 0.5, takes: [take] } } });
    expect(own).toEqual({ name: "bell.wav", file: "own/s1.wav", cut: { start: 1, end: 2, fadeIn: 0, fadeOut: 0.1, loud: 1, pitch: 0.5 } });
  });

  it("is the music as it plays, or nothing in a world without any", () => {
    expect(goingOut("music", { music: { piece: "snow", volume: 0.3 } })).toMatchObject([{ name: "music.wav", file: "music/snow.mp3", cut: { loud: 1 } }]);
    expect(goingOut("music", { music: { piece: "own", take: { file: "s2.mp3", end: 9 } } })[0].file).toBe("own/s2.mp3");
    expect(goingOut("music", {})).toEqual([]);
  });

  it("loses nothing: louder than full stays, and the rate is kept", () => {
    const bytes = fineWavOf([Float32Array.from([0, 1.5, -0.123456789])], 96_000), view = new DataView(bytes.buffer);
    expect(view.getFloat32(58 + 4, true)).toBe(1.5);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(rateOf(bytes.buffer as ArrayBuffer)).toBe(96_000);
    expect(rateOf(wavOf([new Float32Array(4)], 22_050).buffer as ArrayBuffer)).toBe(22_050);
    const flac = new Uint8Array(42);
    flac.set([0x66, 0x4c, 0x61, 0x43, 0, 0, 0, 34], 0);
    new DataView(flac.buffer).setUint32(18, 88_200 << 12);
    expect(rateOf(flac.buffer)).toBe(88_200);
    expect(rateOf(Uint8Array.from([0xff, 0xfb, 0x90, 0, 0, 0]).buffer)).toBe(44_100);
    expect(rateOf(new ArrayBuffer(3))).toBeNull();
  });
});

const sent = (...names: string[]) => names.map((name) => ({ name, loud: 0.1 }));
const found = (state: "same" | "changed" | "new", ...names: string[]) => names.map((name) => ({ name, state, bytes: 1 }));

describe("a sound on its way back", () => {
  it("is known by its name, also as another kind of file or with a word added", () => {
    const files = sent("step-1.wav", "step-10.wav", "step-2.wav", "step-3.wav");
    const { back, strangers } = returned({ files, found: [...found("same", "step-1.wav", "step-3.wav"), ...found("changed", "step-2.wav"), ...found("new", "step-10.flac", "step-3 better.wav", "boots.wav")] });
    expect(back.map(({ sent: { name }, name: file }) => [name, file])).toEqual([["step-10.wav", "step-10.flac"], ["step-2.wav", "step-2.wav"], ["step-3.wav", "step-3 better.wav"]]);
    expect(strangers).toEqual(["boots.wav"]);
  });

  it("may have any name when only one went out", () => {
    expect(returned({ files: sent("bell.wav"), found: found("new", "Final mix.flac") }).back).toHaveLength(1);
    expect(returned({ files: sent("bell.wav"), found: found("same", "bell.wav") }).back).toHaveLength(0);
  });

  it("becomes a version that is as loud as the one before, with what nobody changed beside it", () => {
    const files = [{ name: "door-open-1.wav", heard: "door-open", loud: loudnessOf([tone(0.1).getChannelData(0)], 1000) }, { name: "door-open-2.wav", heard: "door-open", loud: 0.3 }];
    const commands = asVersion("door", world({ sound: { door: { volume: 1, takes: [] } } }), [
      { sent: files[0], file: "sa.wav", sound: tone(0.4), changed: true }, { sent: files[1], file: "sb.wav", sound: tone(0.3), changed: false },
    ], { name: "Cleaner", program: "Audacity" });
    expect(commands.map(({ type }) => type)).toEqual(["add_sound_file", "add_sound_file", "add_sound_version"]);
    expect(commands[0].about).toMatchObject({ name: "Cleaner, door-open-1", license: "CC0", source: "All Floors AI, improved in Audacity" });
    expect(commands[2].version).toMatchObject({ volume: 0.5, pitch: 1, takes: [{ file: "sa.wav", heard: "door-open" }, { file: "sb.wav", heard: "door-open" }] });
  });

  it("keeps the license of a recording, and the recordings that stand in for something else", () => {
    const opens = { file: "s1.wav", end: 1, heard: "door-open" }, closes = { file: "s2.wav", end: 1, heard: "door-close" };
    const before = world({ sound: { door: { takes: [opens, closes] } }, sound_files: { "s1.wav": { name: "Gate", seconds: 1, license: "Bought", source: "A shop" } } });
    const [file, version] = asVersion("door", before, [{ sent: { name: "door-open.wav", heard: "door-open", loud: 0.2 }, file: "s3.wav", sound: tone(0.2), changed: true }], { name: "Better", program: "" });
    expect(file.about).toMatchObject({ license: "Bought", source: "A shop, improved" });
    expect((version.version as { takes: unknown[] }).takes).toEqual([closes, { file: "s3.wav", start: 0, end: 1, heard: "door-open" }]);
  });

  it("is heard only for the recording it stands in for", () => {
    const sound = { door: { takes: [{ file: "s1.wav", end: 1, heard: "door-open" }] } };
    expect(changed(sound, "door-open").takes).toHaveLength(1);
    expect(changed(sound, "door-close").takes).toEqual([]);
    // Taken out once more, both are there again: the one from before in place of the opening, and the studio's own.
    const files = goingOut("door", { sound }).map(({ file }) => file);
    expect(files).toEqual(expect.arrayContaining(["own/s1.wav", "door-close.mp3"]));
    expect(files.filter((file) => file.startsWith("door-open"))).toEqual([]);
  });
});

describe("versions", () => {
  const first = { id: "first", name: "The studio's own", takes: [], volume: 0.5, pitch: 1 }, better = { id: "v1", name: "Cleaner", takes: [{ file: "s1.wav", start: 0, end: 1, fade_in: 0, fade_out: 0 }], volume: 1, pitch: 1 };

  it("know which one is heard, by its files", () => {
    const versions = { sound_versions: { bell: [first, better] } };
    expect(versionNow("bell", versions)?.id).toBe("first");
    expect(versionNow("bell", { ...versions, sound: { bell: { volume: 0.2, takes: [{ file: "s1.wav", end: 1 }] } } })?.id).toBe("v1");
    expect(versionNow("music", { music: { piece: "snow" }, sound_versions: { music: [{ ...first, piece: "snow" }, better] } })?.id).toBe("first");
    expect(versionNow("bell", {})).toBeUndefined();
  });

  it("can be listened to without choosing them", () => {
    expect(withVersion("bell", world({ sound: { steps: { volume: 0.4 } } }), better).sound).toMatchObject({ steps: { volume: 0.4 }, bell: { takes: better.takes } });
    expect(withVersion("music", world({}), { ...first, piece: "snow" }).music).toEqual({ piece: "snow", volume: 0.5 });
  });

  it("are as loud as each other, within what a volume can be", () => {
    expect(evened(1, 0.1, 0.4)).toBe(0.5);
    expect(evened(1, 0.9, 0.01)).toBe(2);
    expect(evened(0.7, 0, 0.3)).toBe(0.7);
    const quiet = shaped(tone(0.2), { start: 0, end: 1, fadeIn: 0, fadeOut: 0, loud: 1, pitch: 1 })[0], waits = new Float32Array(3000);
    waits.set(quiet, 1000);
    expect(loudnessOf([waits], 1000)).toBeCloseTo(loudnessOf([quiet], 1000), 2);
  });
});
