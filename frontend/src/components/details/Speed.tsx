import { useState } from "react";
import type { Preview, SystemInfo } from "../../types";
import type { ViewportStats } from "../../viewport/SceneView";
import { QUALITY_NAMES, type QualityChoice, type QualityLevel } from "../../viewport/quality";
import { verdict, type SpeedResult } from "../../viewport/speedTest";
import { duration, gb, number } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Field";
import { Facts, Notice, Section } from "../../ui/Panel";
import { CopyButton, Tiles } from "./shared";

const LEVELS = Object.keys(QUALITY_NAMES) as QualityLevel[];
const MEANS: Record<QualityLevel, string> = {
  low: "The fastest. Fewer plants and simple shadows, for a PC without a graphics card.",
  medium: "Full lighting and textures, with less grass and fewer distant trees.",
  high: "Everything the world has, for a gaming graphics card.",
  ultra: "Sharper, with more trees and grass farther out. Needs a strong graphics card.",
};

const inWords = (result: SpeedResult): Array<[string, string]> => [
  ["Average", `${number(result.fps)} frames per second`],
  ["Slowest moments", `${number(result.slowest)} frames per second`],
  ["Graphics card work", result.gpu === null ? "Not told by this browser" : `${result.gpu} ms a frame, ${result.gpuSlow} ms at its busiest`],
  ["Picture", `${result.width} × ${result.height}, ${QUALITY_NAMES[result.level]}`],
];

/** How fast the world draws, how good its picture is and what this PC is doing. */
export function Speed({ stats, preview, system, connected, quality, onQuality, onMeasure }: {
  stats: ViewportStats; preview: Preview | null; system: SystemInfo | null; connected: boolean;
  quality: QualityChoice; onQuality: (choice: QualityChoice) => void; onMeasure: () => Promise<SpeedResult | null>;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<SpeedResult | null>(null);
  const hardware = system?.hardware, said = result && verdict(result);

  async function test() {
    setTesting(true);
    setResult(null);
    setResult(await onMeasure());
    setTesting(false);
  }

  return (
    <div className="details">
      <Tiles items={[
        [stats.fps > 1 ? String(stats.fps) : "Idle", "frames per second"],
        [number(stats.triangles), "triangles"],
        [number(stats.calls), "draw calls"],
        [preview ? duration(preview.total_ms) : "—", "to build the world"],
      ]} />
      <Section title="Picture quality">
        <Select label="Picture quality" hideLabel value={quality} disabled={testing} onChange={onQuality} options={[
          { value: "auto", label: quality === "auto" ? `Automatic (${QUALITY_NAMES[stats.level]})` : "Automatic" },
          ...LEVELS.map((level) => ({ value: level, label: QUALITY_NAMES[level] })),
        ]} />
        <p className="details__hint">
          {quality === "auto" ? "Picked for this PC. If a world stays slow, it goes down a step by itself." : MEANS[quality]}
        </p>
      </Section>
      <Section title="Speed test">
        {!said && <p className="details__hint">Flies once through this world, always the same way, and measures every frame.</p>}
        {said && <>
          <Notice tone={said.tone} role="status">{said.text}</Notice>
          <div data-speed={JSON.stringify(result)}><Facts rows={inWords(result)} /></div>
          <p className="details__hint">The screen's own rate is the most a world can reach.</p>
        </>}
        <div className="details__actions">
          <Button onClick={test} disabled={testing || !preview}>{testing ? "Flying through the world…" : result ? "Test again" : "Test this world"}</Button>
          {result && !testing && <CopyButton label="Copy the result"
            text={[hardware?.name, ...inWords(result).map(([name, value]) => `${name}: ${value}`)].filter(Boolean).join("\n")} />}
        </div>
      </Section>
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
