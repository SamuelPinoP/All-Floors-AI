/** Where recorded sounds come from. A finished game has them in a script beside its page (`src/game/soundFiles.ts`). */
export async function readSound(file: string): Promise<ArrayBuffer> {
  const answer = await fetch(file.startsWith("own/") ? `/api/sounds/${file.slice(4)}` : `${import.meta.env?.BASE_URL ?? "/"}sounds/${file}`);
  if (!answer.ok) throw new Error(`Could not read ${file}.`);
  return answer.arrayBuffer();
}
