import type { SystemInfo } from "../types";
import { gb, number } from "../lib/format";

interface Props {
  system: SystemInfo | null;
  connected: boolean;
  message: string;
  busy: boolean;
}

export function StatusBar({ system, connected, message, busy }: Props) {
  const ramUsed = system?.hardware.ram_used_mb;
  const ramTotal = system?.hardware.ram_total_mb;
  const cpu = system?.hardware.cpu_percent;

  return (
    <footer className="statusbar">
      <span className={`status-light ${connected ? "ok" : "bad"}`} />
      <span className="status-key">{connected ? "LOCAL BACKEND" : "BACKEND OFFLINE"}</span>
      <span className="status-sep" />
      <span className={`status-message ${busy ? "busy" : ""}`}>{message}</span>
      <span className="status-spacer" />
      <span className="status-item" title="System RAM">
        RAM <b className="mono">{gb(ramUsed)}</b>
        <span className="status-dim">/ {gb(ramTotal)}</span>
      </span>
      <span className="status-item" title="CPU utilization">
        CPU <b className="mono">{cpu != null ? `${number(cpu)}%` : "—"}</b>
      </span>
      <span className="status-item">127.0.0.1:8000</span>
      <span className="status-version">{system ? `v${system.app.version}` : ""}</span>
    </footer>
  );
}
