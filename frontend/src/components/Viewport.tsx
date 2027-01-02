import type { CameBack, Stand } from "../lib/designs";
import type { Workbench } from "../viewport/editor/workbench";
import type { Turntable } from "../viewport/turntable";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FieldPulled, FieldShown } from "../engine/fields";
import type { MaterialSettings, Preview, Project, SavedView, SceneObject } from "../types";
import { SceneView, type Loading, type Look, type MenuSpot, type Side, type ViewportStats } from "../viewport/SceneView";
import { Pace, type QualityChoice, type QualityLevel } from "../viewport/quality";
import type { Costs } from "../viewport/costs";
import type { SpeedResult } from "../viewport/speedTest";
import type { WorldLook } from "../viewport/worldLook";
import { Menu } from "../ui/Menu";
import type { HandleMode } from "../viewport/handles";
import { poseEdits, type Pose } from "../viewport/poses";
import type { BrushTool, GroundSpot } from "../viewport/brush";
import type { Settings } from "../lib/settings";
import { hasChosenPicture } from "../lib/chosenPicture";
import { ASSET_DRAG, type EditScene } from "../lib/edits";
import { addCommand } from "../lib/starters";
import { arrivalParts, type ArrivalPart } from "../viewport/arrival";
import { groundHeight } from "../viewport/playWorld";
import { ArrivalSteps } from "./ArrivalSteps";
import { TransformBar } from "./TransformBar";
import { IconButton } from "../ui/Button";
import { KEYS } from "../lib/shortcuts";
import { MapIcon, Orbit, Reset, Wireframe } from "./Icons";
import { Views } from "./Views";
import { WholeWorld } from "./WholeWorld";
import type { Facing } from "../lib/axisBall";
import { AxisBall } from "./AxisBall";
import { FirstSteps } from "./FirstSteps";
import { LoadingWorld } from "./LoadingWorld";
import { PlayScreen } from "./PlayScreen";
import { useStandsStill } from "../lib/stillWorld";
import "./Viewport.css";

export interface ViewportHandle {
  /** Goes to a thing, or to where all of several are in sight. */
  focus: (ids: string | string[]) => void;
  /** Stands in front of somebody: close to the face, or far enough to see all of them. */
  regard: (id: string, part: "face" | "body") => void;
  /** Begins to play, in front of an enemy when its name is given. */
  startPlay: (meet?: string) => boolean;
  stopPlay: () => void;
  /** The ground point at the middle of the view, as x and z. */
  lookedAt: () => [number, number];
  /** Where the person looks from, as x and z. */
  lookedFrom: () => [number, number] | undefined;
  /** Where Play begins and the way the player looks then: x, z and the turn. */
  playStart: () => [number, number, number] | null;
  /** A picture of something, as it would look in the world. Null while it can't be drawn. */
  portrait: (object: SceneObject) => string | null;
  /** A model that came back from another program, next to the one that went out. */
  cameBack: (first: Blob, back: ArrayBuffer) => Promise<CameBack>;
  /** A surface on a ball and a wall. */
  surfaceLook: (settings: MaterialSettings, wide: number, tall: number) => Promise<HTMLCanvasElement | null>;
  /** Puts something on a stand to turn it around. Null when the 3D view is gone. */
  inspect: (object: SceneObject) => Promise<Turntable | null>;
  /** Somebody who isn't in the world, on a stand. Null when the 3D view is gone. */
  meet: (object: SceneObject) => Promise<Stand | null>;
  /** The files a game engine wants of something that needn't be in the world. */
  packThing: (object: SceneObject) => Promise<Blob>;
  /** The model of something that needn't be in the world, as a GLB file with its parts and names. */
  modelFile: (object: SceneObject, side?: number) => Promise<Blob>;
  /** Draws a model that is being changed, and lets the pointer move its parts. */
  workbench: (...args: Parameters<SceneView["workbench"]>) => Workbench | null;
  /** Looks at what is selected, or at the world, from one side. */
  /** From one side, from the first view, or the whole world from outside. */
  look: (side: Side | "first" | "world") => void;
  /** Goes over to a spot on the ground. */
  goTo: (spot: [number, number, number], far?: number) => void;
  /** Goes over to a view that the world keeps. */
  showView: (view: SavedView) => void;
  /** How high the ground is at a place. */
  groundAt: (x: number, z: number) => number;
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
  /** Shows a field spell in the world while it is set up. Null takes it away. `pulled` hears how long it is when its far end is pulled there. */
  showField: (shown: FieldShown | null, pulled?: FieldPulled) => void;
  /** Draws what an enemy and what a friend sees inside the field that is shown. */
  fieldViews: (enemy: HTMLCanvasElement, friend: HTMLCanvasElement) => void;
  /** Takes a brush out over the ground, or puts it away with null. */
  setBrush: (brush: WorldBrush | null) => void;
  /** The way that a brush's thing faces, in radians. */
  carriedTurn: () => number;
  /** The whole world, or one object, as a binary glTF file. */
  exportModel: (side?: number) => Promise<Blob>;
  /** The models of the world, or of one object, in a ZIP for game engines. */
  exportPack: (title: string, only?: string, side?: number) => Promise<Blob>;
  /** This world as a project that Unreal builds its level from. */
  exportUnreal: (title: string, side: number) => Promise<Blob>;
  exportObject: (id: string) => Promise<Blob>;
  /** Whether a player can walk to this object from where Play begins. */
  canReach: (id: string) => boolean;
}

export interface WorldBrush extends BrushTool {
  /** Something that isn't in the world yet, held under the pointer. */
  thing?: SceneObject;
  onStroke: (path: GroundSpot[]) => void;
}

const LOOKS: Array<{ look: WorldLook; label: string; note: string }> = [
  { look: "finished", label: "Finished", note: "As it looks in Play" },
  { look: "clay", label: "Clay", note: "Shapes and light, without color" },
  { look: "colors", label: "Colors only", note: "Colors, without light" },
  { look: "wireframe", label: "Wireframe", note: "The edges of every shape" },
];

interface Props {
  preview: Preview | null;
  selected: string[];
  /** Objects that are out of sight in the editor. Play, exports and the world's picture still have them. */
  hidden: ReadonlySet<string>;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** Set while a new person is shown around. Called when they know the way. */
  onWelcomed?: () => void;
  busy: boolean;
  edit: EditScene;
  projectId: string | null;
  onSelect: (id: string | null, add: boolean, alone?: boolean) => void;
  /** A click on the grass, or on anything else with null. */
  onGrass: (spot: [number, number, number] | null) => void;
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
  /** The graphics card came back after it stopped, so the world has to be drawn again. */
  onRestored: () => void;
  /** A fresh picture of the world, a moment after it opens or changes. */
  onPicture: (projectId: string, picture: Blob) => void;
}

export const Viewport = forwardRef<ViewportHandle, Props>(function Viewport(
  {
    preview,
    onWelcomed,
    selected,
    hidden,
    settings,
    onSettings,
    busy,
    edit,
    projectId,
    onSelect,
    onGrass,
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
    onRestored,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<[number, number] | null>(null);
  const viewRef = useRef<SceneView | null>(null);
  const selectRef = useRef(onSelect), grassRef = useRef(onGrass);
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
  const [loading, setLoading] = useState<Loading | null>(null);
  const [look, setLook] = useState<WorldLook>("finished");
  const [orbiting, setOrbiting] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [mode, setMode] = useState<HandleMode>("move");
  const [snap, setSnap] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const brushRef = useRef<WorldBrush | null>(null);
  const restoredRef = useRef(() => {});
  const posedRef = useRef<(from: Pose[], to: Pose[]) => void>(() => {});

  const getView = useCallback(() => viewRef.current, []);
  const getFacing = useCallback(() => viewRef.current?.facing() ?? null, []);
  const ballRef = useRef<((facing: Facing) => void) | null>(null);

  const [outside, setOutside] = useState(false), outsideRef = useRef(false);
  /** Looks at the whole world from outside, or goes back to where the view was, or to a place. */
  const lookOutside = useCallback((on: boolean, to?: [number, number, number]) => {
    viewRef.current?.lookFromOutside(on, to);
    outsideRef.current = viewRef.current?.outside ?? false;
    setOutside(outsideRef.current);
  }, []);
  const comeBack = useCallback(() => lookOutside(false), [lookOutside]);
  // Another world, and Play, begin inside it.
  useEffect(() => { lookOutside(false); }, [projectId, playing, lookOutside]);

  const came = useRef(false);
  selectRef.current = (id, add, alone) => {
    const spot = outsideRef.current && pointer.current && viewRef.current?.groundAt(...pointer.current, false);
    came.current = Boolean(spot);
    if (spot) lookOutside(false, spot); else onSelect(id, add, alone);
  };
  // The click that brings the view back from outside selects nothing.
  grassRef.current = (spot) => { if (!came.current) onGrass(spot); };
  frameRef.current = onFrame;
  menuRef.current = onMenu;
  statsRef.current = onStats;
  restoredRef.current = onRestored;
  playEndedRef.current = onPlayEnded;
  pictureRef.current = onPicture;
  newWorldRef.current = newWorld;
  arrivedRef.current = onArrived;

  lowerRef.current = ({ fps, level, settled, card }) => {
    if (quality === "auto") {
      const change = paceRef.current.watch(fps, level, settled, card);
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
      onGrass: (spot) => grassRef.current(spot),
      onFrame: (ids, add) => frameRef.current(ids, add),
      onTurned: (facing) => ballRef.current?.(facing),
      onPosed: (from, to) => posedRef.current(from, to),
      onNote: setNote,
      onRestored: () => restoredRef.current(),
      onMenu: (spot) => menuRef.current(spot),
      onStroke: (path) => brushRef.current?.onStroke(path),
      onStats: (value) => {
        statsRef.current(value);
        lowerRef.current(value);
        setDrawn(value.triangles > 0 && !view.isArriving());
      },
      onLoading: setLoading,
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
  const still = useStandsStill();
  // Before the next picture is drawn, not after it.
  useLayoutEffect(() => { viewRef.current?.hold(still); }, [still, drawing]);
  useEffect(() => { viewRef.current?.setWorldLook(playing ? "finished" : look); }, [look, playing, drawing]);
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
    if (!preview || !projectId || !drawn || selected.length || playing || look !== "finished" || shown !== preview || hasChosenPicture(projectId)) return;
    const timer = window.setTimeout(async () => {
      const picture = await viewRef.current?.picture();
      if (picture) pictureRef.current(projectId, picture);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [preview, shown, projectId, drawn, selected, playing, look]);

  /** Makes a file of the world as it was made, also while a part of it is hidden from view. */
  const whole = async (make: (view: SceneView) => Promise<Blob>): Promise<Blob> => {
    const view = viewRef.current;
    if (!view) throw new Error("The 3D view isn't ready.");
    if (!preview || !shown || shown === preview) return make(view);
    view.load(preview);
    try { return await make(view); } finally { view.load(shown); }
  };

  useImperativeHandle(ref, () => ({
    focus: (ids: string | string[]) => viewRef.current?.focus(ids),
    regard: (id: string, part: "face" | "body") => viewRef.current?.regard(id, part),
    startPlay: (meet) => {
      if (preview && shown !== preview) viewRef.current?.load(preview);
      const started = viewRef.current?.startPlay(meet) ?? false;
      if (!started && shown && shown !== preview) viewRef.current?.load(shown);
      if (started) hostRef.current?.focus();
      return started;
    },
    stopPlay: () => {
      viewRef.current?.stopPlay();
      if (shown && shown !== preview) viewRef.current?.load(shown);
    },
    lookedAt: () => viewRef.current?.lookedAt() ?? [0, 0],
    lookedFrom: () => viewRef.current?.lookedFrom(),
    playStart: () => viewRef.current?.playStart() ?? null,
    portrait: (object) => viewRef.current?.portrait(object) ?? null,
    cameBack: async (first, back) => viewRef.current?.cameBack(first, back) ?? Promise.reject(new Error("The 3D view isn't ready.")),
    surfaceLook: async (settings, wide, tall) => viewRef.current?.surfaceLook(settings, wide, tall) ?? null,
    inspect: async (object) => (await viewRef.current?.inspect(object)) ?? null,
    meet: async (object) => (await viewRef.current?.meet(object)) ?? null,
    packThing: (object) => viewRef.current?.packThing(object) ?? Promise.reject(new Error("The 3D view isn't ready.")),
    modelFile: (object, side) => viewRef.current?.modelFile(object, side) ?? Promise.reject(new Error("The 3D view isn't ready.")),
    workbench: (...args) => viewRef.current?.workbench(...args) ?? null,
    look: (side) => {
      if (side === "world") { lookOutside(!outsideRef.current); return; }
      lookOutside(false);
      if (side === "first") viewRef.current?.frameWorld(); else viewRef.current?.viewFrom(side);
    },
    goTo: (spot, far) => viewRef.current?.goTo(spot, far),
    showView: (view) => { lookOutside(false); viewRef.current?.showView(view); },
    groundAt: (x, z) => (preview ? groundHeight(preview.terrain, x, z) : 0),
    pointedAt: () => {
      const spot = pointer.current && viewRef.current?.groundAt(...pointer.current, false);
      return spot ? [spot[0], spot[2]] : viewRef.current?.lookedAt() ?? [0, 0];
    },
    exportModel: (side) => whole((view) => view.exportModel(side)),
    exportPack: (title, only, side) => (only ? viewRef.current?.exportPack(title, only) ?? Promise.reject(new Error("The 3D view isn't ready.")) : whole((view) => view.exportPack(title, undefined, side))),
    exportUnreal: (title, side) => whole((view) => view.exportUnreal(title, side)),
    exportObject: (id: string) => viewRef.current?.exportObject(id) ?? Promise.reject(new Error("The 3D view isn't ready.")),
    canReach: (id: string) => viewRef.current?.canReach(id) ?? false,
    tryOut: (change) => viewRef.current?.tryOut(change),
    tryObject: (object) => viewRef.current?.tryObject(object),
    measure: () => viewRef.current?.measure() ?? Promise.resolve(null),
    findCosts: () => viewRef.current?.findCosts() ?? Promise.resolve(null),
    showField: (shown, pulled) => viewRef.current?.showField(shown, pulled ?? null),
    fieldViews: (enemy, friend) => viewRef.current?.fieldViews(enemy, friend),
    setBrush: (brush) => {
      brushRef.current = brush;
      viewRef.current?.setBrush(brush);
      viewRef.current?.carry(brush?.thing ?? null);
    },
    carriedTurn: () => viewRef.current?.carriedTurn() ?? 0,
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
      <div ref={hostRef} className="viewport__canvas viewport-host" data-playing={playing} data-still={still} role="application" tabIndex={preview ? 0 : -1}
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

      {preview && loading && <LoadingWorld loading={loading} />}
      {preview && arriving && !playing && <ArrivalSteps parts={arrivalParts(preview)} now={arriving} />}

      {preview && !arriving && !playing && <TransformBar steps={settings} mode={mode} snap={snap} note={note} onMode={setMode} onSnap={setSnap} />}
      {preview && !arriving && !playing && onWelcomed && <FirstSteps picked={selected.length > 0} onClose={onWelcomed} />}

      {preview && !playing && (
        <div className="viewport__corner">
          <AxisBall facing={getFacing} turned={ballRef} onLook={(side) => viewRef.current?.viewFrom(side)} onTurn={(across, down) => viewRef.current?.turnBy(across, down)} />
          <div className="viewport__tools" role="toolbar" aria-label="Camera" aria-orientation="vertical">
            <IconButton label={`Whole world (${KEYS.world})`} tip="left" aria-pressed={outside} disabled={Boolean(arriving)} onClick={() => lookOutside(!outside)}><MapIcon size={16} /></IconButton>
            <IconButton label="Back to the first view" tip="left" onClick={() => { lookOutside(false); viewRef.current?.frameWorld(); }}><Reset size={16} /></IconButton>
            <IconButton label="Turn slowly" tip="left" aria-pressed={orbiting}
              onClick={() => setOrbiting(viewRef.current?.toggleAutoRotate() ?? false)}><Orbit size={16} /></IconButton>
            <Views views={preview.views ?? []} busy={busy} here={() => viewRef.current?.hereNow() ?? null}
              onGo={(view) => { lookOutside(false); viewRef.current?.showView(view); }} onChange={async (views) => Boolean(await edit({ type: "set_views", views }))} />
            <Menu label="How the world is drawn" icon items={LOOKS.map(({ look: one, ...item }) => ({ ...item, checked: look === one, onSelect: () => setLook(one) }))}><Wireframe size={16} /></Menu>
          </div>
        </div>
      )}

      {outside && preview && !playing && <WholeWorld view={getView} preview={preview} onLeave={comeBack} />}

      {playing && preview && projectId && (
        <PlayScreen view={getView} preview={preview} projectId={projectId} look={settings.look} onLook={(look) => onSettings({ ...settings, look })} onPicture={onPicture} onProject={onPlayChange} onLeave={onExitPlay} />
      )}
    </div>
  );
});
