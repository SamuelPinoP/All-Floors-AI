import * as THREE from "three";
import type { Model } from "../models/library";
import { RELICS, relicShapes, type Relic } from "./shapes";
import { stuffMaterial, type Stuff } from "./stuff";

export { sizeOfRelic } from "./shapes";
export type { Relic } from "./shapes";
export const isRelicKind = (archetype: string): archetype is Relic => (RELICS as readonly string[]).includes(archetype);

const LEATHER = new THREE.Color("#3b2519"), DETAIL = [1, 0.5, 0.25], known = new Map<string, Model>();

/** The model of something made of iron. Its iron takes the colour of each copy, and its wood has the one that is given here. */
export function relicModel(kind: Relic, wood: string): Model {
  const key = `${kind}|${wood}`, before = known.get(key);
  if (before) return before;
  const levels = DETAIL.map((fine) => relicShapes(kind, fine)), colours: Record<Stuff, THREE.Color> = { iron: new THREE.Color(1, 1, 1), wood: new THREE.Color(wood).lerp(new THREE.Color("#57483a"), 0.35), leather: LEATHER };
  const [first, ...also] = (Object.keys(levels[0]) as Stuff[]).sort((a, b) => Number(b === "iron") - Number(a === "iron")).map((stuff): Model => ({ name: `${kind}_${stuff}`, levels: levels.map((level) => level[stuff]!), material: stuffMaterial(stuff, colours[stuff]) }));
  const model = { ...first, also };
  known.set(key, model);
  return model;
}
