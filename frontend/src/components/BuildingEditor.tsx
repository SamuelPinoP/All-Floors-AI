import type { EditScene } from "../lib/edits";
import type { SceneObject } from "../types";
import { built, canBeScary, hasRooms, INSIDE, MOODS, mostFloors, nextVersion, ROOFS, shapeEdit, shapeOf, STYLES, WALL_KINDS, withFloors, withStyle, withWalls, type BuildingShape } from "../lib/buildingShape";
import { useDraft } from "../lib/useDraft";
import { Button } from "../ui/Button";
import { FieldGroup, Select, Slider, Switch } from "../ui/Field";

/** How a building is built. Each choice shows in the world and is one undo step. */
export function BuildingEditor({ object, busy, edit, onTry }: {
  object: SceneObject; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
}) {
  const saved = shapeOf(object);
  const draft = useDraft(saved, (shape) => onTry(shape && built(object, shape)), (shape) => edit(shapeEdit(object, shape)));
  const shape = draft.value, choose = (next: BuildingShape) => void draft.choose(next);
  const roofs = ROOFS[shape.style], walls = shape.walls === "glass" ? [...WALL_KINDS, { value: "glass" as const, label: "Glass" }] : WALL_KINDS;
  return (
    <FieldGroup title="Building">
      <Select label="Style" value={shape.style} options={STYLES} disabled={busy} onChange={(style) => choose(withStyle(shape, style))} />
      {canBeScary(object, shape) && <Select label="Mood" value={shape.mood} options={MOODS} disabled={busy} onChange={(mood) => choose({ ...shape, mood })} />}
      <Slider label="Floors" min={1} max={mostFloors(saved.floors)} step={1} value={shape.floors} disabled={busy}
        onChange={(floors) => draft.change(withFloors(shape, floors))} onCommit={() => void draft.commit()} />
      {roofs.length > 1 && <Select label="Roof" value={shape.roof} options={roofs} disabled={busy} onChange={(roof) => choose({ ...shape, roof })} />}
      {shape.style !== "futuristic" && shape.style !== "stepped" && (
        <Select label="Walls" value={shape.walls} options={walls} disabled={busy} onChange={(kind) => choose(withWalls(shape, kind))} />
      )}
      <Slider label="Windows across" min={1} max={16} step={1} value={shape.columns} disabled={busy}
        onChange={(columns) => draft.change({ ...shape, columns })} onCommit={() => void draft.commit()} />
      <Switch label="Front door" checked={shape.door} disabled={busy} onChange={(door) => choose({ ...shape, door })} />
      {hasRooms(object, shape) && <Select label="In the front room" value={shape.surprise} options={INSIDE} disabled={busy} onChange={(surprise) => choose({ ...shape, surprise })} />}
      <Button disabled={busy} onClick={() => choose(nextVersion(shape))}>Another version</Button>
    </FieldGroup>
  );
}
