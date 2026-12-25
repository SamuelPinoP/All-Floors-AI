/** The files that people are made from. docs/MODELS.md says where they come from. */
import { download } from "./files";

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

/** A costume in layers. Every point hangs on three of the body's, and takes its bones from them. */
export interface CostumeMeta {
  body: number;
  layers: { color: string; kind: "cloth" | "wool" | "leather" | "metal" | "hair"; near: [start: number, count: number]; middle: [start: number, count: number]; far: [start: number, count: number] }[];
  /** What it takes the place of: shoes, trouser legs below a height, and the sleeves under it. */
  hides: { shoes: boolean; below: number; sleeves: boolean };
}

const TYPES = { Float32Array, Uint32Array, Uint16Array, Int16Array, Uint8Array, Int8Array };

export function readParts<Meta>(buffer: ArrayBuffer): Parts<Meta> {
  const length = new DataView(buffer).getUint32(0, true);
  const { meta, parts } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as {
    meta: Meta; parts: { name: string; type: keyof typeof TYPES; offset: number; length: number }[];
  };
  return { meta, arrays: Object.fromEntries(parts.map(({ name, type, offset, length: count }) => [name, new TYPES[type](buffer, 4 + length + offset, count)])) };
}

/** Reads each file once. Tests hand it their own way to read. */
export class Library {
  private files = new Map<string, Promise<Parts<unknown>>>();

  constructor(private read: (file: string) => Promise<ArrayBuffer> = download) {}

  body(): Promise<Parts<BodyMeta>> { return this.open<BodyMeta>("body"); }
  piece(name: string): Promise<Parts<PieceMeta>> { return this.open<PieceMeta>(name); }

  costume(name: string): Promise<Parts<CostumeMeta>> { return this.open<CostumeMeta>(`costume-${name}`); }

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
