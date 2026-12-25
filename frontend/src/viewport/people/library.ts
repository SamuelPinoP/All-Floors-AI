/** The files that people are made from. docs/MODELS.md says where they come from. */

export interface Parts<Meta> { meta: Meta; arrays: Record<string, ArrayLike<number>> }
export interface BodyMeta {
  count: number;
  /** Every joint, its parent, and the vertices whose middle it sits at. */
  bones: { name: string; parent: string | null; at: number[] }[];
  /** The vertices around the top of the skull. */
  top: number[];
  /** Where each move of the body starts in `moved` and how many vertices it takes. */
  shapes: Record<string, [start: number, count: number]>;
  slots: string[];
  skins: SkinFile[];
}
export interface SkinFile { id: string; age: "young" | "middleage" | "old"; kin: Kin; sex: "female" | "male"; tone: [number, number, number] }
export type Kin = "african" | "asian" | "caucasian";
export interface PieceMeta {
  /** How many vertices the body had that this piece was made for. */
  body: number;
  /** For x, y and z: two vertices of the body and how far apart they were when the piece was made. */
  scale: ([a: number, b: number, length: number] | null)[];
  normal: boolean;
  /** Has see-through edges. */
  cut: boolean;
  twoSided: boolean;
}

const TYPES = { Float32Array, Uint32Array, Uint16Array, Int16Array, Uint8Array, Int8Array };

export function readParts<Meta>(buffer: ArrayBuffer): Parts<Meta> {
  const length = new DataView(buffer).getUint32(0, true);
  const { meta, parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    meta: Meta; parts: { name: string; type: keyof typeof TYPES; offset: number; length: number }[];
  };
  return { meta, arrays: Object.fromEntries(parts.map(({ name, type, offset, length: count }) => [name, new TYPES[type](buffer, 4 + length + offset, count)])) };
}

/** The files that came with an exported game, as base64. A page opened from the disk may not read files beside it. */
const packed = () => (globalThis as { ALL_FLOORS_PEOPLE?: Record<string, string> }).ALL_FLOORS_PEOPLE ?? null;

/** Where a picture is. */
export function pathOf(file: string): string {
  const inside = packed()?.[file];
  return inside ? `data:image/webp;base64,${inside}` : `${import.meta.env?.BASE_URL ?? "/"}people/${file}`;
}

/** The shapes that came with an exported game, to hand to a worker, or null in the studio. */
export function carried(): Record<string, ArrayBuffer> | null {
  const files = packed();
  return files && Object.fromEntries(Object.entries(files).filter(([name]) => name.endsWith(".bin")).map(([name, text]) => {
    const letters = atob(text), bytes = new Uint8Array(letters.length);
    for (let i = 0; i < letters.length; i++) bytes[i] = letters.charCodeAt(i);
    return [name, bytes.buffer];
  }));
}

/** Reads from files that are here already. */
export const readFrom = (files: Record<string, ArrayBuffer>) => (file: string) =>
  files[file] ? Promise.resolve(files[file]) : Promise.reject(new Error(`${file} isn't in this game.`));

async function download(file: string): Promise<ArrayBuffer> {
  const answer = await fetch(pathOf(file));
  if (!answer.ok) throw new Error(`Could not read ${file}.`);
  return answer.arrayBuffer();
}

/** Reads each file once. Tests hand it their own way to read. */
export class Library {
  private files = new Map<string, Promise<Parts<unknown>>>();

  constructor(private read: (file: string) => Promise<ArrayBuffer> = download) {}

  body(): Promise<Parts<BodyMeta>> { return this.open<BodyMeta>("body"); }
  piece(name: string): Promise<Parts<PieceMeta>> { return this.open<PieceMeta>(name); }

  private open<Meta>(name: string): Promise<Parts<Meta>> {
    let file = this.files.get(name);
    if (!file) {
      this.files.set(name, file = this.read(`${name}.bin`).then((buffer) => readParts<unknown>(buffer)));
      // A file that couldn't be read is asked for again next time.
      file.catch(() => this.files.delete(name));
    }
    return file as Promise<Parts<Meta>>;
  }
}
