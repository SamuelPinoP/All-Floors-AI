import { useMemo, useState, type MouseEvent } from "react";
import type { SceneObject } from "../../types";
import type { EditScene } from "../../lib/edits";
import { filterSceneObjects } from "../../lib/sceneObjects";
import { Button } from "../../ui/Button";
import { Select, TextField } from "../../ui/Field";
import { Empty } from "../../ui/Panel";
import { ChevronDown, ChevronRight } from "../Icons";
import "./ObjectsPanel.css";

const ORDER = ["Buildings", "Props", "Vehicles", "Vegetation", "Gardens"];
const CLOSED_AT_FIRST = new Set(["Vegetation", "Gardens"]);

export function ObjectsPanel({ objects, selectedId, busy, edit, onSelect }: {
  objects: SceneObject[]; selectedId: string | null; busy: boolean; edit: EditScene; onSelect: (id: string) => void;
}) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("All");
  const [extra, setExtra] = useState<string[]>([]);
  const [group, setGroup] = useState("");
  const picked = [...new Set([...(selectedId ? [selectedId] : []), ...extra])]
    .filter((id) => objects.some((object) => object.id === id));
  const filtering = Boolean(query) || kind !== "All";
  const kinds = useMemo(() => [...new Set(objects.map((object) => object.category))].sort(), [objects]);
  const groups = useMemo(() => {
    const map = new Map<string, SceneObject[]>();
    for (const object of filterSceneObjects(objects, query)) {
      if (kind !== "All" && object.category !== kind) continue;
      if (!map.has(object.category)) map.set(object.category, []);
      map.get(object.category)!.push(object);
    }
    const rank = (name: string) => ORDER.indexOf(name) + 1 || 99;
    return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
  }, [objects, query, kind]);

  function pick(event: MouseEvent, id: string) {
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      setExtra(extra.includes(id) ? extra.filter((item) => item !== id) : [...extra, id]);
    } else {
      setExtra([]);
      onSelect(id);
    }
  }

  return (
    <div className="objects">
      <div className="objects__filters">
        <input className="field__input" type="search" aria-label="Search scene objects" placeholder="Search"
          value={query} onChange={(event) => setQuery(event.target.value)} />
        <Select label="Kind of object" hideLabel value={kind} onChange={setKind}
          options={[{ value: "All", label: "All kinds" }, ...kinds.map((name) => ({ value: name, label: name }))]} />
      </div>
      <div className="objects__list">
        {!groups.length && <Empty title="Nothing here">{objects.length ? "Try another word." : "This world has no objects."}</Empty>}
        {groups.map(([name, items]) => {
          const isClosed = !filtering && (closed[name] ?? CLOSED_AT_FIRST.has(name));
          return (
            <div key={name}>
              <button type="button" className="objects__kind" aria-expanded={!isClosed}
                onClick={() => setClosed({ ...closed, [name]: !isClosed })}>
                {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                {name} <span className="objects__count">{items.length}</span>
              </button>
              {!isClosed && items.map((object) => (
                <button type="button" key={object.id} onClick={(event) => pick(event, object.id)}
                  aria-pressed={picked.includes(object.id)}
                  className={`objects__row ${picked.includes(object.id) ? "objects__row--picked" : ""}`}>
                  <span className="objects__swatch" style={{ background: object.color }} />{object.label}
                  {object.group_name && <span className="objects__group">{object.group_name}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {picked.length > 1 ? (
        <div className="objects__picked">
          <TextField label={`Group these ${picked.length} as`} value={group} maxLength={80} placeholder="Group name" onChange={setGroup} />
          <div className="objects__actions">
            <Button disabled={busy || !group.trim()} onClick={async () => {
              if (await edit({ type: "group_objects", object_ids: picked, name: group.trim() })) { setExtra([]); setGroup(""); }
            }}>Group</Button>
            <Button disabled={busy} onClick={async () => {
              if (await edit({ type: "group_objects", object_ids: picked, name: null })) setExtra([]);
            }}>Ungroup</Button>
          </div>
        </div>
      ) : <p className="objects__hint">Hold Ctrl to pick several.</p>}
    </div>
  );
}
