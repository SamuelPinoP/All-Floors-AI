import { useState } from "react";
import type { FoliageSettings, Project, SceneObject } from "../../types";
import type { EditScene } from "../../lib/edits";
import { Button, ButtonLink, IconButton } from "../../ui/Button";
import { ColorField, FieldGroup, NumberField, Select, Slider, VectorField } from "../../ui/Field";
import { Copy, Download, Focus, Trash } from "../Icons";
import { MaterialEditor, defaultMaterial } from "../MaterialEditor";
import { PLANTS } from "../../lib/plants";
import "./SelectionPanel.css";

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);
const rounded = (values: number[]) => values.map((value) => String(Number(value.toFixed(2))));

/** The selected object: where it stands, its size, colour and surface. Mount it with a new key per saved state. */
export function SelectionPanel({ project, object, busy, edit, onFocus }: {
  project: Project; object: SceneObject; busy: boolean; edit: EditScene; onFocus: () => void;
}) {
  const [position, setPosition] = useState(rounded(object.position));
  const [size, setSize] = useState(rounded(object.size));
  const [turn, setTurn] = useState(String(degrees(object.rotation_y)));
  const [color, setColor] = useState(object.color);
  const [plant, setPlant] = useState<FoliageSettings>(object.foliage ?? { species: "broadleaf", seed: 1, detail: 12 });
  const [surface, setSurface] = useState(false);

  function save(field: "position" | "size" | "rotation_y" | "color") {
    const same = field === "position" ? String(position) === String(rounded(object.position))
      : field === "size" ? String(size) === String(rounded(object.size))
        : field === "color" ? color === object.color : turn === String(degrees(object.rotation_y));
    if (same || busy) return;
    const value = field === "position" ? position.map(Number) : field === "size" ? size.map(Number)
      : field === "color" ? color : ((Number(turn) % 360) * Math.PI) / 180;
    void edit({ type: "update_object", object_id: object.id, [field]: value });
  }
  const at = (values: string[], index: number, value: string) => values.map((item, i) => (i === index ? value : item));

  return (
    <div className="selection">
      <div className="selection__actions">
        <IconButton label="Look at it" keys="F" onClick={onFocus}><Focus size={16} /></IconButton>
        <IconButton label="Duplicate" disabled={busy} onClick={() => {
          const [x, y, z] = object.position;
          void edit({ type: "duplicate_object", object_id: object.id, position: [x + object.size[0] + 1, y, z] });
        }}><Copy size={16} /></IconButton>
        <IconButton label="Delete" disabled={busy}
          onClick={() => void edit({ type: "delete_objects", object_ids: [object.id] })}><Trash size={16} /></IconButton>
        {object.asset && (
          <ButtonLink kind="quiet" href={`/api/projects/${project.id}/objects/${object.id}/asset`}>
            <Download size={16} /> OBJ
          </ButtonLink>
        )}
      </div>
      <FieldGroup title="Place">
        <VectorField label="Position (m)" values={position} disabled={busy} onCommit={() => save("position")}
          onChange={(index, value) => setPosition(at(position, index, value))} />
        <VectorField label="Size (m)" values={size} disabled={busy} onCommit={() => save("size")}
          onChange={(index, value) => setSize(at(size, index, value))} />
        <NumberField label="Turn" unit="°" value={turn} disabled={busy} onChange={setTurn} onCommit={() => save("rotation_y")} />
      </FieldGroup>
      <FieldGroup title="Look">
        <ColorField label="Color" value={color} disabled={busy} onChange={setColor} onCommit={() => save("color")} />
        <Button aria-expanded={surface} onClick={() => setSurface(!surface)}>Surface material</Button>
      </FieldGroup>
      {surface && (
        <MaterialEditor initial={object.material ?? defaultMaterial(object.color)} busy={busy}
          onApply={(material) => void edit({ type: "update_object", object_id: object.id, material })}
          onReset={() => void edit({ type: "update_object", object_id: object.id, clear_material: true })} />
      )}
      {object.kind === "tree" && (
        <FieldGroup title="Plant">
          <Select label="Species" value={plant.species} options={PLANTS} onChange={(species) => setPlant({ ...plant, species })} />
          <Slider label="Detail" min={4} max={24} step={1} value={plant.detail} onChange={(detail) => setPlant({ ...plant, detail })} />
          <Button disabled={busy} onClick={() => setPlant({ ...plant, seed: (plant.seed * 7919 + 1) % 1_000_000 })}>Try another shape</Button>
          <Button disabled={busy} onClick={() => void edit({ type: "update_object", object_id: object.id, foliage: plant })}>Apply plant</Button>
        </FieldGroup>
      )}
    </div>
  );
}
