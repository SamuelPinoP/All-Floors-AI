import { closeGlb, openGlb, tidy, type Glb } from "../models/glbFile";

/*
 * Turns a model of the pack into the file that build_world.py expects: each mesh has one name that says what it is,
 * and its colours are in its surfaces, because Unreal's importer leaves colours at the corners out of the surfaces it makes.
 */

/** So many painted copies of a surface at most, for each part of a model. */
const PAINTS = 6;
type Part = NonNullable<Glb["json"]["meshes"]>[number]["primitives"][number];
type Accessor = { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean };

/** The numbers of one accessor, as 0 to 1 where the file counts that way. */
function numbers({ json, data }: Glb, index: number): { values: Float64Array; wide: number } {
  const accessor = json.accessors![index] as unknown as Accessor, view = json.bufferViews![accessor.bufferView!] as { byteOffset?: number; byteStride?: number };
  const wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[accessor.type]!, kind = accessor.componentType, size = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }[kind]!;
  const from = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0), step = view.byteStride ?? wide * size, bytes = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const whole = accessor.normalized ? { 5121: 255, 5123: 65535 }[kind] ?? 1 : 1, values = new Float64Array(accessor.count * wide);
  for (let i = 0; i < accessor.count; i++) for (let k = 0; k < wide; k++) {
    const at = from + i * step + k * size;
    values[i * wide + k] = (kind === 5126 ? bytes.getFloat32(at, true) : kind === 5125 ? bytes.getUint32(at, true) : kind === 5123 ? bytes.getUint16(at, true) : bytes.getUint8(at)) / whole;
  }
  return { values, wide };
}

/** Sorts triangles by colour into a few heaps. Each has the mean of its colours. */
export function heaps(colours: number[][], most: number): { mean: number[]; of: number[] }[] {
  const close = (a: number[], b: number[]) => a.reduce((sum, value, k) => sum + (Math.sqrt(value) - Math.sqrt(b[k])) ** 2, 0);
  const counted = new Map<string, { at: number[]; count: number }>();
  for (const colour of colours) {
    const key = colour.map((value) => Math.round(Math.sqrt(Math.max(0, value)) * 16)).join();
    const one = counted.get(key);
    if (one) one.count++; else counted.set(key, { at: colour, count: 1 });
  }
  const seeds: number[][] = [];
  for (const { at } of [...counted.values()].sort((a, b) => b.count - a.count)) {
    if (seeds.length === most) break;
    // Two seeds that nobody can tell apart would be two surfaces for nothing.
    if (!seeds.some((seed) => close(seed, at) < 0.004)) seeds.push(at);
  }
  const found = seeds.map(() => ({ mean: [0, 0, 0], of: [] as number[] }));
  colours.forEach((colour, i) => {
    let best = 0;
    for (let k = 1; k < seeds.length; k++) if (close(seeds[k], colour) < close(seeds[best], colour)) best = k;
    found[best].of.push(i);
    colour.forEach((value, k) => { found[best].mean[k] += value; });
  });
  return found.filter(({ of }) => of.length).map(({ mean, of }) => ({ mean: mean.map((value) => value / of.length), of }));
}

/** Moves the colours at the corners into the surfaces. A part with several colours gets a surface for each. */
export function paintIn(file: Glb, most = PAINTS): Glb {
  const json = structuredClone(file.json), pieces: Uint8Array[] = [], painted = new Map<string, number>();
  let length = Math.ceil(file.data.length / 4) * 4;
  for (const mesh of json.meshes ?? []) mesh.primitives = mesh.primitives.flatMap((part): Part[] => {
    const colour = part.attributes.COLOR_0;
    if (colour === undefined) return [part];
    const attributes = Object.fromEntries(Object.entries(part.attributes).filter(([name]) => name !== "COLOR_0")), { values, wide } = numbers(file, colour);
    const corners = part.indices === undefined ? Float64Array.from({ length: values.length / wide }, (_, i) => i) : numbers(file, part.indices).values;
    const triangles = Array.from({ length: corners.length / 3 }, (_, i) => [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, c) => sum + values[corners[i * 3 + c] * wide + k], 0) / 3));
    const sorted = heaps(triangles, most);
    return sorted.map(({ mean, of }): Part => {
      const key = `${part.material} ${mean.map((value) => value.toFixed(3))}`;
      if (!painted.has(key)) {
        const from = (part.material === undefined ? {} : structuredClone(json.materials![part.material])) as { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }, inner = from.pbrMetallicRoughness ?? {};
        const factor = inner.baseColorFactor ?? [1, 1, 1, 1], plain = mean.every((value) => value > 0.995);
        painted.set(key, json.materials?.length ?? 0);
        (json.materials ??= []).push({ ...from, name: plain ? from.name : `${from.name ?? "Surface"}_${painted.size}`, pbrMetallicRoughness: { ...inner, baseColorFactor: [...mean.map((value, k) => Math.min(1, value * factor[k])), factor[3]] } });
      }
      if (sorted.length === 1) return { ...part, attributes, material: painted.get(key)! };
      const indices = new Uint32Array(of.length * 3);
      of.forEach((triangle, i) => { for (let k = 0; k < 3; k++) indices[i * 3 + k] = corners[triangle * 3 + k]; });
      json.bufferViews!.push({ buffer: 0, byteOffset: length, byteLength: indices.byteLength });
      json.accessors!.push({ bufferView: json.bufferViews!.length - 1, componentType: 5125, count: indices.length, type: "SCALAR" });
      pieces.push(new Uint8Array(indices.buffer));
      length += indices.byteLength;
      return { ...part, attributes, indices: json.accessors!.length - 1, material: painted.get(key)! };
    });
  });
  const data = new Uint8Array(length);
  data.set(file.data);
  let at = Math.ceil(file.data.length / 4) * 4;
  for (const piece of pieces) { data.set(piece, at); at += piece.length; }
  return tidy({ json: { ...json, buffers: [{ byteLength: length }] }, data });
}

export interface UnrealModel {
  bytes: Uint8Array<ArrayBuffer>;
  /** Where each part has its own middle, from the model's: doors at their hinges, wheels at their hubs. */
  parts: Record<string, [number, number, number]>;
}

/** Where a node stands in the one above it, however the file says so. */
export const placeOf = ({ translation, matrix }: { translation?: number[]; matrix?: unknown }): number[] => translation ?? (Array.isArray(matrix) ? (matrix as number[]).slice(12, 15) : [0, 0, 0]);

/** Gives every mesh a name of its own: the model's for the finest, `_Far1` and on for lighter ones, and the part's after it for what can move. */
export function forUnreal(bytes: Uint8Array, name: string, plant: boolean): UnrealModel {
  const { json, data } = openGlb(bytes.slice().buffer), file = structuredClone(json), nodes = file.nodes ?? [], parts: UnrealModel["parts"] = {}, taken = new Set<string>();
  const own = (node: (typeof nodes)[number], called: string) => {
    let free = called;
    for (let i = 2; taken.has(free); i++) free = `${called}_${i}`;
    taken.add(free);
    node.name = free;
    // Copies of one shape, like the four wheels of a car, become meshes of their own.
    file.meshes!.push({ ...structuredClone(file.meshes![node.mesh!]), name: free });
    node.mesh = file.meshes!.length - 1;
    return free;
  };
  const visit = (index: number, level: string | null, at: number[]) => {
    const node = nodes[index], here = placeOf(node).map((value, i) => value + at[i]), found = /^(.*)_LOD(\d)$/.exec(node.name ?? ""), far = found ? (found[2] === "0" ? "" : `_Far${found[2]}`) : level;
    if (node.mesh !== undefined && node.name?.startsWith("UCX_")) node.name = file.meshes![node.mesh].name = node.name.replace(/[^A-Za-z0-9_]/g, "_");
    else if (node.mesh !== undefined) {
      const part = (found?.[1] ?? node.name ?? "").replace(new RegExp(`^${name}_?`), "").replace(/[^A-Za-z0-9_]/g, "_"), main = !part || !taken.has(name + (far ?? ""));
      const called = own(node, main ? name + (far ?? "") : `${name}_${part}${far ?? ""}`);
      if (!main && !far) parts[called] = here as [number, number, number];
    } else node.name = `${node.name ?? name}_Group`;
    for (const child of node.children ?? []) visit(child, far, here);
  };
  for (const scene of file.scenes ?? []) for (const index of scene.nodes ?? []) visit(index, null, [0, 0, 0]);
  return { bytes: closeGlb(paintIn(tidy({ json: file, data }), plant ? 1 : PAINTS)), parts };
}
