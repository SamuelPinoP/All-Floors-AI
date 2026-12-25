import { useState } from "react";
import type { Preview, SceneObject } from "../../types";
import type { EditScene } from "../../lib/edits";
import { lineUp, spaceOut, turnAll, type Axis } from "../../lib/arrange";
import { groundEdits } from "../../lib/clipboard";
import { KEYS } from "../../lib/shortcuts";
import { groundHeight } from "../../viewport/playWorld";
import { Button, IconButton } from "../../ui/Button";
import { ColorField, FieldGroup, NumberField } from "../../ui/Field";
import { Copy, LineHigh, LineLow, LineMiddle, SpaceOut, Trash } from "../Icons";
import "./SelectionPanel.css";

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);
const shared = <T,>(values: T[]): T | null => (values.every((value) => value === values[0]) ? values[0] : null);

/** Several selected objects: what they are, and what can be done to all of them at once. Mount it with a key per selection. */
export function ManyPanel({ objects, terrain, busy, edit, onDuplicate, onDelete }: {
  objects: SceneObject[]; terrain: Preview["terrain"]; busy: boolean; edit: EditScene; onDuplicate: () => void; onDelete: () => void;
}) {
  const [turn, setTurn] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const counts = new Map<string, number>();
  for (const { category } of objects) counts.set(category, (counts.get(category) ?? 0) + 1);
  const ground = (x: number, z: number) => groundHeight(terrain, x, z), half = terrain.size_m / 2;
  const down = groundEdits(objects, ground), angle = shared(objects.map((object) => degrees(object.rotation_y)));
  const run = (commands: ReturnType<typeof lineUp>) => { if (commands.length) void edit(...commands); };

  const row = (axis: Axis) => {
    const down = axis === "z", name = axis.toUpperCase();
    return (
      <div className="selection__line" role="group" aria-label={`Along ${name}`}>
        <span className="selection__axis">{name}</span>
        <IconButton label={`Line up at the low ${name} side`} disabled={busy} onClick={() => run(lineUp(objects, axis, "low", ground, half))}><LineLow size={18} down={down} /></IconButton>
        <IconButton label={`Line up in the middle of ${name}`} disabled={busy} onClick={() => run(lineUp(objects, axis, "middle", ground, half))}><LineMiddle size={18} down={down} /></IconButton>
        <IconButton label={`Line up at the high ${name} side`} disabled={busy} onClick={() => run(lineUp(objects, axis, "high", ground, half))}><LineHigh size={18} down={down} /></IconButton>
        <IconButton label={`Same room between them along ${name}`} disabled={busy || objects.length < 3} onClick={() => run(spaceOut(objects, axis, ground, half))}><SpaceOut size={18} down={down} /></IconButton>
      </div>
    );
  };

  return (
    <div className="selection">
      <div className="selection__actions">
        <IconButton label="Duplicate" keys={KEYS.duplicate} disabled={busy} onClick={onDuplicate}><Copy size={16} /></IconButton>
        <IconButton label="Delete" keys={KEYS.remove} disabled={busy} onClick={onDelete}><Trash size={16} /></IconButton>
      </div>
      <p>{[...counts].map(([name, count]) => `${name} ${count}`).join(", ")}</p>
      <FieldGroup title="Arrange">
        {row("x")}
        {row("z")}
        <Button disabled={busy || !down.length} onClick={() => run(down)}>Put on the ground</Button>
      </FieldGroup>
      <FieldGroup title="All of them">
        <NumberField label="Turn" unit="°" value={turn ?? angle ?? ""} placeholder="Different" disabled={busy} onChange={setTurn} onCommit={() => {
          if (turn !== null && turn !== "" && !busy) run(turnAll(objects, ((Number(turn) % 360) * Math.PI) / 180));
          setTurn(null);
        }} />
        <ColorField label="Color" value={color ?? shared(objects.map((object) => object.color)) ?? objects[0].color} disabled={busy} onChange={setColor} onCommit={() => {
          if (color) void edit(...objects.map(({ id }) => ({ type: "update_object", object_id: id, color })));
          setColor(null);
        }} />
      </FieldGroup>
      <p className="selection__hint">Drag one of them, or a handle, and they all follow.</p>
    </div>
  );
}
