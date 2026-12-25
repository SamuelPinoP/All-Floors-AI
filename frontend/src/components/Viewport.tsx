import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Preview, SceneObject } from "../types";
import { api } from "../api";
import { validPlaySave, type PlayQuest, type PlaySave } from "../viewport/playSession";
import { SceneView, type ViewportStats } from "../viewport/SceneView";
import type { HandleMode } from "../viewport/handles";
import { poseEdits, type Pose } from "../viewport/poses";
import type { BrushTool, GroundSpot } from "../viewport/brush";
import { ASSET_DRAG, type EditScene } from "../lib/edits";
import { arrivalParts, type ArrivalPart } from "../viewport/arrival";
import { ArrivalSteps } from "./ArrivalSteps";
import { TransformBar } from "./TransformBar";
import { Button, IconButton } from "../ui/Button";
import { Orbit, Reset, TopView, Wireframe, X } from "./Icons";
import "./Viewport.css";

export interface ViewportHandle {
  reset: () => void;
  top: () => void;
  focus: (id: string) => void;
  startPlay: () => boolean;
  stopPlay: () => void;
  /** The ground point at the middle of the view, as x and z. */
  lookedAt: () => [number, number];
  /** Shows changes that aren't saved yet. Null goes back to what is saved. */
  tryOut: (change: Partial<Preview> | null) => void;
  /** The same for the look of one object. */
  tryObject: (object: SceneObject | null) => void;
  /** Takes a brush out over the ground, or puts it away with null. */
  setBrush: (brush: WorldBrush | null) => void;
}

export interface WorldBrush extends BrushTool {
  onStroke: (path: GroundSpot[]) => void;
}

interface Props {
  preview: Preview | null;
  selected: string[];
  busy: boolean;
  edit: EditScene;
  projectId: string | null;
  onSelect: (id: string | null, add: boolean) => void;
  onStats: (stats: ViewportStats) => void;
  playing: boolean;
  onPlayEnded: () => void;
  onExitPlay: () => void;
  /** A world that was just made. It appears part by part instead of all at once. */
  newWorld: Preview | null;
  /** The new world is all there. */
  onArrived: () => void;
  /** A fresh picture of the world, a moment after it opens or changes. */
  onPicture: (projectId: string, picture: Blob) => void;
}

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(
  {
    preview,
    selected,
    busy,
    edit,
    projectId,
    onSelect,
    onStats,
    playing,
    onPlayEnded,
    onExitPlay,
    onPicture,
    newWorld,
    onArrived,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<SceneView | null>(null);
  const selectRef = useRef(onSelect);
  const statsRef = useRef(onStats);
  const playEndedRef = useRef(onPlayEnded);
  const pictureRef = useRef(onPicture);
  const newWorldRef = useRef(newWorld);
  const arrivedRef = useRef(onArrived);
  const [arriving, setArriving] = useState<ArrivalPart | null>(null);
  const questRef = useRef<PlayQuest | null>(null);
  const interactRef = useRef<(object: SceneObject) => void>(() => {});
  const [quest, setQuest] = useState<PlayQuest | null>(null);
  const [firstPerson, setFirstPerson] = useState(false);
  const [cycle, setCycle] = useState(true);
  const [playNotice, setPlayNotice] = useState("");
  const [questBusy, setQuestBusy] = useState(false);
  const [wireframe, setWireframe] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [mode, setMode] = useState<HandleMode>("move");
  const [snap, setSnap] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const brushRef = useRef<WorldBrush | null>(null);
  const posedRef = useRef<(from: Pose[], to: Pose[]) => void>(() => {});

  selectRef.current = onSelect;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;
  pictureRef.current = onPicture;
  newWorldRef.current = newWorld;
  arrivedRef.current = onArrived;

  function updateQuest(next: PlayQuest | null) {
    questRef.current = next;
    setQuest(next);
  }

  function interact(object: SceneObject) {
    const current = questRef.current;
    if (object.id === "play-guide") {
      setPlayNotice(current?.completed ? "Guide: Well done, explorer!" : current
        ? `Guide: ${current.description}` : "Guide: Welcome! Create a quest to explore this world.");
    } else if (current && current.targetId === object.id && !current.completed) {
      updateQuest({ ...current, completed: true });
      setPlayNotice("Quest completed.");
    } else setPlayNotice(`Interacted with ${object.label}.`);
  }

  function savePlay() {
    const position = viewRef.current?.getPlayPosition();
    if (!position || !projectId || !preview) return;
    const save: PlaySave = { version: 1, seed: preview.terrain.seed, position, quest: questRef.current };
    try { localStorage.setItem(`p2w-play-${projectId}`, JSON.stringify(save)); setPlayNotice("Play state saved."); }
    catch { setPlayNotice("Could not save play state in this browser."); }
  }

  function loadPlay() {
    if (!projectId || !preview) return;
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(`p2w-play-${projectId}`) ?? "null");
      if (!validPlaySave(saved, preview) || !viewRef.current?.restorePlayPosition(saved.position)) {
        setPlayNotice("No compatible play state is saved for this world."); return;
      }
      setFirstPerson(saved.position.firstPerson); setCycle(saved.position.cycle);
      updateQuest(saved.quest); setPlayNotice("Play state loaded.");
    } catch { setPlayNotice("Could not read the saved play state."); }
  }

  async function makeQuest() {
    if (!projectId || !preview || questBusy) return;
    const target = viewRef.current?.getPlayTarget() ?? preview.objects.find((item) => item.kind === "building");
    if (!target) { setPlayNotice("This world has no quest targets."); return; }
    setQuestBusy(true); setPlayNotice("Creating a local quest…");
    try { updateQuest(await api.playQuest(projectId, target.id)); setPlayNotice("Quest added."); }
    catch (error) { setPlayNotice(error instanceof Error ? error.message : "Could not create a quest."); }
    finally { setQuestBusy(false); }
  }

  interactRef.current = interact;
  posedRef.current = async (from, to) => {
    const changes = poseEdits(from, to);
    if (!changes.length || !await edit(...changes)) viewRef.current?.resetPoses();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new SceneView(host, {
      onSelect: (id, add) => selectRef.current(id, add),
      onPosed: (from, to) => posedRef.current(from, to),
      onNote: setNote,
      onStroke: (path) => brushRef.current?.onStroke(path),
      onStats: (value) => {
        statsRef.current(value);
        setDrawn(value.triangles > 0 && !view.isArriving());
      },
      onArriving: (part) => {
        setArriving(part);
        if (!part) arrivedRef.current();
      },
      onInteract: (object) => interactRef.current(object),
    });
    viewRef.current = view;
    return () => {
      view.dispose();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!viewRef.current) return;
    if (viewRef.current.isPlaying()) playEndedRef.current();
    if (preview && preview === newWorldRef.current) {
      setDrawn(false);
      viewRef.current.arrive(preview);
    } else if (preview) viewRef.current.load(preview);
    else viewRef.current.clear();
  }, [preview]);

  useEffect(() => {
    viewRef.current?.setSelection(selected);
  }, [selected]);

  useEffect(() => { viewRef.current?.setHandleMode(mode); }, [mode]);
  useEffect(() => { viewRef.current?.setSnap(snap); }, [snap]);
  useEffect(() => { viewRef.current?.setHandlesEnabled(!busy); }, [busy]);

  // Escape gives up a drag before it means anything else.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && viewRef.current?.cancelDrag()) event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Not while something is selected or being played: the picture is of the world alone.
  useEffect(() => {
    if (!preview || !projectId || !drawn || selected.length || playing) return;
    const timer = window.setTimeout(async () => {
      const picture = await viewRef.current?.picture();
      if (picture) pictureRef.current(projectId, picture);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [preview, projectId, drawn, selected, playing]);

  useImperativeHandle(ref, () => ({
    reset: () => viewRef.current?.resetView(),
    top: () => viewRef.current?.topView(),
    focus: (id: string) => viewRef.current?.focus(id),
    startPlay: () => {
      const started = viewRef.current?.startPlay() ?? false;
      if (started) { setFirstPerson(false); setCycle(true); updateQuest(null); setPlayNotice(""); }
      return started;
    },
    stopPlay: () => viewRef.current?.stopPlay(),
    lookedAt: () => viewRef.current?.lookedAt() ?? [0, 0],
    tryOut: (change) => viewRef.current?.tryOut(change),
    tryObject: (object) => viewRef.current?.tryObject(object),
    setBrush: (brush) => { brushRef.current = brush; viewRef.current?.setBrush(brush); },
  }));

  const toggleWireframe = () => {
    const next = !wireframe;
    setWireframe(next);
    viewRef.current?.setWireframe(next);
  };

  return (
    <div className="viewport" data-drawn={Boolean(preview) && drawn}
      onDragOver={(event) => {
        if (!preview || busy || playing || !event.dataTransfer.types.includes(ASSET_DRAG)) return;
        if (viewRef.current?.groundAt(event.clientX, event.clientY)) event.preventDefault();
      }}
      onDragLeave={(event) => viewRef.current?.groundAt(event.clientX, event.clientY, false)}
      onDrop={(event) => {
        const asset = event.dataTransfer.getData(ASSET_DRAG);
        const position = viewRef.current?.groundAt(event.clientX, event.clientY, false);
        if (!asset || !position) return;
        event.preventDefault();
        void edit({ type: "add_asset_instance", asset_id: asset, position });
      }}>
      <div ref={hostRef} className="viewport__canvas viewport-host" />

      {preview && arriving && !playing && <ArrivalSteps parts={arrivalParts(preview)} now={arriving} />}

      {preview && !arriving && !playing && <TransformBar mode={mode} snap={snap} note={note} onMode={setMode} onSnap={setSnap} />}

      {preview && !playing && (
        <div className="viewport__tools" role="toolbar" aria-label="Camera" aria-orientation="vertical">
          <IconButton label="Frame the world" tip="left" onClick={() => viewRef.current?.resetView()}><Reset size={16} /></IconButton>
          <IconButton label="Look from above" tip="left" onClick={() => viewRef.current?.topView()}><TopView size={16} /></IconButton>
          <IconButton label="Turn slowly" tip="left" aria-pressed={orbiting}
            onClick={() => setOrbiting(viewRef.current?.toggleAutoRotate() ?? false)}><Orbit size={16} /></IconButton>
          <IconButton label="Wireframe" tip="left" aria-pressed={wireframe} onClick={toggleWireframe}><Wireframe size={16} /></IconButton>
        </div>
      )}

      {playing && <>
        <IconButton className="viewport__exit" kind="plain" large label="Exit world exploration" keys="Esc" tip="left"
          onClick={onExitPlay}><X size={18} /></IconButton>
        <div className="viewport__hud" role="status">
          <span className="viewport__hudtitle">World exploration</span>
          <span className="viewport__keys">
            <kbd className="viewport__key">W A S D</kbd> move, <kbd className="viewport__key">Space</kbd> jump,{" "}
            <kbd className="viewport__key">E</kbd> interact, drag to look, <kbd className="viewport__key">Esc</kbd> exit
          </span>
          <div className="viewport__actions">
            <Button kind="quiet" onClick={() => { setFirstPerson(!firstPerson); viewRef.current?.setPlayOptions(!firstPerson, cycle); }}>
              {firstPerson ? "Third person" : "First person"}
            </Button>
            <Button kind="quiet" onClick={() => { setCycle(!cycle); viewRef.current?.setPlayOptions(firstPerson, !cycle); }}>
              {cycle ? "Pause daylight" : "Run daylight"}
            </Button>
            <Button kind="quiet" onClick={savePlay}>Save</Button>
            <Button kind="quiet" onClick={loadPlay}>Load</Button>
            <Button kind="quiet" disabled={questBusy} onClick={() => void makeQuest()}>{questBusy ? "Creating…" : "Create quest"}</Button>
          </div>
          {quest && <span>{quest.completed ? "✓ " : ""}{quest.title} · {quest.description} ({quest.source})</span>}
          {playNotice && <span>{playNotice}</span>}
        </div>
      </>}
    </div>
  );
});
