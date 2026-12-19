import { useState } from "react";
import type { Preview, WaterFeature } from "../types";
import { groundHeight } from "../viewport/playWorld";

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
export function WaterEditor({ preview, selectedId, busy, edit }: {
  preview: Preview; selectedId: string | null; busy: boolean; edit: (command: Record<string, unknown>) => Promise<string | undefined>;
}) {
  const features = [...(preview.water_features ?? []), ...preview.rivers.filter((r) =>
    !preview.hidden_water_ids?.includes(r.id) && !preview.water_features?.some((f) => f.id === r.id)).map(riverFeature)];
  const [feature, setFeature] = useState<WaterFeature>(() => features.find((f) => f.id === selectedId) ?? fresh(preview));
  const [drawing, setDrawing] = useState(false);
  const set = <K extends keyof WaterFeature>(key: K, value: WaterFeature[K]) => setFeature((f) => ({ ...f, [key]: value }));
  const changePoint = (index: number, axis: number, value: number) => set("points",
    feature.points.map((p, i) => i === index ? p.map((v, j) => j === axis ? value : v) as Point : p));
  const mapPoint = (x: number, z: number): Point => [x, groundHeight(preview.terrain, x, z) + 0.5, z];
  return <section className="authoring-editor">
    <div><span className="eyebrow">Water authoring</span><h3>Water features</h3>
      <label>Feature<select value={feature.id ?? ""} onChange={(event) =>
        setFeature(features.find((f) => f.id === event.target.value) ?? fresh(preview))}>
        <option value="">New feature</option>{features.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
      </select></label>
      <svg className="authoring-map water-map" viewBox="0 0 320 320" aria-label="Water path map"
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
          fill="none" stroke="#8ee5ff" strokeWidth="3" />
        {feature.points.map(([x, , z], i) => <circle key={i} cx={(x / preview.terrain.size_m + 0.5) * 320}
          cy={(z / preview.terrain.size_m + 0.5) * 320} r="4" fill="#d0f8ff" />)}
      </svg><small>Click to add path points. Edit heights below to shape waterfalls.</small>
      <button onClick={() => {
        if (!drawing) set("points", []);
        else if (feature.points.length < 2) setFeature(fresh(preview));
        setDrawing(!drawing);
      }}>{drawing ? "Finish path" : "Draw new path"}</button>
    </div>
    <div className="authoring-fields">
      <label>Name<input value={feature.label} onChange={(event) => set("label", event.target.value)} /></label>
      <label>Type<select aria-label="Water type" value={feature.kind} onChange={(event) => set("kind", event.target.value as WaterFeature["kind"])}>
        {["river", "waterfall", "surface"].map((kind) => <option key={kind}>{kind}</option>)}</select></label>
      {([["Width (m)", "width", 0.5, 200, 0.5], ["Depth (m)", "depth", 0.05, 30, 0.05],
        ["Flow speed", "speed", 0, 5, 0.1], ["Foam", "foam", 0, 1, 0.05], ["Splash", "splash", 0, 1, 0.05],
        ["Opacity", "opacity", 0.1, 1, 0.05], ["Roughness", "roughness", 0.02, 1, 0.01]] as const)
        .map(([label, key, min, max, step]) => <label key={key}>{label}<input type="number" min={min} max={max} step={step}
          value={feature[key]} onChange={(event) => set(key, Number(event.target.value))} /></label>)}
      <label>Color<input type="color" value={feature.color} onChange={(event) => set("color", event.target.value)} /></label>
      <button disabled={busy || feature.points.length < 2 || drawing} onClick={() => void edit({ type: "upsert_water", feature }).then((id) => {
        if (id) setFeature((current) => ({ ...current, id }));
      })}>Save water feature</button>
      <button disabled={busy || !feature.id} onClick={() => {
        if (feature.id) void edit({ type: "remove_water", feature_id: feature.id }).then(() => setFeature(fresh(preview)));
      }}>Remove feature</button>
      <button onClick={() => set("points", [...feature.points].reverse())}>Reverse flow</button>
      <button onClick={() => { setFeature(fresh(preview)); setDrawing(false); }}>New feature</button>
    </div>
    <div className="authoring-wind"><h3>Path points</h3>
      {feature.points.map((p, i) => <div className="water-point" key={i}>
        <span>{i + 1}</span>{p.map((v, axis) => <label key={axis}>{["X", "Y", "Z"][axis]}<input type="number" step="any"
          value={v} onChange={(event) => changePoint(i, axis, Number(event.target.value))} /></label>)}
        <button disabled={feature.points.length <= 2} onClick={() => set("points", feature.points.filter((_, j) => i !== j))}>Remove</button>
      </div>)}
    </div>
  </section>;
}
