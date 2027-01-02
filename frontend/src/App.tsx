import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, chatStream, generateStream, Refused, togetherStream } from "./api";
import { PRESETS } from "./lib/presets";
import { number } from "./lib/format";
import { checkForUpdate } from "./lib/releases";
import { studioWindow, useUpdates } from "./lib/studioWindow";
import { initialStages, mergeStage, saying } from "./lib/stages";
import { standStill } from "./lib/stillWorld";
import { compareAi, type CompareStep } from "./lib/aiCompare";
import type { ChatTurn, Place, Preview, Project, ProjectSummary, SceneObject, StageRow, StreamEvent, SystemInfo, Together } from "./types";
import type { EditCommand, EditScene } from "./lib/edits";
import { readPanels, savePanels, type Panels } from "./lib/panels";
import { readRoute, routeHash, type Route } from "./lib/route";
import { cameBack, roofCovers, wallsCover, withPictures } from "./lib/surfaceFiles";
import { GROUNDS } from "./lib/surfaces";
import { sceneHas } from "./lib/sceneObjects";
import { KEYS } from "./lib/shortcuts";
import { readSettings, saveSettings, type Settings } from "./lib/settings";
import { addables, addCommand, type Addable, copiesOf, createdThings, wish } from "./lib/starters";
import { readPartTalk, type PartAsk } from "./lib/partTalk";
import { stepAsked } from "./lib/undoWords";
import { copyOf, groundEdits, pasteEdits, type Copied } from "./lib/clipboard";
import { groundHeight } from "./viewport/playWorld";
import { onSolidGround } from "./viewport/ground/pads";
import { copyEdits } from "./viewport/poses";
import { QUALITY_NAMES, savedChoice, saveChoice, type QualityChoice, type QualityLevel } from "./viewport/quality";
import { fileName, saveFile } from "./lib/saveFile";
import type { MenuSpot, ViewportStats } from "./viewport/SceneView";
import type { ViewportHandle, WorldBrush } from "./components/Viewport";
import { ExportDialog } from "./components/ExportDialog";
import { Dock } from "./components/Dock";
import { GenerationProgress } from "./components/GenerationProgress";
import { GrassEditor } from "./components/GrassEditor";
import { Alert, Tower, X } from "./components/Icons";
import { LocalAiCard } from "./components/LocalAiCard";
import { MaterialEditor } from "./components/MaterialEditor";
import { firstStepsSeen, rememberFirstSteps } from "./lib/firstSteps";
import { Finder } from "./components/Finder";
import type { Saving } from "./components/SavedState";
import { findables } from "./lib/studioActions";
import { skyOf } from "./lib/skies";
import { SettingsDialog, type SettingsTab } from "./components/SettingsDialog";
import { Home } from "./components/home/Home";
import { useFloors } from "./components/maps/useFloors";
import { PromptBar, type PendingChat } from "./components/PromptBar";
import { ToolStrip, toolLabel } from "./components/ToolStrip";
import { SlimBar, TopBar } from "./components/TopBar";
import { AssetWindow } from "./components/AssetWindow";
import { DesignPicker } from "./components/DesignPicker";
import { designsOf, madeHow, shownOf, spellOf } from "./lib/designs";
import { playDesign } from "./viewport/magic/reels";
import { PlaceBar } from "./components/PlaceBar";
import { DetailsPanel } from "./components/panels/DetailsPanel";
import { LibraryPanel } from "./components/panels/LibraryPanel";
import { ObjectsPanel } from "./components/panels/ObjectsPanel";
import { PlantsPanel } from "./components/panels/PlantsPanel";
import { ManyPanel } from "./components/panels/ManyPanel";
import { SelectionPanel } from "./components/panels/SelectionPanel";
import { SkyPanel } from "./components/panels/SkyPanel";
import { SoundPanel } from "./components/panels/SoundPanel";
import { TakeModelFurther } from "./components/TakeModelFurther";
import type { FurtherSurface } from "./components/TakeSurfaceFurther";
import type { FieldPulled, FieldShown } from "./engine/fields";
import { SpellsPanel } from "./components/panels/SpellsPanel";
import { WaterPanel } from "./components/panels/WaterPanel";
import { supportsLocalAi } from "./lib/localAi";
import { Button, IconButton } from "./ui/Button";
import { ContextMenu, type Action } from "./ui/ContextMenu";
import "./App.css";

// three.js and the viewport load in their own chunk, so the studio's first
// download stays small and the page draws while the 3D engine arrives.
const ModelEditor = lazy(() => import("./components/ModelEditor").then((module) => ({ default: module.ModelEditor })));
const Viewport = lazy(() => import("./components/Viewport").then((module) => ({ default: module.Viewport })));

/** The most objects one change can hold. */
const MOST_SELECTED = 50;
const NOTHING: ReadonlySet<string> = new Set();

const EMPTY_STATS: ViewportStats = { fps: 0, triangles: 0, calls: 0, objects: 0, card: "", level: "high", settled: false };

const fromWords = (project: Project, words: string) => (onEvent: (event: StreamEvent) => void, signal: AbortSignal) => generateStream(project.id, words, onEvent, signal);

export default function App() {
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [newRelease, setNewRelease] = useState<string | null>(null);
  const news = useUpdates();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [saved, setProject] = useState<Project | null>(null);
  // Buildings and what stands around them, on the level ground that is drawn for them.
  const project = useMemo(() => saved?.preview ? { ...saved, preview: onSolidGround(saved.preview) } : saved, [saved]);
  const [selected, setSelected] = useState<string[]>([]);
  /** The one selected last: the chat and the panels are about it. */
  const selection = selected.at(-1) ?? null;
  const setSelection = useCallback((id: string | null) => setSelected(id ? [id] : []), []);
  /** The grass was clicked, so its settings show. A click that only lets go of something selected doesn't count. */
  const [grassy, setGrassy] = useState(false);
  /** Out of sight while someone works. Not part of the world, so it isn't saved. */
  const [hiding, setHiding] = useState<{ project?: string; ids: ReadonlySet<string> }>({ ids: NOTHING });
  const hidden = hiding.project === project?.id ? hiding.ids : NOTHING;
  const [copied, setCopied] = useState<Copied | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ground: MenuSpot["ground"]; thing: boolean } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  /** The object whose name is about to be typed. */
  const [naming, setNaming] = useState<string | null>(null);
  const forgetName = useCallback(() => setNaming(null), []);
  const [panels, setPanels] = useState<Panels>(() => readPanels(localStorage));
  const [settings, setSettings] = useState<Settings>(() => readSettings(localStorage));
  const [finding, setFinding] = useState(false);
  // The object whose model goes to another program.
  const [sending, setSending] = useState<SceneObject | null>(null);
  // The sound that an answer in the chat offered to take to another program, until its window closes.
  const [asked, setAsked] = useState<ChatTurn["further"] | null>(null);
  const [greeting, setGreeting] = useState(() => !firstStepsSeen(localStorage));
  const welcomed = useCallback(() => { rememberFirstSteps(localStorage); setGreeting(false); }, []);
  const [offered, setOffered] = useState<{ project: string; things: Addable[] } | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [route, setRoute] = useState<Route>(() => readRoute(window.location.hash));
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<void> } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingChat, setPendingChat] = useState<PendingChat | null>(null);
  // The spell that was just picked, for its panel to open.
  const [newSpell, setNewSpell] = useState<string | null>(null);
  // The message whose designs are being looked at.
  const [picking, setPicking] = useState<string | null>(null);
  /** A design that was picked, on its way to its place in the world. */
  const [picked, setPlacing] = useState<{ turn: string; design: string; thing: SceneObject } | null>(null);
  const [designProblem, setDesignProblem] = useState("");
  const [modelBusy, setModelBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stages, setStages] = useState<StageRow[]>(initialStages);
  const [headline, setHeadline] = useState(saying("parse"));
  const [notice, setNotice] = useState("");
  /** Whether the last change is kept, and what to send again when it isn't. */
  const [kept, setKept] = useState<{ state: Saving; again?: () => void }>({ state: "saved" });
  const [exporting, setExporting] = useState(false);
  /** One model that is looked at by itself, and what puts it in the world if it isn't there. */
  /** The model that is being changed, and whether it stands in the world. */
  const [editing, setEditing] = useState<{ thing: SceneObject; placed: boolean } | null>(null);
  /** Goes up when something was added to the library from outside its panel. */
  const [libraryAt, setLibraryAt] = useState(0);
  const [closely, setClosely] = useState<{ thing: SceneObject; add?: string } | null>(null);
  const [stats, setStats] = useState<ViewportStats>(EMPTY_STATS);
  /** The world that was just made, which appears part by part. */
  const [newWorld, setNewWorld] = useState<Preview | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<ViewportHandle>(null);
  const [quality, setQuality] = useState<QualityChoice>(savedChoice);
  /** Goes up when the world has to be drawn again at another quality. */
  const [drawing, setDrawing] = useState(0);
  const editQueue = useRef<Promise<unknown>>(Promise.resolve());
  const saving = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const installedVersion = system?.app.version;

  useEffect(() => {
    if (!installedVersion || studioWindow) return; // The Windows app looks by itself.
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    void checkForUpdate(installedVersion, controller.signal).then((release) => {
      if (!controller.signal.aborted) setNewRelease(release);
    });
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [installedVersion]);

  const updated = news?.state === "updated" ? news.installed : null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the window says it once, when the studio opens
    if (updated) setNotice(`All Floors AI is now version ${updated}.`);
  }, [updated]);

  // A notice says what just happened, then gets out of the way.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => { setNotice(""); setUndo(null); }, undo ? 10_000 : 6000);
    return () => window.clearTimeout(timer);
  }, [notice, undo]);

  const show = useCallback((change: Partial<Panels>) => {
    setPanels((current) => {
      const next = { ...current, ...change };
      savePanels(localStorage, next);
      return next;
    });
  }, []);

  const selectedObjects = useMemo(
    () => project?.preview?.objects.filter((object) => selected.includes(object.id)) ?? [],
    [project, selected],
  );
  const selectedObject = selectedObjects.length === 1 ? selectedObjects[0] : null;
  const yours = useMemo(() => {
    const { terrain, terrain_material: ground, objects = [] } = project?.preview ?? {};
    return cameBack([...objects.flatMap((one) => [{ material: one.material, covers: wallsCover(one) }, { material: one.roof_material, covers: roofCovers(one) }]),
      ...(terrain ? [{ material: ground, covers: [terrain.size_m, terrain.size_m] as [number, number] }] : [])]);
  }, [project]);
  const designs = designsOf(project, picking);
  // Another world or Play puts it away.
  // Four golems under fire, or four enemies, are enough to draw. The world behind them waits.
  const casting = ["spell", "enemy"].includes(designs?.designs?.kind ?? "") && !playing;
  useEffect(() => {
    if (!casting) return;
    let done = () => {};
    void standStill(() => new Promise<void>((over) => { done = over; }));
    return () => done();
  }, [casting]);
  const placing = picked && !playing && designsOf(project, picked.turn) ? picked : null;

  const restoreEditHistory = useCallback(async (cursor: number) => {
    if (!project || busy) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const restored = await api.restoreEditHistory(project.id, cursor);
      setProject(restored);
      setSelected((ids) => ids.filter((id) => sceneHas(restored, id)));
      const list = await api.projects();
      setProjects(list.projects);
      setNotice(cursor < (project.edit_history?.cursor ?? 0) ? "Undone." : "Redone.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore the scene.");
    } finally {
      setBusy(false);
    }
  }, [project, busy]);

  useEffect(() => {
    const onHistoryKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat ||
          (target instanceof HTMLElement && target.closest("input, textarea, [contenteditable=true]"))) return;
      const history = project?.edit_history;
      if (!history || busy) return;
      const key = event.key.toLowerCase();
      const next = key === "z" && !event.shiftKey ? history.cursor - 1
        : key === "y" || (key === "z" && event.shiftKey) ? history.cursor + 1 : -1;
      if (next < 0 || next > history.entries.length) return;
      event.preventDefault();
      void restoreEditHistory(next);
    };
    window.addEventListener("keydown", onHistoryKey);
    return () => window.removeEventListener("keydown", onHistoryKey);
  }, [project, busy, restoreEditHistory]);

  const refreshProjects = async (): Promise<ProjectSummary[]> => {
    const list = await api.projects();
    setProjects(list.projects);
    return list.projects;
  };

  const pickQuality = useCallback((choice: QualityChoice) => {
    saveChoice(choice);
    setQuality(choice);
    setDrawing((times) => times + 1);
  }, []);
  const redraw = useCallback(() => setDrawing((times) => times + 1), []);
  const lowered = useCallback((level: QualityLevel) => {
    setDrawing((times) => times + 1);
    setNotice(`This world was slow to draw, so the picture quality is now ${QUALITY_NAMES[level]}. You can change it in Settings.`);
  }, []);
  const measure = useCallback(() => viewportRef.current?.measure() ?? Promise.resolve(null), []);
  const findCosts = useCallback(() => viewportRef.current?.findCosts() ?? Promise.resolve(null), []);

  const lookedAt = useCallback(() => viewportRef.current?.lookedAt() ?? [0, 0] as [number, number], []);
  const drawSurfaceLook = useCallback<FurtherSurface["look"]>((material, wide, tall) => viewportRef.current?.surfaceLook(material, wide, tall) ?? Promise.resolve(null), []);
  const drawPortrait = useCallback((thing: SceneObject) => viewportRef.current?.portrait(thing) ?? null, []);
  const viewNow = useCallback(() => viewportRef.current, []);
  /** The model of something as a small file, for the practice ground of an enemy. */
  const modelFile = useCallback((thing: SceneObject) => viewportRef.current?.modelFile(thing, 512) ?? Promise.reject(new Error("The world isn't here yet.")), []);
  const inspect = useCallback(async (thing: SceneObject) => (await viewportRef.current?.inspect(thing)) ?? null, []);
  const tryOut = useCallback((change: Partial<Preview> | null) => viewportRef.current?.tryOut(change), []);
  const canReach = useCallback((id: string) => viewportRef.current?.canReach(id) ?? false, []);
  const showField = useCallback((shown: FieldShown | null, pulled?: FieldPulled) => viewportRef.current?.showField(shown, pulled), []);
  const fieldViews = useCallback((enemy: HTMLCanvasElement, friend: HTMLCanvasElement) => viewportRef.current?.fieldViews(enemy, friend), []);
  const setBrush = useCallback((brush: WorldBrush | null) => viewportRef.current?.setBrush(brush), []);

  const go = (next: Route) => {
    if (window.location.hash !== routeHash(next)) window.location.hash = routeHash(next);
    setRoute(next);
  };

  const openWorld = useCallback(async (id: string) => {
    setSelection(null);
    setAsked(null);
    setPrompt("");
    setNotice("");
    setKept({ state: "saved" });
    try {
      setProject(await api.project(id));
    } catch (cause) {
      setProject(null);
      window.location.hash = routeHash({ view: "home" });
      setError(cause instanceof Error ? cause.message : "Could not open the world.");
    }
  }, [setSelection]);

  // The address decides what's open, so Back, Forward and reload all work.
  useEffect(() => {
    const onHash = () => {
      viewportRef.current?.stopPlay();
      setPlaying(false);
      setRoute(readRoute(window.location.hash));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // When a page or a mode goes away with the button that had the focus, the keyboard goes on from the new one.
  const page = `${route.view} ${playing}`;
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) mainRef.current?.focus();
  }, [page]);

  const wanted = route.view === "world" ? route.id : null;
  const opened = project?.id ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading follows the address
    if (wanted && wanted !== opened) void openWorld(wanted);
  }, [wanted, opened, openWorld]);

  // A world that was made or changed in another window is there when somebody comes home.
  const atHome = route.view === "home";
  useEffect(() => {
    if (!atHome) return;
    let active = true;
    api.projects().then((list) => { if (active) setProjects(list.projects); }, () => {});
    return () => { active = false; };
  }, [atHome]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [sys, list] = await Promise.all([api.system(), api.projects()]);
        if (!active) return;
        setSystem(sys);
        setProjects(list.projects);
        setConnected(true);
      } catch (cause) {
        if (!active) return;
        setConnected(false);
        setError(
          cause instanceof Error
            ? `Cannot reach the local backend: ${cause.message}`
            : "Cannot reach the local backend.",
        );
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const next = await api.system();
        if (active) {
          setSystem(next);
          setConnected(true);
        }
      } catch {
        if (active) setConnected(false);
      }
    };
    const timer = window.setInterval(refresh, 7000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // The backend answers before its first GPU reading is in (nvidia-smi takes about
  // 0.6 s). Ask again in 1.5 s instead of waiting for the next 7 s poll.
  useEffect(() => {
    if (!system?.hardware.measuring) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const next = await api.system();
        if (active) setSystem(next);
      } catch {
        // The 7 s poll reports a lost connection.
      }
    }, 1500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [system]);

  useEffect(() => {
    document.title = project && route.view === "world" ? `${project.name} · All Floors AI` : "All Floors AI";
  }, [project, route]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setError(null);
        // In Play, Esc opens the menu of PlayScreen.
        if (!playing) { setSelection(null); setGrassy(false); }
      } else if (event.key.toLowerCase() === "f" && selection && !playing && !event.ctrlKey && !event.metaKey &&
        !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))) {
        viewportRef.current?.focus(selection);
      } else if (event.key.toLowerCase() === "m" && !playing && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat && !document.querySelector("dialog[open]") &&
        !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))) {
        viewportRef.current?.look("world");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, playing, setSelection]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function deleteProject(id: string) {
    const name = projects.find((item) => item.id === id)?.name ?? "the world";
    try {
      await api.deleteProject(id);
      if (project?.id === id) setProject(null);
      await refreshProjects();
      setNotice(`Deleted ${name}.`);
      setUndo({ label: "Undo", run: async () => {
        await api.restoreProject(id);
        await refreshProjects();
        setNotice(`${name} is back.`);
      } });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the world.");
    }
  }

  async function renameProject(id: string, name: string) {
    try {
      const renamed = await api.renameProject(id, name);
      setProject((current) => (current?.id === id ? renamed : current));
      await refreshProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not rename the world.");
    }
  }

  async function duplicateProject(id: string) {
    try {
      const copy = await api.duplicateProject(id);
      await refreshProjects();
      setNotice(`Made ${copy.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not copy the world.");
    }
  }

  async function openNew(make: () => Promise<Project>, failed: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const opened = await make();
      await refreshProjects();
      go({ view: "world", id: opened.id });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      setBusy(false);
    }
  }
  const openFile = (file: File) => openNew(() => api.openWorld(file), "The world file could not be opened.");

  async function downloadObject(object: SceneObject, forGames: boolean) {
    const view = viewportRef.current;
    try {
      const file = forGames ? await view?.exportPack(object.label, object.id) : await view?.exportObject(object.id);
      if (file) saveFile(file, `${fileName(object.label, "object")}${forGames ? "-models.zip" : ".glb"}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The file could not be made."); }
  }

  async function saveThing(thing: SceneObject) {
    const file = await viewportRef.current?.packThing(thing);
    if (file) saveFile(file, `${fileName(thing.label, "object")}-models.zip`);
  }

  const savePicture = useCallback((id: string, picture: Blob) => {
    // Only the home screen shows it, so a failed save is not worth a message.
    api.savePicture(id, picture).then(({ picture_at }) => setProjects((current) =>
      current.map((item) => (item.id === id ? { ...item, picture_at } : item)))).catch(() => undefined);
  }, []);

  /** Makes a world, step by step. `make` starts the work and passes on what it says. */
  async function runGeneration(make: (onEvent: (event: StreamEvent) => void, signal: AbortSignal) => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setStages(initialStages());
    setHeadline(saying("parse"));
    setNotice("");
    const controller = new AbortController();
    abortRef.current = controller;
    const outcome: { project: Project | null; failed: boolean } = { project: null, failed: false };

    try {
      await standStill(() => make(
        (event) => {
          if (event.event === "stage") {
            setStages((current) => mergeStage(current, event));
            if (event.status === "running") setHeadline(saying(event.stage));
          } else if (event.event === "result") {
            outcome.project = event.project;
            // The world has to be there before the address asks for it, or it would be loaded a second time.
            flushSync(() => {
              setProject(event.project);
              setNewWorld(event.project.preview);
            });
            setSelection(null);
            setPrompt("");
            go({ view: "world", id: event.project.id });
          } else {
            outcome.failed = true;
            setError(event.message);
          }
        },
        controller.signal,
      ));
      if (outcome.project) {
        await refreshProjects();
      } else if (!controller.signal.aborted && !outcome.failed) {
        throw new Error("It stopped before the world was made. Your words are still here, so try again.");
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "The world could not be made. Try again.");
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      api.system().then(setSystem).catch(() => undefined);
    }
    return outcome.project !== null;
  }

  /** Makes a world in a project of its own, so nothing saved is ever overwritten. */
  async function generate(request: string) {
    const text = request.trim();
    if (busy) return;
    if (text.length < 8) {
      setError("Say a little more about the world, in at least a few words.");
      return;
    }
    let made: Project;
    try {
      made = await api.createProject();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a project.");
      return;
    }
    if (!await runGeneration(fromWords(made, text))) {
      // Leave no empty world behind, and keep the words so they can try again.
      setPrompt(text);
      await api.deleteProject(made.id).catch(() => undefined);
    }
  }

  async function handleRebuild() {
    if (!project || busy) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const rebuilt = await api.rebuild(project.id);
      setProject(rebuilt);
      await refreshProjects();
      setNotice("Rebuilt from its plan.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Rebuild failed.");
    } finally {
      setBusy(false);
    }
  }

  /** Goes to what was just made. Somebody alone stands in front of the camera, with everything that can be changed about them beside it. */
  function showMade(next: Project, made: string[]) {
    const [only] = made;
    if (made.length === 1 && next.preview?.objects.find(({ id }) => id === only)?.kind === "person") {
      setSelection(only);
      viewportRef.current?.regard(only, "body");
    } else if (made.length) viewportRef.current?.focus(made);
  }

  async function moreDesigns(turn: string, wish: { like?: string; answer?: string }) {
    if (!project || busy) return;
    setBusy(true);
    setDesignProblem("");
    try {
      setProject((await api.moreDesigns(project.id, turn, wish)).project);
    } catch (cause) {
      setDesignProblem(cause instanceof Error ? cause.message : "More designs could not be made.");
    } finally {
      setBusy(false);
    }
  }

  /** Puts a design in the world. One whose place nobody said is carried to it by hand first. */
  async function pickDesign(turn: string, design: string, spot?: { at: [number, number]; turn: number }) {
    if (!project || busy) return;
    const { designs: kept } = designsOf(project, turn) ?? {}, offer = kept?.rounds.flatMap((round) => round.designs).find(({ id }) => id === design);
    if (!spot && offer?.thing && !kept?.where && !(kept?.placed && sceneHas(project, kept.placed))) {
      setPicking(null);
      setSelection(null);
      setPlacing({ turn, design, thing: shownOf(offer) });
      return;
    }
    setBusy(true);
    setDesignProblem("");
    try {
      const { project: next } = await api.pickDesign(project.id, turn, design, viewportRef.current?.lookedAt(), spot, offer?.spell ? viewportRef.current?.playStart() ?? undefined : undefined);
      const changes = next.chat_messages?.find(({ id }) => id === turn)?.changes ?? [], spell = changes.find(({ spell_id }) => spell_id)?.spell_id;
      if (spell) {
        // A spell has no place in the world. It opens where everything about it can be changed.
        flushSync(() => { setProject(next); setPicking(null); setNewSpell(spell); });
        show({ tool: "spells" });
        return;
      }
      const ids = changes.map(({ object_id }) => object_id).filter((id): id is string => Boolean(id));
      flushSync(() => { setProject(next); setPicking(null); setPlacing(null); });
      showMade(next, ids);
      // What was just made is the thing to change next, by hand and with words.
      if (ids.length === 1 && sceneHas(next, ids[0])) setSelection(ids[0]);
    } catch (cause) {
      const said = cause instanceof Error ? cause.message : "This design could not be added.";
      if (spot) setError(said); else setDesignProblem(said);
    } finally {
      setBusy(false);
    }
  }

  const placeAt = (at: [number, number]) => {
    if (placing) void pickDesign(placing.turn, placing.design, { at, turn: viewportRef.current?.carriedTurn() ?? 0 });
  };
  const placeRef = useRef(placeAt);
  useEffect(() => { placeRef.current = placeAt; });
  useEffect(() => {
    if (!placing) return;
    const [wide, , deep] = placing.thing.size;
    setBrush({ kind: "points", radius: Math.hypot(wide, deep) / 2, thing: placing.thing, onStroke: ([spot]) => placeRef.current(spot) });
    return () => setBrush(null);
  }, [placing, setBrush]);

  /** Leaves what was picked out of the world. It waits in Created, for any world. */
  async function keepPlacing() {
    if (!project || !placing) return;
    const { turn, design, thing } = placing;
    setPlacing(null);
    try {
      await api.keepDesign(project.id, turn, design);
      setLibraryAt((times) => times + 1);
      setNotice(`${thing.label} waits in Created, under Add.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "It could not be kept.");
    }
  }

  /** Turns the view to a floor, once the world it is in now is drawn. */
  function lookAt({ x, z, size_m }: Pick<Place, "x" | "z" | "size_m">) {
    window.setTimeout(() => viewportRef.current?.goTo([x, viewportRef.current.groundAt(x, z), z], size_m * 1.1), 50);
  }

  async function handleChat(message: string) {
    if (busy) return;
    if (!project?.preview) return;
    const step = stepAsked(message), history = project.edit_history, cursor = history?.cursor ?? 0;
    if (step) {
      if (cursor + step < 0 || cursor + step > (history?.entries.length ?? 0)) setNotice(step < 0 ? "There is nothing to undo." : "There is nothing to redo.");
      else await restoreEditHistory(cursor + step);
      return;
    }
    setBusy(true);
    setError(null);
    setPendingChat({ message, progress: "Reading your words…" });
    let finished = false;
    const controller = abortRef.current = new AbortController();
    // Finding it takes a moment, and only a spell needs an enemy near the start.
    const playFrom = /spell|magic|attack|cast|shard|enem|fireball|meteor|rocks?\b|boulder|lightning|thunder/i.test(message) ? viewportRef.current?.playStart() ?? undefined : undefined;
    try {
      const part = selectedObject && !["person", "building", "tree"].includes(selectedObject.kind) ? readPartTalk(message) : null;
      if (part && await changePart(selectedObject!, part, message)) return;
      await standStill(() => chatStream(project.id, message, selection, viewportRef.current?.lookedAt(), playFrom, viewportRef.current?.lookedFrom(), (event) => {
        if (event.event === "stage") {
          setPendingChat({ message, progress: event.message });
        } else if (event.event === "result") {
          finished = true;
          const turn = event.project.chat_messages?.at(-1), made = event.project.preview?.objects.filter((object) => !sceneHas(project, object.id)).map(({ id }) => id) ?? [];
          const joined = event.project.preview?.floors?.find((floor) => event.changes.some((change) => change.type === "bring_floor" && change.floor === floor.number));
          flushSync(() => setProject(event.project));
          if (selection && !sceneHas(event.project, selection)) setSelection(null);
          // A bridge that is there already doesn't keep the house it leads to from being picked.
          if (turn?.designs && !turn.designs.placed) setPicking(turn.id);
          // Something new is worth seeing, wherever the person was looking.
          else if (joined) lookAt(joined);
          else showMade(event.project, made);
        } else {
          finished = true;
          if (event.project) setProject(event.project);
          else setError(event.message);
        }
      }, controller.signal));
      if (!finished) throw new Error("It stopped before the change was made. Try again.");
      // The change is made, so nobody waits for the home screen's list, and an Undo pressed right away counts.
      refreshProjects().catch(() => undefined);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "The change could not be made. Try again.");
      else {
        // The words come back, to say them another way. What was made in the last moment is kept, and Undo takes it back.
        setPrompt((now) => now || message);
        await api.project(project.id).then(setProject).catch(() => undefined);
      }
    } finally {
      abortRef.current = null;
      setPendingChat(null);
      setBusy(false);
      api.system().then(setSystem).catch(() => undefined);
    }
  }

  /** Changes a part of a model by words. False leaves the message to the rest of the chat. */
  async function changePart(thing: SceneObject, ask: PartAsk, message: string): Promise<boolean> {
    const file = await viewportRef.current?.modelFile(thing);
    if (!project || !file) return false;
    const [{ openDraft }, { doPartTalk }, { writeDraft }] = await Promise.all([import("./viewport/editor/draft"), import("./viewport/editor/talk"), import("./viewport/editor/write")]);
    const model = await openDraft(await file.arrayBuffer()).catch(() => null);
    // Something in one piece is the thing itself, which the chat knows how to change.
    if (!model || model.draft.length < 2) return false;
    const answer = doPartTalk(model.draft, ask, thing.label);
    if ("missing" in answer) {
      if (ask.ours) setError(answer.missing);
      return ask.ours;
    }
    const changed = new Blob([writeDraft(model.source, answer.draft, thing.label)], { type: "model/gltf-binary" });
    const result = await api.bringBack(project.id, thing.id, changed, false, true, { message, reply: answer.reply });
    flushSync(() => setProject(result.project));
    await refreshProjects();
    return true;
  }

  async function handleLoadModel() {
    setModelBusy(true);
    setError(null);
    setNotice("");
    try {
      await api.loadModel();
      const next = await api.system();
      setSystem(next);
      setNotice("Local AI is ready.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the model.");
      api.system().then(setSystem).catch(() => undefined);
    } finally {
      setModelBusy(false);
    }
  }

  /** Flies through this world with the local AI loaded and without it. */
  async function handleCompare(step: (step: CompareStep) => void) {
    if (busy || modelBusy) return null;
    setModelBusy(true);
    setError(null);
    try {
      return await compareAi({ loaded: system?.model.state === "ready", load: api.loadModel, unload: api.unloadModel, measure, step });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The two flights couldn't be compared. Try again.");
      return null;
    } finally {
      setModelBusy(false);
      api.system().then(setSystem).catch(() => undefined);
    }
  }

  async function handleUnloadModel() {
    setModelBusy(true);
    try {
      await api.unloadModel();
      const next = await api.system();
      setSystem(next);
      setNotice("Local AI is off and its memory is free.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not unload the model.");
    } finally {
      setModelBusy(false);
    }
  }

  const floors = useFloors({
    project: route.view === "world" && project?.id === route.id ? project : null, projects, open: panels.tool === "maps", busy, refresh: refreshProjects,
    run: async (work) => {
      setBusy(true);
      setError(null);
      try { await work(); } catch (cause) { setError(cause instanceof Error ? cause.message : "That didn't work. Try again."); } finally { setBusy(false); }
    },
    show: (next) => { setProject(next); setSelected((ids) => ids.filter((id) => sceneHas(next, id))); },
    say: setNotice, goTo: (id) => go({ view: "world", id }), rename: renameProject, remove: (id) => void deleteProject(id),
    make: (floor, words) => {
      setProject(floor);
      go({ view: "world", id: floor.id });
      void runGeneration(fromWords(floor, words)).then((done) => { if (!done) setPrompt(words); });
    },
    lookAt,
  });

  const queue = (commands: EditCommand[], near?: [number, number]) => {
    if (!project || (busy && !saving.current)) return Promise.resolve(null);
    // One after the other, so letting go of a slider while the last change is being saved loses nothing.
    const next = editQueue.current.then(() => save(project.id, commands, near));
    editQueue.current = next;
    return next;
  };
  /** Applies changes as one undo step and shows the result. */
  const edit: EditScene = (...commands) => queue(commands);
  /** Puts something new where it makes sense, near what the view looks at. */
  const addThing = (id: string) => void queue([addCommand(id, [0, 0, 0])], lookedAt());

  const save = (projectId: string, commands: EditCommand[], near?: [number, number]) => settle(() => api.edit(projectId, commands, near), () => void queue(commands, near));
  /** Puts a changed model where the old one stands. */
  const bringBack = (id: string, file: File, every: boolean, exact = false, version?: { version: string; program: string }) => {
    if (!project || (busy && !saving.current)) return Promise.resolve(false);
    const next = editQueue.current.then(() => settle(() => api.bringBack(project.id, id, file, every, exact, version), () => void bringBack(id, file, every, exact, version)));
    editQueue.current = next;
    return next.then((done) => { if (done) setNotice("The changed model is in its place."); return Boolean(done); });
  };

  /** Shows what a change came to. `again` tries the same once more. */
  const settle = async (change: () => ReturnType<typeof api.edit>, again: () => void) => {
    saving.current = true;
    // Most changes are saved before anyone could notice, so the buttons only wait for slow ones.
    const slow = window.setTimeout(() => { setBusy(true); setKept({ state: "saving" }); }, 250);
    setError(null);
    try {
      const result = await change();
      setProject(result.project);
      setKept({ state: "saved" });
      const first = result.changes[0], here = (id?: string): id is string => Boolean(id) && sceneHas(result.project, id!);
      const changed = [...new Set(result.changes.map((item) => item.object_id).filter(here))];
      // What is new gets selected. A change to some of what is selected keeps the rest.
      setSelected((ids) => (changed.some((id) => !ids.includes(id)) ? changed : ids.filter(here)));
      void refreshProjects();
      return { objectId: first?.object_id, featureId: first?.feature_id };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      setKept(cause instanceof Refused ? { state: "saved" } : { state: "failed", again });
      return null;
    } finally {
      window.clearTimeout(slow);
      saving.current = false;
      setBusy(false);
    }
  };

  function change() {
    const message = prompt.trim();
    // A floor that is still empty gets its world from the first words.
    if (project && !project.preview) return void (message && runGeneration(fromWords(project, message)));
    setPrompt("");
    void handleChat(message);
  }

  function selectFramed(ids: string[], add: boolean) {
    const all = add ? [...new Set([...selected, ...ids])] : ids;
    if (all.length > MOST_SELECTED) setNotice(`That is ${all.length} things. You can select up to ${MOST_SELECTED}.`);
    setSelected(all.slice(0, MOST_SELECTED));
    if (all.length) show({ details: false });
  }

  function select(id: string | null, add = false, alone = false) {
    const group = !alone && !add && id ? project?.preview?.objects.find((object) => object.id === id)?.group_id : undefined;
    if (group) return selectFramed(project!.preview!.objects.filter((object) => object.group_id === group).map((object) => object.id), false);
    if (id && add) {
      if (!selected.includes(id) && selected.length >= MOST_SELECTED) setNotice(`You can select up to ${MOST_SELECTED} things.`);
      else setSelected(selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]);
    } else setSelection(id);
    if (!id) return;
    const isWater = !project?.preview?.objects.some((object) => object.id === id);
    if (isWater) show({ tool: "water" });
    else show({ details: false });
  }

  /** Selects what the words of an answer stand for. */
  function selectNamed(ids: string[]) {
    setSelected(ids);
    viewportRef.current?.focus(ids);
  }

  function selectListed(ids: string[], look: boolean) {
    if (ids.length > MOST_SELECTED) setNotice(`You can select up to ${MOST_SELECTED} things.`);
    setSelected(ids.slice(0, MOST_SELECTED));
    show({ details: false });
    if (look && ids.length) viewportRef.current?.focus(ids);
  }

  function hide(ids: string[], out: boolean) {
    setHiding({ project: project?.id, ids: new Set(out ? [...hidden, ...ids] : [...hidden].filter((id) => !ids.includes(id))) });
    if (out) setSelected((now) => now.filter((id) => !ids.includes(id)));
  }

  function duplicateSelected() {
    const terrain = project?.preview?.terrain;
    if (!terrain || !selectedObjects.length) return;
    void edit(...copyEdits(selectedObjects, (x, z) => groundHeight(terrain, x, z), terrain.size_m / 2));
  }

  function deleteSelected() {
    if (selectedObjects.length) void edit({ type: "delete_objects", object_ids: selectedObjects.map((object) => object.id) });
  }

  function changeSettings(next: Settings) {
    saveSettings(localStorage, next);
    setSettings(next);
  }

  // What can be added is only asked for when someone looks for it.
  const worldId = route.view === "world" ? project?.id : undefined;
  useEffect(() => {
    if (!finding || !worldId) return;
    let live = true;
    void Promise.all([api.starters(), api.assets(worldId), api.created()]).then(([{ starters }, { assets }, { created }]) => {
      if (live) setOffered({ project: worldId, things: [...createdThings(created), ...addables(starters, assets, [])] });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [finding, worldId]);

  useEffect(() => {
    if (playing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || document.querySelector("dialog[open]")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setFinding(true);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (kept.state === "saved" && worldId) setNotice("Everything is saved on this PC.");
        else kept.again?.();
        return;
      }
      const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select");
      const tab = (event.ctrlKey || event.metaKey) && event.key === "," ? "view" : event.key === "?" && !typing ? "shortcuts" : null;
      if (!tab) return;
      event.preventDefault();
      setSettingsTab(tab);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playing, kept, worldId]);

  useEffect(() => {
    if (!copied || playing || busy || route.view !== "world") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "v" || document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))) return;
      event.preventDefault();
      paste();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Every render, so the keys always act on what is selected now.
  useEffect(() => {
    if (!selectedObjects.length || playing || route.view !== "world") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))) return;
      if (event.key.toLowerCase() === "h" && !event.ctrlKey && !event.metaKey && !event.altKey) hide(selected, true);
      if (event.key === "F2" && selectedObject && !busy) { event.preventDefault(); rename(selectedObject.id); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && !window.getSelection()?.toString()) copySelected();
      const copy = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "d";
      if (!copy && event.key !== "Delete" && event.key !== "Backspace") return;
      event.preventDefault();
      if (copy) duplicateSelected(); else deleteSelected();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function copySelected() {
    const terrain = project?.preview?.terrain;
    if (!project || !terrain || !selectedObjects.length) return;
    setCopied(copyOf(project, selectedObjects, (x, z) => groundHeight(terrain, x, z)));
    setNotice(selectedObjects.length === 1 ? `Copied ${selectedObjects[0].label}.` : `Copied ${selectedObjects.length} things.`);
  }

  function paste(spot?: [number, number]) {
    const terrain = project?.preview?.terrain;
    if (!project || !terrain || !copied) return;
    void edit(...pasteEdits(copied, project.id, spot ?? viewportRef.current?.pointedAt() ?? [0, 0],
      (x, z) => groundHeight(terrain, x, z), terrain.size_m / 2));
  }

  function openMenu({ x, y, id, ground }: MenuSpot, ids = id ? [id] : []) {
    const objects = ids.filter((item) => project?.preview?.objects.some((object) => object.id === item)).slice(0, MOST_SELECTED);
    if (id && !objects.length) select(id);
    else if (objects.length && !objects.every((item) => selected.includes(item))) setSelected(objects);
    setMenu({ x, y, ground, thing: objects.length > 0 });
  }

  /** What a right-click offers. The actions work on what is selected. */
  function menuActions(): Action[][] {
    const terrain = project?.preview?.terrain;
    if (!menu || !terrain) return [];
    if (!menu.thing) {
      const spot = menu.ground;
      return [[
        { label: "Look here", disabled: !spot, run: () => { if (spot) viewportRef.current?.goTo(spot); } },
        { label: "Add something here", disabled: !spot, run: () => { if (spot) viewportRef.current?.goTo(spot); show({ tool: "library" }); } },
        { label: "Paste here", keys: KEYS.paste, disabled: !spot || !copied || busy, run: () => { if (spot) paste([spot[0], spot[2]]); } },
      ], hidden.size ? [{ label: "Show what is hidden", run: () => hide([...hidden], false) }] : []];
    }
    return thingActions();
  }

  function thingActions(): Action[][] {
    const terrain = project?.preview?.terrain;
    if (!terrain) return [];
    const one = selectedObject, down = groundEdits(selectedObjects, (x, z) => groundHeight(terrain, x, z));
    return [[
      { label: "Look at it", keys: KEYS.lookAt, run: () => viewportRef.current?.focus(selected[0]) },
      ...(one ? [{ label: "Rename", keys: KEYS.rename, disabled: busy, run: () => rename(one.id) }] : []),
      ...(one && one.kind !== "person" ? [{ label: "Edit the model", disabled: busy, run: () => setEditing({ thing: one, placed: true }) }, { label: "Look at the model", run: () => setClosely({ thing: one }) }] : []),
    ], [
      { label: "Copy", keys: KEYS.copy, run: copySelected },
      { label: "Duplicate", keys: KEYS.duplicate, disabled: busy, run: duplicateSelected },
    ], [
      { label: "Put on the ground", disabled: busy || !down.length, run: () => void edit(...down) },
      { label: "Hide", keys: KEYS.hide, run: () => hide(selected, true) },
    ], [{ label: "Delete", keys: KEYS.remove, danger: true, disabled: busy, run: deleteSelected }]];
  }

  function rename(id: string) {
    show({ details: false });
    setNaming(id);
  }

  /** Begins to play, in front of an enemy when somebody wants to meet it. */
  function startPlay(meet?: string) {
    if (viewportRef.current?.startPlay(meet)) setPlaying(true);
    else setError("There's nowhere to stand in this world. Try one with some dry, level ground.");
  }

  function togglePlay() {
    if (!playing) return startPlay();
    viewportRef.current?.stopPlay();
    setPlaying(false);
  }

  const refreshSystem = useCallback(() => {
    void api.system().then(setSystem).catch(() => undefined);
  }, []);

  if (booting) {
    return (
      <div className="app">
        <SlimBar />
        <div className="boot">
          <Tower size={56} />
          <h1 className="boot__name">All Floors AI</h1>
          <p className="boot__note" role="status">Opening your worlds…</p>
        </div>
      </div>
    );
  }

  const alert = (error || !connected) && (
    <div className="toast" role="alert">
      <Alert size={16} className="toast__mark" />
      {error ?? "The studio lost its local server. Start All Floors AI again."}
      {error && <IconButton label="Dismiss" tip="left" onClick={() => setError(null)}><X size={14} /></IconButton>}
    </div>
  );
  const topBar = (
    <TopBar system={system} project={route.view === "world" ? project : null} news={news} newRelease={newRelease} busy={busy}
      onPlay={togglePlay} onHome={() => go({ view: "home" })} onRestore={restoreEditHistory} onRename={renameProject}
      onDetails={(detailsTab) => show({ details: true, detailsTab })} onExport={() => setExporting(true)} onSettings={setSettingsTab} onFind={() => setFinding(true)}
      saving={kept.state} onSaveAgain={() => kept.again?.()} />
  );
  const shownProject = route.view === "world" ? project : null;
  const finder = finding && (
    <Finder onClose={() => setFinding(false)} things={findables({
      project: shownProject, projects, addable: offered?.project === shownProject?.id ? offered?.things ?? [] : [], busy, selected,
      hidden: hidden.size, selection: shownProject && selectedObjects.length ? thingActions().flat() : [],
      openWorld: (id) => go({ view: "world", id }), goHome: () => go({ view: "home" }), settings: setSettingsTab, play: togglePlay,
      exportWorld: () => setExporting(true), history: (step) => void restoreEditHistory((project?.edit_history?.cursor ?? 0) + step),
      tool: (tool) => show({ tool }), details: (detailsTab) => show({ details: true, detailsTab }), look: (side) => viewportRef.current?.look(side), showView: (view) => viewportRef.current?.showView(view),
      sky: (sky) => {
        if (!project?.preview) return;
        const track = skyOf(project.preview);
        void edit({ type: "set_atmosphere", track: { ...track, settings: { ...track.settings, ...sky } } });
      },
      add: (item) => void queue([addCommand(item.id, [0, 0, 0])], lookedAt()),
      pick: (id) => selectListed([id], true), showAll: () => hide([...hidden], false), grass: () => { setSelection(null); setGrassy(true); show({ details: false }); },
    })} />
  );
  const settingsWindow = settingsTab && (
    <SettingsDialog tab={settingsTab} onTab={setSettingsTab} settings={settings} onChange={changeSettings} system={system} news={news}
      quality={quality} level={project?.preview ? stats.level : undefined} onQuality={pickQuality}
      onGreet={() => { setGreeting(true); setSettingsTab(null); }} onClose={() => setSettingsTab(null)} />
  );

  // Offered over a world the person made. The window's menu opens it on the home screen too.
  const localAi = (
    <LocalAiCard
      madeWorld={Boolean(route.view === "world" && project?.preview && project.engine && project.engine.provider !== "bundled" && !busy)}
      supported={supportsLocalAi(system?.hardware.vram_total_mb)}
      hidden={playing}
      home={route.view === "home"}
      onInstalled={refreshSystem}
    />
  );

  if (route.view === "home") {
    return (
      <div className="app">
        {topBar}
        <Home mainRef={mainRef} projects={projects} presets={PRESETS} busy={busy} onStart={(text) => void generate(text)}
          onOpen={(id) => go({ view: "world", id })} onRename={renameProject} onDuplicate={duplicateProject} onDelete={deleteProject} onClearing={() => void openNew(api.openClearing, "The clearing could not be opened.")} onOpenFile={(file) => void openFile(file)}
          onTogether={(wish: Together) => { show({ tool: "maps" }); void runGeneration((onEvent, signal) => togetherStream(wish, onEvent, signal)); }}
          onNewFloor={(master) => { show({ tool: "maps" }); floors.startIn(master); go({ view: "world", id: master }); }}
          prompt={busy ? <GenerationProgress stages={stages} headline={headline} />
            : <PromptBar project={null} value={prompt} selected={null} pending={null} busy={false} notice=""
              onChange={setPrompt} onSubmit={() => void generate(prompt)} />} />
        {localAi}
        {settingsWindow}
        {finder}
        <div role="status">
          {notice && (
            <div className="toast toast--low">
              {notice}
              {undo && <Button kind="quiet" onClick={() => { const { run } = undo; setUndo(null); void run(); }}>{undo.label}</Button>}
            </div>
          )}
        </div>
        {alert}
      </div>
    );
  }

  const preview = project && project.id === route.id ? project.preview : null;
  return (
    <div className="app">
      {playing ? <SlimBar /> : topBar}

      <main className="workspace" ref={mainRef} tabIndex={-1} aria-label={project?.name ?? "World"}>
        {!playing && (
          <ToolStrip tool={panels.tool} details={panels.details} hasWorld={Boolean(preview)}
            onTool={(tool) => show({ tool: panels.tool === tool ? null : tool })}
            onDetails={() => show({ details: !panels.details })} />
        )}
        {!playing && panels.tool && preview && project && (
          <Dock side="left" title={toolLabel(panels.tool)} onClose={() => show({ tool: null })}>
            {panels.tool === "maps" ? floors.panel
            : panels.tool === "objects" ? <ObjectsPanel key={project.id} objects={preview.objects} selected={selected}
              hidden={hidden} busy={busy} edit={edit} onSelect={selectListed} onHide={hide}
              onMenu={(ids, x, y) => openMenu({ x, y, id: null, ground: null }, ids)} />
            : panels.tool === "library" ? <LibraryPanel key={`${project.id}-${libraryAt}`} project={project} busy={busy}
              onAdd={addThing} onAsk={(words) => void handleChat(wish(words))} onOpen={(item) => { if (item.thing) setClosely({ thing: item.thing, add: item.id }); }} draw={drawPortrait} />
            : panels.tool === "sky" ? <SkyPanel key={project.id} preview={preview} busy={busy} edit={edit} tryOut={tryOut} />
            : panels.tool === "sound" ? <SoundPanel key={project.id} projectId={project.id} preview={preview} busy={busy} edit={edit} volumes={settings}
              asked={asked} onAnswered={() => setAsked(null)} />
            : panels.tool === "water" ? <WaterPanel key={`${project.id}-${selection}`} preview={preview} selectedId={selection} busy={busy} edit={edit}
              tryOut={tryOut} onBrush={setBrush} onSelect={setSelection} />
            : panels.tool === "spells" ? <SpellsPanel key={`${project.id}-${newSpell}`} first={newSpell} preview={preview} busy={busy} volume={settings.sound} edit={edit} onPlay={togglePlay} onField={showField} drawViews={fieldViews} draw={drawPortrait} file={modelFile} />
            : panels.tool === "plants" ? <PlantsPanel key={project.id} busy={busy} edit={edit} onBrush={setBrush} />
            : <div className="editor editor--panel"><MaterialEditor key={project.id} saved={preview.terrain_material ?? null}
              surfaces={GROUNDS} yours={yours} covers={[preview.terrain.size_m, preview.terrain.size_m]} busy={busy} ownLook="Natural ground"
              further={{ projectId: project.id, part: "ground", label: "Ground", others: 0, look: drawSurfaceLook,
                onUse: async (maps) => preview.terrain_material ? Boolean(await edit({ type: "set_terrain_material", material: withPictures(preview.terrain_material, maps) })) : false }}
              onTry={(material) => tryOut(material && { terrain_material: material })}
              onSave={(material) => edit({ type: "set_terrain_material", material })} /></div>}
          </Dock>
        )}

        <section className="stage" aria-label="World">
          {localAi}
          <Suspense fallback={<div className="stage__loading" role="status">Opening the world…</div>}>
            <Viewport
              ref={viewportRef}
              settings={settings}
              onSettings={changeSettings}
              onWelcomed={greeting ? welcomed : undefined}
              preview={preview}
              selected={selected}
              hidden={hidden}
              busy={busy}
              edit={edit}
              projectId={project?.id ?? null}
              onSelect={select}
              onGrass={(spot) => { const took = Boolean(spot) && !selected.length; setGrassy(took); if (took) show({ details: false }); }}
              onFrame={selectFramed}
              onMenu={openMenu}
              onStats={setStats}
              playing={playing}
              onPlayEnded={() => setPlaying(false)}
              onExitPlay={togglePlay}
              onPlayChange={setProject}
              onPicture={savePicture}
              quality={quality}
              onLowered={lowered}
              drawing={drawing}
              onRestored={redraw}
              newWorld={newWorld}
              onArrived={() => {
                setNewWorld(null);
                setNotice(`Your world is ready, with ${number(preview?.objects.length ?? 0)} things in it.`);
              }}
            />
          </Suspense>
          {!playing && floors.bar}
          {!preview && project && busy && <div className="stage__making"><GenerationProgress stages={stages} headline={headline} /></div>}
          {!playing && (
            <div className="stage__dock">
              {placing && <PlaceBar name={placing.thing.label} busy={busy} onKeep={() => void keepPlacing()}
                onMiddle={() => placeAt(viewportRef.current?.lookedAt() ?? [0, 0])} />}
              <PromptBar key={project?.id} project={project?.preview ? project : null} value={prompt} selected={selectedObject} onDesigns={(turn) => setPicking(turn)} pending={pendingChat}
                busy={busy || !project} notice={notice} onChange={setPrompt} onSubmit={change} onSelect={selectNamed} onRestore={restoreEditHistory} onStop={() => abortRef.current?.abort()}
                onFurther={(further) => { setAsked(further); show({ tool: "sound" }); }}
                onClearSelection={() => setSelection(null)} />
            </div>
          )}
        </section>

        {!playing && (panels.details ? (
          <Dock side="right" title="Details" onClose={() => show({ details: false })}>
            <DetailsPanel tab={panels.detailsTab} onTab={(detailsTab) => show({ detailsTab })} project={project} system={system}
              stats={stats} quality={quality} onQuality={pickQuality} onMeasure={measure} onFindCosts={findCosts} onCompare={handleCompare}
              onSelect={(ids) => selectNamed(ids.slice(0, MOST_SELECTED))}
              connected={connected} busy={busy} modelBusy={modelBusy} onRebuild={handleRebuild}
              onRestore={restoreEditHistory} onLoadModel={handleLoadModel} onUnloadModel={handleUnloadModel} />
          </Dock>
        ) : selectedObjects.length > 1 ? (
          <Dock side="right" title={`${selectedObjects.length} selected`} onClose={() => setSelection(null)}>
            <ManyPanel key={selected.join(" ")} objects={selectedObjects} busy={busy} edit={edit} terrain={preview!.terrain} onDuplicate={duplicateSelected} onDelete={deleteSelected} />
          </Dock>
        ) : !selectedObject && grassy && preview && project ? (
          <Dock side="right" title="Grass" onClose={() => setGrassy(false)}>
            <GrassEditor key={project.id} preview={preview} busy={busy} edit={edit} tryOut={tryOut} onBrush={setBrush} />
          </Dock>
        ) : preview && project && selectedObject && (
          <Dock side="right" title={selectedObject.label} onClose={() => setSelection(null)}>
            <SelectionPanel key={selectedObject.id} naming={naming === selectedObject.id} onNaming={forgetName} object={selectedObject}
              objects={project.preview?.objects ?? []} busy={busy}
              edit={edit} onFocus={() => viewportRef.current?.focus(selectedObject.id)}
              onDuplicate={duplicateSelected} onDelete={deleteSelected} onDownload={(forGames) => downloadObject(selectedObject, forGames)}
              terrain={preview.terrain} onBrush={setBrush} ground={(x, z) => groundHeight(preview.terrain, x, z)}
              onRegard={(part) => viewportRef.current?.regard(selectedObject.id, part)} onSay={handleChat}
              onEdit={() => setEditing({ thing: selectedObject, placed: true })}
              onBringBack={(file, every) => bringBack(selectedObject.id, file, every)} onFurther={() => setSending(selectedObject)}
              trial={{ preview, volume: settings.sound, file: modelFile, meet: startPlay }}
              projectId={project.id} look={drawSurfaceLook} yours={yours}
              onTry={(object) => viewportRef.current?.tryObject(object)} />
          </Dock>
        ))}
      </main>

      {settingsWindow}
      {finder}
      {floors.windows}
      {menu && !playing && <ContextMenu label="What you can do here" at={menu} groups={menuActions()} onClose={closeMenu} />}
      {designs?.designs && !playing && <DesignPicker key={designs.id} request={designs.message} tall={designs.designs.kind === "person"} swap={Boolean(designs.designs.placed && sceneHas(project!, designs.designs.placed))} busy={busy} problem={designProblem}
        rounds={designs.designs.rounds.map(({ title, designs: each }) => ({ title, designs: each.map((design) => ({
          id: design.id, name: design.name, differs: design.differs, state: "ready" as const,
          preview: design.spell || designs.designs!.kind === "enemy" ? { kind: "moving" as const, play: (page: HTMLCanvasElement) => playDesign(spellOf(design) ?? shownOf(design), page, setDesignProblem, modelFile) }
            : { kind: "model" as const, open: () => viewportRef.current?.meet(shownOf(design)) ?? Promise.resolve(null) },
        })) }))}
        question={designs.designs.question} picked={designs.designs.picked} made={madeHow(designs.designs)}
        onPick={(id) => void pickDesign(designs.id, id)} onMoreLike={(like) => void moreDesigns(designs.id, { like })}
        onOthers={() => void moreDesigns(designs.id, {})} onAnswer={(answer) => void moreDesigns(designs.id, { answer })}
        onClose={() => { setPicking(null); setDesignProblem(""); }} />}
      {closely && <AssetWindow key={closely.thing.id} thing={closely.thing} busy={busy} inspect={inspect} onClose={() => setClosely(null)}
        onAdd={closely.add ? () => { setClosely(null); addThing(closely.add!); } : undefined} onSave={() => saveThing(closely.thing)}
        onEdit={() => { setClosely(null); setEditing({ thing: closely.thing, placed: !closely.add }); }} />}
      {sending && project && <TakeModelFurther key={sending.id} thing={sending} projectId={project.id} copies={copiesOf(sending, preview?.objects ?? [])}
        file={() => viewportRef.current?.modelFile(sending) ?? Promise.reject(new Error("The 3D view isn't ready."))}
        now={() => viewportRef.current?.meet(sending) ?? Promise.resolve(null)}
        compare={(first, back) => viewportRef.current?.cameBack(first, back) ?? Promise.reject(new Error("The 3D view isn't ready."))}
        onKeep={(file, { name, program }, every) => bringBack(sending.id, file, every, false, { version: name, program })} onClose={() => setSending(null)} />}
      {editing && project && <Suspense fallback={null}><ModelEditor key={editing.thing.id} thing={editing.thing} placed={editing.placed} view={viewNow} onClose={() => setEditing(null)}
        copies={copiesOf(editing.thing, preview?.objects ?? [])}
        onPutBack={(file, every) => bringBack(editing.thing.id, file, every, true)}
        onKeep={async (name, file) => { await api.importModel(project.id, name, "Yours, as the model it was made from", file); setLibraryAt((times) => times + 1); }} /></Suspense>}
      {exporting && project && <ExportDialog project={project} onClose={() => setExporting(false)}
        model={(side) => viewportRef.current?.exportModel(side) ?? Promise.reject(new Error("The 3D view isn't ready."))}
        pack={(side) => viewportRef.current?.exportPack(project.name, undefined, side) ?? Promise.reject(new Error("The 3D view isn't ready."))}
        unreal={(side) => viewportRef.current?.exportUnreal(project.name, side) ?? Promise.reject(new Error("The 3D view isn't ready."))}
        canReach={canReach} />}
      {alert}
    </div>
  );
}
