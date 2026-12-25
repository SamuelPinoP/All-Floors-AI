/** Where finished models come from. A finished game has them in a script beside its page (`src/game/modelFiles.ts`). */
export async function readModel(file: string): Promise<ArrayBuffer> {
  // Models that people brought are kept with their worlds, not with the studio.
  const answer = await fetch(file.startsWith("own/") ? `/api/models/${file.slice(4)}` : `${import.meta.env?.BASE_URL ?? "/"}models/${file}`);
  if (!answer.ok) throw new Error(`Could not read ${file}.`);
  return answer.arrayBuffer();
}
