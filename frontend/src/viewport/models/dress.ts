import type * as THREE from "three";
import { closeGlb, openGlb, without } from "./glbFile";

/** What is there for games and only in the way of whoever wants to change a model: lighter copies and shapes to collide with. */
const FOR_GAMES = /_LOD[1-9]|^U(CX|BX|SP|CP)_/;

/** A model's own file under another name and with its paint in a colour. Every part it is made of stays as it was. */
export function dressed(file: ArrayBuffer, from: string, name: string, paint: THREE.Color): Uint8Array<ArrayBuffer> {
  const glb = openGlb(file);
  for (const node of glb.json.nodes ?? []) node.name = node.name?.replace(from, name);
  for (const material of glb.json.materials ?? []) if (material.name?.endsWith("_Paint")) Object.assign(material.pbrMetallicRoughness as object, { baseColorFactor: [paint.r, paint.g, paint.b, 1] });
  return closeGlb(glb);
}

/** The same model to work on: one level, with parts that are called what they are. */
export function toWorkOn(file: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const glb = without(openGlb(file), (name) => FOR_GAMES.test(name));
  for (const node of glb.json.nodes ?? []) node.name = node.name?.replace(/_LOD0/, "");
  return closeGlb(glb);
}
