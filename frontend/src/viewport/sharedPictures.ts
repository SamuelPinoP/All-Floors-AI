import type { PackFile } from "./gamePack";

interface View { byteOffset?: number; byteLength: number }
interface Gltf {
  buffers?: { byteLength: number }[];
  bufferViews?: View[];
  accessors?: { bufferView?: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string; name?: string }[];
  textures?: { source?: number; name?: string }[];
}

const JSON_PART = 0x4e4f534a, BIN_PART = 0x004e4942;
const padded = (length: number) => (length + 3) & ~3;

function open(glb: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), length = view.getUint32(12, true), start = 20 + length;
  return { json: JSON.parse(new TextDecoder().decode(glb.subarray(20, start))) as Gltf, bin: start + 8 <= glb.length ? glb.subarray(start + 8, start + 8 + view.getUint32(start, true)) : new Uint8Array() };
}

function close(json: Gltf, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json)), textSize = padded(text.length), binSize = padded(bin.length);
  const glb = new Uint8Array(12 + 8 + textSize + (binSize ? 8 + binSize : 0)), view = new DataView(glb.buffer);
  [0x46546c67, 2, glb.length, textSize, JSON_PART].forEach((value, i) => view.setUint32(i * 4, value, true));
  glb.fill(0x20, 20 + text.length, 20 + textSize).set(text, 20);
  if (binSize) {
    view.setUint32(20 + textSize, binSize, true);
    view.setUint32(24 + textSize, BIN_PART, true);
    glb.set(bin, 28 + textSize);
  }
  return glb;
}

/** A short number for some bytes, to tell pictures apart. */
function markOf(bytes: Uint8Array): string {
  let mark = 2166136261;
  for (const byte of bytes) mark = Math.imul(mark ^ byte, 16777619);
  return `${bytes.length}-${mark >>> 0}`;
}

/**
 * Takes the pictures that several models share out of their files, so a game holds one brick wall and not one for each house.
 * A model finds them in `Textures`, next to it. Pictures of a single model stay inside it.
 */
export function sharePictures(files: PackFile[]): { files: PackFile[]; textures: Map<string, Uint8Array> } {
  const opened = files.map(({ bytes }) => open(bytes)), seen = new Map<string, number>(), marks = opened.map(({ json, bin }) => (json.images ?? []).map(({ bufferView }) => {
    if (bufferView === undefined) return "";
    const { byteOffset = 0, byteLength } = json.bufferViews![bufferView];
    return markOf(bin.subarray(byteOffset, byteOffset + byteLength));
  }));
  for (const list of marks) for (const mark of new Set(list)) if (mark) seen.set(mark, (seen.get(mark) ?? 0) + 1);
  const textures = new Map<string, Uint8Array>(), names = new Map<string, string>(), taken = new Set<string>();
  const shared = files.map((file, i) => {
    const { json, bin } = opened[i], out = new Set<number>();
    json.images?.forEach((image, k) => {
      const mark = marks[i][k];
      image.name ??= json.textures?.find(({ source }) => source === k)?.name;
      if ((seen.get(mark) ?? 0) < 2) return;
      if (!names.has(mark)) {
        const base = image.name ?? "T_Shared", ending = image.mimeType === "image/png" ? "png" : "jpg";
        let name = `${base}.${ending}`;
        for (let n = 2; taken.has(name); n++) name = `${base}_${n}.${ending}`;
        taken.add(name);
        names.set(mark, name);
        const { byteOffset = 0, byteLength } = json.bufferViews![image.bufferView!];
        textures.set(name, bin.slice(byteOffset, byteOffset + byteLength));
      }
      out.add(image.bufferView!);
      image.uri = `Textures/${encodeURIComponent(names.get(mark)!)}`;
      delete image.bufferView;
    });
    if (!out.size) return json.images?.length ? { ...file, bytes: close(json, bin) } : file;
    // The numbers that are left move together.
    const kept = json.bufferViews!.map((view, k) => ({ view, k })).filter(({ k }) => !out.has(k)), place = new Map(kept.map(({ k }, at) => [k, at]));
    const rest = new Uint8Array(kept.reduce((sum, { view }) => sum + padded(view.byteLength), 0));
    let at = 0;
    json.bufferViews = kept.map(({ view }) => {
      const { byteOffset = 0, byteLength } = view, moved = { ...view, byteOffset: at };
      rest.set(bin.subarray(byteOffset, byteOffset + byteLength), at);
      at += padded(byteLength);
      return moved;
    });
    for (const user of [...json.accessors ?? [], ...json.images ?? []]) if (user.bufferView !== undefined) user.bufferView = place.get(user.bufferView)!;
    json.buffers = [{ byteLength: rest.length }];
    return { ...file, bytes: close(json, rest) };
  });
  return { files: shared, textures };
}
