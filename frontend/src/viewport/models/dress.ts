import type * as THREE from "three";

/** A model's own file under another name and with its paint in a colour. Every part it is made of stays as it was. */
export function dressed(file: ArrayBuffer, from: string, name: string, paint: THREE.Color): Uint8Array {
  const view = new DataView(file), length = view.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))) as {
    nodes: { name: string }[]; materials: { name: string; pbrMetallicRoughness: { baseColorFactor?: number[] } }[];
  };
  for (const node of json.nodes) node.name = node.name.replace(from, name);
  for (const material of json.materials) if (material.name.endsWith("_Paint")) material.pbrMetallicRoughness.baseColorFactor = [paint.r, paint.g, paint.b, 1];
  const text = new TextEncoder().encode(JSON.stringify(json)), room = Math.ceil(text.length / 4) * 4, rest = new Uint8Array(file, 20 + length), out = new Uint8Array(20 + room + rest.length).fill(0x20), head = new DataView(out.buffer);
  out.set(new Uint8Array(file, 0, 20));
  head.setUint32(8, out.length, true);
  head.setUint32(12, room, true);
  out.set(text, 20);
  out.set(rest, 20 + room);
  return out;
}
