import * as THREE from "three";
import type { Glb } from "./glbFile";
import { under } from "./glbFile";

/** Lighter copies, and shapes that only stop a player. */
const HELPER = /_LOD[1-9]\d*$|^(UCX|UBX|USP|UCP)_/;
export const isHelper = (name: string) => HELPER.test(name);
/** How many times larger a model gets when a program counts in another unit: centimetres, millimetres, inches. */
const UNITS = [100, 1000, 39.3701].flatMap((times) => [times, 1 / times]);
const SLOTS = ["baseColorTexture", "normalTexture", "metallicRoughnessTexture", "occlusionTexture", "emissiveTexture"] as const;
type Slot = (typeof SLOTS)[number];
const CALLED: Record<Slot, string> = {
  baseColorTexture: "the picture of its color", normalTexture: "its bumps", metallicRoughnessTexture: "the picture of its roughness and metal", occlusionTexture: "its shade in the corners", emissiveTexture: "what glows on it",
};
/** Those of a surface that are about how it shines stand one level down. */
const SHINE: readonly Slot[] = ["baseColorTexture", "metallicRoughnessTexture"];
type Material = NonNullable<Glb["json"]["materials"]>[number];
interface Worn { index: number; texCoord?: number }

const shelf = (material: Material, slot: Slot) => (SHINE.includes(slot) ? (material.pbrMetallicRoughness as Record<string, unknown> | undefined) : material);
const worn = (material: Material, slot: Slot) => shelf(material, slot)?.[slot] as Worn | undefined;

/** Everything that is drawn: its name, and the box around it in the model. */
function drawn({ json }: Glb) {
  const all: Array<{ name: string; mesh: number; box: THREE.Box3 }> = [];
  const visit = (at: number, outer: THREE.Matrix4, called: string) => {
    const node = json.nodes![at], { translation = [0, 0, 0], scale = [1, 1, 1] } = node, rotation = (node.rotation as number[] | undefined) ?? [0, 0, 0, 1];
    const own = node.matrix ? new THREE.Matrix4().fromArray(node.matrix as number[]) : new THREE.Matrix4().compose(new THREE.Vector3(...translation), new THREE.Quaternion(...rotation), new THREE.Vector3(...scale));
    const here = outer.clone().multiply(own), name = node.name ?? called;
    if (node.mesh !== undefined) {
      const box = new THREE.Box3();
      for (const { attributes } of json.meshes![node.mesh].primitives) {
        const { min, max } = json.accessors![attributes.POSITION] as { min?: number[]; max?: number[] };
        if (min && max) box.union(new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max)).applyMatrix4(here));
      }
      all.push({ name, mesh: node.mesh, box });
    }
    for (const child of node.children ?? []) visit(child, here, name);
  };
  for (const at of json.scenes?.[json.scene ?? 0]?.nodes ?? []) visit(at, new THREE.Matrix4(), "");
  return all;
}

const around = (parts: ReturnType<typeof drawn>) => parts.filter(({ name }) => !HELPER.test(name)).reduce((box, part) => box.union(part.box), new THREE.Box3());

/** By how much a program got the unit wrong, or 1. Somebody may also have changed the shape, so it needn't be exact. */
function unitOf(first: THREE.Box3, back: THREE.Box3): number {
  if (first.isEmpty() || back.isEmpty()) return 1;
  const longest = (box: THREE.Box3) => Math.max(...box.getSize(new THREE.Vector3()).toArray()), times = longest(back) / Math.max(1e-6, longest(first));
  if (times > 1 / 8 && times < 8) return 1;
  const off = (unit: number) => Math.abs(Math.log(times / unit)), unit = UNITS.reduce((best, next) => (off(next) < off(best) ? next : best));
  return off(unit) < Math.log(1.7) ? unit : 1;
}

/** Puts the pictures of the first model on the surfaces that lost them. Says which. */
function dress(first: Glb, { json, data }: Glb): { file: Glb; slots: Slot[] } {
  const file = structuredClone(json), slots = new Set<Slot>(), more: Uint8Array[] = [], moved = new Map<number, number>(), from = first.json;
  let length = data.length;
  const bring = ({ index, texCoord }: Worn): Worn | null => {
    if (!moved.has(index)) {
      const texture = from.textures![index], source = texture.source ?? Object.values(texture.extensions ?? {})[0]?.source, image = source === undefined ? undefined : from.images?.[source], view = image?.bufferView === undefined ? undefined : from.bufferViews![image.bufferView];
      if (!image || !view) return null;
      const start = Math.ceil(length / 4) * 4, piece = first.data.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
      more.push(new Uint8Array(start - length), piece);
      length = start + piece.length;
      (file.bufferViews ??= []).push({ buffer: 0, byteOffset: start, byteLength: piece.length });
      (file.images ??= []).push({ ...image, bufferView: file.bufferViews.length - 1 });
      const put = structuredClone(texture);
      delete put.sampler;
      for (const one of [put, ...Object.values(put.extensions ?? {})]) if (one.source !== undefined) one.source = file.images.length - 1;
      (file.textures ??= []).push(put);
      for (const list of ["extensionsUsed", "extensionsRequired"]) for (const name of (from[list] as string[] | undefined) ?? []) {
        if (put.extensions?.[name] && !((file[list] as string[] | undefined) ?? []).includes(name)) (file[list] = [...((file[list] as string[] | undefined) ?? []), name]);
      }
      moved.set(index, file.textures.length - 1);
    }
    return { index: moved.get(index)!, ...(texCoord && { texCoord }) };
  };
  const surfaces = from.materials ?? [], parts = (file.meshes ?? []).flatMap(({ primitives }) => primitives).filter(({ attributes }) => "TEXCOORD_0" in attributes);
  // One surface for everything can come back even when the program wrote none at all.
  if (surfaces.length === 1 && !file.materials?.length && parts.length) {
    file.materials = [{ name: surfaces[0].name, pbrMetallicRoughness: {} }];
    for (const part of parts) part.material = 0;
  }
  file.materials?.forEach((material, at) => {
    const one = surfaces.find(({ name }) => name && name === material.name) ?? (surfaces.length === 1 && file.materials!.length === 1 ? surfaces[0] : undefined);
    if (!one || !parts.some((part) => part.material === at)) return;
    for (const slot of SLOTS) {
      const had = worn(one, slot), put = had && !worn(material, slot) && bring(had);
      if (!put) continue;
      if (SHINE.includes(slot)) {
        const shine = one.pbrMetallicRoughness as Record<string, unknown>;
        material.pbrMetallicRoughness = { ...(material.pbrMetallicRoughness as object), [slot]: put, ...(slot === "baseColorTexture" ? { baseColorFactor: shine.baseColorFactor ?? [1, 1, 1, 1] } : { metallicFactor: shine.metallicFactor ?? 1, roughnessFactor: shine.roughnessFactor ?? 1 }) };
      } else {
        material[slot] = { ...(one[slot] as object), ...put };
        if (slot === "emissiveTexture") material.emissiveFactor = one.emissiveFactor;
      }
      slots.add(slot);
    }
  });
  if (!slots.size) return { file: { json, data }, slots: [] };
  const all = new Uint8Array(length);
  let at = 0;
  for (const piece of [data, ...more]) { all.set(piece, at); at += piece.length; }
  file.buffers = [{ byteLength: length }];
  return { file: { json: file, data: all }, slots: [...slots] };
}

const list = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]);
const sentence = (words: string) => words[0].toUpperCase() + words.slice(1);
const lost = (parts: string[]) => `${list(parts.length > 4 ? [...parts.slice(0, 3), `${parts.length - 3} more parts`] : parts)} ${parts.length > 1 ? "aren't" : "isn't"} there by ${parts.length > 1 ? "their names" : "that name"} any more.`;

export interface RoundTrip {
  /** The model as the studio takes it. */
  file: Glb;
  /** What the other program lost and the studio put back, and what it couldn't, each as a sentence. */
  mended: string[]; lost: string[];
}

/** Looks over a model that comes back from another program, next to the one that went out. */
export function checkRoundTrip(first: Glb, back: Glb): RoundTrip {
  const before = drawn(first), after = drawn(back), mended: string[] = [], gone: string[] = [];
  const { file: dressed, slots } = dress(first, back);
  let file = dressed;
  const unit = unitOf(around(before), around(after));
  if (unit !== 1) {
    const by = unit > 1 ? `${Math.round(unit)} times as large` : `${Math.round(1 / unit)} times smaller`;
    file = under(file, "Size", [1 / unit, 1 / unit, 1 / unit], [0, 0, 0]);
    mended.push(`It came back ${by}, because that program counts in another unit. It has its size again.`);
  }
  if (slots.length) mended.push(`${sentence(list(slots.map((slot) => CALLED[slot])))} ${slots.length > 1 || slots[0] === "normalTexture" ? "were" : "was"} missing, and came back from the first model.`);
  const wears = (glb: Glb, slot: Slot) => (glb.json.materials ?? []).some((material) => worn(material, slot)), missing = SLOTS.filter((slot) => wears(first, slot) && !wears(file, slot));
  const flat = !(back.json.meshes ?? []).some(({ primitives }) => primitives.some(({ attributes }) => "TEXCOORD_0" in attributes));
  if (missing.length) gone.push(`${sentence(list(missing.map((slot) => CALLED[slot])))} ${missing.length > 1 || missing[0] === "normalTexture" ? "are" : "is"} gone.${flat ? " The file no longer says where on the model pictures go (its UVs), so they can't be put back." : ""}`);
  const names = (parts: typeof before) => new Set(parts.filter(({ name }) => name && !HELPER.test(name)).map(({ name }) => name.replace(/_LOD0$/, ""))), had = names(before), has = names(after);
  // One single part needs no name.
  const parts = had.size > 1 ? [...had].filter((name) => !has.has(name)) : [];
  if (parts.length) gone.push(lost(parts));
  const lighter = (all: typeof before) => all.some(({ name }) => /_LOD[1-9]/.test(name));
  if (lighter(before) && !lighter(after)) mended.push("Its lighter copies for the distance are gone. The studio makes new ones.");
  return { file, mended, lost: gone };
}
