import type { SystemInfo } from "../types";
import type { ViewportStats } from "../viewport/SceneView";
import { gb, number } from "../lib/format";
import "./StatusBar.css";

interface Props {
  system: SystemInfo | null;
  connected: boolean;
  message: string;
  stats: ViewportStats;
}

export function StatusBar({ system, connected, message, stats }: Props) {
  const hardware = system?.hardware;
  return (
    <footer className="status">
      <span className={`status__message ${connected ? "" : "status__message--offline"}`} role="status">
        {connected ? message : "The studio lost its local server. Start All Floors AI again."}
      </span>
      {stats.triangles > 0 && <>
        <span>{stats.fps > 1 ? `${stats.fps} fps` : "Idle"}</span>
        <span>{number(stats.triangles)} triangles</span>
        <span>{number(stats.calls)} draw calls</span>
      </>}
      {hardware?.vram_used_mb != null && <span>VRAM {gb(hardware.vram_used_mb)} of {gb(hardware.vram_total_mb)}</span>}
      {system && <span>v{system.app.version}</span>}
    </footer>
  );
}
