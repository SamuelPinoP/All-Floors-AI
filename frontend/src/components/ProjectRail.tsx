import { useMemo, useState } from "react";
import type { ProjectSummary, SceneObject } from "../types";
import type { PromptPreset } from "../lib/presets";
import { ChevronDown, ChevronRight, Folder, Plus, Server, Trash } from "./Icons";
import { number, timeAgo } from "../lib/format";
import { filterSceneObjects } from "../lib/sceneObjects";

interface Props {
  projects: ProjectSummary[];
  currentId: string | null;
  objects: SceneObject[];
  selectedId: string | null;
  busy: boolean;
  presets: PromptPreset[];
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onSelectObject: (id: string) => void;
  onUsePrompt: (text: string) => void;
  onOpenAssets: () => void;
  initialCategory?: string | null;
}

const CATEGORY_ORDER = ["Buildings", "Props", "Vegetation", "Vehicles"];
const OPEN_BY_DEFAULT = new Set(["Buildings", "Props", "Vehicles"]);

export function ProjectRail({
  projects,
  currentId,
  objects,
  selectedId,
  busy,
  presets,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onSelectObject,
  onUsePrompt,
  onOpenAssets,
  initialCategory,
}: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(initialCategory ?? "All");
  const filtered = useMemo(() => filterSceneObjects(objects, query).filter(
    (object) => categoryFilter === "All" || object.category === categoryFilter,
  ), [objects, query, categoryFilter]);
  const categories = useMemo(() => [...new Set(objects.map((object) => object.category))].sort(), [objects]);
  const groups = useMemo(() => {
    const map = new Map<string, SceneObject[]>();
    for (const object of filtered) {
      const list = map.get(object.category) ?? [];
      list.push(object);
      map.set(object.category, list);
    }
    return [...map.entries()].sort(
      (a, b) => (CATEGORY_ORDER.indexOf(a[0]) + 1 || 99) - (CATEGORY_ORDER.indexOf(b[0]) + 1 || 99),
    );
  }, [filtered]);

  const toggle = (category: string) =>
    setCollapsed((current) => {
      const isCollapsed = current[category] ?? !OPEN_BY_DEFAULT.has(category);
      return { ...current, [category]: !isCollapsed };
    });

  return (
    <aside className="rail">
      <div className="rail-section rail-projects">
        <div className="rail-head">
          <span className="eyebrow">Projects</span>
          <span className="rail-count">{projects.length}</span>
          <span className="rail-spacer" />
          <button className="icon-btn" onClick={onCreateProject} title="New project" disabled={busy}>
            <Plus size={15} />
          </button>
        </div>
        <div className="project-list">
          {projects.map((item) => (
            <button
              key={item.id}
              className={`project-row ${item.id === currentId ? "active" : ""}`}
              onClick={() => onSelectProject(item.id)}
              disabled={busy}
            >
              <span className={`project-mark ${item.engine === "llm" ? "ai" : ""}`}>
                <Folder size={13} />
              </span>
              <span className="project-text">
                <span className="project-name">{item.name}</span>
                <span className="project-meta">
                  {item.has_preview ? `${number(item.object_count)} objects` : "empty"} · {timeAgo(item.updated_at)}
                </span>
              </span>
              <span
                className="project-delete"
                role="button"
                tabIndex={0}
                title="Delete project"
                onClick={(event) => {
                  event.stopPropagation();
                  onDeleteProject(item.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.stopPropagation();
                    onDeleteProject(item.id);
                  }
                }}
              >
                <Trash size={13} />
              </span>
            </button>
          ))}
          {!projects.length && <div className="rail-empty">No projects yet. Create one to begin.</div>}
        </div>
      </div>

      <div className="rail-section rail-hierarchy">
        <div className="rail-head">
          <span className="eyebrow">Scene objects</span>
          <span className="rail-count">{objects.length}</span>
          <span className="rail-spacer" />
          <button className="asset-library-trigger" onClick={onOpenAssets} disabled={!currentId || busy}>
            Asset library
          </button>
        </div>
        <div className="object-filters">
          <input aria-label="Search scene objects" placeholder="Search objects…" value={query}
            onChange={(event) => setQuery(event.target.value)} />
          <select aria-label="Filter object category" value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}>
            <option value="All">All categories</option>
            {categories.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </div>
        <div className="hierarchy">
          {!groups.length && (
            <div className="rail-empty">
              {objects.length ? "No objects match your filters." : "Generate a world to browse its objects here."}
            </div>
          )}
          {groups.map(([category, items]) => {
            const isCollapsed = query || categoryFilter !== "All" ? false : collapsed[category] ?? !OPEN_BY_DEFAULT.has(category);
            return (
              <div className="hierarchy-group" key={category}>
                <button className="hierarchy-head" onClick={() => toggle(category)}>
                  {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span>{category}</span>
                  <span className="hierarchy-count">{items.length}</span>
                </button>
                {!isCollapsed && (
                  <div className="hierarchy-items">
                    {items.map((object) => (
                      <button
                        key={object.id}
                        className={`hierarchy-row ${selectedId === object.id ? "active" : ""}`}
                        onClick={() => onSelectObject(object.id)}
                        title={object.detail ?? object.label}
                      >
                        <span className="swatch" style={{ background: object.color }} />
                        <span className="hierarchy-name">{object.label}</span>
                        <span className="hierarchy-kind">{object.kind}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="rail-section rail-library">
        <div className="rail-head">
          <span className="eyebrow">Prompt library</span>
        </div>
        <div className="library">
          {presets.slice(0, 4).map((preset) => (
            <button key={preset.title} className="library-row" onClick={() => onUsePrompt(preset.text)}>
              <span className="library-title">{preset.title}</span>
              <span className="library-tag">{preset.tag}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rail-foot">
        <Server size={14} />
        <div>
          <div className="rail-foot-title">Local-first by design</div>
          <div className="rail-foot-sub">No cloud inference. Projects live in SQLite on this machine.</div>
        </div>
      </div>
    </aside>
  );
}
