import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import type { LibraryAsset, Project, SceneObject } from "../../types";
import { ASSET_DRAG } from "../../lib/edits";
import { addables, type Addable, CREATED, createdThings } from "../../lib/starters";
import { usePortraits } from "../../lib/usePortraits";
import { Button, IconButton, pressable, Spinner } from "../../ui/Button";
import { FieldGroup, FileField, TextField } from "../../ui/Field";
import { Menu } from "../../ui/Menu";
import { Empty, Notice, Tabs } from "../../ui/Panel";
import { More, Person, Search } from "../Icons";
import { MakeObject } from "../MakeObject";
import "./LibraryPanel.css";

/** Cards in one group before the rest waits for a press. */
const MOST = 12;

type Tab = "created" | "library";
const TABS = [{ id: "library", label: "Library" }, { id: "created", label: CREATED }] as const;

/** Things to put in the world: a line to ask for one, what somebody made in any world, and what every world can use. */
export function LibraryPanel({ project, busy, onAsk, onAdd, onOpen, draw }: {
  project: Project; busy: boolean;
  /** Asks the chat for something new, in the person's own words. */
  onAsk: (words: string) => void;
  /** Puts one in the world, where it makes sense near the view. */
  onAdd: (id: string) => void;
  /** Opens a thing by itself, to turn it around and save it. */
  onOpen: (thing: Addable) => void;
  /** Draws something the way the world would show it. */
  draw: (thing: SceneObject) => string | null;
}) {
  const [starters, setStarters] = useState<LibraryAsset[] | null>(null);
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [created, setCreated] = useState<LibraryAsset[]>([]);
  const [tab, setTab] = useState<Tab>("library");
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
  const [words, setWords] = useState("");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [license, setLicense] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    Promise.all([api.starters(), api.assets(project.id), api.created()]).then(([offered, own, made]) => {
      if (!live) return;
      setStarters(offered.starters);
      setLibrary(own.assets);
      setCreated(made.created);
    }).catch((cause: Error) => { if (live) { setStarters([]); setError(cause.message); } });
    return () => { live = false; };
  }, [project.id]);
  // An edit or an answer in the chat may have made something.
  const refresh = useCallback(() => void Promise.all([api.assets(project.id), api.created()]).then(([own, made]) => { setLibrary(own.assets); setCreated(made.created); }).catch(() => undefined), [project.id]);
  useEffect(refresh, [refresh, project.preview]);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), found = new Map<string, Addable[]>();
    // Without a word to look for, one tab is shown. A search goes through both.
    const made = words.length || tab === "created" ? createdThings(created) : [], offered = words.length || tab === "library" ? addables(starters ?? [], library, project.preview?.objects ?? []) : [];
    for (const item of starters ? [...made, ...offered] : []) {
      const text = `${item.label} ${item.group}`.toLowerCase();
      if (words.every((word) => text.includes(word))) found.set(item.group, [...(found.get(item.group) ?? []), item]);
    }
    return [...found].map(([group, items]) => ({ group, items, shown: all.includes(group) ? items : items.slice(0, group === CREATED ? MOST * 2 : MOST) }));
  }, [starters, library, created, tab, project.preview, query, all]);
  const visible = useMemo(() => groups.flatMap(({ shown }) => shown), [groups]);
  const picture = usePortraits(visible, draw);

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
      if (textured) await api.importModel(project.id, name.trim(), license.trim() || "Not stated", file);
      else await api.importAsset(project.id, name.trim(), license.trim() || "Not stated", await file.text());
      refresh();
      setTab("created");
      setFile(null); setName(""); setLicense(""); setQuery("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The model could not be added.");
    } finally {
      setImporting(false);
    }
  }

  /** Changes the list of what was made. The worlds that use a thing keep theirs. */
  async function sort(change: Promise<void>) {
    setError("");
    try { await change; refresh(); } catch (cause) { setError(cause instanceof Error ? cause.message : "The list could not be changed."); }
  }

  return (
    <div className="library">
      <form className="library__ask" onSubmit={(event) => { event.preventDefault(); if (busy || !words.trim()) return; onAsk(words); setWords(""); }}>
        <input className="field__input" aria-label="What do you want to add?" placeholder="A small brick house" maxLength={400} value={words} onChange={(event) => setWords(event.target.value)} />
        <Button kind="main" type="submit" disabled={busy || !words.trim()}>Make</Button>
      </form>
      <Tabs label="What to choose from" value={tab} tabs={TABS} onChange={setTab} />
      <input className="field__input" type="search" aria-label="Search things to add" placeholder="Search" value={query}
        onChange={(event) => setQuery(event.target.value)} />
      <MakeObject project={project.id} onMade={() => { refresh(); setTab("created"); }} onAdd={onAdd} />
      {error && <Notice tone="bad" role="alert">{error}</Notice>}
      {!starters && <Spinner />}
      {groups.length > 0 && <p className="library__hint">Drag one into the world, or click and it finds a place near the view.</p>}
      {naming && <form className="library__ask" onSubmit={(event) => { event.preventDefault(); if (!naming.name.trim()) return; void sort(api.nameCreated(naming.id, naming.name.trim())); setNaming(null); }}>
        <input className="field__input" aria-label="New name" autoFocus maxLength={80} value={naming.name} onChange={(event) => setNaming({ ...naming, name: event.target.value })}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setNaming(null); } }} />
        <Button kind="main" type="submit" disabled={!naming.name.trim()}>Rename</Button>
      </form>}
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
              {group === CREATED && <div className="library__more"><Menu icon label={`More for ${item.label}`} items={[
                { label: "Rename", onSelect: () => setNaming({ id: item.id, name: item.label }) },
                { label: "Take off this list", note: "Your worlds keep it.", onSelect: () => void sort(api.dropCreated(item.id)) },
              ]}><More size={14} /></Menu></div>}
              </div>
            ))}
          </div>
          {items.length > shown.length && <Button kind="quiet" onClick={() => setAll([...all, group])}>Show all {items.length}</Button>}
        </section>
      ))}
      {starters && !groups.length && (tab === "created" && !query.trim()
        ? <Empty title="Nothing here yet">What you make in any world is kept here, to use in all of them.</Empty>
        : <Empty title="Nothing found">Try another word, or bring in your own model.</Empty>)}
      <FieldGroup folded title="Bring in your own model">
        <FileField label="GLB file with its pictures, or an OBJ shape" accept=".glb,.obj" fileName={file?.name} onFile={(chosen) => {
          setFile(chosen);
          // Most files are named after what is in them.
          if (chosen && !name.trim()) setName(chosen.name.replace(/\.(glb|obj)$/i, "").replace(/^SM_/, "").replace(/[_-]+/g, " ").trim().slice(0, 80));
        }} />
        <TextField label="Name" value={name} onChange={setName} />
        <TextField label="Where it is from, or its license (you can leave this empty)" value={license} onChange={setLicense} />
        <Button disabled={importing || !file || !name.trim()} onClick={() => void importModel()}>Add model</Button>
      </FieldGroup>
    </div>
  );
}
