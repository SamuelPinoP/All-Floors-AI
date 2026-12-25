import { useEffect, useState } from "react";
import { api } from "../../api";
import type { LibraryAsset, Project } from "../../types";
import { ASSET_DRAG, type EditScene } from "../../lib/edits";
import { groundHeight } from "../../viewport/playWorld";
import { Button, pressable } from "../../ui/Button";
import { FileField, TextField } from "../../ui/Field";
import { Empty, Notice } from "../../ui/Panel";
import "./LibraryPanel.css";

const PAGE = 24;

/** Things to put in the world: what this project already made, and models the person brings. */
export function LibraryPanel({ project, busy, edit, center }: {
  project: Project; busy: boolean; edit: EditScene;
  /** Where new things land: the point the camera looks at. */
  center: () => [number, number];
}) {
  const [assets, setAssets] = useState<LibraryAsset[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [name, setName] = useState("");
  const [license, setLicense] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.assets(project.id).then((result) => { if (live) setAssets(result.assets); })
      .catch((cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [project.id]);

  const matches = assets.filter((asset) => `${asset.label} ${asset.category}`.toLowerCase().includes(query.toLowerCase()));

  function place(asset: LibraryAsset) {
    const [x, z] = center();
    const y = project.preview ? groundHeight(project.preview.terrain, x, z) : 0;
    void edit({ type: "add_asset_instance", asset_id: asset.id, position: [x, y, z] });
  }

  async function importModel() {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".obj") || file.size > 4_000_000) {
      setError("Choose an OBJ file up to 4 MB.");
      return;
    }
    setImporting(true);
    setError("");
    try {
      await api.importAsset(project.id, name.trim(), license.trim(), await file.text());
      setAssets((await api.assets(project.id)).assets);
      setFile(null); setName(""); setLicense(""); setPage(0); setQuery("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The model could not be added.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="library">
      <input className="field__input" type="search" aria-label="Search things to add" placeholder="Search" value={query}
        onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      {matches.length > 0 && <p className="library__hint">Drag one into the world, or click to put it where you're looking.</p>}
      <div className="library__grid">
        {matches.slice(page * PAGE, (page + 1) * PAGE).map((asset) => (
          <button type="button" className="library__card" key={asset.id} aria-label={`Add ${asset.label}`}
            draggable={!busy} onDragStart={(event) => {
              event.dataTransfer.setData(ASSET_DRAG, asset.id);
              event.dataTransfer.effectAllowed = "copy";
            }} {...pressable(busy, () => place(asset))}>
            <img className="library__picture" draggable={false} loading="lazy" alt="" src={`/api/projects/${project.id}/assets/${asset.id}/thumbnail`} />
            <span className="library__name">{asset.label}</span>
            <span className="library__kind">{asset.category}{asset.license !== "Project generated" && ` · ${asset.license}`}</span>
          </button>
        ))}
      </div>
      {!matches.length && <Empty title="Nothing found">Try another word, or bring in your own model.</Empty>}
      {matches.length > PAGE && (
        <div className="library__pages">
          <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
          {page + 1} of {Math.ceil(matches.length / PAGE)}
          <Button disabled={(page + 1) * PAGE >= matches.length} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
      <details>
        <summary className="library__summary">Bring in your own model</summary>
        <div className="library__import">
          <FileField label="OBJ file, up to 4 MB" accept=".obj" fileName={file?.name} onFile={setFile} />
          <TextField label="Name" value={name} onChange={setName} />
          <TextField label="License or usage rights" value={license} onChange={setLicense} />
          <Button disabled={importing || !file || !name.trim() || !license.trim()} onClick={() => void importModel()}>Add model</Button>
        </div>
      </details>
    </div>
  );
}
