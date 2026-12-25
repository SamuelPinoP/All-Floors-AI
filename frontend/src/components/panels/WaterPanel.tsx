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
import "../Editor.css";

type Point = [number, number, number];
const LOOK = { depth: 1, speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18 };
/** A small drawing of water in a landscape. */
const drawn = (shapes: string) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#8fb7d8"/><stop offset="1" stop-color="#dfeaf0"/></linearGradient><linearGradient id="w" x2="0" y2="1"><stop stop-color="#7fc4d2"/><stop offset="1" stop-color="#2f7f92"/></linearGradient></defs><path fill="url(#s)" d="M0 0h96v96H0z"/>${shapes}</svg>`)}`;
const KINDS: ReadonlyArray<{ value: WaterFeature["kind"]; label: string; name: string; width: number; hint: string; picture: string }> = [
  { value: "river", label: "River", name: "New river", width: 8, hint: "Click along its path, from the spring down.",
    picture: drawn('<path fill="#8fae72" d="M0 40q22-16 48-6t48-8v70H0z"/><path fill="#6f9455" d="M0 52q30-10 96-4v48H0z"/><path fill="url(#w)" d="M56 38q-14 7-2 14t-12 15-22 29h44q-4-16 10-27t-6-18-4-13z"/><path fill="none" stroke="#dff1f2" stroke-width="1.5" stroke-linecap="round" d="M50 62q6 4 2 9M42 78q-3 5-2 11"/>') },
  { value: "waterfall", label: "Waterfall", name: "New waterfall", width: 6, hint: "Click the top of the cliff, then the foot of it.",
    picture: drawn('<path fill="#7d9a58" d="M0 22h96v10H0z"/><path fill="#8b8378" d="M0 30h96v46H0z"/><path fill="#776f64" d="M0 30l14 6-4 18 8 22H0zM96 30l-16 8 6 16-8 22h18z"/><path fill="url(#w)" d="M36 26h24l3 50H33z"/><path fill="none" stroke="#e8f6f7" stroke-width="2" stroke-linecap="round" d="M42 32v36M49 30v42M55 34v32"/><path fill="#3a8a9c" d="M0 74h96v22H0z"/><path fill="#e8f6f7" d="M26 76q8-8 14-3 8-7 14 0 8-5 16 3-20 7-44 0z"/>') },
  { value: "surface", label: "Lake or pool", name: "New lake", width: 30, hint: "Click its middle, then its far shore.",
    picture: drawn('<path fill="#8fae72" d="M0 42q26-18 52-6t44-8v68H0z"/><path fill="#6f9455" d="M0 54q40-8 96-2v44H0z"/><ellipse cx="48" cy="70" rx="39" ry="15" fill="#d8c79a"/><ellipse cx="48" cy="70" rx="35" ry="12" fill="url(#w)"/><path stroke="#dff1f2" stroke-width="1.5" stroke-linecap="round" d="M30 67h12M52 73h16M40 77h8"/>') },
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
        const sea = preview.water.visible ? preview.water.level_m : -Infinity;
        const point: Point = [x, Math.max(groundHeight(preview.terrain, x, z), sea) + 0.5, z];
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
        {kind.value !== "surface" && <Slider label="Width" unit="m" min={0.5} max={100} step={0.5} value={drawing.width}
          onChange={(width) => draw({ ...drawing, width })} />}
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
      <FieldGroup title="Look">
        <ColorField label="Color" value={feature.color} onChange={(color) => change({ color })} onCommit={commit} />
        {([["Width", "width", 0.5, 200, 0.5, "m"], ["Clearness", "opacity", 0.1, 1, 0.05, ""], ["Flow", "speed", 0, 5, 0.1, ""],
          ["Foam", "foam", 0, 1, 0.05, ""], ...(feature.kind === "waterfall" ? [["Splash", "splash", 0, 1, 0.05, ""] as const] : []),
          ["Ripples", "roughness", 0.02, 1, 0.01, ""], ["Depth", "depth", 0.05, 30, 0.05, "m"]] as const)
          .map(([label, key, min, max, step, unit]) => <Slider key={key} label={label} unit={unit || undefined} min={min} max={max} step={step}
            value={key === "opacity" ? Number((1.1 - feature.opacity).toFixed(2)) : feature[key]}
            onChange={(value) => change({ [key]: key === "opacity" ? Number((1.1 - value).toFixed(2)) : value })} onCommit={commit} />)}
      </FieldGroup>
      <FieldGroup folded title="Name and path">
        <TextField label="Name" value={feature.label} onChange={(label) => change({ label })} onBlur={commit} />
        <Select label="Kind" value={feature.kind} options={KINDS} onChange={(kind) => void draft.choose({ ...feature, kind })} />
        <Button disabled={busy} onClick={() => void draft.choose({ ...feature, points: [...feature.points].reverse() })}>Reverse flow</Button>
        {feature.points.map((point, i) => <div className="editor__point" key={i}>
          <VectorField label={`Point ${i + 1}`} values={point.map((value) => Number(value.toFixed(2)))} onCommit={commit}
            onChange={(axis, value) => change({ points: feature.points.map((item, j) =>
              (i === j ? item.map((old, k) => (k === axis ? Number(value) : old)) as Point : item)) })} />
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
