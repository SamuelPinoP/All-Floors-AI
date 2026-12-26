import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { describe, expect, it } from "vitest";
import { musicPiece, piecesOf, soundFile } from "./saveSounds";
import type { Samples } from "./wave";

const whole = (seconds: number): Samples => ({ sampleRate: 100, length: seconds * 100, numberOfChannels: 1, getChannelData: () => new Float32Array(seconds * 100).fill(0.5) });
const make = (pieces: Parameters<typeof soundFile>[0]) => soundFile(pieces, () => Promise.resolve(whole(200)), () => Promise.resolve(new ArrayBuffer(1)));

describe("a sound saved as a file", () => {
  it("is every way it's heard, louder and higher as it was set", async () => {
    const pieces = piecesOf("step-grass", { sound: { steps: { volume: 0.5 }, "step-grass": { pitch: 2 } } });
    expect(pieces.length).toBeGreaterThanOrEqual(8);
    expect(pieces[0]).toMatchObject({ name: "steps-on-grass-1", file: "step-grass.mp3", cut: { loud: 0.25, pitch: 2 } });
    const { name, file } = await make(pieces), files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    expect(name).toBe("steps-on-grass.zip");
    expect(Object.keys(files)).toEqual([...pieces.map((piece) => `${piece.name}.wav`), "README.txt"]);
  });

  it("is one WAV file when there is one way, and one's own recording as it was cut", async () => {
    const take = { file: "s1.wav", start: 1, end: 3 }, pieces = piecesOf("door", { sound: { door: { takes: [take] } } });
    expect(pieces).toEqual([{ name: "doors", file: "own/s1.wav", cut: { start: 1, end: 3, fadeIn: 0, fadeOut: 0, loud: 1, pitch: 1 } }]);
    const { name, file } = await make(pieces);
    expect([name, file.type, file.size]).toEqual(["doors", "audio/wav", 44 + 200 * 2]);
  });

  it("is the part of the music that goes round", () => {
    expect(musicPiece({ piece: "snow", volume: 0.5 })).toMatchObject({ file: "music/snow.mp3", cut: { start: 0.25, loud: 0.25 } });
    expect(musicPiece({ piece: "own", take: { file: "s2.mp3", end: 9 } }).file).toBe("own/s2.mp3");
  });
});
