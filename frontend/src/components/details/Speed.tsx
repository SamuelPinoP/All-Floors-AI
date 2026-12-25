import type { Preview, SystemInfo } from "../../types";
import type { ViewportStats } from "../../viewport/SceneView";
import { duration, gb, number } from "../../lib/format";
import { Facts, Section } from "../../ui/Panel";
import { Tiles } from "./shared";

/** How fast the world draws and what this PC is doing. */
export function Speed({ stats, preview, system, connected }: {
  stats: ViewportStats; preview: Preview | null; system: SystemInfo | null; connected: boolean;
}) {
  const hardware = system?.hardware;
  return (
    <div className="details">
      <Tiles items={[
        [stats.fps > 1 ? String(stats.fps) : "Idle", "frames per second"],
        [number(stats.triangles), "triangles"],
        [number(stats.calls), "draw calls"],
        [preview ? duration(preview.total_ms) : "—", "to build the world"],
      ]} />
      <Section title="This PC">
        <Facts rows={[
          ["Graphics", hardware?.name ?? null],
          ["Graphics memory", hardware?.vram_total_mb ? `${gb(hardware.vram_used_mb)} of ${gb(hardware.vram_total_mb)}` : null],
          ["Memory", hardware?.ram_total_mb ? `${gb(hardware.ram_used_mb)} of ${gb(hardware.ram_total_mb)}` : null],
          ["Processor", hardware?.cpu_percent != null ? `${number(hardware.cpu_percent)}% busy` : null],
        ]} />
      </Section>
      <Section title="All Floors AI">
        <Facts rows={[
          ["Version", system?.app.version ?? null],
          ["Local server", connected ? "Running, only on this PC" : "Not answering"],
          ["Terrain engine", preview?.terrain.engine ?? preview?.generator ?? null],
          ["Asset engine", preview?.assets?.engine ?? null],
        ]} />
      </Section>
    </div>
  );
}
