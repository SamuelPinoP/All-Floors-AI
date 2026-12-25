import type { Preview } from "../types";
import { ROLES } from "../viewport/character/cast";
import { orderOf } from "../viewport/people/crowd";
import { download } from "../viewport/people/files";
import { Library } from "../viewport/people/library";
import { make } from "../viewport/people/make";
import { picturesOf } from "../viewport/people/pictures";

/** The files that the player and the people of a world are made from, so that a game takes no others along. */
export async function peopleFiles(preview: Preview, read: (file: string) => Promise<ArrayBuffer> = download): Promise<string[]> {
  const files = new Set<string>(), library = new Library((file) => { files.add(file); return read(file); });
  const orders = [...Object.values(ROLES).map((role) => ({ ...role, detail: "middle" as const })),
    ...preview.objects.filter(({ kind, person }) => kind === "person" && person).map((object) => orderOf(object, "middle"))];
  for (const order of orders) {
    for (const portion of (await make(library, order)).portions) for (const picture of picturesOf(portion)) files.add(`${picture}.webp`);
  }
  return [...files].sort();
}
