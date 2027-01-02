import { useEffect, useRef, useState } from "react";
import type { FoliageSettings, MaterialSettings, Preview, SceneObject } from "../../types";
import type { FurtherSurface } from "../TakeSurfaceFurther";
import type { EditScene } from "../../lib/edits";
import { KEYS } from "../../lib/shortcuts";
import { Button, IconButton, Spinner } from "../../ui/Button";
import { ColorField, FieldGroup, FileField, NumberField, Select, Slider, Switch, TextField, VectorField } from "../../ui/Field";
import { Tabs } from "../../ui/Panel";
import { Copy, Cube, Download, Focus, Trash } from "../Icons";
import { copiesOf } from "../../lib/starters";
import { madeOf } from "../../engine/foes";
import { BehaviourEditor, type Trial } from "../BehaviourEditor";
import { ModelVersions } from "../ModelVersions";
import { MaterialEditor } from "../MaterialEditor";
import { AT_ONCE, roofCovers, wallsCover, wearing, withPictures, type OwnSurface } from "../../lib/surfaceFiles";
import { ROOFS, WALLS } from "../../lib/surfaces";
import { useDraft } from "../../lib/useDraft";
import { PLANTS } from "../../lib/plants";
import { BuildingEditor } from "../BuildingEditor";
import { BridgeEditor } from "../BridgeEditor";
import { CreatureEditor } from "../CreatureEditor";
import { isCreature } from "../../lib/creatures";
import { KindEditor } from "../KindEditor";
import { WallEditor } from "../WallEditor";
import { isBridge } from "../../viewport/pieces/bridges";
import { isWall } from "../../viewport/pieces/walls";
import { PersonEditor } from "../PersonEditor";
import type { WorldBrush } from "../Viewport";
import "./SelectionPanel.css";

const degrees = (radians: number) => Math.round((radians * 180) / Math.PI);
const rounded = (values: number[]) => values.map((value) => String(Number(value.toFixed(2))));

/** The object in another colour, the way the backend will paint it. */
function painted(object: SceneObject, color: string): SceneObject {
  if (object.person) return { ...object, color, person: { ...object.person, jacket: color } };
  if (!object.asset) return { ...object, color };
  const parts = object.asset.group === "vegetation" ? { trim: color, glass: color, glow: color } : { body: color };
  return { ...object, color, asset: { ...object.asset, materials: { ...object.asset.materials, ...parts } } };
}

/** The selected object: where it stands, its size, colour and surface. Mount it with a key per object. */
export function SelectionPanel({ object, objects, busy, edit, onFocus, onDuplicate, onDelete, onDownload, onTry, onRegard, onSay, terrain, onBrush, naming, onNaming, ground, onEdit, onBringBack, onFurther, trial, projectId, look, yours }: {
  trial?: Trial;
  projectId: string;
  /** Surfaces of this world that came back from other programs. */
  yours: OwnSurface[];
  /** Draws a surface on a ball and a wall. */
  look: FurtherSurface["look"];
  object: SceneObject;
  /** Everything in the world, for rules that are about something else. */
  objects: SceneObject[];
  busy: boolean; edit: EditScene; onFocus: () => void;
  /** Goes to the name, ready to type another, and says so. */
  naming: boolean; onNaming: () => void;
  /** How high the ground is at x and z. */
  ground: (x: number, z: number) => number;
  onDuplicate: () => void; onDelete: () => void; onDownload: (forGames: boolean) => Promise<void>;
  /** Opens the object's model to change its parts. */
  onEdit: () => void;
  /** Puts a changed file of the object's model in its place, for all its copies when asked. False when it couldn't be used. */
  onBringBack: (file: File, every: boolean) => Promise<boolean>;
  /** Opens the way to another program for the object's model. */
  onFurther: () => void;
  /** Shows the object with another look before it is saved. Null goes back. */
  onTry: (object: SceneObject | null) => void;
  /** Goes to the face or in front of the whole body of somebody. */
  onRegard: (part: "face" | "body") => void;
  /** Says something about the selected object in the chat. */
  onSay: (message: string) => void | Promise<void>;
  terrain: Preview["terrain"];
  onBrush: (brush: WorldBrush | null) => void;
}) {
  // What is being typed. The rest follows the object, so dragging it changes the numbers.
  const [typed, setTyped] = useState<{ position?: string[]; size?: string[]; turn?: string }>({});
  const { position = rounded(object.position), size = rounded(object.size), turn = String(degrees(object.rotation_y)) } = typed;
  const color = useDraft(object.color, (value) => onTry(value === null ? null : painted(object, value)),
    (value) => edit({ type: "update_object", object_id: object.id, color: value }));
  const glow = useDraft(object.accent ?? "", (value) => onTry(value === null ? null : { ...object, accent: value, asset: object.asset && { ...object.asset, materials: { ...object.asset.materials, glow: value } } }),
    (value) => edit({ type: "update_object", object_id: object.id, glow: value }));
  const [plant, setPlant] = useState<FoliageSettings>(object.foliage ?? { species: "broadleaf", seed: 1, detail: 12 });
  const panel = useRef<HTMLDivElement>(null);
  // Whether the world shows a number that isn't saved. Leaving gives it up.
  const trying = useRef(false), stopTrying = useRef(onTry);
  useEffect(() => { stopTrying.current = onTry; });
  useEffect(() => () => { if (trying.current) stopTrying.current(null); }, []);
  const [covered, setCovered] = useState<"walls" | "roof">("walls");
  const [saving, setSaving] = useState<"GLB" | "game" | null>(null);
  const [name, setName] = useState(object.label);
  // Undo, a chat message or the list can change the name too.
  const [named, setNamed] = useState(object.label);
  if (named !== object.label) { setNamed(object.label); setName(object.label); }

  useEffect(() => {
    if (!naming) return;
    panel.current?.querySelector("input")?.focus();
    onNaming();
  }, [naming, onNaming]);

  // A model that somebody brought has its own colours and surfaces.
  const brought = object.asset?.archetype === "own_model";
  const copies = copiesOf(object, objects);
  /** The walls or the roof on their way to a paint program. What comes back goes on this object, or on all that have the same. */
  const surface = (part: "walls" | "roof", worn?: MaterialSettings): FurtherSurface => {
    const alike = worn ? wearing(worn.maps, part, objects).filter(({ id }) => id !== object.id) : [];
    return {
      projectId, part, thing: object.id, label: object.label, others: alike.length, look,
      onUse: async (maps, all) => {
        if (!worn) return false;
        const change = [object, ...(all ? alike : [])].map((one) => ({
          type: "update_object", object_id: one.id, ...(part === "roof" ? { material_on: "roof" } : {}), material: withPictures((part === "roof" ? one.roof_material : one.material)!, maps),
        }));
        for (let i = 0; i < change.length; i += AT_ONCE) if (!await edit(...change.slice(i, i + AT_ONCE))) return false;
        return true;
      },
    };
  };
  const [every, setEvery] = useState(true), [bringing, setBringing] = useState(false);

  async function bringBack(file: File) {
    setBringing(true);
    try { await onBringBack(file, every && copies > 1); } finally { setBringing(false); }
  }

  async function download(what: "GLB" | "game") {
    setSaving(what);
    try { await onDownload(what === "game"); } finally { setSaving(null); }
  }

  function rename() {
    const label = name.trim();
    if (label && label !== object.label && !busy) void edit({ type: "update_object", object_id: object.id, label });
    else setName(object.label);
  }

  function save(field: "position" | "size" | "rotation_y") {
    const same = field === "position" ? String(position.map(Number)) === String(rounded(object.position))
      : field === "size" ? String(size.map(Number)) === String(rounded(object.size))
        : Number(turn) === degrees(object.rotation_y);
    if (same || busy) return forget();
    setTyped({});
    trying.current = false;
    const value = field === "position" ? position.map(Number) : field === "size" ? size.map(Number)
      : ((Number(turn) % 360) * Math.PI) / 180;
    void edit({ type: "update_object", object_id: object.id, [field]: value }).then((saved) => { if (!saved) onTry(null); });
  }
  function forget() {
    setTyped({});
    if (trying.current) onTry(null);
    trying.current = false;
  }

  /** Shows what is being typed in the world, once it makes sense. */
  function type(change: typeof typed) {
    const next = { ...typed, ...change }, numbers = (values: string[]) => values.map(Number) as [number, number, number];
    setTyped(next);
    const tried = { ...object, position: numbers(next.position ?? position), size: numbers(next.size ?? size),
      rotation_y: next.turn === undefined ? object.rotation_y : (Number(next.turn) * Math.PI) / 180 };
    if ([...tried.position, tried.rotation_y].every(Number.isFinite) && tried.size.every((value) => value >= 0.1)) {
      trying.current = true;
      onTry(tried);
    }
  }

  /** Moving X or Z keeps it as high above the ground as it was. */
  function grounded(index: number, values: string[]): string[] {
    const [x, , z] = values.map(Number), [x0, y0, z0] = object.position;
    if (index === 1 || !Number.isFinite(x + z) || typed.position && Number(typed.position[1]) !== lift(typed.position)) return values;
    return [values[0], String(lift(values)), values[2]];
    function lift(spot: string[]) { return Number((y0 + ground(Number(spot[0]), Number(spot[2])) - ground(x0, z0)).toFixed(2)); }
  }
  const at = (values: string[], index: number, value: string) => values.map((item, i) => (i === index ? value : item));

  return (
    <div className="selection" ref={panel}>
      <div className="selection__actions">
        <IconButton label="Look at it" keys={KEYS.lookAt} onClick={onFocus}><Focus size={16} /></IconButton>
        <IconButton label="Duplicate" keys={KEYS.duplicate} disabled={busy} onClick={onDuplicate}><Copy size={16} /></IconButton>
        <IconButton label="Delete" keys={KEYS.remove} disabled={busy} onClick={onDelete}><Trash size={16} /></IconButton>
        {!object.person && <Button kind="quiet" disabled={busy} title="Change this model: its parts, shapes and colors" onClick={onEdit}><Cube size={16} /> Edit</Button>}
        {(object.asset || object.person) && (
          <Button kind="quiet" disabled={saving !== null} title="Download this object as a GLB file" onClick={() => void download("GLB")}>
            {saving === "GLB" ? <Spinner /> : <Download size={16} />} GLB
          </Button>
        )}
        {object.asset && (
          <Button kind="quiet" disabled={saving !== null} title="Download this object for a game engine: lighter copies for further away and a shape to collide with" onClick={() => void download("game")}>
            {saving === "game" ? <Spinner /> : <Download size={16} />} For games
          </Button>
        )}
      </div>
      <TextField label="Name" value={name} maxLength={80} readOnly={busy} onFocus={(event) => event.target.select()} onChange={setName} onBlur={rename}
        onKeyDown={(event) => { if (event.key === "Enter") rename(); }} />
      <FieldGroup title="Place">
        <VectorField label="Position (m)" pull={0.05} values={position} disabled={busy} onCommit={() => save("position")}
          onChange={(index, value) => type({ position: grounded(index, at(position, index, value)) })} />
        {object.person ? (
          <NumberField label="Height" unit="m" pull={0.01} value={size[1]} disabled={busy} onCommit={() => save("size")}
            onChange={(value) => type({ size: at(size, 1, value) })} />
        ) : (
          <VectorField label="Size (m)" pull={0.05} min={0.1} values={size} disabled={busy} onCommit={() => save("size")}
            onChange={(index, value) => type({ size: at(size, index, value) })} />
        )}
        <NumberField label="Turn" unit="°" pull={0.5} value={turn} disabled={busy} onChange={(value) => type({ turn: value })} onCommit={() => save("rotation_y")} />
      </FieldGroup>
      {object.person && <PersonEditor object={object} person={object.person} terrain={terrain} onBrush={onBrush} busy={busy} edit={edit} onTry={onTry} onRegard={onRegard} onSay={onSay} />}
      {object.kind === "building" && !object.asset?.custom_mesh && <BuildingEditor object={object} busy={busy} edit={edit} onTry={onTry} />}
      {isBridge(object) && <BridgeEditor object={object} busy={busy} edit={edit} onTry={onTry} />}
      {isWall(object) && <WallEditor object={object} busy={busy} edit={edit} onTry={onTry} onBrush={onBrush} ground={ground} />}
      <KindEditor object={object} busy={busy} edit={edit} />
      {isCreature(object) && <CreatureEditor object={object} busy={busy} edit={edit} onTry={onTry} />}
      {!object.person && <>{!brought && !isCreature(object) && <FieldGroup title="Look">
        <ColorField label="Color" value={color.value} onChange={color.change} onCommit={() => void color.commit()} />
        {madeOf(object) && <ColorField label="Glows" value={glow.value} onChange={glow.change} onCommit={() => void glow.commit()} />}
      </FieldGroup>}
      <FieldGroup folded={!object.parts} title="In Play">
        <BehaviourEditor object={object} objects={objects} busy={busy} edit={edit} trial={trial} />
      </FieldGroup>
      <FieldGroup title="Take it further" hint="Other programs can do more with a model. It comes back as a new version, and the first one stays.">
        <ModelVersions object={object} busy={busy} edit={edit} />
        <Button disabled={busy} onClick={onFurther}>Take it further</Button>
      </FieldGroup>
      <FieldGroup folded title="Replace the model" hint="Choose a GLB file that takes this one's place. It keeps its place, its name and what it does.">
        {copies > 1 && <Switch label={`Change all ${copies} copies`} checked={every} onChange={setEvery} />}
        <FileField label="Changed GLB file" accept=".glb" fileName={bringing ? "Bringing it back…" : undefined} onFile={(file) => { if (file && !bringing) void bringBack(file); }} />
      </FieldGroup>
      {!brought && !isCreature(object) && <FieldGroup folded title="Surface">
        {object.kind === "building" && <Tabs label="Which part" value={covered} onChange={setCovered}
          tabs={[{ id: "walls", label: "Walls" }, { id: "roof", label: "Roof" }]} />}
        {covered === "roof" && object.kind === "building"
          ? <MaterialEditor key="roof" saved={object.roof_material ?? null} surfaces={ROOFS} busy={busy} ownLook="Back to how it was made"
            yours={yours} covers={roofCovers(object)} further={surface("roof", object.roof_material)}
            onTry={(material) => onTry(material && { ...object, roof_material: material })}
            onSave={(material) => edit({ type: "update_object", object_id: object.id, material_on: "roof", ...(material ? { material } : { clear_material: true }) })} />
          : <MaterialEditor key="walls" saved={object.material ?? null} surfaces={WALLS} busy={busy} ownLook="Back to how it was made"
            yours={yours} covers={wallsCover(object)} further={surface("walls", object.material)}
            onTry={(material) => onTry(material && { ...object, material })}
            onSave={(material) => edit({ type: "update_object", object_id: object.id, ...(material ? { material } : { clear_material: true }) })} />}
      </FieldGroup>}</>}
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
