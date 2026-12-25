import type { SceneObject } from "../../types";
import { KEYS } from "../../lib/shortcuts";
import { IconButton } from "../../ui/Button";
import { Copy, Trash } from "../Icons";
import "./SelectionPanel.css";

/** Several selected objects: what they are, and what can be done to all of them. */
export function ManyPanel({ objects, busy, onDuplicate, onDelete }: {
  objects: SceneObject[]; busy: boolean; onDuplicate: () => void; onDelete: () => void;
}) {
  const counts = new Map<string, number>();
  for (const { category } of objects) counts.set(category, (counts.get(category) ?? 0) + 1);
  return (
    <div className="selection">
      <div className="selection__actions">
        <IconButton label="Duplicate" keys={KEYS.duplicate} disabled={busy} onClick={onDuplicate}><Copy size={16} /></IconButton>
        <IconButton label="Delete" keys={KEYS.remove} disabled={busy} onClick={onDelete}><Trash size={16} /></IconButton>
      </div>
      <p>{[...counts].map(([name, count]) => `${name} ${count}`).join(", ")}</p>
      <p className="selection__hint">Drag one of them, or a handle, and they all follow.</p>
    </div>
  );
}
