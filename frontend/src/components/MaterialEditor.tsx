import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { MaterialChannel, MaterialSettings } from "../types";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, FileField, NumberField, Slider } from "../ui/Field";
import { Notice } from "../ui/Panel";
import "./Editor.css";

const CHANNELS: Array<[MaterialChannel, string]> = [
  ["base_color", "Color"], ["roughness", "Roughness"], ["metalness", "Metal"],
  ["normal", "Bumps"], ["opacity", "Opacity"],
];

export function defaultMaterial(base_color = "#ffffff"): MaterialSettings {
  return { base_color, roughness: 0.5, metalness: 0, opacity: 1,
    uv_scale: [1, 1], uv_offset: [0, 0], uv_rotation: 0, maps: {} };
}

interface Props {
  initial: MaterialSettings;
  busy: boolean;
  onApply: (settings: MaterialSettings) => void;
  onReset: () => void;
}

export function MaterialEditor({ initial, busy, onApply, onReset }: Props) {
  const [settings, setSettings] = useState<MaterialSettings>(initial);
  const [brush, setBrush] = useState("#728e52");
  const [radius, setRadius] = useState(14);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const initialMap = initial.maps.base_color;
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, 256, 256);
    if (!initialMap) return;
    const image = new Image();
    let live = true;
    image.onload = () => { if (live) context.drawImage(image, 0, 0, 256, 256); };
    image.src = initialMap;
    return () => { live = false; };
  }, [initialMap]);

  function paint(event: PointerEvent<HTMLCanvasElement>) {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const rect = element.getBoundingClientRect();
    const x = (event.clientX - rect.left) * 256 / rect.width;
    const y = (event.clientY - rect.top) * 256 / rect.height;
    context.strokeStyle = context.fillStyle = brush;
    context.lineWidth = radius * 2;
    context.lineCap = "round";
    if (last.current) {
      context.beginPath(); context.moveTo(...last.current); context.lineTo(x, y); context.stroke();
    } else {
      context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
    }
    last.current = [x, y];
  }
  function finishPaint() {
    if (!last.current) return;
    last.current = null;
    const data = canvas.current?.toDataURL("image/png");
    if (data) setSettings((current) => ({ ...current, maps: { ...current.maps, base_color: data } }));
  }
  async function importMap(channel: MaterialChannel, file?: File) {
    if (!file) return;
    if (file.type !== "image/png" || file.size > 1_000_000) {
      setError("Choose a PNG texture up to 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const data = reader.result;
      const image = new Image();
      image.onload = () => {
        if (image.width > 2048 || image.height > 2048) { setError("Textures can be up to 2048 pixels."); return; }
        const normalized = document.createElement("canvas");
        normalized.width = image.width; normalized.height = image.height;
        normalized.getContext("2d")?.drawImage(image, 0, 0);
        const png = normalized.toDataURL("image/png");
        if (png.length > 1_400_000) { setError("The decoded texture must fit within 1 MB."); return; }
        setError("");
        setSettings((current) => ({ ...current,
          metalness: channel === "metalness" && current.metalness === 0 ? 1 : current.metalness,
          maps: { ...current.maps, [channel]: png } }));
        if (channel === "base_color") canvas.current?.getContext("2d")?.drawImage(image, 0, 0, 256, 256);
      };
      image.onerror = () => setError("The PNG could not be opened.");
      image.src = data;
    };
    reader.onerror = () => setError("The texture could not be read.");
    reader.readAsDataURL(file);
  }
  return <div className="editor">
    <FieldGroup title="Surface">
      <ColorField label="Color" value={settings.base_color}
        onChange={(base_color) => setSettings({ ...settings, base_color })} />
      {([["Roughness", "roughness"], ["Metal", "metalness"], ["Opacity", "opacity"]] as const).map(([label, field]) =>
        <Slider key={field} label={label} min={0} max={1} step={0.01} value={settings[field]}
          onChange={(value) => setSettings({ ...settings, [field]: value })} />)}
    </FieldGroup>
    <FieldGroup title="Texture position">
      {([["uv_scale", "Scale"], ["uv_offset", "Offset"]] as const).map(([field, label]) =>
        <div className="editor__pair" key={field}>
          {settings[field].map((value, i) => <NumberField key={i} label={`${label} ${i ? "V" : "U"}`} step="0.1" value={value}
            onChange={(next) => {
              const pair: [number, number] = [...settings[field]];
              pair[i] = Number(next);
              setSettings({ ...settings, [field]: pair });
            }} />)}
        </div>)}
      <Slider label="Turn" unit="°" min={-180} max={180} step={1} value={settings.uv_rotation}
        onChange={(uv_rotation) => setSettings({ ...settings, uv_rotation })} />
    </FieldGroup>
    <FieldGroup title="Your own textures" hint="PNG files up to 1 MB. They stay on this PC.">
      {CHANNELS.map(([channel, label]) => <div key={channel}>
        <FileField label={label} accept="image/png" fileName={settings.maps[channel] ? "Replace" : undefined}
          onFile={(file) => void importMap(channel, file ?? undefined)} />
        {settings.maps[channel] && <Button kind="quiet" onClick={() => {
          const maps = { ...settings.maps }; delete maps[channel]; setSettings({ ...settings, maps });
          if (channel === "base_color") {
            const context = canvas.current?.getContext("2d");
            if (context) { context.fillStyle = "#ffffff"; context.fillRect(0, 0, 256, 256); }
          }
        }}>Remove {label.toLowerCase()}</Button>}
      </div>)}
    </FieldGroup>
    <FieldGroup title="Paint the color">
      <canvas ref={canvas} width={256} height={256} className="editor__map" role="img" aria-label="Texture to paint on"
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); paint(event); }}
        onPointerMove={(event) => { if (last.current) paint(event); }}
        onPointerUp={finishPaint} onPointerCancel={finishPaint} />
      <ColorField label="Brush color" value={brush} onChange={setBrush} />
      <Slider label="Brush size" min={2} max={60} step={1} value={radius} onChange={setRadius} />
    </FieldGroup>
    <div className="editor__wide editor__actions">
      <Button kind="main" disabled={busy} onClick={() => onApply(settings)}>Apply material</Button>
      <Button disabled={busy} onClick={onReset}>Restore original</Button>
    </div>
    {error && <div className="editor__wide"><Notice tone="bad" role="alert">{error}</Notice></div>}
  </div>;
}
