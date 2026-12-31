import lake from "../../assets/tiles/lake.jpg";
import river from "../../assets/tiles/river.jpg";
import waterfall from "../../assets/tiles/waterfall.jpg";
import { useEffect, useMemo, useState } from "react";
import type { Preview, WaterFeature } from "../../types";
import type { WorldBrush } from "../Viewport";
import { groundHeight } from "../../viewport/playWorld";
import type { EditScene } from "../../lib/edits";
import { useDraft } from "../../lib/useDraft";
import { Button, IconButton } from "../../ui/Button";
import { ColorField, FieldGroup, Select, Slider, TextField, VectorField } from "../../ui/Field";
import { Swatches } from "../../ui/Swatches";
import { Droplet, Trash } from "../Icons";
import { SwimmingEditor } from "../SwimmingEditor";
import { OceanEditor } from "../OceanEditor";
import "../Editor.css";

type Point = [number, number, number];
const LOOK = { depth: 1, speed: 1, foam: 0.5, splash: 0.5, color: "#1b5561", opacity: 0.68, roughness: 0.16 };
const KINDS: ReadonlyArray<{ value: WaterFeature["kind"]; label: string; name: string; width: number; hint: string; picture: string }> = [
  { value: "river", label: "River", name: "New river", width: 8, hint: "Click along its path. It runs downhill by itself.", picture: river },
  { value: "waterfall", label: "Waterfall", name: "New waterfall", width: 6, hint: "Click the top of the cliff, then the foot of it.", picture: waterfall },
  { value: "surface", label: "Lake or pool", name: "New lake", width: 30, hint: "Click its middle, then its far shore.", picture: lake },
];
const kindOf = (feature: WaterFeature) => KINDS.find((item) => item.value === feature.kind)!;

/** A generated river as something that can be edited. */
function riverFeature(river: Preview["rivers"][number]): WaterFeature {
  const points = river.points.length <= 32 ? river.points :
    Array.from({ length: 32 }, (_, i) => river.points[Math.round(i * (river.points.length - 1) / 31)]);
  return { ...LOOK, id: river.id, label: river.label, kind: "river", points, width: Math.max(0.5, river.width_m) };
}

/** Rivers, waterfalls and lakes. Draw them in the world; every slider shows its effect while it moves. */
export function WaterPanel({ preview, selectedId, busy, edit, tryOut, onBrush, onSelect }: {
  preview: Preview; selectedId: string | null; busy: boolean; edit: EditScene;
  tryOut: (change: Partial<Preview> | null) => void;
  onBrush: (brush: WorldBrush | null) => void;
  onSelect: (id: string | null) => void;
}) {
  const features = useMemo(() => [...(preview.water_features ?? []), ...preview.rivers.filter((river) =>
    !preview.hidden_water_ids?.includes(river.id) && !preview.water_features?.some((item) => item.id === river.id)).map(riverFeature)], [preview]);
  const saved = features.find((item) => item.id === selectedId) ?? null;
  const [drawing, setDrawing] = useState<WaterFeature | null>(null);

  const shown = (feature: WaterFeature): Partial<Preview> =>
    ({ water_features: [...(preview.water_features ?? []).filter((item) => item.id !== feature.id), feature] });
  const draft = useDraft(saved, (feature) => tryOut(feature && shown(feature)),
    async (feature) => feature && edit({ type: "upsert_water", feature }));
  const feature = draft.value;
  const change = (part: Partial<WaterFeature>) => { if (feature) draft.change({ ...feature, ...part }); };
  const commit = () => void draft.commit();

  function draw(next: WaterFeature | null) {
    setDrawing(next);
    tryOut(next && next.points.length > 1 ? shown({ ...next, id: "new-water" }) : null);
  }

  async function finish(done: WaterFeature) {
    setDrawing(null);
    const made = done.points.length > 1 ? await edit({ type: "upsert_water", feature: done }) : null;
    if (made?.featureId) onSelect(made.featureId);
    else tryOut(null);
  }

  useEffect(() => {
    if (!drawing) return;
    onBrush({
      kind: "points", radius: drawing.kind === "surface" ? 3 : drawing.width / 2, spots: drawing.points,
      onStroke: ([[x, z]]) => {
        // Water finds its own height in the ground (viewport/ground/waterbeds.ts).
        const point: Point = [x, groundHeight(preview.terrain, x, z), z];
        const next = { ...drawing, points: [...drawing.points, point] };
        if (next.kind === "surface" && next.points.length === 2) next.points = [next.points[0], [x, next.points[0][1], z]];
        if (next.points.length >= (next.kind === "surface" ? 2 : 32)) void finish(next);
        else draw(next);
      },
    });
  });
  const isDrawing = drawing !== null;
  useEffect(() => {
    if (isDrawing) return () => onBrush(null);
  }, [isDrawing, onBrush]);

  if (drawing) {
    const kind = kindOf(drawing);
    return <div className="editor editor--panel">
      <FieldGroup title={`Draw a ${kind.label.toLowerCase()}`}>
        <p className="editor__note">{kind.hint} The right button turns the view.</p>
        {kind.value !== "surface" && <><Slider label="Width" unit="m" min={2} max={100} step={0.5} value={drawing.width}
          onChange={(width) => draw({ ...drawing, width })} />
          <Slider label="Depth" unit="m" min={0.2} max={10} step={0.1} value={drawing.depth} onChange={(depth) => draw({ ...drawing, depth })} /></>}
        <div className="editor__actions">
          <Button kind="main" disabled={busy || drawing.points.length < 2} onClick={() => void finish(drawing)}>Finish</Button>
          <Button disabled={!drawing.points.length} onClick={() => draw({ ...drawing, points: drawing.points.slice(0, -1) })}>Remove last point</Button>
          <Button kind="quiet" onClick={() => draw(null)}>Cancel</Button>
        </div>
      </FieldGroup>
    </div>;
  }

  return <div className="editor editor--panel">
    <FieldGroup title="Add water" hint="Pick one and draw it on the ground, click by click.">
      <Swatches label="Add water" disabled={busy} items={KINDS.map((kind) => ({ id: kind.value, label: kind.label, picture: kind.picture }))}
        onPick={(id) => {
          const kind = KINDS.find((item) => item.value === id)!;
          onSelect(null);
          draw({ ...LOOK, label: kind.name, kind: kind.value, points: [], width: kind.width });
        }} />
    </FieldGroup>
    <OceanEditor preview={preview} busy={busy} edit={edit} />
    <SwimmingEditor preview={preview} busy={busy} edit={edit} />
    {features.length > 0 && <FieldGroup title="In this world">
      <div className="editor__list">
        {features.map((item) => (
          <Button key={item.id} wide aria-pressed={item.id === feature?.id} onClick={() => onSelect(item.id === feature?.id ? null : item.id ?? null)}>
            <Droplet size={16} /><span className="editor__item">{item.label}</span><span className="editor__kind">{kindOf(item).label}</span>
          </Button>
        ))}
      </div>
    </FieldGroup>}
    {feature && <>
      <FieldGroup title="Size" hint={feature.kind === "waterfall" ? "The pool under it is as deep as this." : "Its bed is dug into the ground, shallow at the edge and this deep in the middle."}>
        {([["Width", "width", feature.kind === "surface" ? 1 : 2, 200, 0.5], ["Depth", "depth", 0.1, 30, 0.1]] as const).map(([label, key, min, max, step]) =>
          <Slider key={key} label={label} unit="m" min={min} max={max} step={step} value={feature[key]} onChange={(value) => change({ [key]: value })} onCommit={commit} />)}
      </FieldGroup>
      <FieldGroup title="Look">
        <ColorField label="Color" value={feature.color} onChange={(color) => change({ color })} onCommit={commit} />
        {([["Clearness", "opacity", 0.1, 1, 0.05], ["Flow", "speed", 0, 5, 0.1],
          ["Foam", "foam", 0, 1, 0.05], ...(feature.kind === "waterfall" ? [["Splash", "splash", 0, 1, 0.05] as const] : []),
          ["Ripples", "roughness", 0.02, 1, 0.01]] as const)
          .map(([label, key, min, max, step]) => <Slider key={key} label={label} min={min} max={max} step={step}
            value={key === "opacity" ? Number((1.1 - feature.opacity).toFixed(2)) : feature[key]}
            onChange={(value) => change({ [key]: key === "opacity" ? Number((1.1 - value).toFixed(2)) : value })} onCommit={commit} />)}
      </FieldGroup>
      <FieldGroup folded title="Name and path">
        <TextField label="Name" value={feature.label} onChange={(label) => change({ label })} onBlur={commit} />
        <Select label="Kind" value={feature.kind} options={KINDS} onChange={(kind) => void draft.choose({ ...feature, kind })} />
        {feature.points.map((point, i) => <div className="editor__point" key={i}>
          <VectorField label={`Point ${i + 1}`} axes="XZ" values={[point[0], point[2]].map((value) => Number(value.toFixed(2)))} onCommit={commit}
            onChange={(axis, value) => change({ points: feature.points.map((item, j) =>
              (i === j ? item.map((old, k) => (k === axis * 2 ? Number(value) : old)) as Point : item)) })} />
          <IconButton label={`Remove point ${i + 1}`} tip="left" disabled={busy || feature.points.length <= 2}
            onClick={() => void draft.choose({ ...feature, points: feature.points.filter((_, j) => i !== j) })}><Trash size={14} /></IconButton>
        </div>)}
      </FieldGroup>
      <div className="editor__actions">
        <Button kind="danger" disabled={busy} onClick={() => void edit({ type: "remove_water", feature_id: feature.id }).then((ok) => { if (ok) onSelect(null); })}>
          <Trash size={14} /> Remove this water</Button>
      </div>
    </>}
  </div>;
}
