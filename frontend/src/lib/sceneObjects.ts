import type { Project, SceneObject } from "../types";

export function filterSceneObjects(objects: SceneObject[], query: string): SceneObject[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return objects.filter((object) => {
    const searchable = [object.label, object.category, object.kind, object.prop_kind, object.species,
      object.asset?.label, object.person?.age, object.person?.body].filter(Boolean).join(" ").toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
}

/** Whether an object or a piece of water with this id is in the world. */
export function sceneHas(project: Project, id: string): boolean {
  const preview = project.preview;
  return Boolean(preview && [preview.objects, preview.water_features ?? [], preview.rivers].some(
    (list) => list.some((item) => item.id === id)));
}
