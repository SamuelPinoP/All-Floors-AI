import type { Project, SystemInfo } from "../types";
import type { DetailsTab } from "../lib/panels";
import { RELEASES_URL } from "../lib/releases";
import { Button, ButtonLink } from "../ui/Button";
import { Menu } from "../ui/Menu";
import { EditHistoryControls } from "./EditHistory";
import { ChevronDown, Download, Play, Plus, Tower, X } from "./Icons";
import "./TopBar.css";

interface Props {
  system: SystemInfo | null;
  project: Project | null;
  newRelease: string | null;
  playing: boolean;
  busy: boolean;
  onPlay: () => void;
  onNewWorld: () => void;
  onRestore: (cursor: number) => void;
  onDetails: (tab: DetailsTab) => void;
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

export function TopBar({ system, project, newRelease, playing, busy, onPlay, onNewWorld, onRestore, onDetails }: Props) {
  const ai = localAi(system);
  const engine = project?.preview ? project.engine : null;
  const files = `/api/projects/${project?.id}`;
  return (
    <header className="topbar">
      <div className="topbar__side">
        <span className="topbar__mark"><Tower /></span>
        <h1 className="topbar__name">{project?.name ?? "All Floors AI"}</h1>
        {project?.preview && <EditHistoryControls history={project.edit_history} busy={busy || playing} onRestore={onRestore} />}
        {engine && (
          <Button kind="quiet" className="topbar__maker" disabled={playing} onClick={() => onDetails("checks")}>
            {engine.ai ? "Built with local AI" : engine.provider === "bundled" ? "Sample, not AI" : "Built without AI"}
          </Button>
        )}
      </div>
      <Button kind={playing ? "plain" : "main"} large onClick={onPlay} disabled={!playing && (!project?.preview || busy)}>
        {playing ? <X size={16} /> : <Play size={16} />}
        {playing ? "Exit play" : "Play world"}
      </Button>
      <div className="topbar__side topbar__side--end">
        {newRelease && <ButtonLink href={RELEASES_URL} target="_blank" rel="noreferrer">Update to {newRelease}</ButtonLink>}
        {ai && (
          <Button kind="quiet" disabled={playing} onClick={() => onDetails("ai")}>
            <span className={`topbar__dot ${ai.tone && `topbar__dot--${ai.tone}`}`} />{ai.label}
          </Button>
        )}
        <Button kind="quiet" disabled={busy || playing} onClick={onNewWorld}><Plus size={16} /> New world</Button>
        <Menu label="Export" disabled={!project?.preview || playing} items={[
          { label: "3D model", note: "GLB, for Blender, Unreal and others", href: `${files}/play/export/glb` },
          { label: "Godot project", note: "Ready to open and play in Godot 4", href: `${files}/play/export/godot` },
          { label: "Terrain", note: "Heightmap, masks and mesh", href: `${files}/terrain/export` },
          { label: "Project file", note: "Everything the studio knows, as JSON", href: `${files}/export` },
        ]}>
          <Download size={16} /> Export <ChevronDown size={13} />
        </Menu>
      </div>
    </header>
  );
}
