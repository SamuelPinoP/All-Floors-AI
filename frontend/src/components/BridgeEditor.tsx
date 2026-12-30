import type { EditScene } from "../lib/edits";
import { bridgeAs, bridgeEdit, bridgeOf, bridgeShapeOf, type BridgeShape } from "../lib/bridges";
import { useDraft } from "../lib/useDraft";
import type { SceneObject } from "../types";
import { KINDS, type BridgeKind } from "../viewport/pieces/bridges";
import { FieldGroup, Select, Slider } from "../ui/Field";

const MATERIALS = (Object.keys(KINDS) as BridgeKind[]).map((value) => ({ value, label: KINDS[value].label }));

/** A bridge's size and what it is made of. Its ends follow the ground when it is moved, turned or made longer. */
export function BridgeEditor({ object, busy, edit, onTry }: {
  object: SceneObject; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
}) {
  const draft = useDraft(bridgeShapeOf(object), (shape) => onTry(shape && bridgeAs(object, shape)), (shape) => edit(bridgeEdit(object, shape)));
  const shape = draft.value, change = (part: Partial<BridgeShape>) => draft.change({ ...shape, ...part }), commit = () => void draft.commit();
  return (
    <FieldGroup title="Bridge" hint="Both ends stay on the ground when you move or turn it.">
      <Slider label="Length" unit="m" min={2} max={Math.max(60, Math.ceil(object.size[0]))} step={0.5} value={shape.long} disabled={busy} onChange={(long) => change({ long })} onCommit={commit} />
      <Slider label="Width" unit="m" min={1} max={16} step={0.1} value={shape.wide} disabled={busy} onChange={(wide) => change({ wide })} onCommit={commit} />
      <Slider label={shape.material === "rope" ? "How far it hangs" : "Height of the arch"} unit="m" min={0} max={Math.max(6, Math.ceil(shape.rise))} step={0.1} value={shape.rise} disabled={busy} onChange={(rise) => change({ rise })} onCommit={commit} />
      <Select label="Made of" value={shape.material} options={MATERIALS} disabled={busy} onChange={(material) => void draft.choose(bridgeOf(shape, material))} />
    </FieldGroup>
  );
}
