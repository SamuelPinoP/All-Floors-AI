import { useState } from "react";
import type { Project, SystemInfo } from "../types";
import type { DetailsTab } from "../lib/panels";
import { Button, IconButton } from "../ui/Button";
import { EditHistoryControls } from "./EditHistory";
import { Download, Gear, Play, Search, Tower } from "./Icons";
import { KEYS } from "../lib/shortcuts";
import { SavedState, type Saving } from "./SavedState";
import { studioWindow, useTitleBar, type UpdateNews } from "../lib/studioWindow";
import type { SettingsTab } from "./SettingsDialog";
import { UpdateButton } from "./UpdateButton";
import { RenameDialog } from "./home/RenameDialog";
import "./TopBar.css";

interface Props {
  system: SystemInfo | null;
  project: Project | null;
  /** What the Windows app knows about a newer version, and what a browser found. */
  news: UpdateNews | null;
  newRelease: string | null;
  busy: boolean;
  onPlay: () => void;
  onHome: () => void;
  onRename: (id: string, name: string) => void;
  onRestore: (cursor: number) => void;
  onDetails: (tab: DetailsTab) => void;
  onExport: () => void;
  onSettings: (tab: SettingsTab) => void;
  onFind: () => void;
  saving: Saving;
  onSaveAgain: () => void;
}

/** The local model, shown only when there is one. A world made without AI says so beside its name. */
function localAi(system: SystemInfo | null): { tone: string; label: string } | null {
  const model = system?.model;
  if (!model?.configured) return null;
  if (model.state === "ready") return { tone: "good", label: "Local AI ready" };
  if (model.state === "loading") return { tone: "warn", label: "Loading local AI" };
  if (model.state === "error") return { tone: "bad", label: "Local AI stopped" };
  return { tone: "", label: "Local AI off" };
}

export function TopBar({ system, project, news, newRelease, busy, onPlay, onHome, onRename, onRestore, onDetails, onExport, onSettings, onFind, saving, onSaveAgain }: Props) {
  const ai = localAi(system);
  const engine = project?.preview ? project.engine : null;
  const [renaming, setRenaming] = useState(false);
  const bar = useTitleBar();
  return (
    <header className="topbar" ref={bar}>
      <div className="topbar__row">
      <div className="topbar__side">
        {project ? <>
          <IconButton label="Home" large disabled={busy} className="topbar__home" onClick={onHome}><Tower /></IconButton>
          <h1 className="topbar__title">
            <Button kind="quiet" className="topbar__name" title="Rename" disabled={busy} onClick={() => setRenaming(true)}>
              {project.name}
            </Button>
          </h1>
        </> : <span className="topbar__brand"><Tower />All Floors AI</span>}
        {project?.preview && <SavedState state={saving} onRetry={onSaveAgain} />}
        {project?.preview && <EditHistoryControls history={project.edit_history} busy={busy} onRestore={onRestore} />}
        {engine && (
          <Button kind="quiet" className="topbar__maker" onClick={() => onDetails("checks")}>
            {engine.ai ? "Built with local AI" : engine.provider === "bundled" ? "Sample, not AI" : "Built without AI"}
          </Button>
        )}
      </div>
      {project ? (
        <Button kind="main" large aria-label="Play world" onClick={onPlay} disabled={!project.preview || busy}>
          <Play size={16} /><span>Play<span className="topbar__wide"> world</span></span>
        </Button>
      ) : <span />}
      <div className="topbar__side topbar__side--end">
        <UpdateButton news={news} release={newRelease} onAbout={() => onSettings("about")} />
        {ai && project && (
          <Button kind="quiet" className="topbar__ai" onClick={() => onDetails("ai")}>
            <span className={`topbar__dot ${ai.tone && `topbar__dot--${ai.tone}`}`} />{ai.label}
          </Button>
        )}
        <IconButton label="Find anything" keys={KEYS.find} large tip="bottom" onClick={onFind}><Search size={18} /></IconButton>
        {project && <Button kind="quiet" aria-label="Export" disabled={!project.preview || busy} onClick={onExport}>
          <Download size={16} /><span className="topbar__wide">Export</span>
        </Button>}
        <IconButton label="Settings" keys="Ctrl ," large tip="left" onClick={() => onSettings("view")}><Gear size={18} /></IconButton>
      </div>
      </div>
      {renaming && project && <RenameDialog name={project.name} onClose={() => setRenaming(false)}
        onRename={(name) => onRename(project.id, name)} />}
    </header>
  );
}

/** The Windows app's title bar where the page has no top bar: in Play, and while the studio opens. */
export function SlimBar() {
  const bar = useTitleBar();
  return studioWindow && <header className="topbar topbar--slim" ref={bar} />;
}
