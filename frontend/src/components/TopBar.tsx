import type { Project, SystemInfo } from "../types";
import { number } from "../lib/format";
import { RELEASES_URL } from "../lib/releases";
import { Button, ButtonLink, IconButton } from "../ui/Button";
import { EditHistoryControls } from "./EditHistory";
import { Chat, Folder, Play, Tower, X } from "./Icons";
import "./TopBar.css";

interface Props {
  system: SystemInfo | null;
  project: Project | null;
  newRelease: string | null;
  onOpenModel: () => void;
  playing: boolean;
  canPlay: boolean;
  panel: "objects" | "inspector" | null;
  busy: boolean;
  onRestore: (cursor: number) => void;
  onPlay: () => void;
  onPanel: (panel: "objects" | "inspector") => void;
}

function planner(system: SystemInfo | null): { tone: string; label: string } {
  const model = system?.model;
  if (!model) return { tone: "", label: "Connecting" };
  if (!model.configured) return { tone: "", label: "Without AI" };
  if (model.state === "ready") return { tone: "good", label: "Local AI ready" };
  if (model.state === "loading") return { tone: "warn", label: "Loading local AI" };
  if (model.state === "error") return { tone: "bad", label: "Local AI stopped" };
  return { tone: "", label: "Local AI" };
}

export function TopBar({ system, project, newRelease, onOpenModel, playing, canPlay, panel, busy, onRestore, onPlay, onPanel }: Props) {
  const engine = planner(system);
  return (
    <header className="topbar">
      <div className="topbar__side">
        <span className="topbar__mark"><Tower /></span>
        <h1 className="topbar__name">{project?.name ?? "All Floors AI"}</h1>
        {project?.preview && <span className="topbar__meta">{number(project.preview.stats.object_count)} objects</span>}
        {project?.preview && <EditHistoryControls history={project.edit_history} busy={busy || playing} onRestore={onRestore} />}
      </div>
      <Button kind={playing ? "plain" : "main"} large onClick={onPlay} disabled={!playing && !canPlay}>
        {playing ? <X size={16} /> : <Play size={16} />}
        {playing ? "Exit play" : "Play world"}
      </Button>
      <div className="topbar__side topbar__side--end">
        {newRelease && (
          <ButtonLink href={RELEASES_URL} target="_blank" rel="noreferrer">Update to {newRelease}</ButtonLink>
        )}
        <Button kind="quiet" onClick={onOpenModel} disabled={playing}>
          <span className={`topbar__dot ${engine.tone && `topbar__dot--${engine.tone}`}`} />{engine.label}
        </Button>
        <IconButton label="Projects and objects" aria-pressed={panel === "objects"} disabled={playing}
          onClick={() => onPanel("objects")}><Folder size={18} /></IconButton>
        <IconButton label="Inspector and chat" tip="left" aria-pressed={panel === "inspector"} disabled={playing}
          onClick={() => onPanel("inspector")}><Chat size={18} /></IconButton>
      </div>
    </header>
  );
}
