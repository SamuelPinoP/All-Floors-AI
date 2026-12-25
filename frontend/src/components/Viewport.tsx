import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Preview } from "../types";
import type { PromptPreset } from "../lib/presets";
import { SceneView, type ViewportStats } from "../viewport/SceneView";
import { Button, IconButton } from "../ui/Button";
import { Orbit, Reset, Tower, TopView, Wireframe } from "./Icons";
import { PlayScreen } from "./PlayScreen";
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
  const [wireframe, setWireframe] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const getView = useCallback(() => viewRef.current, []);

  selectRef.current = onSelect;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new SceneView(host, {
      onSelect: (id) => selectRef.current(id),
      onStats: (value) => {
        statsRef.current(value);
        setDrawn(value.triangles > 0);
      },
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

      {playing && preview && projectId && (
        <PlayScreen view={getView} preview={preview} projectId={projectId} onLeave={onExitPlay} />
      )}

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
