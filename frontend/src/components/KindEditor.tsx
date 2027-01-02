import type { EditScene } from "../lib/edits";
import type { SceneObject } from "../types";
import { AGE_NAMES, sizeAt, treeChoice } from "../viewport/treeChoice";
import { carOf, CARS } from "../viewport/streets/carKinds";
import { FieldGroup, Select } from "../ui/Field";

/** Another car in the place of a car, and another age or shape for a tree. */
export function KindEditor({ object, busy, edit }: { object: SceneObject; busy: boolean; edit: EditScene }) {
  const tree = treeChoice(object), car = carOf(object);
  const change = (part: object) => void edit({ type: "update_object", object_id: object.id, ...part });
  if (car) return (
    <FieldGroup title="Car">
      <Select label="Kind" value={car} options={CARS} disabled={busy} onChange={(next) => change({ car: next })} />
    </FieldGroup>
  );
  if (!tree) return null;
  return (
    <FieldGroup title="Tree">
      {tree.age && <Select label="Age" value={tree.age} options={AGE_NAMES} disabled={busy} onChange={(age) => change({ size: sizeAt(object, age) })} />}
      <Select label="Shape" value={String(tree.shape)} disabled={busy} onChange={(shape) => change({ shape: Number(shape) })}
        options={Array.from({ length: tree.shapes }, (_, shape) => ({ value: String(shape), label: `${shape + 1} of ${tree.shapes}` }))} />
    </FieldGroup>
  );
}
