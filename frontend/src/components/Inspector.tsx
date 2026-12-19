import { useEffect, useRef, useState } from "react";
import type { PlanTask, Preview, Project, SceneObject, SystemInfo } from "../types";
import { ChatPanel, type PendingChat } from "./ChatPanel";
import { EditHistoryList } from "./EditHistory";
import {
  Alert,
  Check,
  Clock,
  Code,
  Copy,
  Cpu,
  Download,
  Focus,
  Info,
  Layers,
  Refresh,
  Sparkles,
  TopView,
} from "./Icons";
import { clockTime, copyText, number, timeAgo, titleCase } from "../lib/format";
import { modelControls } from "../lib/modelControls";

export type InspectorTab = "blueprint" | "terrain" | "plan" | "model" | "checks" | "history" | "chat";

interface Props {
  project: Project | null;
  system: SystemInfo | null;
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  selectedObject: SceneObject | null;
  onFocusSelected: () => void;
  onRebuild: () => void;
  onLoadModel: () => void;
  onUnloadModel: () => void;
  onChat: (message: string) => void;
  onSelectObject: (id: string) => void;
  onClearSelection: () => void;
  pendingChat: PendingChat | null;
  onRestore: (cursor: number) => void;
  busy: boolean;
  modelBusy: boolean;
}

function duration(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

function CopyButton({ text, label = "Copy JSON" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn btn-tiny"
      onClick={async () => {
        await copyText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1400);
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? "Copied" : label}
    </button>
  );
}

function StatusIcon({ status }: { status: PlanTask["status"] | "pass" | "warn" | "fail" }) {
  if (status === "done" || status === "pass") return <Check size={12} />;
  if (status === "deferred") return <Info size={12} />;
  if (status === "failed" || status === "fail") return <Alert size={12} />;
  if (status === "warn") return <Alert size={12} />;
  return <span className="task-dot" />;
}

function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="inspector-empty">
      <div className="empty-icon small">
        <Layers size={18} />
      </div>
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

function decodeMask(encoded?: string): Uint8Array | null {
  if (!encoded) return null;
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function hexColor(value: string): [number, number, number] {
  const number = parseInt(value.slice(1), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

function BiomeCanvas({ terrain }: { terrain: Preview["terrain"] }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !terrain.masks) return;
    const size = terrain.resolution;
    const masks = {
      water: decodeMask(terrain.masks.water),
      sand: decodeMask(terrain.masks.sand),
      grass: decodeMask(terrain.masks.grass),
      rock: decodeMask(terrain.masks.rock),
      snow: decodeMask(terrain.masks.snow),
    };
    const context = canvas.getContext("2d");
    if (!context) return;
    const image = context.createImageData(size, size);
    let low = Infinity;
    let high = -Infinity;
    for (const height of terrain.heights) {
      low = Math.min(low, height);
      high = Math.max(high, height);
    }
    const span = Math.max(1, high - low);
    for (let i = 0; i < size * size; i++) {
      const height = (terrain.heights[i] - low) / span;
      let rgb: [number, number, number] = [87, 102, 63];
      if ((masks.water?.[i] ?? 0) > 127) rgb = [47, 113, 128];
      else if ((masks.snow?.[i] ?? 0) > 127) rgb = [231, 237, 242];
      else if ((masks.rock?.[i] ?? 0) > 127) rgb = [134, 131, 122];
      else if ((masks.sand?.[i] ?? 0) > 127) rgb = [201, 180, 131];
      else if ((masks.grass?.[i] ?? 0) > 127) rgb = [79, 107, 63];
      const shade = 0.74 + height * 0.26;
      image.data[i * 4] = Math.min(255, Math.round(rgb[0] * shade));
      image.data[i * 4 + 1] = Math.min(255, Math.round(rgb[1] * shade));
      image.data[i * 4 + 2] = Math.min(255, Math.round(rgb[2] * shade));
      image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }, [terrain]);

  return <canvas ref={ref} width={terrain.resolution} height={terrain.resolution} className="terrain-map" />;
}

function MaskCanvas({ encoded, color }: { encoded?: string; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const bytes = decodeMask(encoded);
    if (!canvas || !bytes) return;
    const size = Math.round(Math.sqrt(bytes.length));
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return;
    const image = context.createImageData(size, size);
    const [r, g, b] = hexColor(color);
    for (let i = 0; i < bytes.length; i++) {
      const value = bytes[i] / 255;
      image.data[i * 4] = Math.round(r * value);
      image.data[i * 4 + 1] = Math.round(g * value);
      image.data[i * 4 + 2] = Math.round(b * value);
      image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
  }, [encoded, color]);

  return <canvas ref={ref} className="mask-thumb" />;
}

export function Inspector({
  project,
  system,
  tab,
  onTab,
  selectedObject,
  onFocusSelected,
  onRebuild,
  onLoadModel,
  onUnloadModel,
  onChat,
  onSelectObject,
  onClearSelection,
  pendingChat,
  onRestore,
  busy,
  modelBusy,
}: Props) {
  const blueprint = project?.blueprint ?? null;
  const preview = project?.preview ?? null;
  const engine = project?.engine ?? null;
  const curated = engine?.provider === "bundled";
  const plan = project?.plan ?? null;
  const validation = project?.validation ?? null;
  const controls = modelControls(system?.model, { generating: busy, modelBusy });
  const controlsHint = [controls.load.reason, controls.unload.reason].find(
    (reason) => reason.startsWith("Wait for"),
  );

  const requestedProps = blueprint?.props.reduce((sum, item) => sum + item.count, 0) ?? 0;
  const placed = preview?.stats.by_category ?? {};
  const terrainMs = preview
    ? (preview.stage_ms.terrain ?? 0) +
      (preview.stage_ms.erosion ?? 0) +
      (preview.stage_ms.hydrology ?? 0) +
      (preview.stage_ms.analysis ?? 0)
    : 0;
  const maskSummary = preview?.terrain.hydrology?.mask_summary ?? {};
  const maskItems: Array<{
    key: "water" | "sand" | "grass" | "rock" | "snow";
    label: string;
    color: string;
    fraction?: number;
  }> = [
    { key: "water", label: "Water", color: "#2f7180", fraction: maskSummary.water_fraction },
    { key: "sand", label: "Sand", color: "#c9b483", fraction: maskSummary.sand_fraction },
    { key: "grass", label: "Grass", color: "#4f6b3f", fraction: maskSummary.grass_fraction },
    { key: "rock", label: "Rock", color: "#86837a", fraction: maskSummary.rock_fraction },
    { key: "snow", label: "Snow", color: "#e7edf2", fraction: maskSummary.snow_fraction },
  ];

  return (
    <aside className="inspector">
      <div className="inspector-tabs" role="tablist" aria-label="Inspector">
        <button className={tab === "chat" ? "active" : ""} onClick={() => onTab("chat")}>
          <Sparkles size={13} /> Chat
        </button>
        <button className={tab === "blueprint" ? "active" : ""} onClick={() => onTab("blueprint")}>
          <Code size={13} /> Blueprint
        </button>
        <button className={tab === "terrain" ? "active" : ""} onClick={() => onTab("terrain")}>
          <TopView size={13} /> Terrain
        </button>
        <button className={tab === "plan" ? "active" : ""} onClick={() => onTab("plan")}>
          <Layers size={13} /> Plan
          {plan && <span className="tab-badge">{plan.tasks.length}</span>}
        </button>
        <button className={tab === "model" ? "active" : ""} onClick={() => onTab("model")}>
          <Cpu size={13} /> Model
        </button>
        <button className={tab === "checks" ? "active" : ""} onClick={() => onTab("checks")}>
          <Check size={13} /> Checks
          {validation && (
            <span className={`tab-badge ${validation.checks.some((c) => c.status === "warn") ? "warn" : ""}`}>
              {validation.checks.length}
            </span>
          )}
        </button>
        <button className={tab === "history" ? "active" : ""} onClick={() => onTab("history")}>
          <Clock size={13} /> History
          {project && project.history.length > 0 && (
            <span className="tab-badge">{project.history.length}</span>
          )}
        </button>
      </div>

      {selectedObject && (
        <div className="selection-strip">
          <span className="swatch" style={{ background: selectedObject.color }} />
          <div className="selection-text">
            <div className="selection-name">{selectedObject.label}</div>
            <div className="selection-meta">
              {selectedObject.asset
                ? `${selectedObject.asset.label} · ${number(selectedObject.asset.triangles)} triangles`
                : `${selectedObject.category} · ${selectedObject.size.map((v) => Math.round(v)).join(" × ")} m`}
            </div>
          </div>
          {selectedObject.asset && project && (
            <a
              className="icon-btn selection-export"
              href={`/api/projects/${project.id}/objects/${selectedObject.id}/asset`}
              title="Download this object as OBJ + MTL + metadata"
            >
              <Download size={13} />
              <span>Download OBJ</span>
            </a>
          )}
          <button className="icon-btn" onClick={onFocusSelected} title="Focus camera on object">
            <Focus size={14} />
          </button>
        </div>
      )}

      <div className="inspector-scroll">
        {tab === "chat" && (
          <ChatPanel key={project?.id ?? "none"} project={project} selected={selectedObject}
            pending={pendingChat} busy={busy} onSend={onChat} onSelect={onSelectObject}
            onClearSelection={onClearSelection} onRestore={onRestore} />
        )}
        {tab === "blueprint" && (
          <div className="panel-body">
            {!blueprint ? (
              <EmptyPanel
                title="No blueprint yet"
                body="Write a prompt below the viewport. The local model turns it into a validated scene specification, which appears here."
              />
            ) : (
              <>
                <div className="project-heading">
                  <h2>{blueprint.name}</h2>
                  <span className={`theme-tag ${blueprint.theme}`}>{titleCase(blueprint.theme)}</span>
                </div>
                <p className="project-summary">{blueprint.summary}</p>
                <div className="meta-line">
                  <span>seed {blueprint.terrain.seed}</span>
                  <span>{blueprint.lighting.time_of_day}</span>
                  <span>{blueprint.lighting.weather}</span>
                  <span>{timeAgo(project?.updated_at)}</span>
                </div>

                <div className="stat-grid">
                  <div className="stat-tile">
                    <span className="stat-value mono">{number(blueprint.terrain.size_m)}</span>
                    <span className="stat-label">METRES / SIDE</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">{number(blueprint.terrain.relief_m)}</span>
                    <span className="stat-label">RELIEF M</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">
                      {placed.Buildings ?? 0}
                      <small> / {blueprint.buildings.count}</small>
                    </span>
                    <span className="stat-label">BUILDINGS PLACED</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">{number(preview?.stats.object_count ?? 0)}</span>
                    <span className="stat-label">SCENE OBJECTS</span>
                  </div>
                </div>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Terrain</span>
                    <span className="section-note">
                      {preview?.terrain.engine ? "M2 terrain engine" : "preview heightfield"}
                    </span>
                  </div>
                  <div className="kv">
                    <span>Preset</span>
                    <b>{titleCase(blueprint.terrain.preset)}</b>
                  </div>
                  <div className="kv">
                    <span>Grid</span>
                    <b className="mono">
                      {preview?.terrain.resolution ?? "—"} × {preview?.terrain.resolution ?? "—"}
                    </b>
                  </div>
                  <div className="kv">
                    <span>Water coverage</span>
                    <b className="mono">{Math.round(blueprint.terrain.water_coverage * 100)}%</b>
                  </div>
                  <div className="kv">
                    <span>Roughness</span>
                    <b className="mono">{blueprint.terrain.roughness.toFixed(2)}</b>
                  </div>
                </section>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Layout</span>
                  </div>
                  <div className="kv">
                    <span>Road network</span>
                    <b>
                      {titleCase(blueprint.roads.network)} · {blueprint.roads.main_roads} roads ·{" "}
                      {number(blueprint.roads.width_m)} m
                    </b>
                  </div>
                  <div className="kv">
                    <span>Building style</span>
                    <b>
                      {titleCase(blueprint.buildings.style)} ·{" "}
                      {number(blueprint.buildings.min_height_m)}–{number(blueprint.buildings.max_height_m)} m
                    </b>
                  </div>
                  <div className="kv">
                    <span>District</span>
                    <b>{titleCase(blueprint.buildings.district)}</b>
                  </div>
                  <div className="kv">
                    <span>Vegetation</span>
                    <b>
                      {number(blueprint.vegetation.count)} × {blueprint.vegetation.species}
                    </b>
                  </div>
                </section>

                {blueprint.art_direction && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Art direction</span>
                      <span className="section-note">{titleCase(blueprint.art_direction.palette)} palette</span>
                    </div>
                    <div className="art-row">
                      <span className="art-swatch" style={{ background: blueprint.art_direction.accent_color }} />
                      <span className="art-swatch" style={{ background: blueprint.art_direction.secondary_color }} />
                      <span className="art-colour mono">{blueprint.art_direction.accent_color}</span>
                      <span className="art-colour mono">{blueprint.art_direction.secondary_color}</span>
                    </div>
                    <p className="art-note">
                      These colours drive windows, neon, lamps and trim on the procedural asset meshes.
                    </p>
                  </section>
                )}

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Water &amp; atmosphere</span>
                  </div>
                  <div className="chip-row">
                    {blueprint.water.sea && <span className="chip">Sea</span>}
                    {blueprint.water.river && <span className="chip">River</span>}
                    {blueprint.water.lake && <span className="chip">Lake</span>}
                    {!blueprint.water.sea && !blueprint.water.river && !blueprint.water.lake && (
                      <span className="chip muted">Dry terrain</span>
                    )}
                    <span className="chip">{titleCase(blueprint.lighting.time_of_day)}</span>
                    <span className="chip">{titleCase(blueprint.lighting.weather)}</span>
                    {blueprint.lighting.neon && <span className="chip accent">Neon</span>}
                  </div>
                  <div className="kv">
                    <span>Fog</span>
                    <b className="mono">{blueprint.lighting.fog.toFixed(2)}</b>
                  </div>
                  <div className="kv">
                    <span>Props requested</span>
                    <b className="mono">{number(requestedProps)}</b>
                  </div>
                </section>

                {preview?.assets && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Asset engine</span>
                      <span className="section-note">{preview.assets.engine}</span>
                    </div>
                    <div className="kv">
                      <span>Procedural types</span>
                      <b className="mono">
                        {preview.assets.used_archetypes} of {preview.assets.archetypes} used
                      </b>
                    </div>
                    <div className="kv">
                      <span>Unique meshes</span>
                      <b className="mono">{number(preview.assets.unique_meshes)}</b>
                    </div>
                    <div className="kv">
                      <span>Export triangles</span>
                      <b className="mono">{number(preview.assets.triangles)}</b>
                    </div>
                    <div className="kv">
                      <span>Per-object export</span>
                      <b>OBJ + MTL</b>
                    </div>
                    <p className="art-note">
                      Select any object to export its detailed mesh. The browser merges meshes into a few
                      draw calls; the export keeps independent geometry.
                    </p>
                  </section>
                )}

                {blueprint.props.length > 0 && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Prop program</span>
                    </div>
                    <div className="chip-row">
                      {blueprint.props.map((prop) => (
                        <span className="chip" key={prop.kind}>
                          {titleCase(prop.kind)} <b className="mono">×{prop.count}</b>
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {blueprint.key_landmarks.length > 0 && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Landmarks requested</span>
                    </div>
                    <ul className="plain-list">
                      {blueprint.key_landmarks.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </section>
                )}

                {blueprint.assumptions.length > 0 && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Assumptions</span>
                    </div>
                    <ul className="assumption-list">
                      {blueprint.assumptions.map((item) => (
                        <li key={item}>
                          <Info size={12} />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Scene specification</span>
                    <CopyButton text={JSON.stringify(blueprint, null, 2)} />
                  </div>
                  <details className="json-details">
                    <summary>Show blueprint JSON</summary>
                    <pre>{JSON.stringify(blueprint, null, 2)}</pre>
                  </details>
                </section>
              </>
            )}
          </div>
        )}

        {tab === "terrain" && (
          <div className="panel-body">
            {!preview?.terrain.engine ? (
              <EmptyPanel
                title="No M2 terrain yet"
                body="Generate or rebuild this project. The M2 engine writes a heightfield, erosion stats, hydrology, biome masks and normal data here."
              />
            ) : (
              <>
                <div className="panel-heading-row">
                  <div>
                    <div className="eyebrow">Procedural terrain</div>
                    <h3 className="mono">{preview.terrain.engine}</h3>
                  </div>
                  <a
                    className="btn btn-tiny"
                    href={`/api/projects/${project?.id ?? ""}/terrain/export`}
                  >
                    <Download size={12} /> Export ZIP
                  </a>
                </div>
                <BiomeCanvas terrain={preview.terrain} />
                <div className="terrain-caption">
                  <span>{titleCase(preview.terrain.preset)}</span>
                  <span>seed {preview.terrain.seed}</span>
                  <span>{number(preview.terrain.size_m)} m</span>
                </div>

                <div className="stat-grid">
                  <div className="stat-tile">
                    <span className="stat-value mono">
                      {preview.terrain.resolution}
                      <small>²</small>
                    </span>
                    <span className="stat-label">GRID CELLS</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">{number(preview.stats.terrain_triangles)}</span>
                    <span className="stat-label">TRIANGLES</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">{duration(terrainMs)}</span>
                    <span className="stat-label">TERRAIN BUILD</span>
                  </div>
                  <div className="stat-tile">
                    <span className="stat-value mono">{preview.rivers.length}</span>
                    <span className="stat-label">RIVERS ROUTED</span>
                  </div>
                </div>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Erosion</span>
                    <span className="section-note">measured material movement</span>
                  </div>
                  <div className="kv">
                    <span>Hydraulic droplets</span>
                    <b className="mono">
                      {number(preview.terrain.erosion?.hydraulic_droplets ?? 0)} ·{" "}
                      {number(preview.terrain.erosion?.hydraulic_steps ?? 0)} steps
                    </b>
                  </div>
                  <div className="kv">
                    <span>Hydraulic moved</span>
                    <b className="mono">
                      ≈ {number(preview.terrain.erosion?.hydraulic_moved_m3 ?? 0)} m³
                    </b>
                  </div>
                  <div className="kv">
                    <span>Thermal moved</span>
                    <b className="mono">
                      ≈ {number(preview.terrain.erosion?.thermal_moved_m3 ?? 0)} m³
                    </b>
                  </div>
                  <div className="kv">
                    <span>Erosion time</span>
                    <b className="mono">{duration(preview.terrain.erosion?.duration_ms ?? 0)}</b>
                  </div>
                </section>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Analysis</span>
                    <span className="section-note">per-cell</span>
                  </div>
                  <div className="kv">
                    <span>Slope mean</span>
                    <b className="mono">{number(maskSummary.slope_mean ?? 0, 3)}</b>
                  </div>
                  <div className="kv">
                    <span>Curvature mean</span>
                    <b className="mono">{number(maskSummary.curvature_mean ?? 0, 5)}</b>
                  </div>
                  <div className="kv">
                    <span>Curvature abs mean</span>
                    <b className="mono">{number(maskSummary.curvature_abs_mean ?? 0, 5)}</b>
                  </div>
                </section>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Hydrology</span>
                    <span className="section-note">{preview.terrain.hydrology?.method}</span>
                  </div>
                  <div className="kv">
                    <span>Max flow accumulation</span>
                    <b className="mono">{number(preview.terrain.hydrology?.max_flow ?? 0)}</b>
                  </div>
                  <div className="kv">
                    <span>River threshold</span>
                    <b className="mono">{number(preview.terrain.hydrology?.river_threshold ?? 0)}</b>
                  </div>
                  <div className="kv">
                    <span>Water</span>
                    <b>
                      {titleCase(preview.water.kind)} · level {number(preview.water.level_m)} m
                    </b>
                  </div>
                  <div className="kv">
                    <span>Lake surfaces</span>
                    <b className="mono">{preview.water.bodies?.length ?? 0}</b>
                  </div>
                  <div className="kv">
                    <span>River length</span>
                    <b className="mono">{number(preview.stats.river_length_m ?? 0)} m</b>
                  </div>
                </section>

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Biome masks</span>
                    <span className="section-note">8-bit · row-major</span>
                  </div>
                  <div className="mask-grid">
                    {maskItems.map((item) => (
                      <div className="mask-card" key={item.key}>
                        <MaskCanvas encoded={preview.terrain.masks?.[item.key]} color={item.color} />
                        <div className="mask-label">
                          <span>{item.label}</span>
                          {item.fraction != null && <b>{Math.round(item.fraction * 100)}%</b>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="note-box">
                  <Info size={13} />
                  <span>
                    The ZIP contains a 16-bit heightmap, normal map, five biome masks, an OBJ mesh
                    with vertex normals, and measured metadata. Same seed, terrain and mesh.
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "plan" && (
          <div className="panel-body">
            {!plan ? (
              <EmptyPanel
                title="No plan yet"
                body="A task plan appears after the first generation. It lists the registered operations the engines can run, with measured durations."
              />
            ) : (
              <>
                <div className="panel-heading-row">
                  <div>
                    <div className="eyebrow">Execution plan</div>
                    <h3>{plan.summary.tasks} registered operations</h3>
                  </div>
                  <button className="btn btn-tiny" onClick={onRebuild} disabled={busy}>
                    <Refresh size={12} /> Rebuild
                  </button>
                </div>
                <div className="plan-summary">
                  <div>
                    <b className="mono">{plan.summary.implemented}</b>
                    <span>executable</span>
                  </div>
                  <div>
                    <b className="mono">{plan.summary.deferred}</b>
                    <span>reserved</span>
                  </div>
                  <div>
                    <b className="mono">{plan.summary.requested_objects}</b>
                    <span>objects requested</span>
                  </div>
                  <div>
                    <b className="mono">{plan.seed}</b>
                    <span>seed</span>
                  </div>
                </div>

                <div className="task-list">
                  {plan.tasks.map((task) => (
                    <div className={`task-row ${task.status}`} key={task.id}>
                      <div className={`task-state ${task.status}`}>
                        <StatusIcon status={task.status} />
                      </div>
                      <div className="task-main">
                        <div className="task-top">
                          <span className="task-title">{task.title}</span>
                          <span className={`task-ms ${task.status}`}>
                            {task.status === "deferred"
                              ? task.milestone
                              : task.duration_ms != null
                                ? duration(task.duration_ms)
                                : task.status}
                          </span>
                        </div>
                        <div className="task-op">
                          <span className="mono">{task.op}</span>
                          <span>{task.subsystem}</span>
                          <span className={`task-milestone ${task.implemented ? "now" : ""}`}>
                            {task.milestone}
                          </span>
                        </div>
                        <div className="task-params">{task.params}</div>
                        {task.status === "deferred" && task.detail && (
                          <div className="task-reserved">{task.detail}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="note-box">
                  <Info size={13} />
                  <span>
                    Only these registered operations can run. The model supplies parameters; it never
                    executes code. The one reserved task marks the interface for PBR materials, which are planned.
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "model" && (
          <div className="panel-body">
            <div className="panel-heading-row">
              <div>
                <div className="eyebrow">Local runtime</div>
                <h3>{system?.model.provider ?? "llama.cpp"}</h3>
              </div>
              <span className={`state-pill ${system?.model.state ?? "stopped"}`}>
                {titleCase(system?.model.state ?? "unknown")}
              </span>
            </div>

            <div className="model-card">
              <div className="model-name">{system?.model.model ?? "No model file found"}</div>
              <div className="model-message">{system?.model.message ?? "Checking the local runtime…"}</div>
              <div className="model-actions">
                <span title={controls.load.reason || undefined}>
                  <button
                    className="btn btn-primary btn-tiny"
                    onClick={onLoadModel}
                    disabled={!controls.load.enabled}
                    aria-describedby={controlsHint ? "model-controls-hint" : undefined}
                  >
                    {modelBusy ? <span className="button-spinner dark" /> : <Cpu size={12} />}
                    {system?.model.state === "ready" ? "Loaded" : "Load model"}
                  </button>
                </span>
                <span title={controls.unload.reason || undefined}>
                  <button
                    className="btn btn-tiny"
                    onClick={onUnloadModel}
                    disabled={!controls.unload.enabled}
                    aria-describedby={controlsHint ? "model-controls-hint" : undefined}
                  >
                    Unload
                  </button>
                </span>
              </div>
              {controlsHint && (
                <div className="model-hint" id="model-controls-hint">
                  {controlsHint}
                </div>
              )}
            </div>

            <section className="panel-section">
              <div className="section-head">
                <span className="eyebrow">Model details</span>
                <span className="section-note">all inference on this GPU</span>
              </div>
              <div className="kv">
                <span>Weights</span>
                <b>{system?.model.model_size_gb ? `${system.model.model_size_gb} GB · Q4_K_M` : "not installed"}</b>
              </div>
              <div className="kv">
                <span>Context</span>
                <b className="mono">{number(system?.model.context ?? 8192)} tokens</b>
              </div>
              <div className="kv">
                <span>VRAM estimate</span>
                <b className="mono">~{system?.model.vram_hint_gb ?? "—"} GB</b>
              </div>
              <div className="kv">
                <span>Last load</span>
                <b className="mono">{duration(system?.model.load_ms)}</b>
              </div>
              <div className="kv">
                <span>License</span>
                <b>{system?.model.license ?? "Apache-2.0 · MIT"}</b>
              </div>
              <div className="kv">
                <span>Endpoint</span>
                <b className="mono">{system?.model.url ?? "127.0.0.1:8080"}</b>
              </div>
            </section>

            {system && !system.model.configured && (
              <div className="setup-box">
                <div className="setup-title">Local model not installed</div>
                <p>
                  The app still works with the deterministic planner. To use the local vision-language
                  model, download the pinned runtime and weights:
                </p>
                <code>bash scripts/setup-local-model.sh</code>
                <p className="setup-note">About 7 GB. Files stay in .runtime/ and never leave this machine.</p>
              </div>
            )}

            <div className="note-box">
              <Info size={13} />
              <span>
                All Floors AI starts its own llama.cpp server and unloads it on request. It never calls a
                remote AI service. The vision projector is present for Milestone 9; image input is not
                enabled yet.
              </span>
            </div>
          </div>
        )}

        {tab === "history" && (
          <div className="panel-body">
            {project && <EditHistoryList history={project.edit_history} busy={busy} onRestore={onRestore} />}
            {!project || project.history.length === 0 ? (
              <EmptyPanel
                title="No history yet"
                body="Each generation is recorded here with its prompt, engine and object count. Scene edits appear in Chat."
              />
            ) : (
              <>
                <div className="panel-heading-row">
                  <div>
                    <div className="eyebrow">Generation history</div>
                    <h3>{project.history.length} recorded runs</h3>
                  </div>
                </div>
                <div className="history-list">
                  {[...project.history].reverse().map((entry, index) => (
                    <div className="history-row" key={`${entry.at}-${index}`}>
                      <div className="history-top">
                        <span className="history-name">{entry.name}</span>
                        <span className={`history-engine ${entry.ai ? "ai" : ""}`}>
                          {entry.ai ? "LOCAL AI" : "FALLBACK"}
                        </span>
                      </div>
                      <div className="history-meta">
                        {timeAgo(entry.at)} · {number(entry.objects)} objects · {entry.engine}
                      </div>
                      <div className="history-prompt">{entry.prompt}</div>
                    </div>
                  ))}
                </div>
                <div className="note-box">
                  <Info size={13} />
                  <span>
                    This list records world generations. Scene conversations appear in Chat.
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "checks" && (
          <div className="panel-body">
            {!engine ? (
              <EmptyPanel
                title="No generation evidence"
                body="Run a prompt to see the engine used, token counts, timings and validation results. The bundled sample is a curated blueprint."
              />
            ) : (
              <>
                <div className={`engine-card ${engine.ai ? "ai" : curated ? "curated" : "heuristic"}`}>
                  <div className="engine-card-head">
                    <span className="engine-label">
                      {engine.ai
                        ? "LOCAL AI · VERIFIED RUN"
                        : curated
                          ? "CURATED SAMPLE · NOT AI"
                          : "NOT AI · DETERMINISTIC FALLBACK"}
                    </span>
                    <span className="mono">{duration(engine.duration_ms)}</span>
                  </div>
                  <div className="engine-card-name">{engine.name}</div>
                  <div className="engine-card-meta">
                    {engine.provider} · {engine.local ? "on this machine" : "remote"} · seed{" "}
                    {project?.blueprint?.terrain.seed ?? "—"}
                  </div>
                  {engine.fallback_reason && <p className="engine-reason">{engine.fallback_reason}</p>}
                </div>

                <div className="evidence-grid">
                  <div>
                    <span>Output tokens</span>
                    <b className="mono">{engine.completion_tokens ?? "—"}</b>
                  </div>
                  <div>
                    <span>Tokens / sec</span>
                    <b className="mono">{engine.tokens_per_second ?? "—"}</b>
                  </div>
                  <div>
                    <span>Attempts</span>
                    <b className="mono">{engine.attempts}</b>
                  </div>
                  <div>
                    <span>Model load</span>
                    <b className="mono">{duration(engine.load_ms)}</b>
                  </div>
                  <div>
                    <span>Preview build</span>
                    <b className="mono">{duration(preview?.total_ms)}</b>
                  </div>
                  <div>
                    <span>Terrain triangles</span>
                    <b className="mono">{number(preview?.stats.terrain_triangles)}</b>
                  </div>
                  <div>
                    <span>Export triangles</span>
                    <b className="mono">{number(preview?.stats.asset_triangles)}</b>
                  </div>
                  <div>
                    <span>Asset types</span>
                    <b className="mono">{preview?.assets?.used_archetypes ?? "—"}</b>
                  </div>
                </div>

                {preview && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Stage profile</span>
                      <span className="section-note">measured on this machine</span>
                    </div>
                    <div className="stage-bars">
                      {Object.entries(preview.stage_ms).map(([stage, ms]) => {
                        const max = Math.max(1, ...Object.values(preview.stage_ms));
                        return (
                          <div className="stage-bar" key={stage}>
                            <span className="stage-name">{titleCase(stage)}</span>
                            <span className="stage-track">
                              <span style={{ width: `${Math.max(2, (ms / max) * 100)}%` }} />
                            </span>
                            <span className="stage-value mono">{ms} ms</span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Validation</span>
                    <span
                      className={`section-note ${validation?.ok ? "ok-text" : "warn-text"}`}
                    >
                      {validation?.ok ? "passed" : "review warnings"}
                    </span>
                  </div>
                  <div className="check-list">
                    {validation?.checks.map((check) => (
                      <div className={`check-row ${check.status}`} key={check.id}>
                        <span className="check-icon">
                          <StatusIcon status={check.status} />
                        </span>
                        <div>
                          <div className="check-label">{check.label}</div>
                          <div className="check-detail">{check.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {validation?.repairs && validation.repairs.length > 0 && (
                  <section className="panel-section">
                    <div className="section-head">
                      <span className="eyebrow">Parser notes</span>
                    </div>
                    <ul className="plain-list mono-list">
                      {validation.repairs.map((repair, index) => (
                        <li key={`${repair}-${index}`}>{repair}</li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="panel-section">
                  <div className="section-head">
                    <span className="eyebrow">Reproducibility</span>
                  </div>
                  <div className="kv">
                    <span>Scene seed</span>
                    <b className="mono">{preview?.stats.seed ?? "—"}</b>
                  </div>
                  <div className="kv">
                    <span>Object budget</span>
                    <b className="mono">
                      {number(preview?.stats.object_count)} / {preview?.stats.object_budget ?? "—"}
                    </b>
                  </div>
                  <div className="kv">
                    <span>Truncated</span>
                    <b className="mono">{number(preview?.stats.truncated_objects)}</b>
                  </div>
                  <div className="kv">
                    <span>Built at</span>
                    <b className="mono">{clockTime(project?.updated_at)}</b>
                  </div>
                </section>

                {project && (
                  <a className="btn btn-tiny full-width" href={`/api/projects/${project.id}/export`}>
                    <Download size={12} /> Download project JSON
                  </a>
                )}
                {project?.preview && <>
                  <a className="btn btn-tiny full-width" href={`/api/projects/${project.id}/play/export/glb`}>
                    <Download size={12} /> Export world as GLB
                  </a>
                  <a className="btn btn-tiny full-width" href={`/api/projects/${project.id}/play/export/godot`}>
                    <Download size={12} /> Export Godot project
                  </a>
                </>}
              </>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
