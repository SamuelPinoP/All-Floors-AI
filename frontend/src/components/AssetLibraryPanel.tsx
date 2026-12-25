import { useEffect, useState } from "react";
import { api } from "../api";
import type { FoliageSettings, LibraryAsset, MaterialSettings, Project } from "../types";
import { groundHeight } from "../viewport/playWorld";
import { defaultMaterial, MaterialEditor } from "./MaterialEditor";
import { FoliageEditor, PLANTS } from "./FoliageEditor";
import { WaterEditor } from "./WaterEditor";
import { AtmosphereEditor } from "./AtmosphereEditor";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { ColorField, FieldGroup, FileField, NumberField, Select, Slider, TextField, VectorField } from "../ui/Field";
import { Empty, Notice, Tabs } from "../ui/Panel";
import "./AssetLibraryPanel.css";

interface Props {
  project: Project;
  selectedId: string | null;
  onClose: () => void;
  onUpdated: (project: Project, selected?: string) => void;
}

const vector = (values: string[]): number[] => values.map(Number);

function FoliageVariant({ initial, busy, onApply }: {
  initial?: FoliageSettings; busy: boolean; onApply: (value: FoliageSettings) => void;
}) {
  const [value, setValue] = useState<FoliageSettings>(initial ?? { species: "broadleaf", seed: 1, detail: 12 });
  return <FieldGroup title="Plant">
    <Select label="Species" value={value.species} options={PLANTS} onChange={(species) => setValue({ ...value, species })} />
    <Slider label="Detail" min={4} max={24} step={1} value={value.detail} onChange={(detail) => setValue({ ...value, detail })} />
    <NumberField label="Seed" min={0} max={1000000} value={value.seed}
      onChange={(seed) => setValue({ ...value, seed: Number(seed) })} />
    <Button disabled={busy} onClick={() => onApply(value)}>Apply plant</Button>
  </FieldGroup>;
}

export function AssetLibraryPanel({ project, selectedId, onClose, onUpdated }: Props) {
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [tab, setTab] = useState<"library" | "objects" | "terrain" | "surface" | "foliage" | "water" | "atmosphere">(
    project.preview?.water_features?.some((f) => f.id === selectedId) ||
    project.preview?.rivers.some((r) => r.id === selectedId) ? "water" : "library");
  const [materialVersion, setMaterialVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [activeId, setActiveId] = useState(selectedId);
  const [checked, setChecked] = useState<string[]>(selectedId ? [selectedId] : []);
  const [group, setGroup] = useState("");
  const [name, setName] = useState("");
  const [license, setLicense] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const initial = project.preview?.objects.find((object) => object.id === selectedId);
  const [position, setPosition] = useState(initial?.position.map(String) ?? ["0", "0", "0"]);
  const [size, setSize] = useState(initial?.size.map(String) ?? ["1", "1", "1"]);
  const [rotation, setRotation] = useState(String(Math.round((initial?.rotation_y ?? 0) * 180 / Math.PI)));
  const [color, setColor] = useState(initial?.color ?? "#ffffff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const objects = project.preview?.objects ?? [];
  const active = objects.find((object) => object.id === activeId);

  useEffect(() => {
    let live = true;
    void api.assets(project.id).then((result) => { if (live) setAssets(result.assets); })
      .catch((cause: unknown) => { if (live) setError(String(cause)); });
    return () => { live = false; };
  }, [project.id]);
  function selectObject(id: string, source: Project) {
    const object = source.preview?.objects.find((item) => item.id === id);
    if (!object) return;
    setActiveId(id);
    setPosition(object.position.map(String));
    setSize(object.size.map(String));
    setRotation(String(Math.round(object.rotation_y * 180 / Math.PI)));
    setColor(object.color);
  }

  async function run<T>(action: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError("");
    try { return await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return undefined; }
    finally { setBusy(false); }
  }
  async function edit(command: Record<string, unknown>) {
    const result = await api.edit(project.id, [command]);
    const objectId = result.changes[0]?.object_id;
    const id = objectId ?? (command.type === "remove_water" ? undefined : result.changes[0]?.feature_id);
    if (objectId) { selectObject(objectId, result.project); setChecked([objectId]); }
    onUpdated(result.project, id);
    return id;
  }
  function place(asset: LibraryAsset) {
    const terrain = project.preview?.terrain;
    const y = terrain ? groundHeight(terrain, 0, 0) : 0;
    void run(async () => {
      const id = await edit({ type: "add_asset_instance", asset_id: asset.id, position: [0, y, 0] });
      if (id) setTab("objects");
    });
  }
  function saveMaterial(material: MaterialSettings | null, terrain: boolean) {
    void run(async () => {
      if (terrain) await edit({ type: "set_terrain_material", material });
      else if (active) await edit(material
        ? { type: "update_object", object_id: active.id, material }
        : { type: "update_object", object_id: active.id, clear_material: true });
      setMaterialVersion((version) => version + 1);
    });
  }
  const matches = assets.filter((asset) => (asset.label + " " + asset.category).toLowerCase().includes(query.toLowerCase()));
  const matchingObjects = objects.filter((object) => (object.label + " " + (object.group_name ?? "")).toLowerCase().includes(query.toLowerCase()));
  const changeVector = (setter: (value: string[]) => void, values: string[], index: number, value: string) =>
    setter(values.map((item, i) => i === index ? value : item));

  return <Dialog large title="Asset library" onClose={onClose}>
    <div className="library__tabs">
      <Tabs label="Asset library" value={tab} onChange={(value) => { setTab(value); setQuery(""); setPage(0); }} tabs={[
        { id: "library", label: "Library" }, { id: "objects", label: "Scene objects" }, { id: "terrain", label: "Terrain material" },
        { id: "foliage", label: "Plants and wind" }, { id: "water", label: "Water" }, { id: "atmosphere", label: "Sky" },
        ...(tab === "surface" ? [{ id: "surface" as const, label: "Object surface" }] : []),
      ]} />
    </div>
    {error && <Notice tone="bad" role="alert">{error}</Notice>}
    {(tab === "library" || tab === "objects") && <input className="field__input" type="search"
      aria-label="Search assets or objects" placeholder="Search" value={query}
      onChange={(event) => { setQuery(event.target.value); setPage(0); }} />}
    {tab === "library" ? <>
      <div className="library__grid">{matches.slice(page * 24, page * 24 + 24).map((asset) =>
        <button type="button" className="library__card" key={asset.id} disabled={busy || !project.preview}
          aria-label={`Place ${asset.label}`} onClick={() => place(asset)}>
          <img className="library__picture" loading="lazy" alt="" src={`/api/projects/${project.id}/assets/${asset.id}/thumbnail`} />
          <span className="library__name">{asset.label}</span>
          <span className="library__kind">{asset.category} · {asset.license}</span>
        </button>)}</div>
      {!matches.length && <Empty title="Nothing found">Try another word.</Empty>}
      {matches.length > 24 && <div className="library__pages">
        <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <span>{page + 1} of {Math.ceil(matches.length / 24)}</span>
        <Button disabled={(page + 1) * 24 >= matches.length} onClick={() => setPage(page + 1)}>Next</Button>
      </div>}
      <details>
        <summary className="library__summary">Bring in your own model</summary>
        <div className="library__import">
          <FileField label="OBJ file, up to 4 MB" accept=".obj" fileName={file?.name} onFile={setFile} />
          <TextField label="Asset name" value={name} onChange={setName} />
          <TextField label="License or usage rights" value={license} onChange={setLicense} />
          <Button disabled={busy || !file || !name.trim() || !license.trim()} onClick={() => void run(async () => {
            if (!file || !file.name.toLowerCase().endsWith(".obj") || file.size > 4_000_000)
              throw new Error("Choose an OBJ file up to 4 MB.");
            await api.importAsset(project.id, name.trim(), license.trim(), await file.text());
            setAssets((await api.assets(project.id)).assets);
            setFile(null); setName(""); setLicense(""); setPage(0); setQuery("");
          })}>Import asset</Button>
        </div>
      </details>
    </> : tab === "atmosphere" && project.preview ? <AtmosphereEditor key={JSON.stringify(project.preview.atmosphere ?? null)}
      preview={project.preview} busy={busy} close={onClose}
      edit={async (command) => (await run(async () => { await edit(command); return true; })) ?? false} />
    : tab === "water" && project.preview ? <WaterEditor preview={project.preview} selectedId={selectedId}
      busy={busy} edit={(command) => run(() => edit(command))} />
    : tab === "foliage" && project.preview ? <FoliageEditor preview={project.preview} busy={busy}
      edit={(command) => void run(async () => { await edit(command); })} />
    : tab === "surface" && active ? <MaterialEditor key={`${active.id}-${materialVersion}`}
      initial={active.material ?? defaultMaterial(active.color)} busy={busy}
      onApply={(material) => saveMaterial(material, false)} onReset={() => saveMaterial(null, false)} />
    : tab === "terrain" ? <MaterialEditor key={`terrain-${materialVersion}`}
      initial={project.preview?.terrain_material ?? defaultMaterial()} busy={busy || !project.preview}
      onApply={(material) => saveMaterial(material, true)} onReset={() => saveMaterial(null, true)} />
    : <div className="library__columns">
      <div className="library__objects">{matchingObjects.map((object) =>
        <div className={`library__object ${activeId === object.id ? "library__object--active" : ""}`} key={object.id}>
          <input type="checkbox" className="library__check" aria-label={`Select ${object.label}`} checked={checked.includes(object.id)}
            onChange={(event) => setChecked(event.target.checked ? [...checked, object.id] : checked.filter((id) => id !== object.id))} />
          <button type="button" className="library__pick" onClick={() => selectObject(object.id, project)}>
            {object.label}{object.group_name && ` · ${object.group_name}`}
          </button>
        </div>)}</div>
      <div className="library__form">
        {active && <FieldGroup title={active.label}>
          <VectorField label="Position" values={position} onChange={(i, value) => changeVector(setPosition, position, i, value)} />
          <VectorField label="Size" values={size} onChange={(i, value) => changeVector(setSize, size, i, value)} />
          <NumberField label="Turn" unit="°" value={rotation} onChange={setRotation} />
          <ColorField label="Color" value={color} onChange={setColor} />
          <div className="library__actions">
            <Button kind="main" disabled={busy} onClick={() => void run(async () => {
              await edit({ type: "update_object", object_id: active.id, position: vector(position), size: vector(size),
                rotation_y: ((Number(rotation) % 360) * Math.PI) / 180, color });
            })}>Apply</Button>
            <Button disabled={busy} onClick={() => void run(async () => {
              const [x, y, z] = active.position;
              await edit({ type: "duplicate_object", object_id: active.id, position: [x + active.size[0] + 1, y, z] });
            })}>Duplicate</Button>
            <Button onClick={() => setTab("surface")}>Edit surface material</Button>
          </div>
        </FieldGroup>}
        {active?.kind === "tree" && <FoliageVariant key={active.id} initial={active.foliage}
          busy={busy} onApply={(foliage) => void run(async () => {
            await edit({ type: "update_object", object_id: active.id, foliage });
          })} />}
        <FieldGroup title="Group" hint={`${checked.length} selected`}>
          <TextField label="Group name" value={group} onChange={setGroup} />
          <div className="library__actions">
            <Button disabled={busy || !checked.length || !group.trim()} onClick={() => void run(async () => {
              await edit({ type: "group_objects", object_ids: checked, name: group.trim() });
            })}>Group selected</Button>
            <Button disabled={busy || !checked.length} onClick={() => void run(async () => {
              await edit({ type: "group_objects", object_ids: checked, name: null });
            })}>Ungroup selected</Button>
          </div>
        </FieldGroup>
      </div>
    </div>}
  </Dialog>;
}
