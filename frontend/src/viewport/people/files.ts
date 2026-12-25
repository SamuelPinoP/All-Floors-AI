/** Where the files of people come from. A finished game has them in a script beside its page (`src/game/peopleFiles.ts`). */

/** Whether people are made on the page and not in a worker, because a worker can't reach the files. */
export const ON_PAGE = false;

export const pathOf = (file: string) => `${import.meta.env?.BASE_URL ?? "/"}people/${file}`;

export async function download(file: string): Promise<ArrayBuffer> {
  const answer = await fetch(pathOf(file));
  if (!answer.ok) throw new Error(`Could not read ${file}.`);
  return answer.arrayBuffer();
}
