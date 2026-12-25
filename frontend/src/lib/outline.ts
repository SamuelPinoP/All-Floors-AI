import type { SceneObject } from "../types";
import { filterSceneObjects } from "./sceneObjects";

const ORDER = ["People", "Buildings", "Props", "Vehicles", "Vegetation", "Gardens"];
/** A kind with more things than this puts the same ones in one row. */
const MANY = 12, SAME = 3;

export interface FolderRow { type: "kind" | "stack"; key: string; name: string; open: boolean; objects: SceneObject[]; depth: number; group?: boolean }
export interface ObjectRow { type: "object"; key: string; object: SceneObject; depth: number }
export type OutlineRow = FolderRow | ObjectRow;

/** "Streetlight 07" without its number. */
export const plainName = (label: string) => label.replace(/\s+\d+$/, "");

function gather<T>(list: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of list) {
    const key = keyOf(item), known = map.get(key);
    if (known) known.push(item); else map.set(key, [item]);
  }
  return map;
}

/**
 * The rows of the Objects panel: kinds, and in them named groups, stacks of the same thing, and single objects.
 *
 * `opened` holds what a person opened or closed. Everything that a search finds is shown.
 */
export function outline(objects: SceneObject[], query: string, opened: Record<string, boolean>): OutlineRow[] {
  const searching = Boolean(query.trim()), rows: OutlineRow[] = [];
  const rank = (name: string) => ORDER.indexOf(name) + 1 || 99;
  const kinds = [...gather(filterSceneObjects(objects, query), (object) => object.category)].sort((a, b) => rank(a[0]) - rank(b[0]));
  for (const [kind, all] of kinds) {
    const open = searching || (opened[kind] ?? true);
    rows.push({ type: "kind", key: kind, name: kind, open, objects: all, depth: 0 });
    if (!open) continue;
    const folder = (name: string, inside: SceneObject[], group: boolean) => {
      const key = `${kind}/${group ? "group" : "same"}/${name}`, isOpen = searching || (opened[key] ?? false);
      rows.push({ type: "stack", key, name, open: isOpen, objects: inside, depth: 1, group });
      if (isOpen) for (const object of inside) rows.push({ type: "object", key: object.id, object, depth: 2 });
    };
    for (const [name, inside] of gather(all.filter((object) => object.group_name), (object) => object.group_name!)) folder(name, inside, true);
    const loose = all.filter((object) => !object.group_name);
    const same = gather(loose, (object) => plainName(object.label));
    for (const object of loose) {
      const name = plainName(object.label), inside = same.get(name)!;
      if (all.length <= MANY || inside.length < SAME) rows.push({ type: "object", key: object.id, object, depth: 1 });
      else if (inside[0] === object) folder(name, inside, false);
    }
  }
  return rows;
}

/** The folders to open so that an object's row shows. */
export function foldersOf(objects: SceneObject[], id: string): string[] {
  const object = objects.find((item) => item.id === id);
  if (!object) return [];
  const folder = object.group_name ? `group/${object.group_name}` : `same/${plainName(object.label)}`;
  return [object.category, `${object.category}/${folder}`];
}
