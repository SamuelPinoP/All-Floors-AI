import type { Project, SceneObject, SystemInfo } from "../types";
import { ButtonLink, IconButton } from "../ui/Button";
import { Tabs } from "../ui/Panel";
import { ChatPanel, type PendingChat } from "./ChatPanel";
import { Checks } from "./details/Checks";
import { History } from "./details/History";
import { Model } from "./details/Model";
import { Overview } from "./details/Overview";
import { Plan } from "./details/Plan";
import { Terrain } from "./details/Terrain";
import { Download, Focus } from "./Icons";
import "./Inspector.css";

export type InspectorTab = "blueprint" | "terrain" | "plan" | "model" | "checks" | "history" | "chat";

const TABS: ReadonlyArray<{ id: InspectorTab; label: string }> = [
  { id: "chat", label: "Chat" }, { id: "history", label: "History" }, { id: "blueprint", label: "World" },
  { id: "terrain", label: "Terrain" }, { id: "plan", label: "Steps" }, { id: "checks", label: "Checks" },
  { id: "model", label: "AI" },
];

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

export function Inspector({
  project, system, tab, onTab, selectedObject, onFocusSelected, onRebuild, onLoadModel, onUnloadModel,
  onChat, onSelectObject, onClearSelection, pendingChat, onRestore, busy, modelBusy,
}: Props) {
  return (
    <aside className="inspector" aria-label="Inspector">
      <div className="inspector__tabs"><Tabs label="Inspector" value={tab} tabs={TABS} onChange={onTab} /></div>
      {selectedObject && (
        <div className="inspector__selection">
          <div className="inspector__name">
            {selectedObject.label}
            <div className="inspector__meta">{selectedObject.size.map((side) => side.toFixed(1)).join(" × ")} m</div>
          </div>
          {selectedObject.asset && project && (
            <ButtonLink kind="quiet" href={`/api/projects/${project.id}/objects/${selectedObject.id}/asset`}>
              <Download size={14} /> OBJ
            </ButtonLink>
          )}
          <IconButton label="Look at it" keys="F" tip="left" onClick={onFocusSelected}><Focus size={16} /></IconButton>
        </div>
      )}
      <div className="inspector__scroll" role="tabpanel" aria-label={TABS.find((item) => item.id === tab)?.label}>
        {tab === "chat" && (
          <ChatPanel key={project?.id ?? "none"} project={project} selected={selectedObject} pending={pendingChat}
            busy={busy} onSend={onChat} onSelect={onSelectObject} onClearSelection={onClearSelection} />
        )}
        {tab === "blueprint" && <Overview project={project} />}
        {tab === "terrain" && <Terrain project={project} />}
        {tab === "plan" && <Plan project={project} busy={busy} onRebuild={onRebuild} />}
        {tab === "checks" && <Checks project={project} />}
        {tab === "history" && <History project={project} busy={busy} onRestore={onRestore} />}
        {tab === "model" && (
          <Model system={system} busy={busy} modelBusy={modelBusy} onLoad={onLoadModel} onUnload={onUnloadModel} />
        )}
      </div>
    </aside>
  );
}
