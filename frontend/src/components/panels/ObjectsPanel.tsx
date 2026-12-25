import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import type { SceneObject } from "../../types";
import type { EditScene } from "../../lib/edits";
import { foldersOf, outline, type OutlineRow } from "../../lib/outline";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { Empty } from "../../ui/Panel";
import { Car, ChevronDown, ChevronRight, Cube, Eye, EyeOff, Folder, House, Lamp, Layers, Leaf, Person, Tree } from "../Icons";
import "./ObjectsPanel.css";

const ICONS: Partial<Record<SceneObject["kind"], typeof Cube>> = { building: House, streetlight: Lamp, vehicle: Car, tree: Tree, person: Person };
const LONGEST = 80;

function iconOf(row: OutlineRow): typeof Cube | null {
  if (row.type !== "object") return row.type === "kind" ? null : row.group ? Folder : ICONS[row.objects[0].kind] ?? Layers;
  return ICONS[row.object.kind] ?? (row.object.category === "Gardens" ? Leaf : Cube);
}

/** Every object in the world: find one, name it, or take it out of sight while you work. */
export function ObjectsPanel({ objects, selected, hidden, busy, edit, onSelect, onHide, onMenu }: {
  objects: SceneObject[]; selected: string[]; hidden: ReadonlySet<string>; busy: boolean; edit: EditScene;
  /** Selects these. With `look`, the view goes to the first. */
  onSelect: (ids: string[], look: boolean) => void;
  onHide: (ids: string[], hide: boolean) => void;
  onMenu: (ids: string[], x: number, y: number) => void;
}) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
  const list = useRef<HTMLDivElement>(null), from = useRef<string | null>(null);
  const picked = selected.filter((id) => objects.some((object) => object.id === id));
  const newest = picked.at(-1);
  const rows = useMemo(() => outline(objects, query, opened), [objects, query, opened]);
  const gone = objects.filter((object) => hidden.has(object.id));

  // What is picked in the world shows in the list too.
  const [found, setFound] = useState<string>();
  if (newest !== found) {
    setFound(newest);
    if (newest) setOpened({ ...opened, ...Object.fromEntries(foldersOf(objects, newest).map((key) => [key, true])) });
  }
  useEffect(() => {
    if (newest) list.current?.querySelector(`[data-key="${CSS.escape(newest)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [newest, opened]);

  // One row takes part in Tab. The arrow keys walk the rest, so a big world isn't hundreds of stops.
  const current = rows.find((row) => row.key === at) ?? rows.find((row) => row.key === newest) ?? rows.find((row) => row.type === "object") ?? rows[0];
  const inside = (row: OutlineRow) => (row.type === "object" ? [row.object] : row.objects).map((object) => object.id);
  const isOut = (row: OutlineRow) => inside(row).every((id) => hidden.has(id));
  const toggle = (row: OutlineRow, open?: boolean) => {
    if (row.type !== "object") setOpened({ ...opened, [row.key]: open ?? !row.open });
  };

  function pick(row: OutlineRow, event: MouseEvent | KeyboardEvent) {
    const add = event.ctrlKey || event.metaKey;
    if (row.type !== "object" && !add) return toggle(row);
    const ids = inside(row), last = rows.findIndex((item) => item.key === from.current);
    if (event.shiftKey && last >= 0) {
      const [first, end] = [last, rows.indexOf(row)].sort((a, b) => a - b);
      return onSelect(rows.slice(first, end + 1).flatMap((item) => (item.type === "object" ? [item.object.id] : [])), false);
    }
    from.current = row.key;
    if (!add) return onSelect(ids, true);
    onSelect(ids.every((id) => picked.includes(id)) ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])], false);
  }

  function rename() {
    const name = naming?.name.trim(), object = objects.find((item) => item.id === naming?.id);
    setNaming(null);
    if (name && object && name !== object.label) void edit({ type: "update_object", object_id: object.id, label: name });
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const index = rows.findIndex((row) => row.key === (event.target as HTMLElement).dataset.key), row = rows[index];
    if (!row) return;
    const goTo = (to: number) => list.current?.querySelectorAll<HTMLElement>("[role=treeitem]")[Math.min(rows.length - 1, Math.max(0, to))]?.focus();
    const folder = row.type !== "object";
    if (event.key === "ArrowDown") goTo(index + 1);
    else if (event.key === "ArrowUp") goTo(index - 1);
    else if (event.key === "Home") goTo(0);
    else if (event.key === "End") goTo(rows.length - 1);
    else if (event.key === "ArrowRight" && folder) { if (row.open) goTo(index + 1); else toggle(row, true); }
    else if (event.key === "ArrowLeft") {
      if (folder && row.open) toggle(row, false);
      else goTo(rows.slice(0, index).map((item) => item.depth < row.depth).lastIndexOf(true));
    } else if (event.key === "Enter" || event.key === " ") pick(row, event);
    else if (event.key === "F2" && !folder && !busy) setNaming({ id: row.object.id, name: row.object.label });
    else if (event.key.toLowerCase() === "h" && !event.ctrlKey && !event.metaKey && !event.altKey) onHide(inside(row), !isOut(row));
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="objects">
      <input className="field__input objects__search" type="search" aria-label="Search scene objects" placeholder={`Search ${objects.length} objects`}
        value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="objects__list" ref={list} role="tree" aria-label="Objects in this world" aria-multiselectable="true" onKeyDown={onKeyDown}>
        {!rows.length && <Empty title="Nothing here">{objects.length ? "Try another word." : "This world has no objects."}</Empty>}
        {rows.map((row) => {
          const Icon = iconOf(row), out = isOut(row), object = row.type === "object" ? row.object : null;
          const name = object ? object.label : (row as { name: string }).name;
          const folder = row.type === "object" ? null : row;
          const isPicked = object ? picked.includes(object.id) : false;
          return (
            <div key={row.key} data-key={row.key} role="treeitem" aria-level={row.depth + 1} aria-label={folder ? `${name}, ${folder.objects.length}` : name}
              aria-expanded={folder?.open} aria-selected={isPicked} tabIndex={row === current && !naming ? 0 : -1}
              onFocus={(event: FocusEvent) => { if (event.target === event.currentTarget) setAt(row.key); }}
              onClick={(event) => pick(row, event)}
              onContextMenu={(event) => {
                event.preventDefault();
                onMenu(object && isPicked ? picked : inside(row), event.clientX, event.clientY);
              }}
              onDoubleClick={() => { if (object && !busy) setNaming({ id: object.id, name: object.label }); }}
              className={["objects__line", `objects__${row.type === "object" ? "row" : row.type}`, `objects__line--${row.depth}`,
                isPicked && "objects__row--picked", out && "objects__line--out"].filter(Boolean).join(" ")}>
              {folder && (folder.open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
              {Icon && <Icon size={14} className="objects__icon" />}
              {object && naming?.id === object.id ? (
                <input className="field__input objects__name" aria-label={`New name for ${name}`} value={naming.name} maxLength={LONGEST} autoFocus
                  onFocus={(event) => event.target.select()} onChange={(event) => setNaming({ ...naming, name: event.target.value })} onBlur={rename}
                  onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") rename();
                    if (event.key === "Escape") setNaming(null);
                    if (["Enter", "Escape"].includes(event.key)) window.setTimeout(() => list.current?.querySelector<HTMLElement>("[tabindex='0']")?.focus());
                  }} />
              ) : <span className="objects__label">{name}</span>}
              {folder && <span className="objects__count">{folder.objects.length}</span>}
              <button type="button" className="objects__eye" tabIndex={-1} aria-label={`${out ? "Show" : "Hide"} ${name}`} title={out ? "Show" : "Hide"}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={(event) => { event.stopPropagation(); onHide(inside(row), !out); }}>
                {out ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          );
        })}
      </div>
      {gone.length > 0 && (
        <div className="objects__hidden">
          <span>{gone.length} hidden. Play and exports still have {gone.length === 1 ? "it" : "them"}.</span>
          <Button onClick={() => onHide(gone.map((object) => object.id), false)}>Show all</Button>
        </div>
      )}
      {picked.length > 1 ? (
        <div className="objects__picked">
          <TextField label={`Group these ${picked.length} as`} value={group} maxLength={LONGEST} placeholder="Group name" onChange={setGroup} />
          <div className="objects__actions">
            <Button disabled={busy || !group.trim()} onClick={async () => {
              if (await edit({ type: "group_objects", object_ids: picked, name: group.trim() })) setGroup("");
            }}>Group</Button>
            <Button disabled={busy} onClick={() => void edit({ type: "group_objects", object_ids: picked, name: null })}>Ungroup</Button>
          </div>
        </div>
      ) : <p className="objects__hint">Double-click to rename. Ctrl or Shift picks several.</p>}
    </div>
  );
}
