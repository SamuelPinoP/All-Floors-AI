import { useEffect, useState } from "react";
import type { FoliageSettings } from "../../types";
import { titleCase } from "../../lib/format";
import { PLANTS } from "../../lib/plants";
import type { WorldBrush } from "../Viewport";
import type { EditScene } from "../../lib/edits";
import { ColorField, FieldGroup, Select, Slider } from "../../ui/Field";
import { Swatches } from "../../ui/Swatches";
import { Button } from "../../ui/Button";
import "../Editor.css";

type Plant = FoliageSettings & {
  radius: number; count: number; height: number; width: number; variation: number;
  max_slope: number; mask: "any" | "grass" | "rock" | "sand" | "snow"; color: string;
};

const START: Plant = {
  species: "broadleaf", seed: 42, detail: 12, radius: 14, count: 5, height: 6, width: 4, variation: 0.2, max_slope: 35, mask: "any", color: "#598342",
};

/** Plants grow where you paint in the world. While this is open the left button paints. */
export function PlantsPanel({ busy, edit, onBrush }: {
  busy: boolean; edit: EditScene;
  /** Takes the brush out with this tool, or puts it away with null. */
  onBrush: (brush: WorldBrush | null) => void;
}) {
  const [plant, setPlant] = useState(START);
  const [mode, setMode] = useState<"paint" | "erase">("paint");
  const erase = mode === "erase";

  useEffect(() => {
    onBrush({
      kind: "paint", radius: plant.radius, erase, marks: erase ? 12 : plant.count,
      onStroke: ([center, ...path]) => {
        const command = erase ? { type: "erase_foliage", center, radius: plant.radius, path }
          : { type: "scatter_foliage", settings: { ...plant, center, seed: Math.floor(Math.random() * 1_000_000) }, path };
        void edit(command);
      },
    });
  });
  useEffect(() => () => onBrush(null), [onBrush]);

  const slider = (label: string, key: "radius" | "count" | "height" | "width" | "variation" | "max_slope" | "detail",
    min: number, max: number, step: number, unit?: string) => (
    <Slider label={label} unit={unit} min={min} max={max} step={step} value={plant[key]} onChange={(value) => setPlant({ ...plant, [key]: value })} />
  );

  return <div className="editor editor--panel" aria-busy={busy}>
    <div className="editor__actions" role="group" aria-label="Brush">
      <Button aria-pressed={!erase} onClick={() => setMode("paint")}>Plant</Button>
      <Button aria-pressed={erase} onClick={() => setMode("erase")}>Clear</Button>
    </div>
    <p className="editor__note">{erase ? "Drag over plants in the world to clear them." : "Drag on the ground in the world to plant."} The right button turns the view. With the keyboard, go to the world and press Enter.</p>
    {!erase && <Swatches label="What to plant" picked={plant.species}
      items={PLANTS.map((item) => ({ id: item.value, label: item.label, picture: item.picture }))}
      onPick={(id) => {
        const item = PLANTS.find((kind) => kind.value === id)!;
        setPlant({ ...plant, species: item.value, height: item.size[0], width: item.size[1], count: item.count, color: item.color });
      }} />}
    <FieldGroup title="Brush">
      {slider("Size", "radius", 1, 100, 1, "m")}
      {!erase && slider("How many", "count", 1, 40, 1)}
    </FieldGroup>
    {!erase && <>
      <FieldGroup title="Plant">
        {slider("Height", "height", 0.05, 40, 0.05, "m")}
        {slider("Width", "width", 0.05, 30, 0.05, "m")}
        <ColorField label="Color" value={plant.color} onChange={(color) => setPlant({ ...plant, color })} />
      </FieldGroup>
      <FieldGroup folded title="Where it grows">
        <Select label="Grow only on" value={plant.mask} onChange={(mask) => setPlant({ ...plant, mask })}
          options={(["any", "grass", "rock", "sand", "snow"] as const).map((value) =>
            ({ value, label: value === "any" ? "Any ground" : titleCase(value) }))} />
        {slider("Steepest slope", "max_slope", 0, 90, 1, "°")}
        {slider("Variation", "variation", 0, 0.8, 0.05)}
        {slider("Detail", "detail", 4, 24, 1)}
      </FieldGroup>
    </>}
  </div>;
}
