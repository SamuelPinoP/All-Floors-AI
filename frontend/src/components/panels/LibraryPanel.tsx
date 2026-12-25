import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import type { LibraryAsset, Project, SceneObject } from "../../types";
import { ASSET_DRAG } from "../../lib/edits";
import { addables, type Addable } from "../../lib/starters";
import { usePortraits } from "../../lib/usePortraits";
import { Button, IconButton, pressable, Spinner } from "../../ui/Button";
import { FieldGroup, FileField, TextField } from "../../ui/Field";
import { Empty, Notice } from "../../ui/Panel";
import { Person, Search } from "../Icons";
import { MakeObject } from "../MakeObject";
import "./LibraryPanel.css";

/** Cards in one group before the rest waits for a press. */
const MOST = 12;

/** Things to put in the world: what every world can use, what this one is made of, and models the person brings. */
export function LibraryPanel({ project, busy, onAdd, onOpen, draw }: {
  project: Project; busy: boolean;
  /** Puts one in the world, where it makes sense near the view. */
  onAdd: (id: string) => void;
  /** Opens a thing by itself, to turn it around and save it. */
  onOpen: (thing: Addable) => void;
  /** Draws something the way the world would show it. */
  draw: (thing: SceneObject) => string | null;
}) {
  const [starters, setStarters] = useState<LibraryAsset[] | null>(null);
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [license, setLicense] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([api.starters(), api.assets(project.id)]).then(([offered, own]) => {
      if (!live) return;
      setStarters(offered.starters);
      setLibrary(own.assets);
    }).catch((cause: Error) => { if (live) { setStarters([]); setError(cause.message); } });
    return () => { live = false; };
  }, [project.id]);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), found = new Map<string, Addable[]>();
    for (const item of starters ? addables(starters, library, project.preview?.objects ?? []) : []) {
      const text = `${item.label} ${item.group}`.toLowerCase();
      if (words.every((word) => text.includes(word))) found.set(item.group, [...(found.get(item.group) ?? []), item]);
    }
    return [...found].map(([group, items]) => ({ group, items, shown: all.includes(group) ? items : items.slice(0, MOST) }));
  }, [starters, library, project.preview, query, all]);
  const visible = useMemo(() => groups.flatMap(({ shown }) => shown), [groups]);
  const picture = usePortraits(visible, draw);

  const refresh = useCallback(() => void api.assets(project.id).then(({ assets }) => setLibrary(assets)).catch(() => undefined), [project.id]);

  async function importModel() {
    if (!file) return;
    const textured = file.name.toLowerCase().endsWith(".glb");
    if (textured ? file.size > 120_000_000 : !file.name.toLowerCase().endsWith(".obj") || file.size > 4_000_000) {
      setError("Choose a GLB file up to 120 MB, or an OBJ file up to 4 MB.");
      return;
    }
    setImporting(true);
    setError("");
    try {
      if (textured) await api.importModel(project.id, name.trim(), license.trim(), file);
      else await api.importAsset(project.id, name.trim(), license.trim(), await file.text());
      setLibrary((await api.assets(project.id)).assets);
      setFile(null); setName(""); setLicense(""); setQuery("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The model could not be added.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="library">
      <input className="field__input" type="search" aria-label="Search things to add" placeholder="Search" value={query}
        onChange={(event) => setQuery(event.target.value)} />
      <MakeObject project={project.id} onMade={refresh} onAdd={onAdd} />
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      {!starters && <Spinner />}
      {groups.length > 0 && <p className="library__hint">Drag one into the world, or click and it finds a place near the view.</p>}
      {groups.map(({ group, items, shown }) => (
        <section key={group} aria-label={group}>
          <h3 className="library__group">{group}</h3>
          <div className="library__grid">
            {shown.map((item) => (
              <div className="library__item" key={item.id}>
              <button type="button" className="library__card" aria-label={`Add ${item.label}`} title={item.label}
                draggable={!busy} onDragStart={(event) => {
                  event.dataTransfer.setData(ASSET_DRAG, item.id);
                  event.dataTransfer.effectAllowed = "copy";
                }} {...pressable(busy, () => onAdd(item.id))}>
                <span className="library__picture">
                  {picture(item.id) ? <img className="library__image" draggable={false} alt="" src={picture(item.id)} /> : !item.thing && <Person size={40} />}
                </span>
                <span className="library__name">{item.label}</span>
                {item.ai && <span className="library__ai" title={item.ai}>AI</span>}
              </button>
              {item.thing && <IconButton label={`Look closer at ${item.label}`} tip="left" className="library__closer" onClick={() => onOpen(item)}><Search size={14} /></IconButton>}
              </div>
            ))}
          </div>
          {items.length > shown.length && <Button kind="quiet" onClick={() => setAll([...all, group])}>Show all {items.length}</Button>}
        </section>
      ))}
      {starters && !groups.length && <Empty title="Nothing found">Try another word, or bring in your own model.</Empty>}
      <FieldGroup folded title="Bring in your own model">
        <FileField label="GLB file with its pictures, or an OBJ shape" accept=".glb,.obj" fileName={file?.name} onFile={(chosen) => {
          setFile(chosen);
          // Most files are named after what is in them.
          if (chosen && !name.trim()) setName(chosen.name.replace(/\.(glb|obj)$/i, "").replace(/^SM_/, "").replace(/[_-]+/g, " ").trim().slice(0, 80));
        }} />
        <TextField label="Name" value={name} onChange={setName} />
        <TextField label="License or usage rights" value={license} onChange={setLicense} />
        <Button disabled={importing || !file || !name.trim() || !license.trim()} onClick={() => void importModel()}>Add model</Button>
      </FieldGroup>
    </div>
  );
}
