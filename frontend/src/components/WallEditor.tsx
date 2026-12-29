import { useEffect, useState } from "react";
import type { EditScene } from "../lib/edits";
import { useDraft } from "../lib/useDraft";
import { closes, madeOf, nearestEnd, openingFits, wallAs, wallEdit, wallsAlong, wallShapeOf, withOpening, type WallShape } from "../lib/walls";
import type { SceneObject } from "../types";
import type { WorldBrush } from "../viewport/SceneView";
import { KINDS, OPENINGS, TOPS, type WallKind, type WallOpening, type WallTop } from "../viewport/pieces/walls";
import { Button } from "../ui/Button";
import { FieldGroup, Select, Slider } from "../ui/Field";
import { Notice } from "../ui/Panel";

const pick = <T extends string>(of: Record<T, string | { label: string }>) => (Object.keys(of) as T[]).map((value) => { const item = of[value]; return { value, label: typeof item === "string" ? item : item.label }; });
const MATERIALS = pick<WallKind>(KINDS), TOP = pick<WallTop>(TOPS), OPENING = pick<WallOpening>(OPENINGS);
type Spot = [number, number];

/** A wall's size, what it is made of, its top and what goes through it. New walls can go on from its ends. */
export function WallEditor({ object, busy, edit, onTry, onBrush, ground }: {
  object: SceneObject; busy: boolean; edit: EditScene; onTry: (object: SceneObject | null) => void;
  onBrush: (brush: WorldBrush | null) => void; ground: (x: number, z: number) => number;
}) {
  const draft = useDraft(wallShapeOf(object), (shape) => onTry(shape && wallAs(object, shape)), (shape) => edit(wallEdit(object, shape)));
  const shape = draft.value, [long, high, thick] = shape.size, choose = (next: WallShape) => void draft.choose(next);
  const sized = (size: WallShape["size"]) => draft.change({ ...shape, size }), commit = () => void draft.commit();
  const [line, setLine] = useState<Spot[] | null>(null), drawing = line !== null;

  async function finish(points: Spot[]) {
    setLine(null);
    const walls = wallsAlong(points, shape, ground, object.label);
    if (walls.length) await edit(...walls);
  }

  useEffect(() => {
    if (!line) return;
    onBrush({
      kind: "points", radius: Math.max(0.6, thick / 2), spots: line.map(([x, z]) => [x, ground(x, z), z]),
      onStroke: ([[x, z]]) => {
        // A click near where it began closes it, as around a courtyard.
        if (line.length > 2 && closes(line[0], [x, z], Math.max(1.2, thick))) void finish([...line, line[0]]);
        else setLine(line.length ? [...line, [x, z]] : [nearestEnd(object, [x, z]), [x, z]]);
      },
    });
  });
  useEffect(() => { if (drawing) return () => onBrush(null); }, [drawing, onBrush]);

  if (line) return (
    <FieldGroup title="Draw a wall" hint="Click where each corner goes. It begins at the end of this wall that is nearer, and a click on that end closes it. The right button turns the view.">
      <Button kind="main" disabled={busy || line.length < 2} onClick={() => void finish(line)}>Finish</Button>
      <Button disabled={!line.length} onClick={() => setLine(line.length > 2 ? line.slice(0, -1) : [])}>Remove last point</Button>
      <Button kind="quiet" onClick={() => setLine(null)}>Cancel</Button>
    </FieldGroup>
  );
  return (
    <FieldGroup title="Wall" hint="Press R to pull a side of it in the world.">
      <Slider label="Length" unit="m" min={0.5} max={Math.max(30, Math.ceil(object.size[0]))} step={0.1} value={long} disabled={busy} onChange={(value) => sized([value, high, thick])} onCommit={commit} />
      <Slider label="Height" unit="m" min={0.3} max={Math.max(12, Math.ceil(object.size[1]))} step={0.1} value={high} disabled={busy} onChange={(value) => sized([long, value, thick])} onCommit={commit} />
      <Slider label="Thickness" unit="m" min={0.1} max={Math.max(4, Math.ceil(object.size[2]))} step={0.02} value={thick} disabled={busy} onChange={(value) => sized([long, high, value])} onCommit={commit} />
      <Select label="Made of" value={shape.material} options={MATERIALS} disabled={busy} onChange={(material) => choose(madeOf(shape, material))} />
      <Select label="Top" value={shape.top} options={TOP} disabled={busy} onChange={(top) => choose({ ...shape, top })} />
      <Select label="Opening" value={shape.opening} options={OPENING} disabled={busy} onChange={(opening) => choose(withOpening(shape, opening))} />
      {!openingFits(shape) && <Notice>This wall is too small for that. Make it longer or higher.</Notice>}
      {shape.opening !== "none" && <Slider label="Where it is" min={0} max={1} step={0.01} value={shape.at} disabled={busy} onChange={(at) => draft.change({ ...shape, at })} onCommit={commit} />}
      <Button disabled={busy} onClick={() => setLine([])}>Draw it further</Button>
    </FieldGroup>
  );
}
