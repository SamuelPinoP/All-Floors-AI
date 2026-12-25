import { useEffect, useState } from "react";
import type { MaterialChannel, MaterialSettings } from "../types";
import { defaultMaterial, surfaceMaterial, surfacePicture, type Surface } from "../lib/surfaces";
import { useDraft } from "../lib/useDraft";
import { Button } from "../ui/Button";
import { ColorField, FieldGroup, FileField, NumberField, Slider } from "../ui/Field";
import { Notice } from "../ui/Panel";
import { Swatches } from "../ui/Swatches";
import { TexturePainter } from "./TexturePainter";
import "./Editor.css";

const CHANNELS: Array<[MaterialChannel, string]> = [
  ["base_color", "Color"], ["roughness", "Roughness"], ["metalness", "Metal"],
  ["normal", "Bumps"], ["opacity", "Opacity"],
];

interface Props {
  /** The saved material, or null while the thing has its own look. */
  saved: MaterialSettings | null;
  /** Where the sliders start when there is no material yet. */
  color?: string;
  surfaces: Surface[];
  /** Metres the material covers, across and up. */
  covers: [wide: number, tall: number];
  busy: boolean;
  /** What the button that takes the material off says. */
  ownLook: string;
  /** Draws a material that isn't saved yet, or the saved one for null. */
  onTry: (settings: MaterialSettings | null) => void;
  /** Saves a material, or null for the thing's own look. */
  onSave: (settings: MaterialSettings | null) => Promise<unknown>;
}

/** Picks a surface from pictures and tunes it. Every slider shows its effect while it moves. */
export function MaterialEditor({ saved, color, surfaces, covers, busy, ownLook, onTry, onSave }: Props) {
  const draft = useDraft(saved, onTry, onSave);
  const settings = draft.value ?? defaultMaterial(color);
  const [error, setError] = useState("");
  const change = (part: Partial<MaterialSettings>) => draft.change({ ...settings, ...part });
  const commit = () => void draft.commit();
  const picture = draft.value?.maps.base_color;
  const [picked, setPicked] = useState<Surface | null>(null);
  // Which surface a saved picture is. Drawing them all to compare takes a moment, so it goes one at a time.
  useEffect(() => {
    let timer = 0;
    const look = (index: number) => {
      const surface = picture ? surfaces[index] : undefined;
      if (!surface) setPicked(null);
      else if (surfaceMaterial(surface, 1, 1).maps.base_color === picture) setPicked(surface);
      else timer = window.setTimeout(() => look(index + 1));
    };
    timer = window.setTimeout(() => look(0));
    return () => window.clearTimeout(timer);
  }, [picture, surfaces]);
  // One slider for both directions, so bricks stay bricks.
  const usual = picked ? surfaceMaterial(picked, ...covers).uv_scale[0] : 1;
  const scale = usual / settings.uv_scale[0];

  async function importMap(channel: MaterialChannel, file: File) {
    if (file.type !== "image/png" || file.size > 1_000_000) {
      setError("Choose a PNG texture up to 1 MB.");
      return;
    }
    const address = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = address;
      await image.decode();
      if (image.width > 2048 || image.height > 2048) { setError("Textures can be up to 2048 pixels."); return; }
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      canvas.getContext("2d")?.drawImage(image, 0, 0);
      const png = canvas.toDataURL("image/png");
      if (png.length > 1_400_000) { setError("The decoded texture must fit within 1 MB."); return; }
      setError("");
      void draft.choose({ ...settings, metalness: channel === "metalness" && !settings.metalness ? 1 : settings.metalness,
        maps: { ...settings.maps, [channel]: png } });
    } catch {
      setError("The PNG could not be opened.");
    } finally {
      URL.revokeObjectURL(address);
    }
  }

  return <div className="editor">
    <Swatches label="Surfaces" disabled={busy} picked={picked?.id ?? null}
      items={surfaces.map((surface) => ({ id: surface.id, label: surface.label, picture: surfacePicture(surface) }))}
      onPick={(id) => {
        const surface = surfaces.find((item) => item.id === id)!;
        setPicked(surface);
        void draft.choose(surfaceMaterial(surface, ...covers));
      }} />
    <Button disabled={busy || !draft.value} onClick={() => void draft.choose(null)}>{ownLook}</Button>
    <FieldGroup title="Tune it">
      <ColorField label="Tint" value={settings.base_color} onChange={(base_color) => change({ base_color })} onCommit={commit} />
      {picked && <Slider label="Pattern size" min={0.25} max={4} step={0.05} value={Math.min(4, Math.max(0.25, scale))}
        onChange={(size) => change({ uv_scale: surfaceMaterial(picked, ...covers).uv_scale
          .map((value) => Math.min(100, Math.max(0.01, Number((value / size).toFixed(3))))) as [number, number] })} onCommit={commit} />}
      {([["Roughness", "roughness"], ["Metal", "metalness"], ["Opacity", "opacity"]] as const).map(([label, field]) =>
        <Slider key={field} label={label} min={0} max={1} step={0.01} value={settings[field]}
          onChange={(value) => change({ [field]: value })} onCommit={commit} />)}
    </FieldGroup>
    <FieldGroup folded title="Texture position">
      {([["uv_scale", "Repeat"], ["uv_offset", "Shift"]] as const).map(([field, label]) =>
        <div className="editor__pair" key={field}>
          {settings[field].map((value, i) => <NumberField key={i} label={`${label} ${i ? "up" : "across"}`} step="0.1" value={value}
            onCommit={commit} onChange={(next) => {
              const pair: [number, number] = [...settings[field]];
              pair[i] = Number(next);
              if (field === "uv_offset" || pair[i] >= 0.01) change({ [field]: pair });
            }} />)}
        </div>)}
      <Slider label="Turn" unit="°" min={-180} max={180} step={1} value={settings.uv_rotation}
        onChange={(uv_rotation) => change({ uv_rotation })} onCommit={commit} />
    </FieldGroup>
    <FieldGroup folded title="Your own textures" hint="PNG files up to 1 MB. They stay on this PC.">
      {CHANNELS.map(([channel, label]) => <div key={channel}>
        <FileField label={label} accept="image/png" fileName={settings.maps[channel] ? "Replace" : undefined}
          onFile={(file) => { if (file) void importMap(channel, file); }} />
        {settings.maps[channel] && <Button kind="quiet" onClick={() => {
          const maps = { ...settings.maps };
          delete maps[channel];
          void draft.choose({ ...settings, maps });
        }}>Remove {label.toLowerCase()}</Button>}
      </div>)}
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
    </FieldGroup>
    <FieldGroup folded title="Paint on it">
      <TexturePainter picture={settings.maps.base_color} onPainted={(base_color) =>
        void draft.choose({ ...settings, maps: { ...settings.maps, base_color } })} />
    </FieldGroup>
  </div>;
}
