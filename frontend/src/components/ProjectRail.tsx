import { useMemo, useState } from "react";
import type { ProjectSummary, SceneObject } from "../types";
import { number, timeAgo } from "../lib/format";
import { filterSceneObjects } from "../lib/sceneObjects";
import { Button, IconButton } from "../ui/Button";
import { ConfirmDialog } from "../ui/Dialog";
import { Select } from "../ui/Field";
import { ChevronDown, ChevronRight, Plus, Trash } from "./Icons";
import "./ProjectRail.css";

interface Props {
  projects: ProjectSummary[];
  currentId: string | null;
  objects: SceneObject[];
  selectedId: string | null;
  busy: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onSelectObject: (id: string) => void;
  onOpenAssets: () => void;
  initialCategory?: string | null;
}

const CATEGORY_ORDER = ["Buildings", "Props", "Vegetation", "Vehicles"];
const CLOSED_AT_FIRST = new Set(["Vegetation"]);

export function ProjectRail({
  projects, currentId, objects, selectedId, busy, onSelectProject, onCreateProject, onDeleteProject,
  onSelectObject, onOpenAssets, initialCategory,
}: Props) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState(initialCategory ?? "All");
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const filtering = Boolean(query) || category !== "All";
  const categories = useMemo(() => [...new Set(objects.map((object) => object.category))].sort(), [objects]);
  const groups = useMemo(() => {
    const map = new Map<string, SceneObject[]>();
    for (const object of filterSceneObjects(objects, query)) {
      if (category !== "All" && object.category !== category) continue;
      map.set(object.category, [...(map.get(object.category) ?? []), object]);
    }
    const rank = (name: string) => CATEGORY_ORDER.indexOf(name) + 1 || 99;
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [objects, query, category]);

  return (
    <aside className="rail" aria-label="Projects and objects">
      <div className="rail__projects">
        <div className="rail__head">
          <h2 className="rail__title">Worlds<span className="rail__count">{projects.length}</span></h2>
          <IconButton label="New project" tip="left" onClick={onCreateProject} disabled={busy}><Plus size={16} /></IconButton>
        </div>
        {projects.map((item) => (
          <div key={item.id} className={`rail__project ${item.id === currentId ? "rail__project--open" : ""}`}>
            <button type="button" className="rail__open" onClick={() => onSelectProject(item.id)} disabled={busy}
              aria-current={item.id === currentId || undefined}>
              {item.name}
              <div className="rail__meta">
                {item.has_preview ? `${number(item.object_count)} objects` : "Empty"} · {timeAgo(item.updated_at)}
              </div>
            </button>
            <IconButton label={`Delete ${item.name}`} tip="left" className="rail__delete" disabled={busy}
              onClick={() => setDeleting(item)}><Trash size={14} /></IconButton>
          </div>
        ))}
        {!projects.length && <p className="rail__empty">No worlds yet.</p>}
      </div>

      <div className="rail__objects">
        <div className="rail__head">
          <h2 className="rail__title">Objects<span className="rail__count">{number(objects.length)}</span></h2>
          <Button kind="quiet" onClick={onOpenAssets} disabled={!currentId || busy}>Asset library</Button>
        </div>
        <div className="rail__filters">
          <input className="field__input" type="search" aria-label="Search scene objects" placeholder="Search"
            value={query} onChange={(event) => setQuery(event.target.value)} />
          <Select label="Filter object category" hideLabel value={category} onChange={setCategory}
            options={[{ value: "All", label: "All kinds" }, ...categories.map((name) => ({ value: name, label: name }))]} />
        </div>
        <div className="rail__list">
          {!groups.length && (
            <p className="rail__empty">{objects.length ? "Nothing matches." : "Generate a world to see its objects."}</p>
          )}
          {groups.map(([name, items]) => {
            const isClosed = !filtering && (closed[name] ?? CLOSED_AT_FIRST.has(name));
            return (
              <div key={name}>
                <button type="button" className="rail__group" aria-expanded={!isClosed}
                  onClick={() => setClosed({ ...closed, [name]: !isClosed })}>
                  {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  {name}<span className="rail__count">{items.length}</span>
                </button>
                {!isClosed && items.map((object) => (
                  <button type="button" key={object.id} onClick={() => onSelectObject(object.id)}
                    aria-pressed={selectedId === object.id}
                    className={`rail__row ${selectedId === object.id ? "rail__row--selected" : ""}`}>
                    <span className="rail__swatch" style={{ background: object.color }} />{object.label}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.name}?`} action="Delete world" onClose={() => setDeleting(null)}
          onConfirm={() => { onDeleteProject(deleting.id); setDeleting(null); }}>
          Its objects, edits and chat are removed from this PC. This can't be undone.
        </ConfirmDialog>
      )}
    </aside>
  );
}
