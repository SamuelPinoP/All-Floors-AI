import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, chatStream, generateStream } from "./api";
import { PRESETS } from "./lib/presets";
import { number } from "./lib/format";
import { checkForUpdate } from "./lib/releases";
import { initialStages, mergeStage } from "./lib/stages";
import type { Project, ProjectSummary, StageRow, SystemInfo } from "./types";
import type { ViewportStats } from "./viewport/SceneView";
import { TopBar } from "./components/TopBar";
import { ProjectRail } from "./components/ProjectRail";
import type { ViewportHandle } from "./components/Viewport";
import { PromptComposer } from "./components/PromptComposer";
import type { PendingChat } from "./components/ChatPanel";
import { Inspector, type InspectorTab } from "./components/Inspector";
import { StatusBar } from "./components/StatusBar";
import { GuidedShelf } from "./components/GuidedShelf";
import { Alert, X } from "./components/Icons";
import { AssetLibraryPanel } from "./components/AssetLibraryPanel";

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
  const [tab, setTab] = useState<InspectorTab>("chat");
  const [mobilePanel, setMobilePanel] = useState<"objects" | "inspector" | null>(null);
  const [shelfCategory, setShelfCategory] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [assetsOpen, setAssetsOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [pendingChat, setPendingChat] = useState<PendingChat | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [booting, setBooting] = useState(true);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stages, setStages] = useState<StageRow[]>(initialStages);
  const [headline, setHeadline] = useState("Reading the request…");
  const [lastMessage, setLastMessage] = useState("Ready. All generation runs on this machine.");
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

  const selectedObject = useMemo(
    () => project?.preview?.objects.find((object) => object.id === selection) ?? null,
    [project, selection],
  );

  const restoreEditHistory = useCallback(async (cursor: number) => {
    if (!project || busy) return;
    setBusy(true);
    setRestoring(true);
    setError(null);
    setLastMessage("Restoring the scene edit history…");
    try {
      const restored = await api.restoreEditHistory(project.id, cursor);
      setProject(restored);
          setSelection((id) => id && (restored.preview?.objects.some((object) => object.id === id) ||
            restored.preview?.water_features?.some((feature) => feature.id === id) ||
            restored.preview?.rivers.some((river) => river.id === id)) ? id : null);
      const list = await api.projects();
      setProjects(list.projects);
      setLastMessage("Scene edit history restored.");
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
      setPrompt(loaded.prompt ?? "");
      setTab("chat");
      setMobilePanel(null);
      setLastMessage(`Opened ${loaded.name}.`);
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
          setPrompt(first.prompt ?? "");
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
        viewportRef.current?.stopPlay();
        setPlaying(false);
        setMobilePanel(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function createProject() {
    if (busy) return;
    try {
      const created = await api.createProject();
      setProject(created);
      setSelection(null);
      setPrompt("");
      setTab("chat");
      setMobilePanel(null);
      setStages(initialStages());
      setLastMessage("New project created.");
      await refreshProjects();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a project.");
    }
  }

  async function deleteProject(id: string) {
    if (busy) return;
    const target = projects.find((item) => item.id === id);
    if (!target) return;
    if (!window.confirm(`Delete "${target.name}"? This removes its saved blueprint and preview.`)) return;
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
      setLastMessage(`Deleted ${target.name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the project.");
    }
  }

  async function runGeneration(active: Project, text: string) {
    setBusy(true);
    setError(null);
    setStages(initialStages());
    setHeadline("Reading the request…");
    setLastMessage("Starting generation…");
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
            if (event.status === "running") {
              setHeadline(event.message);
              setLastMessage(event.message);
            } else {
              setLastMessage(event.message);
            }
          } else if (event.event === "result") {
            outcome.project = event.project;
            setProject(event.project);
            setSelection(null);
            setPrompt(event.project.prompt);
            setHeadline("Scene ready.");
            setLastMessage(
              `Generated ${number(event.project.preview?.stats.object_count ?? 0)} objects in ${number(
                event.project.preview?.total_ms ?? 0,
              )} ms.`,
            );
          } else {
            outcome.failed = true;
            setError(event.message);
          }
        },
        controller.signal,
      );
      if (outcome.project) {
        await refreshProjects();
        setTab("chat");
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
      setError("Describe the environment in at least a few words.");
      return;
    }
    let active = project;
    if (!active) {
      try {
        active = await api.createProject();
        setProject(active);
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
    setLastMessage("Rebuilding terrain and detailed assets from the saved blueprint…");
    try {
      const rebuilt = await api.rebuild(project.id);
      setProject(rebuilt);
      await refreshProjects();
      setLastMessage(
        `Rebuilt ${number(rebuilt.preview?.stats.object_count ?? 0)} objects in ${number(
          rebuilt.preview?.total_ms ?? 0,
        )} ms.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Rebuild failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleChat(message: string) {
    if (busy) return;
    if (!project?.preview) {
      try {
        const active = project ?? await api.createProject();
        setProject(active);
        setPrompt(message);
        await runGeneration(active, message);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not create a project.");
      }
      return;
    }
    setBusy(true);
    setError(null);
    setPendingChat({ message, progress: "Reading the scene…" });
    let finished = false;
    try {
      let active = project;
      if (!active) {
        active = await api.createProject();
        setProject(active);
      }
      await chatStream(active.id, message, active.preview ? selection : null, (event) => {
        if (event.event === "stage") {
          setPendingChat({ message, progress: event.message });
          setLastMessage(event.message);
        } else if (event.event === "result") {
          finished = true;
          setProject(event.project);
          if (selection && !event.project.preview?.objects.some((object) => object.id === selection) &&
            !event.project.preview?.water_features?.some((feature) => feature.id === selection) &&
            !event.project.preview?.rivers.some((river) => river.id === selection)) {
            setSelection(null);
          }
          setLastMessage(event.reply);
        } else {
          finished = true;
          if (event.project) setProject(event.project);
          else setError(event.message);
          setLastMessage(event.message);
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
    setLastMessage("Loading the local model into VRAM…");
    try {
      await api.loadModel();
      const next = await api.system();
      setSystem(next);
      setLastMessage(
        next.model.load_ms
          ? `Model ready in ${(next.model.load_ms / 1000).toFixed(1)} s.`
          : "Model ready.",
      );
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
      setLastMessage("Model unloaded. VRAM is free.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not unload the model.");
    } finally {
      setModelBusy(false);
    }
  }

  function usePrompt(text: string) {
    setPrompt(text);
    setError(null);
  }

  function selectObjectFromTree(id: string) {
    setSelection(id);
    viewportRef.current?.focus(id);
    setMobilePanel("inspector");
  }

  function togglePlay() {
    if (playing) {
      viewportRef.current?.stopPlay();
      setPlaying(false);
    } else if (viewportRef.current?.startPlay()) {
      setMobilePanel(null);
      setPlaying(true);
    } else {
      setError("No walkable starting point was found in this world.");
    }
  }

  function togglePanel(panel: "objects" | "inspector") {
    setShelfCategory(null);
    setMobilePanel(mobilePanel === panel ? null : panel);
  }

  const aiAvailable = Boolean(system?.capabilities.local_llm);

  if (booting) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <svg viewBox="0 0 32 32" width="42" height="42" aria-hidden="true">
            <path d="M16 4.5 27 10.6v10.8L16 27.5 5 21.4V10.6L16 4.5z" fill="none" stroke="currentColor" strokeWidth="1.4" />
            <path d="M16 10.5v11M10.5 13.4l11 5.2" stroke="currentColor" strokeWidth="1.3" opacity="0.6" />
          </svg>
        </div>
        <div className="boot-name">All Floors AI</div>
        <div className="boot-sub">Starting the local environment studio…</div>
        <div className="boot-loader">
          <span />
        </div>
      </div>
    );
  }

  return (
    <div className={`app guided-studio ${playing ? "playing-world" : ""}`}>
      <TopBar system={system} project={project} newRelease={newRelease}
        playing={playing} canPlay={Boolean(project?.preview) && !busy} panel={mobilePanel}
        onPlay={togglePlay} onPanel={togglePanel} onOpenModel={() => {
        setTab("model");
        setMobilePanel("inspector");
      }} />

      <main className={`workspace ${mobilePanel ? `show-${mobilePanel}` : ""}`}>
        <ProjectRail
          key={`${project?.id ?? "none"}-${shelfCategory ?? "all"}`}
          initialCategory={shelfCategory}
          projects={projects}
          currentId={project?.id ?? null}
          objects={project?.preview?.objects ?? []}
          selectedId={selection}
          busy={busy}
          presets={PRESETS}
          onSelectProject={openProject}
          onCreateProject={createProject}
          onDeleteProject={deleteProject}
          onSelectObject={selectObjectFromTree}
          onUsePrompt={usePrompt}
          onOpenAssets={() => setAssetsOpen(true)}
        />

        <section className="stage-column">
          <Suspense
            fallback={
              <div className="viewport viewport-loading" role="status">
                Loading the 3D viewport…
              </div>
            }
          >
            <Viewport
              ref={viewportRef}
              preview={project?.preview ?? null}
              selectedId={selection}
              busy={busy && !pendingChat && !restoring}
              stages={stages}
              headline={headline}
              stats={stats}
              system={system}
              projectName={project?.name ?? "New project"}
              projectId={project?.id ?? null}
              presets={PRESETS}
              onSelect={(id) => {
                setSelection(id);
                if (id) setMobilePanel("inspector");
              }}
              onStats={setStats}
              onUsePrompt={usePrompt}
              playing={playing}
              onPlayEnded={() => setPlaying(false)}
              onExitPlay={togglePlay}
            />
          </Suspense>
          <div className="composer-dock">
            <PromptComposer
              value={prompt}
              busy={busy}
              aiAvailable={aiAvailable}
              modelState={system?.model.state ?? "stopped"}
              presets={PRESETS}
              onChange={setPrompt}
              onSubmit={handleGenerate}
              onUsePrompt={usePrompt}
            />
          </div>
          <GuidedShelf preview={project?.preview ?? null}
            onOpenAssets={() => setAssetsOpen(true)}
            onCategory={(category) => { setShelfCategory(category); setMobilePanel("objects"); }}
            onTerrain={() => { setTab("terrain"); setMobilePanel("inspector"); }} />
        </section>

        <Inspector
          project={project}
          system={system}
          tab={tab}
          onTab={setTab}
          selectedObject={selectedObject}
          onFocusSelected={() => selection && viewportRef.current?.focus(selection)}
          onRebuild={handleRebuild}
          onLoadModel={handleLoadModel}
          onUnloadModel={handleUnloadModel}
          onChat={handleChat}
          onSelectObject={selectObjectFromTree}
          onClearSelection={() => setSelection(null)}
          pendingChat={pendingChat}
          onRestore={restoreEditHistory}
          busy={busy}
          modelBusy={modelBusy}
        />
      </main>

      {assetsOpen && project && <AssetLibraryPanel project={project} selectedId={selection}
        onClose={() => setAssetsOpen(false)} onUpdated={(updated, selected) => {
          setProject(updated);
          if (selected) setSelection(selected);
          void api.projects().then((list) => setProjects(list.projects));
        }} />}

      <StatusBar
        system={system}
        connected={connected}
        message={lastMessage}
        busy={busy}
      />

      {error && (
        <div className="toast-error" role="alert">
          <span className="toast-icon">
            <Alert size={15} />
          </span>
          <div className="toast-copy">
            <div className="toast-title">Action needed</div>
            <div className="toast-message">{error}</div>
          </div>
          <button className="icon-btn" onClick={() => setError(null)} aria-label="Dismiss error">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
