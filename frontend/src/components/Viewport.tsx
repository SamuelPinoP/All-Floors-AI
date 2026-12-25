import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { FieldShape } from "../engine/fields";
import type { Preview, Project, SceneObject } from "../types";
import { SceneView, type Look, type MenuSpot, type Side, type ViewportStats } from "../viewport/SceneView";
import { Pace, type QualityChoice, type QualityLevel } from "../viewport/quality";
import type { Costs } from "../viewport/costs";
import type { SpeedResult } from "../viewport/speedTest";
import type { HandleMode } from "../viewport/handles";
import { poseEdits, type Pose } from "../viewport/poses";
import type { BrushTool, GroundSpot } from "../viewport/brush";
import type { Settings } from "../lib/settings";
import { hasChosenPicture } from "../lib/chosenPicture";
import { ASSET_DRAG, type EditScene } from "../lib/edits";
import { addCommand } from "../lib/starters";
import { arrivalParts, type ArrivalPart } from "../viewport/arrival";
import { ArrivalSteps } from "./ArrivalSteps";
import { TransformBar } from "./TransformBar";
import { IconButton } from "../ui/Button";
import { AboveView, FrontView, Orbit, Reset, SideView, Wireframe } from "./Icons";
import { PlayScreen } from "./PlayScreen";
import "./Viewport.css";

const SIDES: Array<{ side: Side; label: string; icon: typeof FrontView }> = [
  { side: "above", label: "Look from above", icon: AboveView },
  { side: "front", label: "Look from the front", icon: FrontView },
  { side: "side", label: "Look from the side", icon: SideView },
];

export interface ViewportHandle {
  focus: (id: string) => void;
  startPlay: () => boolean;
  stopPlay: () => void;
  /** The ground point at the middle of the view, as x and z. */
  lookedAt: () => [number, number];
  /** Where Play begins and the way the player looks then: x, z and the turn. */
  playStart: () => [number, number, number] | null;
  /** A picture of something, as it would look in the world. Null while it can't be drawn. */
  portrait: (object: SceneObject) => string | null;
  /** Looks at what is selected, or at the world, from one side. */
  look: (side: Side | "world") => void;
  /** Goes over to a spot on the ground. */
  goTo: (spot: [number, number, number]) => void;
  /** The ground under the pointer, or in the middle of the view when it is elsewhere. */
  pointedAt: () => [number, number];
  /** Shows changes that aren't saved yet. Null goes back to what is saved. */
  tryOut: (change: Partial<Preview> | null) => void;
  /** The same for the look of one object. */
  tryObject: (object: SceneObject | null) => void;
  /** Flies through the world once and says how fast it draws, or null when it was interrupted. */
  measure: () => Promise<SpeedResult | null>;
  /** Says what each part of the picture on screen costs, or null when that wasn't possible. */
  findCosts: () => Promise<Costs | null>;
  /** Shows a field spell in the world while it is set up. Null takes it away. */
  showField: (shape: FieldShape | null) => void;
  /** Draws what an enemy and what a friend sees inside the field that is shown. */
  fieldViews: (enemy: HTMLCanvasElement, friend: HTMLCanvasElement) => void;
  /** Takes a brush out over the ground, or puts it away with null. */
  setBrush: (brush: WorldBrush | null) => void;
  /** The whole world, or one object, as a binary glTF file. */
  exportModel: (side?: number) => Promise<Blob>;
  /** The models of the world, or of one object, in a ZIP for game engines. */
  exportPack: (title: string, only?: string, side?: number) => Promise<Blob>;
  exportObject: (id: string) => Promise<Blob>;
  /** Whether a player can walk to this object from where Play begins. */
  canReach: (id: string) => boolean;
}

export interface WorldBrush extends BrushTool {
  onStroke: (path: GroundSpot[]) => void;
}

interface Props {
  preview: Preview | null;
  selected: string[];
  /** Objects that are out of sight in the editor. Play, exports and the world's picture still have them. */
  hidden: ReadonlySet<string>;
  settings: Settings;
  busy: boolean;
  edit: EditScene;
  projectId: string | null;
  onSelect: (id: string | null, add: boolean, alone?: boolean) => void;
  onFrame: (ids: string[], add: boolean) => void;
  onMenu: (spot: MenuSpot) => void;
  onStats: (stats: ViewportStats) => void;
  playing: boolean;
  onPlayEnded: () => void;
  onExitPlay: () => void;
  /** Somebody in the world agreed to something, which is saved already. */
  onPlayChange: (project: Project) => void;
  /** A world that was just made. It appears part by part instead of all at once. */
  newWorld: Preview | null;
  /** The new world is all there. */
  onArrived: () => void;
  quality: QualityChoice;
  /** Automatic found the world too slow and settled on this level. Comes after Play, never in the middle of it. */
  onLowered: (level: QualityLevel) => void;
  /** Goes up when the world has to be drawn again at another quality. */
  drawing: number;
  /** A fresh picture of the world, a moment after it opens or changes. */
  onPicture: (projectId: string, picture: Blob) => void;
}

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(
  {
    preview,
    selected,
    hidden,
    settings,
    busy,
    edit,
    projectId,
    onSelect,
    onFrame,
    onMenu,
    onStats,
    playing,
    onPlayEnded,
    onExitPlay,
    onPlayChange,
    onPicture,
    newWorld,
    onArrived,
    quality,
    onLowered,
    drawing,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<[number, number] | null>(null);
  const viewRef = useRef<SceneView | null>(null);
  const selectRef = useRef(onSelect);
  const frameRef = useRef(onFrame);
  const menuRef = useRef(onMenu);
  const statsRef = useRef(onStats);
  const playEndedRef = useRef(onPlayEnded);
  const pictureRef = useRef(onPicture);
  const newWorldRef = useRef(newWorld);
  const arrivedRef = useRef(onArrived);
  // Hidden things are left out of what is drawn, with their shadows and light.
  const shown = useMemo(() => (preview && hidden.size && preview.objects.some((object) => hidden.has(object.id))
    ? { ...preview, objects: preview.objects.filter((object) => !hidden.has(object.id)) } : preview), [preview, hidden]);
  const lowerRef = useRef<(stats: ViewportStats) => void>(() => {});
  const paceRef = useRef(new Pace());
  const loweredRef = useRef<QualityLevel | null>(null);
  const lookRef = useRef<Look | null>(null);
  const [arriving, setArriving] = useState<ArrivalPart | null>(null);
  const [wireframe, setWireframe] = useState(false);
  const [orbiting, setOrbiting] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [mode, setMode] = useState<HandleMode>("move");
  const [snap, setSnap] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const brushRef = useRef<WorldBrush | null>(null);
  const posedRef = useRef<(from: Pose[], to: Pose[]) => void>(() => {});

  const getView = useCallback(() => viewRef.current, []);

  selectRef.current = onSelect;
  frameRef.current = onFrame;
  menuRef.current = onMenu;
  statsRef.current = onStats;
  playEndedRef.current = onPlayEnded;
  pictureRef.current = onPicture;
  newWorldRef.current = newWorld;
  arrivedRef.current = onArrived;

  lowerRef.current = ({ fps, level, settled }) => {
    if (quality === "auto") {
      const change = paceRef.current.watch(fps, level, settled);
      if (change === "softer") viewRef.current?.setSharpness(paceRef.current.sharpness);
      else if (change) loweredRef.current = change;
    }
    if (!loweredRef.current || viewRef.current?.isPlaying()) return;
    onLowered(loweredRef.current);
    loweredRef.current = null;
  };

  posedRef.current = async (from, to) => {
    const changes = poseEdits(from, to);
    if (!changes.length || !await edit(...changes)) viewRef.current?.resetPoses();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new SceneView(host, {
      onSelect: (id, add, alone) => selectRef.current(id, add, alone),
      onFrame: (ids, add) => frameRef.current(ids, add),
      onPosed: (from, to) => posedRef.current(from, to),
      onNote: setNote,
      onMenu: (spot) => menuRef.current(spot),
      onStroke: (path) => brushRef.current?.onStroke(path),
      onStats: (value) => {
        statsRef.current(value);
        lowerRef.current(value);
        setDrawn(value.triangles > 0 && !view.isArriving());
      },
      onArriving: (part) => {
        setArriving(part);
        if (!part) arrivedRef.current();
      },
    });
    viewRef.current = view;
    return () => {
      lookRef.current = view.viewpoint();
      view.dispose();
      viewRef.current = null;
    };
  }, [drawing]);

  useEffect(() => {
    if (!viewRef.current) return;
    const played = viewRef.current.isPlaying();
    if (preview && preview === newWorldRef.current) {
      setDrawn(false);
      viewRef.current.arrive(preview);
    } else if (shown) viewRef.current.load(shown);
    else viewRef.current.clear();
    // What people agree to do shows without leaving Play.
    if (played && !viewRef.current.isPlaying()) playEndedRef.current();
    // Another quality shows the same world from the same place.
    if (preview && lookRef.current) viewRef.current.lookFrom(lookRef.current);
    lookRef.current = null;
  }, [preview, shown, drawing]);

  useEffect(() => {
    viewRef.current?.setSelection(selected);
  }, [selected, drawing]);

  useEffect(() => { viewRef.current?.setWays(settings); }, [settings, drawing]);
  useEffect(() => { viewRef.current?.setHandleMode(mode); }, [mode, drawing]);
  useEffect(() => { viewRef.current?.setSnap(snap); }, [snap, drawing]);
  useEffect(() => { viewRef.current?.setHandlesEnabled(!busy); }, [busy, drawing]);
  useEffect(() => { viewRef.current?.setWireframe(wireframe); }, [wireframe, drawing]);
  useEffect(() => { setOrbiting(false); }, [drawing]);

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
    if (!preview || !projectId || !drawn || selected.length || playing || shown !== preview || hasChosenPicture(projectId)) return;
    const timer = window.setTimeout(async () => {
      const picture = await viewRef.current?.picture();
      if (picture) pictureRef.current(projectId, picture);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [preview, shown, projectId, drawn, selected, playing]);

  /** Makes a file of the world as it was made, also while a part of it is hidden from view. */
  const whole = async (make: (view: SceneView) => Promise<Blob>): Promise<Blob> => {
    const view = viewRef.current;
    if (!view) throw new Error("The 3D view isn't ready.");
    if (!preview || !shown || shown === preview) return make(view);
    view.load(preview);
    try { return await make(view); } finally { view.load(shown); }
  };

  useImperativeHandle(ref, () => ({
    focus: (id: string) => viewRef.current?.focus(id),
    startPlay: () => {
      if (preview && shown !== preview) viewRef.current?.load(preview);
      const started = viewRef.current?.startPlay() ?? false;
      if (!started && shown && shown !== preview) viewRef.current?.load(shown);
      if (started) hostRef.current?.focus();
      return started;
    },
    stopPlay: () => {
      viewRef.current?.stopPlay();
      if (shown && shown !== preview) viewRef.current?.load(shown);
    },
    lookedAt: () => viewRef.current?.lookedAt() ?? [0, 0],
    playStart: () => viewRef.current?.playStart() ?? null,
    portrait: (object) => viewRef.current?.portrait(object) ?? null,
    look: (side) => { if (side === "world") viewRef.current?.frameWorld(); else viewRef.current?.viewFrom(side); },
    goTo: (spot) => viewRef.current?.goTo(spot),
    pointedAt: () => {
      const spot = pointer.current && viewRef.current?.groundAt(...pointer.current, false);
      return spot ? [spot[0], spot[2]] : viewRef.current?.lookedAt() ?? [0, 0];
    },
    exportModel: (side) => whole((view) => view.exportModel(side)),
    exportPack: (title, only, side) => (only ? viewRef.current?.exportPack(title, only) ?? Promise.reject(new Error("The 3D view isn't ready.")) : whole((view) => view.exportPack(title, undefined, side))),
    exportObject: (id: string) => viewRef.current?.exportObject(id) ?? Promise.reject(new Error("The 3D view isn't ready.")),
    canReach: (id: string) => viewRef.current?.canReach(id) ?? false,
    tryOut: (change) => viewRef.current?.tryOut(change),
    tryObject: (object) => viewRef.current?.tryObject(object),
    measure: () => viewRef.current?.measure() ?? Promise.resolve(null),
    findCosts: () => viewRef.current?.findCosts() ?? Promise.resolve(null),
    showField: (shape) => viewRef.current?.showField(shape),
    fieldViews: (enemy, friend) => viewRef.current?.fieldViews(enemy, friend),
    setBrush: (brush) => { brushRef.current = brush; viewRef.current?.setBrush(brush); },
  }));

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
        void edit(addCommand(asset, position));
      }}>
      <div ref={hostRef} className="viewport__canvas viewport-host" data-playing={playing} role="application" tabIndex={preview ? 0 : -1}
        aria-label={playing ? "World exploration" : "World view"} aria-describedby="viewport-keys"
        onPointerMove={(event) => { pointer.current = [event.clientX, event.clientY]; }} onPointerLeave={() => { pointer.current = null; }}
        onContextMenu={(event) => {
          event.preventDefault();
          // The menu key and Shift F10. The right button opens it from the 3D view, unless it was held to fly.
          const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
          if (event.button !== 2 && !playing) viewRef.current?.openMenu(left + width / 2, top + height / 2);
        }}
        onKeyDown={(event) => {
          if (!playing && !event.ctrlKey && !event.metaKey && viewRef.current?.lookByKey(event.key, event.shiftKey)) event.preventDefault();
        }} />
      <p id="viewport-keys" hidden>{playing ? "W A S D walk, the left and right arrows turn, Space jumps, E uses what is near, Escape opens the menu."
        : "Arrow keys turn the view and Shift with them moves it. Plus and minus come closer and go away. Enter picks what is in the middle, or uses the brush there."}</p>

      {preview && arriving && !playing && <ArrivalSteps parts={arrivalParts(preview)} now={arriving} />}

      {preview && !arriving && !playing && <TransformBar steps={settings} mode={mode} snap={snap} note={note} onMode={setMode} onSnap={setSnap} />}

      {preview && !playing && (
        <div className="viewport__tools" role="toolbar" aria-label="Camera" aria-orientation="vertical">
          <IconButton label="Frame the world" tip="left" onClick={() => viewRef.current?.frameWorld()}><Reset size={16} /></IconButton>
          {SIDES.map(({ side, label, icon: Icon }) => (
            <IconButton key={side} label={label} tip="left" onClick={() => viewRef.current?.viewFrom(side)}><Icon size={16} /></IconButton>
          ))}
          <IconButton label="Turn slowly" tip="left" aria-pressed={orbiting}
            onClick={() => setOrbiting(viewRef.current?.toggleAutoRotate() ?? false)}><Orbit size={16} /></IconButton>
          <IconButton label="Wireframe" tip="left" aria-pressed={wireframe} onClick={() => setWireframe(!wireframe)}><Wireframe size={16} /></IconButton>
        </div>
      )}

      {playing && preview && projectId && (
        <PlayScreen view={getView} preview={preview} projectId={projectId} onPicture={onPicture} onProject={onPlayChange} onLeave={onExitPlay} />
      )}
    </div>
  );
});
