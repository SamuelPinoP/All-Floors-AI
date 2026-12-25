import { useState } from "react";
import type { Preview, WaterFeature } from "../../types";
import { groundHeight } from "../../viewport/playWorld";
import type { EditScene } from "../../lib/edits";
import { Button, IconButton } from "../../ui/Button";
import { ColorField, FieldGroup, Select, Slider, TextField, VectorField } from "../../ui/Field";
import { Trash } from "../Icons";
import "../Editor.css";

type Point = [number, number, number];
function riverFeature(river: Preview["rivers"][number]): WaterFeature {
  const points = river.points.length <= 32 ? river.points :
    Array.from({ length: 32 }, (_, i) => river.points[Math.round(i * (river.points.length - 1) / 31)]);
  return { id: river.id, label: river.label, kind: "river", points, width: Math.max(0.5, river.width_m),
    depth: 1, speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18 };
}
function fresh(preview: Preview): WaterFeature {
  const y = groundHeight(preview.terrain, 0, 0) + 0.5;
  return { label: "New river", kind: "river", points: [[-10, y, 0], [10, y, 0]], width: 8, depth: 1,
    speed: 1, foam: 0.5, splash: 0.5, color: "#348f9d", opacity: 0.9, roughness: 0.18 };
}
export function WaterPanel({ preview, selectedId, busy, edit }: {
  preview: Preview; selectedId: string | null; busy: boolean; edit: EditScene;
}) {
  const features = [...(preview.water_features ?? []), ...preview.rivers.filter((r) =>
    !preview.hidden_water_ids?.includes(r.id) && !preview.water_features?.some((f) => f.id === r.id)).map(riverFeature)];
  const [feature, setFeature] = useState<WaterFeature>(() => features.find((f) => f.id === selectedId) ?? fresh(preview));
  const [drawing, setDrawing] = useState(false);
  const set = <K extends keyof WaterFeature>(key: K, value: WaterFeature[K]) => setFeature((f) => ({ ...f, [key]: value }));
  const changePoint = (index: number, axis: number, value: number) => set("points",
    feature.points.map((p, i) => i === index ? p.map((v, j) => j === axis ? value : v) as Point : p));
  const mapPoint = (x: number, z: number): Point => [x, groundHeight(preview.terrain, x, z) + 0.5, z];
  return <div className="editor editor--panel">
    <FieldGroup title="Path" hint="Click the map to add points. Point heights shape waterfalls.">
      <Select label="Feature" value={feature.id ?? ""}
        options={[{ value: "", label: "New water" }, ...features.map((f) => ({ value: f.id ?? "", label: f.label }))]}
        onChange={(id) => setFeature(features.find((f) => f.id === id) ?? fresh(preview))} />
      <svg className="editor__map" viewBox="0 0 320 320" role="img" aria-label="Water path map"
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect(), size = preview.terrain.size_m;
          const p = mapPoint(((event.clientX - rect.left) / rect.width - 0.5) * size,
            ((event.clientY - rect.top) / rect.height - 0.5) * size);
          if (drawing) {
            const points = [...feature.points, p];
            set("points", points);
            if (points.length >= (feature.kind === "surface" ? 2 : 32)) setDrawing(false);
          } else if (feature.kind === "surface") set("points", [p, feature.points[1]]);
          else if (feature.points.length < 32) set("points", [...feature.points, p]);
        }}>
        <polyline points={feature.points.map(([x, , z]) =>
          `${(x / preview.terrain.size_m + 0.5) * 320},${(z / preview.terrain.size_m + 0.5) * 320}`).join(" ")}
          fill="none" stroke="currentColor" strokeWidth="3" />
        {feature.points.map(([x, , z], i) => <circle key={i} cx={(x / preview.terrain.size_m + 0.5) * 320}
          cy={(z / preview.terrain.size_m + 0.5) * 320} r="4" fill="currentColor" />)}
      </svg>
      <div className="editor__actions">
        <Button onClick={() => {
          if (!drawing) set("points", []);
          else if (feature.points.length < 2) setFeature(fresh(preview));
          setDrawing(!drawing);
        }}>{drawing ? "Finish path" : "Draw new path"}</Button>
        <Button onClick={() => set("points", [...feature.points].reverse())}>Reverse flow</Button>
      </div>
    </FieldGroup>
    <FieldGroup title="Water">
      <TextField label="Name" value={feature.label} onChange={(value) => set("label", value)} />
      <Select label="Water type" value={feature.kind} onChange={(kind) => set("kind", kind)} options={[
        { value: "river", label: "River" }, { value: "waterfall", label: "Waterfall" }, { value: "surface", label: "Lake or pool" }]} />
      <ColorField label="Color" value={feature.color} onChange={(color) => set("color", color)} />
      {([["Width", "width", 0.5, 200, 0.5, "m"], ["Depth", "depth", 0.05, 30, 0.05, "m"],
        ["Flow", "speed", 0, 5, 0.1, ""], ["Foam", "foam", 0, 1, 0.05, ""], ["Splash", "splash", 0, 1, 0.05, ""],
        ["Opacity", "opacity", 0.1, 1, 0.05, ""], ["Roughness", "roughness", 0.02, 1, 0.01, ""]] as const)
        .map(([label, key, min, max, step, unit]) => <Slider key={key} label={label} unit={unit || undefined}
          min={min} max={max} step={step} value={feature[key]} onChange={(value) => set(key, value)} />)}
    </FieldGroup>
    <FieldGroup title="Points">
      {feature.points.map((p, i) => <div className="editor__point" key={i}>
        <VectorField label={`Point ${i + 1}`} values={p} onChange={(axis, value) => changePoint(i, axis, Number(value))} />
        <IconButton label={`Remove point ${i + 1}`} tip="left" disabled={feature.points.length <= 2}
          onClick={() => set("points", feature.points.filter((_, j) => i !== j))}><Trash size={14} /></IconButton>
      </div>)}
    </FieldGroup>
    <div className="editor__actions">
      <Button kind="main" disabled={busy || feature.points.length < 2 || drawing}
        onClick={() => void edit({ type: "upsert_water", feature }).then((made) => {
          if (made?.featureId) setFeature((current) => ({ ...current, id: made.featureId }));
        })}>Save water</Button>
      <Button disabled={busy || !feature.id} onClick={() => {
        if (feature.id) void edit({ type: "remove_water", feature_id: feature.id }).then(() => setFeature(fresh(preview)));
      }}>Remove water</Button>
    </div>
  </div>;
}
