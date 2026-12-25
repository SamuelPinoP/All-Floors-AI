import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, chatStream, generateStream } from "./api";
import { PRESETS } from "./lib/presets";
import { number } from "./lib/format";
import { checkForUpdate } from "./lib/releases";
import { initialStages, mergeStage } from "./lib/stages";
import type { Project, ProjectSummary, StageRow, SystemInfo } from "./types";
import type { EditScene } from "./lib/edits";
import { readPanels, savePanels, type Panels } from "./lib/panels";
import { sceneHas } from "./lib/sceneObjects";
import type { ViewportStats } from "./viewport/SceneView";
import type { ViewportHandle } from "./components/Viewport";
import { Dock } from "./components/Dock";
import { GenerationProgress } from "./components/GenerationProgress";
import { Alert, Tower, X } from "./components/Icons";
import { MaterialEditor, defaultMaterial } from "./components/MaterialEditor";
import { PromptBar, type PendingChat, type PromptMode } from "./components/PromptBar";
import { ToolStrip, toolLabel } from "./components/ToolStrip";
import { TopBar } from "./components/TopBar";
import { DetailsPanel } from "./components/panels/DetailsPanel";
import { LibraryPanel } from "./components/panels/LibraryPanel";
import { ObjectsPanel } from "./components/panels/ObjectsPanel";
import { PlantsPanel } from "./components/panels/PlantsPanel";
import { SelectionPanel } from "./components/panels/SelectionPanel";
import { SkyPanel } from "./components/panels/SkyPanel";
import { WaterPanel } from "./components/panels/WaterPanel";
import { WorldsPanel } from "./components/panels/WorldsPanel";
import { IconButton } from "./ui/Button";
import "./App.css";

// three.js and the viewport load in their own chunk, so the studio's first
// download stays small and the page draws while the 3D engine arrives.
const Viewport = lazy(() => import("./components/Viewport").then((module) => ({ default: module.Viewport })));

const EMPTY_STATS: ViewportStats = { fps: 0, triangles: 0, calls: 0, objects: 0 };

export default function App() {
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [newRelease, setNewRelease] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<Project | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [panels, setPanels] = useState<Panels>(() => readPanels(localStorage));
  const [mode, setMode] = useState<PromptMode>("change");
  const [playing, setPlaying] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pendingChat, setPendingChat] = useState<PendingChat | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stages, setStages] = useState<StageRow[]>(initialStages);
  const [headline, setHeadline] = useState("Reading the request…");
  const [notice, setNotice] = useState("");
  const [stats, setStats] = useState<ViewportStats>(EMPTY_STATS);
  const viewportRef = useRef<ViewportHandle>(null);
  const abortRef = useRef<AbortController | null>(null);
  const installedVersion = system?.app.version;

  useEffect(() => {
    if (!installedVersion) return;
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

  // A notice says what just happened, then gets out of the way.
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const show = useCallback((change: Partial<Panels>) => {
    setPanels((current) => {
      const next = { ...current, ...change };
      savePanels(localStorage, next);
      return next;
    });
  }, []);

  const selectedObject = useMemo(
    () => project?.preview?.objects.find((object) => object.id === selection) ?? null,
    [project, selection],
  );

  const restoreEditHistory = useCallback(async (cursor: number) => {
    if (!project || busy) return;
    setBusy(true);
    setRestoring(true);
    setError(null);
    setNotice("");
    try {
      const restored = await api.restoreEditHistory(project.id, cursor);
      setProject(restored);
      setSelection((id) => id && sceneHas(restored, id) ? id : null);
      const list = await api.projects();
      setProjects(list.projects);
      setNotice(cursor < (project.edit_history?.cursor ?? 0) ? "Undone." : "Redone.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore the scene.");
    } finally {
      setBusy(false);
      setRestoring(false);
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

  const openProject = async (id: string) => {
    if (busy) return;
    try {
      const loaded = await api.project(id);
      setProject(loaded);
      setSelection(null);
      setPrompt("");
      setMode("change");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open the project.");
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [sys, list] = await Promise.all([api.system(), api.projects()]);
        if (!active) return;
        setSystem(sys);
        setProjects(list.projects);
        setConnected(true);
        if (list.projects[0]) {
          const first = await api.project(list.projects[0].id);
          if (!active) return;
          setProject(first);
        }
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
    document.title = project ? `${project.name} · All Floors AI` : "All Floors AI";
  }, [project]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setError(null);
        // In Play, Esc opens the menu of PlayScreen.
        if (!playing) setSelection(null);
      } else if (event.key.toLowerCase() === "f" && selection && !playing && !event.ctrlKey && !event.metaKey &&
        !(event.target instanceof HTMLElement && event.target.closest("input, textarea, select"))) {
        viewportRef.current?.focus(selection);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selection, playing]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  /** Clears the prompt for a new world. The open world stays saved as it is. */
  function startNewWorld() {
    setMode("create");
    setPrompt("");
    setSelection(null);
    document.querySelector<HTMLTextAreaElement>(".prompt__input")?.focus();
  }

  async function deleteProject(id: string) {
    if (busy) return;
    const target = projects.find((item) => item.id === id);
    if (!target) return;
    try {
      await api.deleteProject(id);
      const remaining = await refreshProjects();
      if (project?.id === id) {
        setSelection(null);
        if (remaining[0]) await openProject(remaining[0].id);
        else {
          setProject(null);
          setPrompt("");
        }
      }
      setNotice(`Deleted ${target.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the project.");
    }
  }

  async function runGeneration(active: Project, text: string) {
    setBusy(true);
    setError(null);
    setStages(initialStages());
    setHeadline("Reading the request…");
    setNotice("");
    const controller = new AbortController();
    abortRef.current = controller;
    const outcome: { project: Project | null; failed: boolean } = { project: null, failed: false };

    try {
      await generateStream(
        active.id,
        text,
        (event) => {
          if (event.event === "stage") {
            setStages((current) => mergeStage(current, event));
            if (event.status === "running") setHeadline(event.message);
          } else if (event.event === "result") {
            outcome.project = event.project;
            setProject(event.project);
            setSelection(null);
            setPrompt("");
            setMode("change");
            setNotice(`Your world is ready: ${number(event.project.preview?.stats.object_count ?? 0)} objects.`);
          } else {
            outcome.failed = true;
            setError(event.message);
          }
        },
        controller.signal,
      );
      if (outcome.project) {
        await refreshProjects();
      } else if (!controller.signal.aborted && !outcome.failed) {
        throw new Error("The stream ended before a scene was produced.");
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "Generation failed.");
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      api.system().then(setSystem).catch(() => undefined);
    }
  }

  async function handleGenerate() {
    if (busy) return;
    const text = prompt.trim();
    if (text.length < 8) {
      setError("Say a little more about the world, in at least a few words.");
      return;
    }
    // A new world gets a project of its own, so the open one is never overwritten.
    let active = project;
    if (!active || active.preview) {
      try {
        active = await api.createProject();
        setProject(active);
        setSelection(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not create a project.");
        return;
      }
    }
    await runGeneration(active, text);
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

  async function handleChat(message: string) {
    if (busy) return;
    if (!project?.preview) return;
    setBusy(true);
    setError(null);
    setPendingChat({ message, progress: "Reading the scene…" });
    let finished = false;
    try {
      await chatStream(project.id, message, selection, (event) => {
        if (event.event === "stage") {
          setPendingChat({ message, progress: event.message });
        } else if (event.event === "result") {
          finished = true;
          setProject(event.project);
          if (selection && !sceneHas(event.project, selection)) setSelection(null);
        } else {
          finished = true;
          if (event.project) setProject(event.project);
          else setError(event.message);
        }
      });
      if (!finished) throw new Error("The chat stream ended before an edit result arrived.");
      await refreshProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The scene edit failed.");
    } finally {
      setPendingChat(null);
      setBusy(false);
      api.system().then(setSystem).catch(() => undefined);
    }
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

  /** Applies changes as one undo step and shows the result. */
  const edit: EditScene = async (...commands) => {
    if (!project || busy) return null;
    setBusy(true);
    setEditing(true);
    setError(null);
    try {
      const result = await api.edit(project.id, commands);
      setProject(result.project);
      const change = result.changes[0];
      const kept = selection && sceneHas(result.project, selection) ? selection : null;
      setSelection(change?.object_id && sceneHas(result.project, change.object_id) ? change.object_id : kept);
      void refreshProjects();
      return { objectId: change?.object_id, featureId: change?.feature_id };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return null;
    } finally {
      setBusy(false);
      setEditing(false);
    }
  };

  function submitPrompt() {
    if (mode === "change" && project?.preview) {
      const message = prompt.trim();
      setPrompt("");
      void handleChat(message);
    } else void handleGenerate();
  }

  function select(id: string | null) {
    setSelection(id);
    if (!id) return;
    const isWater = !project?.preview?.objects.some((object) => object.id === id);
    if (isWater) show({ tool: "water" });
    else show({ details: false });
  }

  function selectAndLook(id: string) {
    select(id);
    viewportRef.current?.focus(id);
  }

  function togglePlay() {
    if (playing) {
      viewportRef.current?.stopPlay();
      setPlaying(false);
    } else if (viewportRef.current?.startPlay()) setPlaying(true);
    else setError("There's nowhere to stand in this world. Try one with some dry, level ground.");
  }

  if (booting) {
    return (
      <div className="boot">
        <Tower size={56} />
        <h1 className="boot__name">All Floors AI</h1>
        <p className="boot__note" role="status">Opening your worlds…</p>
      </div>
    );
  }

  const preview = project?.preview ?? null;
  const building = busy && !pendingChat && !restoring && !editing;
  const panelKey = `${project?.id}-${project?.edit_history?.cursor ?? 0}-${project?.updated_at}`;
  return (
    <div className={playing ? "app app--play" : "app"}>
      {!playing && <TopBar system={system} project={project} newRelease={newRelease} busy={busy}
        onPlay={togglePlay} onNewWorld={startNewWorld} onRestore={restoreEditHistory}
        onDetails={(detailsTab) => show({ details: true, detailsTab })} />}

      <main className="workspace">
        {!playing && (
          <ToolStrip tool={panels.tool} details={panels.details} hasWorld={Boolean(preview)}
            onTool={(tool) => show({ tool: panels.tool === tool ? null : tool })}
            onDetails={() => show({ details: !panels.details })} />
        )}
        {!playing && panels.tool && (preview || panels.tool === "worlds") && (
          <Dock side="left" title={toolLabel(panels.tool)} onClose={() => show({ tool: null })}>
            {panels.tool === "worlds" ? <WorldsPanel projects={projects} currentId={project?.id ?? null} busy={busy}
              onOpen={openProject} onDelete={deleteProject} />
            : !preview || !project ? null
            : panels.tool === "objects" ? <ObjectsPanel key={project.id} objects={preview.objects} selectedId={selection}
              busy={busy} edit={edit} onSelect={selectAndLook} />
            : panels.tool === "library" ? <LibraryPanel key={project.id} project={project} busy={busy} edit={edit}
              center={() => viewportRef.current?.lookedAt() ?? [0, 0]} />
            : panels.tool === "sky" ? <SkyPanel key={panelKey} preview={preview} busy={busy} edit={edit} />
            : panels.tool === "water" ? <WaterPanel key={`${panelKey}-${selection}`} preview={preview} selectedId={selection} busy={busy} edit={edit} />
            : panels.tool === "plants" ? <PlantsPanel key={project.id} preview={preview} busy={busy} edit={edit} />
            : <div className="editor editor--panel"><MaterialEditor key={panelKey} initial={preview.terrain_material ?? defaultMaterial()} busy={busy}
              onApply={(material) => void edit({ type: "set_terrain_material", material })}
              onReset={() => void edit({ type: "set_terrain_material", material: null })} /></div>}
          </Dock>
        )}

        <section className="stage" aria-label="World">
          <Suspense fallback={<div className="stage__loading" role="status">Opening the world…</div>}>
            <Viewport
              ref={viewportRef}
              preview={preview}
              selectedId={selection}
              busy={building}
              projectId={project?.id ?? null}
              presets={PRESETS}
              onSelect={select}
              onStats={setStats}
              onUsePrompt={setPrompt}
              playing={playing}
              onPlayEnded={() => setPlaying(false)}
              onExitPlay={togglePlay}
            />
          </Suspense>
          {!playing && (
            <div className="stage__dock">
              {building && <GenerationProgress stages={stages} headline={headline} />}
              <PromptBar project={project} mode={preview ? mode : "create"} value={prompt} presets={PRESETS}
                selected={selectedObject} pending={pendingChat} busy={busy} notice={building ? "" : notice}
                onMode={setMode} onChange={setPrompt} onSubmit={submitPrompt} onSelect={selectAndLook}
                onClearSelection={() => setSelection(null)} />
            </div>
          )}
        </section>

        {!playing && (panels.details ? (
          <Dock side="right" title="Details" onClose={() => show({ details: false })}>
            <DetailsPanel tab={panels.detailsTab} onTab={(detailsTab) => show({ detailsTab })} project={project} system={system}
              stats={stats} connected={connected} busy={busy} modelBusy={modelBusy} onRebuild={handleRebuild}
              onRestore={restoreEditHistory} onLoadModel={handleLoadModel} onUnloadModel={handleUnloadModel} />
          </Dock>
        ) : project && selectedObject && (
          <Dock side="right" title={selectedObject.label} onClose={() => setSelection(null)}>
            <SelectionPanel key={`${selectedObject.id}-${panelKey}`} project={project} object={selectedObject} busy={busy}
              edit={edit} onFocus={() => viewportRef.current?.focus(selectedObject.id)} />
          </Dock>
        ))}
      </main>

      {(error || !connected) && (
        <div className="toast" role="alert">
          <Alert size={16} className="toast__mark" />
          {error ?? "The studio lost its local server. Start All Floors AI again."}
          {error && <IconButton label="Dismiss" tip="left" onClick={() => setError(null)}><X size={14} /></IconButton>}
        </div>
      )}
    </div>
  );
}
