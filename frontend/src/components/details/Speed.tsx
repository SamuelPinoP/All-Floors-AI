import { useState } from "react";
import type { Preview, SystemInfo } from "../../types";
import type { ViewportStats } from "../../viewport/SceneView";
import { cardName, QUALITY_NAMES, wrongCard, type QualityChoice } from "../../viewport/quality";
import type { Costs } from "../../viewport/costs";
import { verdict, type SpeedResult } from "../../viewport/speedTest";
import { duration, gb, number } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Facts, Notice, Section } from "../../ui/Panel";
import { QualityField } from "../QualityField";
import { CopyButton, Tiles } from "./shared";
import { WhatIsSlow } from "./WhatIsSlow";
import { WithTheAi } from "./WithTheAi";
import type { AiComparison, CompareStep } from "../../lib/aiCompare";

const inWords = (result: SpeedResult): Array<[string, string]> => [
  ["Average", `${number(result.fps)} frames per second`],
  ["Slowest moments", `${number(result.slowest)} frames per second`],
  ["Longest stop", `${number(result.longest)} ms`],
  ["Graphics card work", result.gpu === null ? "Not told by this browser" : `${result.gpu} ms a frame, ${result.gpuSlow} ms at its busiest`],
  ["Picture", `${result.width} × ${result.height}, ${QUALITY_NAMES[result.level]}`],
];

/** How fast the world draws, how good its picture is and what this PC is doing. */
export function Speed({ stats, preview, system, connected, quality, onQuality, onMeasure, onFindCosts, onSelect, onCompare }: {
  stats: ViewportStats; preview: Preview | null; system: SystemInfo | null; connected: boolean;
  quality: QualityChoice; onQuality: (choice: QualityChoice) => void; onMeasure: () => Promise<SpeedResult | null>;
  onFindCosts: () => Promise<Costs | null>; onSelect: (ids: string[]) => void;
  /** Null while the local AI can't be loaded or unloaded from here. */
  onCompare: ((step: (step: CompareStep) => void) => Promise<AiComparison | null>) | null;
}) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<SpeedResult | null>(null);
  const hardware = system?.hardware, said = result && verdict(result), card = cardName(stats.card);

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
      {wrongCard(stats.card, hardware?.name) && <Notice tone="warn">
        {card} draws this world, and your faster {hardware?.name} rests. In Windows, open Settings, System, Display, Graphics, add Microsoft Edge WebView2,
        choose High performance, and start the app again.
      </Notice>}
      <QualityField quality={quality} level={stats.level} disabled={testing} onQuality={onQuality} />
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
            text={[card || hardware?.name, ...inWords(result).map(([name, value]) => `${name}: ${value}`)].filter(Boolean).join("\n")} />}
        </div>
      </Section>
      {onCompare && <WithTheAi ready={preview !== null && !testing} onCompare={onCompare} />}
      <WhatIsSlow ready={preview !== null && !testing} onFind={onFindCosts} onSelect={onSelect} />
      <Section title="This PC">
        <Facts rows={[
          ["Draws the world", card || null],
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
