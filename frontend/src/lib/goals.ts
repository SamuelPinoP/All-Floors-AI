import type { Preview, SceneObject } from "../types";

/** What a game can ask a player to find: the landmark first, then buildings, then everything but plants. */
export function goalsOf(preview: Preview): SceneObject[] {
  const landmark = preview.objects.find((object) => object.id === preview.landmark?.object_id);
  const rank = (object: SceneObject) => (object === landmark ? 0 : object.kind === "building" ? 1 : 2);
  return preview.objects.filter((object) => object === landmark || object.kind !== "tree").sort((a, b) => rank(a) - rank(b));
}
