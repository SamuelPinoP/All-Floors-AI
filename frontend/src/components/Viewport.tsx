import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Preview, SceneObject } from "../types";
import { api } from "../api";
import { validPlaySave, type PlayQuest, type PlaySave } from "../viewport/playSession";
import type { PromptPreset } from "../lib/presets";
import { SceneView, type ViewportStats } from "../viewport/SceneView";
import { Button, IconButton } from "../ui/Button";
import { Orbit, Reset, Tower, TopView, Wireframe, X } from "./Icons";
import "./Viewport.css";

export interface ViewportHandle {
  reset: () => void;
  top: () => void;
  focus: (id: string) => void;
  startPlay: () => boolean;
  stopPlay: () => void;
  /** The ground point at the middle of the view, as x and z. */
  lookedAt: () => [number, number];
}

interface Props {
  preview: Preview | null;
  selectedId: string | null;
  busy: boolean;
  projectId: string | null;
  presets: PromptPreset[];
  onSelect: (id: string | null) => void;
  onStats: (stats: ViewportStats) => void;
  onUsePrompt: (text: string) => void;
  playing: boolean;
  onPlayEnded: () => void;
  onExitPlay: () => void;
}

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(
  {
    preview,
    selectedId,
    busy,
    projectId,
    presets,
    onSelect,
    onStats,
    onUsePrompt,
    playing,
    onPlayEnded,
    onExitPlay,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<SceneView | null>(null);
  const selectRef = useRef(onSelect);
  const statsRef = useRef(onStats);
  const playEndedRef = useRef(onPlayEnded);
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

  selectRef.current = onSelect;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;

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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new SceneView(host, {
      onSelect: (id) => selectRef.current(id),
      onStats: (value) => {
        statsRef.current(value);
        setDrawn(value.triangles > 0);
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
    if (preview) viewRef.current.load(preview);
    else viewRef.current.clear();
  }, [preview]);

  useEffect(() => {
    viewRef.current?.setSelection(selectedId);
  }, [selectedId]);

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
  }));

  const toggleWireframe = () => {
    const next = !wireframe;
    setWireframe(next);
    viewRef.current?.setWireframe(next);
  };

  return (
    <div className="viewport" data-drawn={Boolean(preview) && drawn}>
      <div ref={hostRef} className="viewport__canvas viewport-host" />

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

      {!preview && !busy && (
        <div className="viewport__start">
          <span className="viewport__mark"><Tower size={52} /></span>
          <h2 className="viewport__title">What do you want to build?</h2>
          <p className="viewport__lead">Describe a place in your own words, or start from one of these.</p>
          <div className="viewport__ideas">
            {presets.map((preset) => (
              <Button key={preset.title} onClick={() => onUsePrompt(preset.text)}>{preset.title}</Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
});
