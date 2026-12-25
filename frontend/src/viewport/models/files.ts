/** Where the sculpted models come from. A finished game has them in a script beside its page (`src/game/modelFiles.ts`). */

/** The place a model is served from, next to the studio's own page. */
export const modelUrl = (group: string, name: string) => `${(import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/"}models/${group}/${name}.glb`;

export async function readModel(group: string, name: string): Promise<ArrayBuffer> {
  const answer = await fetch(modelUrl(group, name));
  if (!answer.ok) throw new Error(`Could not read the model ${name}.`);
  return answer.arrayBuffer();
}
