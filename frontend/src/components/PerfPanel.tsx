import type { Preview, SystemInfo } from "../types";
import type { ViewportStats } from "../viewport/SceneView";
import { number } from "../lib/format";

interface Props {
  stats: ViewportStats;
  system: SystemInfo | null;
  preview: Preview | null;
}

export function PerfPanel({ stats, system, preview }: Props) {
  const hardware = system?.hardware;
  const vramTotal = hardware?.vram_total_mb;
  const vramUsed = hardware?.vram_used_mb;
  const percent = vramUsed && vramTotal ? Math.min(100, (vramUsed / vramTotal) * 100) : 0;

  return (
    <div className="perf-panel panel-glass">
      <div className="perf-head">
        <span className="eyebrow">Performance</span>
        <span className="perf-live">
          <i />
          LIVE
        </span>
      </div>
      <div className="perf-grid">
        <div>
          <span className="perf-value mono">{stats.fps > 1 ? stats.fps : "—"}</span>
          <span className="perf-label">FPS</span>
        </div>
        <div>
          <span className="perf-value mono">{(stats.triangles / 1000).toFixed(1)}k</span>
          <span className="perf-label">TRIANGLES</span>
        </div>
        <div>
          <span className="perf-value mono">{stats.calls || "—"}</span>
          <span className="perf-label">DRAW CALLS</span>
        </div>
        <div>
          <span className="perf-value mono">{preview ? number(preview.total_ms) : "—"}</span>
          <span className="perf-label">BUILD MS</span>
        </div>
      </div>
      <div className="perf-vram">
        <div className="perf-vram-row">
          <span>LOCAL GPU</span>
          <span className="mono">
            {vramUsed != null && vramTotal != null
              ? `${(vramUsed / 1024).toFixed(1)} / ${(vramTotal / 1024).toFixed(1)} GB`
              : hardware?.name ?? "measuring"}
          </span>
        </div>
        <div className="meter">
          <div className="meter-fill" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <div className="perf-foot">
        <span>{hardware?.name?.replace("NVIDIA GeForce ", "") ?? "CPU render"}</span>
        <span>{preview?.stats.object_count ?? 0} objects</span>
      </div>
    </div>
  );
}
