import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import type { FoliageSettings, LibraryAsset, Project } from "../types";
import { groundHeight } from "../viewport/playWorld";
import { defaultMaterial, MaterialEditor } from "./MaterialEditor";
import { FoliageEditor } from "./FoliageEditor";
import { WaterEditor } from "./WaterEditor";
import { AtmosphereEditor } from "./AtmosphereEditor";
import type { MaterialSettings } from "../types";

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
  return <fieldset><legend>Vegetation variant</legend>
    <label>Species<select value={value.species} onChange={(event) =>
      setValue({ ...value, species: event.target.value as FoliageSettings["species"] })}>
      {["pine", "broadleaf", "shrub", "grass", "moss"].map((species) => <option key={species}>{species}</option>)}
    </select></label>
    {(["seed", "detail"] as const).map((key) => <label key={key}>{key}<input type="number" step="1"
      min={key === "seed" ? 0 : 4} max={key === "seed" ? 1000000 : 24} value={value[key]}
      onChange={(event) => setValue({ ...value, [key]: Number(event.target.value) })} /></label>)}
    <button disabled={busy} onClick={() => onApply(value)}>Apply variant</button>
  </fieldset>;
}

export function AssetLibraryPanel({ project, selectedId, onClose, onUpdated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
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
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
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

  return <dialog ref={dialog} className="asset-dialog" onCancel={onClose} aria-label="Asset library">
    <header className="asset-dialog-head">
      <div><span className="eyebrow">Scene authoring</span><h2>Asset library</h2></div>
      <button className="icon-btn" onClick={onClose} aria-label="Close asset library">×</button>
    </header>
    <div className="asset-tabs">
      {(["library", "objects", "terrain"] as const).map((value) => <button key={value}
        className={tab === value ? "active" : ""} onClick={() => { setTab(value); setQuery(""); setPage(0); }}>
        {value === "library" ? "Library" : value === "objects" ? "Scene objects" : "Terrain material"}
      </button>)}
      <button className={tab === "foliage" ? "active" : ""} onClick={() => setTab("foliage")}>Foliage & wind</button>
      <button className={tab === "water" ? "active" : ""} onClick={() => setTab("water")}>Water</button>
      <button className={tab === "atmosphere" ? "active" : ""} onClick={() => setTab("atmosphere")}>Atmosphere</button>
      {tab === "surface" && <button className="active">Object surface</button>}
    </div>
    <div className="asset-dialog-body">
      {(tab === "library" || tab === "objects") && <input aria-label="Search assets or objects" placeholder="Search…" value={query}
        onChange={(event) => { setQuery(event.target.value); setPage(0); }} />}
      {tab === "library" ? <>
        <div className="asset-grid">{matches.slice(page * 24, page * 24 + 24).map((asset) =>
          <article className="asset-card" key={asset.id}>
            <img loading="lazy" alt="" src={`/api/projects/${project.id}/assets/${asset.id}/thumbnail`} />
            <strong>{asset.label}</strong><small>{asset.category} · {asset.license}</small>
            <button disabled={busy || !project.preview} onClick={() => place(asset)}>Place instance</button>
          </article>)}</div>
        {!matches.length && <p>No matching assets.</p>}
        <div className="asset-pagination">
          <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <span>{matches.length ? page + 1 : 0} / {Math.ceil(matches.length / 24)}</span>
          <button disabled={(page + 1) * 24 >= matches.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
        <details className="asset-import"><summary>Import a local OBJ</summary>
          <label>Mesh file<input type="file" accept=".obj" onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>
          <label>Asset name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>License or usage rights<input value={license} onChange={(event) => setLicense(event.target.value)} /></label>
          <button disabled={busy || !file || !name.trim() || !license.trim()} onClick={() => void run(async () => {
            if (!file || !file.name.toLowerCase().endsWith(".obj") || file.size > 4_000_000)
              throw new Error("Choose an OBJ file up to 4 MB.");
            await api.importAsset(project.id, name.trim(), license.trim(), await file.text());
            setAssets((await api.assets(project.id)).assets);
            setFile(null); setName(""); setLicense(""); setPage(0); setQuery("");
          })}>Import asset</button>
        </details>
      </> : tab === "atmosphere" && project.preview ? <AtmosphereEditor key={JSON.stringify(project.preview.atmosphere ?? null)}
        preview={project.preview} busy={busy} close={onClose}
        edit={async (command) => (await run(async () => { await edit(command); return true; })) ?? false} />
      : tab === "water" && project.preview ? <WaterEditor preview={project.preview} selectedId={selectedId}
        busy={busy} edit={(command) => run(() => edit(command))} />
      : tab === "foliage" && project.preview ? <FoliageEditor preview={project.preview} busy={busy}
        edit={(command) => void run(async () => { await edit(command); })} />
      : tab === "surface" && active ? <>
        <h3>{active.label} · Surface material</h3>
        <MaterialEditor key={`${active.id}-${materialVersion}`}
          initial={active.material ?? defaultMaterial(active.color)} busy={busy}
          onApply={(material) => saveMaterial(material, false)} onReset={() => saveMaterial(null, false)} />
      </> : tab === "terrain" ? <MaterialEditor key={`terrain-${materialVersion}`}
        initial={project.preview?.terrain_material ?? defaultMaterial()} busy={busy || !project.preview}
        onApply={(material) => saveMaterial(material, true)} onReset={() => saveMaterial(null, true)} />
      : <div className="asset-object-editor">
        <div className="asset-object-list">{matchingObjects.map((object) =>
          <div className={activeId === object.id ? "active" : ""} key={object.id}>
            <input type="checkbox" aria-label={`Select ${object.label}`} checked={checked.includes(object.id)}
              onChange={(event) => setChecked(event.target.checked ? [...checked, object.id] : checked.filter((id) => id !== object.id))} />
            <button onClick={() => selectObject(object.id, project)}>{object.label} {object.group_name && `· ${object.group_name}`}</button>
          </div>)}</div>
        <div className="asset-edit-form">
          {active && <>
            <h3>{active.label}</h3>
            {([["Position", position, setPosition], ["Size", size, setSize]] as const).map(([label, values, setter]) =>
              <fieldset key={label}><legend>{label}</legend><div className="asset-vector">
                {values.map((value, i) => <label key={i}>{["X", "Y", "Z"][i]}
                  <input type="number" step="any" value={value} onChange={(event) => changeVector(setter, values, i, event.target.value)} />
                </label>)}
              </div></fieldset>)}
            <label>Rotation (degrees)<input type="number" value={rotation} onChange={(event) => setRotation(event.target.value)} /></label>
            <label>Color<input type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label>
            <button disabled={busy} onClick={() => void run(async () => {
              await edit({ type: "update_object", object_id: active.id, position: vector(position), size: vector(size),
                rotation_y: ((Number(rotation) % 360) * Math.PI) / 180, color });
            })}>Apply transform</button>
            <button disabled={busy} onClick={() => void run(async () => {
              const [x, y, z] = active.position;
              await edit({ type: "duplicate_object", object_id: active.id, position: [x + active.size[0] + 1, y, z] });
            })}>Duplicate object</button>
            <button onClick={() => setTab("surface")}>Edit surface material</button>
            {active.kind === "tree" && <FoliageVariant key={active.id} initial={active.foliage}
              busy={busy} onApply={(foliage) => void run(async () => {
                await edit({ type: "update_object", object_id: active.id, foliage });
              })} />}
          </>}
          <label>Group name<input value={group} onChange={(event) => setGroup(event.target.value)} /></label>
          <button disabled={busy || !checked.length || !group.trim()} onClick={() => void run(async () => {
            await edit({ type: "group_objects", object_ids: checked, name: group.trim() });
          })}>Group selected</button>
          <button disabled={busy || !checked.length} onClick={() => void run(async () => {
            await edit({ type: "group_objects", object_ids: checked, name: null });
          })}>Ungroup selected</button>
        </div>
      </div>}
      {error && <p role="alert" className="asset-error">{error}</p>}
    </div>
  </dialog>;
}
