/** A binary glTF file, opened just far enough to rename, move and leave out what is in it. Its shapes and pictures stay as they are, byte for byte. */
interface Node { name?: string; mesh?: number; children?: number[]; translation?: number[]; scale?: number[]; [more: string]: unknown }
interface Primitive { attributes: Record<string, number>; indices?: number; material?: number; targets?: Record<string, number>[]; [more: string]: unknown }
interface View { buffer: number; byteOffset?: number; byteLength: number; [more: string]: unknown }
export interface Glb {
  json: {
    scene?: number; scenes?: { nodes?: number[] }[]; nodes?: Node[]; meshes?: { name?: string; primitives: Primitive[] }[]; accessors?: { bufferView?: number; sparse?: unknown; [more: string]: unknown }[];
    bufferViews?: View[]; buffers?: { byteLength: number }[]; materials?: { name?: string; [more: string]: unknown }[]; textures?: { name?: string; source?: number; extensions?: Record<string, { source?: number }>; [more: string]: unknown }[];
    images?: { name?: string; bufferView?: number; uri?: string }[]; skins?: unknown[]; animations?: unknown[]; [more: string]: unknown;
  };
  data: Uint8Array;
}

export function openGlb(file: ArrayBuffer): Glb {
  const view = new DataView(file), length = view.getUint32(12, true), start = 20 + length;
  return {
    json: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))),
    data: start + 8 <= file.byteLength ? new Uint8Array(file, start + 8, view.getUint32(start, true)) : new Uint8Array(),
  };
}

export function closeGlb({ json, data }: Glb): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(json)), room = Math.ceil(text.length / 4) * 4, rest = Math.ceil(data.length / 4) * 4;
  const out = new Uint8Array(20 + room + (rest ? 8 + rest : 0)), head = new DataView(out.buffer);
  out.set(new TextEncoder().encode("glTF"));
  [2, out.length, room, 0x4e4f534a].forEach((value, i) => head.setUint32(4 + i * 4, value, true));
  out.fill(0x20, 20, 20 + room).set(text, 20);
  if (rest) {
    head.setUint32(20 + room, rest, true);
    head.setUint32(24 + room, 0x004e4942, true);
    out.set(data, 28 + room);
  }
  return out;
}

/** Numbers what is used from the start again. */
function sweep<T>(list: T[] | undefined, used: Set<number>) {
  const kept = [...used].sort((a, b) => a - b), at = new Map(kept.map((old, now) => [old, now]));
  return { list: kept.map((i) => list![i]), at: (old: number) => at.get(old)! };
}

/** Leaves out the nodes that aren't wanted, with everything that only they needed. */
export function without({ json, data }: Glb, unwanted: (name: string) => boolean): Glb {
  const file = structuredClone(json), nodes = file.nodes ?? [], used = new Set<number>();
  const keep = (list?: number[]) => list?.filter((i) => !unwanted(nodes[i].name ?? ""));
  const visit = (i: number) => {
    used.add(i);
    if (nodes[i].children) nodes[i].children = keep(nodes[i].children);
    nodes[i].children?.forEach(visit);
  };
  for (const scene of file.scenes ?? []) { scene.nodes = keep(scene.nodes); scene.nodes?.forEach(visit); }
  // A skeleton or a movement names nodes from everywhere, so such a file only loses what is drawn.
  if (file.skins?.length || file.animations?.length || used.size === nodes.length) return { json: file, data };

  const kept = sweep(nodes, used);
  for (const node of kept.list) if (node.children) node.children = node.children.map(kept.at);
  for (const scene of file.scenes ?? []) if (scene.nodes) scene.nodes = scene.nodes.map(kept.at);
  file.nodes = kept.list;
  return tidy({ json: file, data });
}

const numbered = (values: (number | undefined)[]) => new Set(values.filter((value) => value !== undefined));

/** Leaves out the shapes, surfaces and pictures that no node needs any more. */
export function tidy({ json, data }: Glb): Glb {
  const file = structuredClone(json), nodes = file.nodes ?? [];
  const meshes = sweep(file.meshes, numbered(nodes.map(({ mesh }) => mesh)));
  for (const node of nodes) if (node.mesh !== undefined) node.mesh = meshes.at(node.mesh);
  file.meshes = meshes.list;
  const parts = file.meshes.flatMap(({ primitives }) => primitives), numbers = (part: Primitive) => [...Object.values(part.attributes), ...(part.targets ?? []).flatMap((set) => Object.values(set)), part.indices];
  const accessors = sweep(file.accessors, numbered(parts.flatMap(numbers)));
  for (const part of parts) {
    for (const set of [part.attributes, ...part.targets ?? []]) for (const name of Object.keys(set)) set[name] = accessors.at(set[name]);
    if (part.indices !== undefined) part.indices = accessors.at(part.indices);
  }
  file.accessors = accessors.list;
  const materials = sweep(file.materials, numbered(parts.map(({ material }) => material)));
  for (const part of parts) if (part.material !== undefined) part.material = materials.at(part.material);
  file.materials = materials.list;
  // Every `...Texture` of a surface names a picture, also those of its extensions.
  const worn: { index: number }[] = [], look = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    for (const [name, inside] of Object.entries(value)) if (name.endsWith("Texture") && typeof inside?.index === "number") worn.push(inside); else look(inside);
  };
  look(file.materials);
  const textures = sweep(file.textures, new Set(worn.map(({ index }) => index)));
  for (const one of worn) one.index = textures.at(one.index);
  file.textures = textures.list;
  const sources = file.textures.flatMap((texture) => [texture, ...Object.values(texture.extensions ?? {})]).filter(({ source }) => source !== undefined) as { source: number }[], images = sweep(file.images, new Set(sources.map(({ source }) => source)));
  for (const one of sources) one.source = images.at(one.source);
  file.images = images.list;
  const users = [...file.accessors, ...file.images], shared = sweep(file.bufferViews, numbered(users.map(({ bufferView }) => bufferView)));
  for (const item of users) if (item.bufferView !== undefined) item.bufferView = shared.at(item.bufferView);
  const pieces: Uint8Array[] = [];
  let length = 0;
  file.bufferViews = shared.list.map((view) => {
    const from = view.byteOffset ?? 0, piece = data.subarray(from, from + view.byteLength), start = length;
    pieces.push(piece);
    length += Math.ceil(piece.length / 4) * 4;
    return { ...view, byteOffset: start };
  });
  const smaller = new Uint8Array(length);
  pieces.forEach((piece, i) => smaller.set(piece, file.bufferViews![i].byteOffset));
  file.buffers = [{ byteLength: length }];
  // A file may not hold empty lists.
  for (const name of ["meshes", "accessors", "materials", "textures", "images", "bufferViews"] as const) if (!file[name]?.length) delete file[name];
  if (!length) delete file.buffers;
  return { json: file, data: smaller };
}

/** Everything in the file under one new node, moved and then made larger or smaller. */
export function under({ json, data }: Glb, name: string, scale: number[], move: number[]): Glb {
  const file = structuredClone(json), scene = file.scenes![file.scene ?? 0];
  file.nodes!.push({ name, children: scene.nodes ?? [], scale, translation: move.map((value, i) => value * scale[i]) });
  scene.nodes = [file.nodes!.length - 1];
  return { json: file, data };
}

/** Gives each picture the name of what shows it, so that a program lists `T_brick_Normal` and not `Image_7`. */
export function withNamedPictures({ json, data }: Glb): Glb {
  const file = structuredClone(json);
  for (const texture of file.textures ?? []) {
    const image = file.images?.[texture.source ?? texture.extensions?.EXT_texture_webp?.source ?? -1];
    if (image && texture.name) image.name ??= texture.name;
  }
  return { json: file, data };
}
