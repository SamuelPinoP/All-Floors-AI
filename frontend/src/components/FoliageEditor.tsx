import { useEffect, useRef, useState } from "react";
import type { FoliageSettings, Preview, WindSettings } from "../types";
import { titleCase } from "../lib/format";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, NumberField, Select, Slider, Switch } from "../ui/Field";
import "./Editor.css";

type Brush = FoliageSettings & {
  radius: number; count: number; height: number; width: number; variation: number;
  max_slope: number; mask: "any" | "grass" | "rock" | "sand" | "snow"; color: string;
};

const initialBrush: Brush = {
  species: "broadleaf", seed: 42, detail: 12, radius: 20, count: 8, height: 6, width: 4,
  variation: 0.2, max_slope: 35, mask: "grass", color: "#598342",
};
const sizes = { pine: [9, 3], broadleaf: [6, 4], shrub: [1.2, 1.8], grass: [0.6, 0.8], moss: [0.2, 1.2] };
export const PLANTS: ReadonlyArray<{ value: FoliageSettings["species"]; label: string }> = [
  { value: "pine", label: "Pine" }, { value: "broadleaf", label: "Broadleaf tree" }, { value: "shrub", label: "Shrub" },
  { value: "grass", label: "Grass" }, { value: "moss", label: "Moss" },
];
const defaultWind: WindSettings = { direction: 35, strength: 0.35, speed: 1, time: 0 };

export function FoliageEditor({ preview, busy, edit }: {
  preview: Preview; busy: boolean; edit: (command: Record<string, unknown>) => void;
}) {
  const [brush, setBrush] = useState(initialBrush);
  const [wind, setWind] = useState(preview.wind ?? defaultWind);
  const [center, setCenter] = useState<[number, number]>([0, 0]);
  const [erase, setErase] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const size = 320, terrain = preview.terrain, n = terrain.resolution;
    const image = ctx.createImageData(size, size);
    const masks = Object.fromEntries(Object.entries(terrain.masks ?? {}).map(([key, value]) =>
      [key, atob(value)])) as Record<string, string>;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = Math.round(y / (size - 1) * (n - 1)) * n + Math.round(x / (size - 1) * (n - 1));
      const grass = masks.grass?.charCodeAt(i) ?? 100, rock = masks.rock?.charCodeAt(i) ?? 0;
      const p = (y * size + x) * 4;
      image.data.set([37 + rock * 0.22, 63 + grass * 0.25, 48 + rock * 0.16, 255], p);
    }
    ctx.putImageData(image, 0, 0);
    const pixel = (v: number) => (v / terrain.size_m + 0.5) * size;
    ctx.fillStyle = "#a8e6a0";
    for (const obj of preview.objects) if (obj.kind === "tree") {
      ctx.beginPath(); ctx.arc(pixel(obj.position[0]), pixel(obj.position[2]), 2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = "#d2f89c"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(pixel(center[0]), pixel(center[1]), Math.max(3, brush.radius / terrain.size_m * size), 0, Math.PI * 2); ctx.stroke();
  }, [preview, center, brush.radius]);
  const fields = [
    ["How many", "count", 1, 80, 1, ""], ["Brush size", "radius", 1, 200, 1, "m"],
    ["Height", "height", 0.05, 40, 0.05, "m"], ["Width", "width", 0.05, 30, 0.05, "m"],
    ["Variation", "variation", 0, 0.8, 0.05, ""], ["Steepest slope", "max_slope", 0, 90, 1, "°"],
    ["Detail", "detail", 4, 24, 1, ""],
  ] as const;
  return <div className="editor">
    <FieldGroup title="Where" hint="Click the map to choose a spot. Dots are plants that are already there.">
      <canvas ref={canvas} width={320} height={320} className="editor__map" role="img" aria-label="Foliage placement map"
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect(), size = preview.terrain.size_m;
          setCenter([((event.clientX - rect.left) / rect.width - 0.5) * size,
            ((event.clientY - rect.top) / rect.height - 0.5) * size]);
        }} />
      <Select label="Grow only on" value={brush.mask} onChange={(mask) => setBrush({ ...brush, mask })}
        options={(["any", "grass", "rock", "sand", "snow"] as const).map((value) =>
          ({ value, label: value === "any" ? "Any ground" : titleCase(value) }))} />
    </FieldGroup>
    <FieldGroup title="Plant">
      <Select label="Species" value={brush.species} options={PLANTS}
        onChange={(species) => setBrush({ ...brush, species, height: sizes[species][0], width: sizes[species][1] })} />
      <ColorField label="Color" value={brush.color} onChange={(color) => setBrush({ ...brush, color })} />
      {fields.map(([label, key, min, max, step, unit]) => <Slider key={key} label={label} unit={unit || undefined}
        min={min} max={max} step={step} value={brush[key]} onChange={(value) => setBrush({ ...brush, [key]: value })} />)}
      <NumberField label="Seed" min={0} max={1000000} value={brush.seed}
        onChange={(value) => setBrush({ ...brush, seed: Number(value) })} />
      <Switch label="Erase instead" checked={erase} onChange={setErase} />
      <Button kind="main" disabled={busy} onClick={() => edit(erase
        ? { type: "erase_foliage", center, radius: brush.radius }
        : { type: "scatter_foliage", settings: { ...brush, center } })}>{erase ? "Erase plants" : "Plant here"}</Button>
    </FieldGroup>
    <FieldGroup title="Wind">
      {([["Direction", "direction", -360, 360, 1], ["Strength", "strength", 0, 2, 0.05], ["Speed", "speed", 0, 5, 0.1]] as const)
        .map(([label, key, min, max, step]) => <Slider key={key} label={label} min={min} max={max} step={step}
          value={wind[key]} onChange={(value) => setWind({ ...wind, [key]: value })} />)}
      <Button disabled={busy} onClick={() => edit({ type: "set_wind", wind })}>Apply wind</Button>
    </FieldGroup>
  </div>;
}
