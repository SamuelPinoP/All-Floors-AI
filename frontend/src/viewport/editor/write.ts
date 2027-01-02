import * as THREE from "three";
import { closeGlb, tidy, type Glb } from "../models/glbFile";
import type { Draft, Surface } from "./draft";

const FLOAT = 5126, WHOLE = 5125, PARTS = ["SCALAR", "VEC2", "VEC3", "VEC4"], NAMES: Record<string, string> = { position: "POSITION", normal: "NORMAL", uv: "TEXCOORD_0", uv1: "TEXCOORD_1", color: "COLOR_0" };
const linear = (color: string) => new THREE.Color(color).toArray();

/**
 * The edited model as a file. What wasn't changed is copied from the model's own file byte for byte, so its
 * pictures stay as sharp as they came. Every part is a node with its name, and every surface a material.
 */
export function writeDraft(source: Glb, draft: Draft, name: string): Uint8Array<ArrayBuffer> {
  const json = structuredClone(source.json), chunks: Uint8Array[] = [source.data];
  let length = source.data.length;
  json.accessors ??= []; json.bufferViews ??= []; json.materials ??= [];
  const keep = (values: Float32Array | Uint32Array, size: number, target: number, box?: THREE.Box3) => {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength), room = Math.ceil(length / 4) * 4;
    if (room > length) chunks.push(new Uint8Array(room - length));
    chunks.push(bytes);
    length = room + bytes.length;
    json.bufferViews!.push({ buffer: 0, byteOffset: room, byteLength: bytes.length, target });
    return json.accessors!.push({ bufferView: json.bufferViews!.length - 1, componentType: size ? FLOAT : WHOLE, count: values.length / (size || 1), type: PARTS[(size || 1) - 1], ...(box ? { min: box.min.toArray(), max: box.max.toArray() } : {}) }) - 1;
  };

  const shapes = new Map<THREE.BufferGeometry, { attributes: Record<string, number>; indices: number }>();
  const shape = (geometry: THREE.BufferGeometry) => {
    const existing = shapes.get(geometry);
    if (existing) return existing;
    geometry.computeBoundingBox();
    const attributes: Record<string, number> = {};
    for (const [key, attribute] of Object.entries(geometry.attributes)) {
      if (!NAMES[key]) continue;
      const values = new Float32Array(attribute.count * attribute.itemSize);
      for (let i = 0; i < attribute.count; i++) for (let k = 0; k < attribute.itemSize; k++) values[i * attribute.itemSize + k] = attribute.getComponent(i, k);
      attributes[NAMES[key]] = keep(values, attribute.itemSize, 34962, key === "position" ? geometry.boundingBox! : undefined);
    }
    const made = { attributes, indices: keep(Uint32Array.from(geometry.index!.array), 0, 34963) };
    shapes.set(geometry, made);
    return made;
  };

  const materials = new Map<object, number>(), used = new Set(json.materials.map((material) => material.name));
  const material = (surface: Surface, part: string) => {
    if (surface.from !== null && !surface.look) return surface.from;
    const key = surface.look ?? surface.material, existing = materials.get(key);
    if (existing !== undefined) return existing;
    const own = surface.from === null ? {} : structuredClone(json.materials![surface.from]), { material: shown } = surface, look = surface.look;
    const color = linear(look?.color ?? `#${shown.color.getHexString()}`), finish = (own.pbrMetallicRoughness ?? {}) as Record<string, unknown>;
    let called = surface.from === null || !used.has(surface.name) ? surface.name : `${surface.name} ${part}`;
    for (let i = 2; used.has(called); i++) called = `${surface.name} ${part} ${i}`;
    used.add(called);
    Object.assign(own, {
      name: called,
      pbrMetallicRoughness: { ...finish, baseColorFactor: [...color, look?.opacity ?? shown.opacity], roughnessFactor: look?.roughness ?? shown.roughness, metallicFactor: look?.metalness ?? shown.metalness },
    });
    if (look && look.glow !== "#000000") own.emissiveFactor = linear(look.glow); else if (look) delete own.emissiveFactor;
    if (shown.transparent) own.alphaMode = "BLEND";
    const number = json.materials!.push(own) - 1;
    materials.set(key, number);
    return number;
  };

  const meshes: NonNullable<Glb["json"]["meshes"]> = [], nodes = draft.map((part) => {
    meshes.push({
      name: part.file ?? part.name, primitives: part.skins.map(({ geometry, from, surface }) => ({
        ...(from ? structuredClone(source.json.meshes![from[0]].primitives[from[1]]) : { ...shape(geometry), attributes: { ...shape(geometry).attributes } }), material: material(surface, part.name),
      })),
    });
    return { name: part.file ?? part.name, mesh: meshes.length - 1, translation: [...part.position], rotation: [...part.turn], scale: [...part.scale], ...(part.pinned ? { extras: { turns_here: true } } : {}) };
  });
  json.meshes = meshes;
  json.nodes = [...nodes, { name, children: nodes.map((_, i) => i) }];
  json.scenes = [{ nodes: [nodes.length] }];
  json.scene = 0;
  // They name nodes that are gone. A model that moves by itself isn't opened for editing with its movement.
  delete json.animations; delete json.skins; delete json.cameras;
  const data = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) { data.set(chunk, at); at += chunk.length; }
  json.buffers = [{ byteLength: length }];
  return closeGlb(tidy({ json, data }));
}
