import type { SceneObject } from "../types";

export function filterSceneObjects(objects: SceneObject[], query: string): SceneObject[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return objects.filter((object) => {
    const searchable = [object.label, object.category, object.kind, object.prop_kind, object.species,
      object.asset?.label].filter(Boolean).join(" ").toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}
