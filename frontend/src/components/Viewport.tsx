import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Preview, StageRow, SystemInfo } from "../types";
import type { PromptPreset } from "../lib/presets";
import { SceneView, type ViewportStats } from "../viewport/SceneView";
import { Orbit, Reset, Sparkles, TopView, Wireframe, X } from "./Icons";
import { PerfPanel } from "./PerfPanel";
import { GenerationProgress } from "./GenerationProgress";

export interface ViewportHandle {
  reset: () => void;
  top: () => void;
  focus: (id: string) => void;
  startPlay: () => boolean;
  stopPlay: () => void;
}

interface Props {
  preview: Preview | null;
  selectedId: string | null;
  busy: boolean;
  stages: StageRow[];
  headline: string;
  stats: ViewportStats;
  system: SystemInfo | null;
  projectName: string;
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
    stages,
    headline,
    stats,
    system,
    projectName,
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
  const [wireframe, setWireframe] = useState(false);
  const [orbiting, setOrbiting] = useState(false);

  selectRef.current = onSelect;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new SceneView(host, {
      onSelect: (id) => selectRef.current(id),
      onStats: (value) => statsRef.current(value),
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
    startPlay: () => viewRef.current?.startPlay() ?? false,
    stopPlay: () => viewRef.current?.stopPlay(),
  }));

  const toggleWireframe = () => {
    const next = !wireframe;
    setWireframe(next);
    viewRef.current?.setWireframe(next);
  };

  return (
    <div className={`viewport ${playing ? "is-playing" : ""}`}>
      <div ref={hostRef} className="viewport-host" />

      {!playing && <div className="viewport-bar">
        <div className={`render-badge ${preview ? "" : "empty"}`}>
          <i />
          {preview
            ? preview.assets
              ? `TERRAIN v2 · ASSETS v1 · ${preview.stats.object_count} OBJECTS`
              : preview.terrain.engine
                ? "TERRAIN v2 · BLOCKOUT"
                : "BLOCKOUT PREVIEW"
            : "NO SCENE"}
        </div>
        {preview && (
          <div className="render-meta">
            {preview.terrain.size_m} m · seed {preview.terrain.seed} · {preview.terrain.engine ?? preview.generator}
          </div>
        )}
        <div className="topbar-spacer" />
        <div className="view-tools">
          <button className="tool" onClick={() => viewRef.current?.resetView()} title="Frame the scene">
            <Reset size={14} />
          </button>
          <button className="tool" onClick={() => viewRef.current?.topView()} title="Top-down view">
            <TopView size={14} />
          </button>
          <button
            className={`tool ${wireframe ? "active" : ""}`}
            onClick={toggleWireframe}
            title="Wireframe display"
          >
            <Wireframe size={14} />
          </button>
          <button
            className={`tool ${orbiting ? "active" : ""}`}
            onClick={() => setOrbiting(viewRef.current?.toggleAutoRotate() ?? false)}
            title="Auto-orbit camera"
          >
            <Orbit size={14} />
          </button>
        </div>
      </div>}

      {preview && !playing && (
        <div className="scene-caption">
          <span className="eyebrow">World viewport</span>
          <strong>{projectName}</strong>
          <span>Drag to orbit · Scroll to zoom · Click to select</span>
        </div>
      )}

      {playing ? (
        <>
          <button className="play-exit" onClick={onExitPlay} aria-label="Exit world exploration" title="Exit play (Esc)">
            <X size={18} />
          </button>
          <div className="play-guide" role="status">
            <strong><i /> World exploration</strong>
            <span><kbd>W A S D</kbd> Move · <kbd>Space</kbd> Jump · <kbd>Shift</kbd> Run · Drag to look · <kbd>Esc</kbd> Exit</span>
          </div>
        </>
      ) : preview ? (
        <PerfPanel stats={stats} system={system} preview={preview} />
      ) : (
        <div className="empty-scene">
          <div className="empty-icon">
            <Sparkles size={24} />
          </div>
          <div className="empty-eyebrow">{projectName}</div>
          <h2>A blank world, ready for a prompt.</h2>
          <p>
            Describe terrain, buildings, water and props. The local model returns a validated blueprint,
            then the M2 terrain engine and M3 procedural asset engine build a scene you can inspect here.
          </p>
          <div className="empty-suggestions">
            {presets.slice(0, 3).map((preset) => (
              <button key={preset.title} onClick={() => onUsePrompt(preset.text)}>
                <span>{preset.title}</span>
                <small>{preset.tag}</small>
              </button>
            ))}
          </div>
          <div className="empty-hint">Use the prompt bar below to start.</div>
        </div>
      )}

      {busy && <GenerationProgress stages={stages} headline={headline} />}

      {preview && !playing && (
        <div className="viewport-legend">
          <span><i className="legend-terrain" /> terrain</span>
          <span><i className="legend-water" /> water</span>
          <span><i className="legend-road" /> roads</span>
          <span><i className="legend-bld" /> detailed assets</span>
          <span className="legend-note">Click any object to inspect or export it</span>
        </div>
      )}
    </div>
  );
});
