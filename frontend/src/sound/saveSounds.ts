import { strToU8, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import type { Preview, Take } from "../types";
import { readSound } from "./files";
import { ownFile } from "./ownFile";
import { changed, SOUNDS, type SoundName } from "./mix";
import { cutsOf, fileOf, MUSIC, musicFile, roundOf, SHOTS, type Loop, type Shot } from "./recordings";
import { cutOf, shaped, wavOf, type Cut, type Samples } from "./wave";

const isShot = (heard: Shot | Loop): heard is Shot => (SHOTS as string[]).includes(heard);
const plain = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-");

interface Piece { name: string; file: string; cut: Cut }

/** The files a sound is saved as, one for each way it is heard, with everything that was changed about it. */
export function piecesOf(of: SoundName, { sound }: Pick<Preview, "sound">): Piece[] {
  const { label, heard } = SOUNDS[of], all = (heard as Array<Shot | Loop>).flatMap((one): Array<Omit<Piece, "name">> => {
    const { loud, pitch, takes, set } = changed(sound, one);
    if (takes.length) return takes.map((take) => ({ file: ownFile(take.file), cut: cutOf(take, loud, pitch) }));
    const cuts = isShot(one) ? cutsOf(one, set).map(([start, length]) => [start, start + length]) : [roundOf(one, set)];
    return cuts.map(([start, end]) => ({ file: fileOf(one, set), cut: { start, end, fadeIn: 0, fadeOut: 0, loud, pitch } }));
  });
  // A recording of one's own stands behind several names, but it's one file.
  const once = all.filter(({ file, cut }, i) => all.findIndex((other) => other.file === file && other.cut.start === cut.start && other.cut.end === cut.end) === i);
  return once.map((piece, i) => ({ ...piece, name: once.length > 1 ? `${plain(label)}-${i + 1}` : plain(label) }));
}

export function musicPiece({ piece, volume = 1, take }: NonNullable<Preview["music"]>): Piece {
  const loud = volume ** 2;
  if (take) return { name: "music", file: ownFile((take as Take).file), cut: cutOf(take, loud) };
  const [start, end] = MUSIC[piece];
  return { name: `music-${piece}`, file: musicFile(piece), cut: { start, end, fadeIn: 0, fadeOut: 0, loud, pitch: 1 } };
}

/** WAV files of some sounds: one by itself, or several in a ZIP. */
export async function soundFile(pieces: Piece[], decode: (bytes: ArrayBuffer) => Promise<Samples>, read = readSound): Promise<{ name: string; file: Blob }> {
  const opened = new Map<string, Promise<Samples>>(), files: Record<string, [Uint8Array, { level: 6 }]> = {};
  for (const { name, file, cut } of pieces) {
    if (!opened.has(file)) opened.set(file, read(file).then(decode));
    const whole = await opened.get(file)!;
    files[`${name}.wav`] = [wavOf(shaped(whole, cut), whole.sampleRate), { level: 6 }];
  }
  const [[name, [first]]] = Object.entries(files);
  if (pieces.length === 1) return { name: name.slice(0, -4), file: new Blob([first as BlobPart], { type: "audio/wav" }) };
  const about = "Made with All Floors AI. The studio's own sounds are free for any game or film, sold or not (CC0).\nA recording that you brought in keeps the license it came with.\n";
  return { name: `${pieces[0].name.replace(/-1$/, "")}.zip`, file: new Blob([zipSync({ ...files, "README.txt": [strToU8(about), { level: 6 }] }) as BlobPart], { type: "application/zip" }) };
}
