import type { Preview } from "../types";
import { ROLES } from "../viewport/character/cast";
import { orderOf } from "../viewport/people/crowd";
import { download } from "../viewport/people/files";
import { Library } from "../viewport/people/library";
import { make } from "../viewport/people/make";
import { rocksOf } from "../viewport/scenery/rockPlaces";

/** The files that the player and the people of a world are made from, so that a game takes no others along. */
export async function peopleFiles(preview: Preview, read: (file: string) => Promise<ArrayBuffer> = download): Promise<string[]> {
  const files = new Set<string>(), library = new Library((file) => { files.add(file); return read(file); });
  const orders = [...Object.values(ROLES).map((role) => ({ ...role, detail: "middle" as const })),
    ...preview.objects.filter(({ kind, person }) => kind === "person" && person).map((object) => orderOf(object, "middle"))];
  for (const order of orders) {
    for (const { picture, normal } of (await make(library, order)).portions) {
      if (picture) files.add(`${picture}.webp`);
      if (normal) files.add(`${picture}-normal.webp`);
    }
  }
  return [...files].sort();
}

/** The sculpted models that stand in a world. */
export const modelFiles = (preview: Preview): string[] => [...new Set(rocksOf(preview).map(({ model }) => `rocks/${model}.glb`))].sort();
