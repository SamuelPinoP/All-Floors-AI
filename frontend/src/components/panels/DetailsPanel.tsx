import type { Project, SystemInfo } from "../../types";
import type { DetailsTab } from "../../lib/panels";
import type { ViewportStats } from "../../viewport/SceneView";
import type { QualityChoice } from "../../viewport/quality";
import type { Costs } from "../../viewport/costs";
import type { SpeedResult } from "../../viewport/speedTest";
import { canCompare, type AiComparison, type CompareStep } from "../../lib/aiCompare";
import { Tabs } from "../../ui/Panel";
import { Checks } from "../details/Checks";
import { History } from "../details/History";
import { Model } from "../details/Model";
import { Overview } from "../details/Overview";
import { Plan } from "../details/Plan";
import { Speed } from "../details/Speed";
import { Terrain } from "../details/Terrain";
import "./DetailsPanel.css";

const TABS: ReadonlyArray<{ id: DetailsTab; label: string }> = [
  { id: "world", label: "World" }, { id: "history", label: "History" }, { id: "terrain", label: "Terrain" },
  { id: "checks", label: "Checks" }, { id: "steps", label: "Steps" }, { id: "speed", label: "Speed" }, { id: "ai", label: "AI" },
];

export function DetailsPanel({
  tab, onTab, project, system, stats, quality, onQuality, onMeasure, onFindCosts, onCompare, onSelect, connected, busy, modelBusy, onRebuild, onRestore, onLoadModel, onUnloadModel,
}: {
  tab: DetailsTab; onTab: (tab: DetailsTab) => void; project: Project | null; system: SystemInfo | null;
  stats: ViewportStats; quality: QualityChoice; onQuality: (choice: QualityChoice) => void;
  onMeasure: () => Promise<SpeedResult | null>; onFindCosts: () => Promise<Costs | null>;
  onCompare: (step: (step: CompareStep) => void) => Promise<AiComparison | null>; onSelect: (ids: string[]) => void; connected: boolean; busy: boolean; modelBusy: boolean; onRebuild: () => void;
  onRestore: (cursor: number) => void; onLoadModel: () => void; onUnloadModel: () => void;
}) {
  return <>
    <div className="details-panel__tabs"><Tabs label="Details" value={tab} tabs={TABS} onChange={onTab} /></div>
    <div role="tabpanel" aria-label={TABS.find((item) => item.id === tab)?.label}>
      {tab === "world" && <Overview project={project} />}
      {tab === "history" && <History project={project} busy={busy} onRestore={onRestore} />}
      {tab === "terrain" && <Terrain project={project} />}
      {tab === "checks" && <Checks project={project} />}
      {tab === "steps" && <Plan project={project} busy={busy} onRebuild={onRebuild} />}
      {tab === "speed" && <Speed stats={stats} preview={project?.preview ?? null} system={system} connected={connected}
        quality={quality} onQuality={onQuality} onMeasure={onMeasure} onFindCosts={onFindCosts} onSelect={onSelect}
        onCompare={canCompare(system?.model) ? onCompare : null} />}
      {tab === "ai" && <Model system={system} busy={busy} modelBusy={modelBusy} onLoad={onLoadModel} onUnload={onUnloadModel} />}
    </div>
  </>;
}
