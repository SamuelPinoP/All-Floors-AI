import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Preview } from "../types";
import { SceneView, type ViewportStats } from "../viewport/SceneView";
import { IconButton } from "../ui/Button";
import { Orbit, Reset, TopView, Wireframe } from "./Icons";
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
  projectId: string | null;
  onSelect: (id: string | null) => void;
  onStats: (stats: ViewportStats) => void;
  playing: boolean;
  onPlayEnded: () => void;
  onExitPlay: () => void;
  /** A fresh picture of the world, a moment after it opens or changes. */
  onPicture: (projectId: string, picture: Blob) => void;
}

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(
  {
    preview,
    selectedId,
    projectId,
    onSelect,
    onStats,
    playing,
    onPlayEnded,
    onExitPlay,
    onPicture,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<SceneView | null>(null);
  const selectRef = useRef(onSelect);
  const statsRef = useRef(onStats);
  const playEndedRef = useRef(onPlayEnded);
  const pictureRef = useRef(onPicture);
  const [wireframe, setWireframe] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const getView = useCallback(() => viewRef.current, []);

  selectRef.current = onSelect;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;
  pictureRef.current = onPicture;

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

  // Not while something is selected or being played: the picture is of the world alone.
  useEffect(() => {
    if (!preview || !projectId || !drawn || selectedId || playing) return;
    const timer = window.setTimeout(async () => {
      const picture = await viewRef.current?.picture();
      if (picture) pictureRef.current(projectId, picture);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [preview, projectId, drawn, selectedId, playing]);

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
    </div>
  );
});
