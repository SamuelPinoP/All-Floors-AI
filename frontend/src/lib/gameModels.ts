import { partsOf } from "../engine/spells";
import type { Preview } from "../types";
import { ironLamps } from "../viewport/buildings/buildings";
import { rocksOf } from "../viewport/scenery/rockPlaces";
import { clutterOf } from "../viewport/streets/clutter";
import { isCreature, propFile, propModel } from "../viewport/streets/props";
import { fallenFiles } from "../viewport/wild/fallen";

/** The finished models that a world shows, so that a game takes no others along. */
export function modelFiles(preview: Preview): string[] {
  const old = ironLamps(preview), files = new Set(rocksOf(preview).map(({ model }) => `rocks/${model}.glb`).concat(fallenFiles(preview)));
  for (const object of preview.objects) {
    const name = propModel(object, old);
    if (name && !isCreature(name)) files.add(propFile(name));
  }
  // A stone golem can come from a spell as well.
  if ((preview.spells ?? []).flatMap(partsOf).some(({ does }) => does?.some(({ helper }) => helper?.look.kind === "golem"))) files.add(propFile("stone_golem"));
  for (const { model } of clutterOf(preview)) files.add(`props/${model}.glb`);
  return [...files].sort();
}
