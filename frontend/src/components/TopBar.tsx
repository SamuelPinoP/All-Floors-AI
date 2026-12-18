import type { Project, SystemInfo } from "../types";
import { Cpu, Info } from "./Icons";
import { gb, number } from "../lib/format";
import { RELEASES_URL } from "../lib/releases";

interface Props {
  system: SystemInfo | null;
  project: Project | null;
  newRelease: string | null;
  onOpenModel: () => void;
}

function engineState(system: SystemInfo | null): { tone: string; title: string; sub: string } {
  const model = system?.model;
  if (!model) return { tone: "idle", title: "Connecting", sub: "backend" };
  if (!model.configured) return { tone: "warn", title: "Heuristic planner", sub: "no AI" };
  if (model.state === "ready") return { tone: "ok", title: "Qwen3-VL 8B", sub: "local GPU" };
  if (model.state === "loading") return { tone: "busy", title: "Loading model", sub: "local" };
  if (model.state === "error") return { tone: "bad", title: "Model error", sub: "check logs" };
  return { tone: "idle", title: "Qwen3-VL 8B", sub: "idle" };
}

export function TopBar({ system, project, newRelease, onOpenModel }: Props) {
  const engine = engineState(system);
  const hardware = system?.hardware;
  const vramUsed = hardware?.vram_used_mb ?? null;
  const vramTotal = hardware?.vram_total_mb ?? null;
  const vramPercent = vramUsed && vramTotal ? Math.min(100, (vramUsed / vramTotal) * 100) : 0;

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">
          <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
            <path d="M16 4.5 27 10.6v10.8L16 27.5 5 21.4V10.6L16 4.5z" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M16 10.5v11M10.5 13.4l11 5.2" stroke="currentColor" strokeWidth="1.5" opacity="0.65" />
          </svg>
        </div>
        <div className="brand-text">
          <div className="brand-name">All Floors AI</div>
          <div className="brand-sub">LOCAL ENVIRONMENT STUDIO</div>
        </div>
      </div>

      <div className="topbar-rule" />

      <div className="topbar-project">
        <span className="topbar-project-name">{project?.name ?? "No project"}</span>
        <span className="topbar-project-meta">
          {project?.preview
            ? `${project.preview.assets ? `assets v1 · ${project.preview.assets.used_archetypes} types` : "blockout"} · ${number(
                project.preview.stats.object_count,
              )} objects`
            : "no scene yet"}
        </span>
      </div>

      <div className="topbar-spacer" />

      {newRelease && (
        <a className="release-notice" href={RELEASES_URL} target="_blank" rel="noreferrer">
          Update {newRelease}
        </a>
      )}

      <button className="engine-pill" onClick={onOpenModel} title={system?.model.message ?? "Model status"}>
        <span className={`engine-dot ${engine.tone}`} />
        <span className="engine-title">{engine.title}</span>
        <span className="engine-sub">{engine.sub}</span>
      </button>

      {vramTotal ? (
        <div className="vram-chip" title="NVIDIA VRAM, measured with nvidia-smi">
          <div className="vram-text">
            <span>VRAM</span>
            <span className="mono">
              {vramUsed != null ? (vramUsed / 1024).toFixed(1) : "—"} / {(vramTotal / 1024).toFixed(1)} GB
            </span>
          </div>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${vramPercent}%` }} />
          </div>
        </div>
      ) : (
        <div className="vram-chip muted">{gb(hardware?.ram_used_mb)} RAM</div>
      )}

      <button className="btn btn-quiet topbar-model" onClick={onOpenModel}>
        <Cpu size={14} />
        Model
      </button>

      <a className="icon-btn" href="/docs" target="_blank" rel="noreferrer" title="API documentation">
        <Info size={16} />
      </a>
    </header>
  );
}
