import { useCallback, useEffect, useRef, useState } from "react";
import { Breath, SwimKeys } from "./Swim";
import type { Preview, Project, SceneObject } from "../types";
import { api } from "../api";
import { validPlaySave, type PlayQuest, type PlaySave } from "../viewport/playSession";
import type { PhotoSettings } from "../viewport/photo";
import type { SceneView } from "../viewport/SceneView";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { FightHud, fightKeys } from "./FightHud";
import { PlayMap } from "./PlayMap";
import { TalkPanel } from "./TalkPanel";
import { ItemCount } from "./ItemCount";
import { PhotoPanel } from "./PhotoPanel";
import "./PlayScreen.css";

const KEYS: [string, string][] = [["W A S D", "Walk"], ["Shift", "Run"], ["Space", "Jump"], ["Mouse", "Look"], ["V", "Change view"], ["M", "Map"], ["Esc", "Menu"]];

/** What lies over the world in Play: hints that fade, what's close enough to use, and a menu on Esc. */
export function PlayScreen({ view, preview, projectId, onPicture, onProject, onLeave }: {
  view: () => SceneView | null; preview: Preview; projectId: string; onPicture: (id: string, picture: Blob) => void; onProject: (project: Project) => void; onLeave: () => void;
}) {
  const [menu, setMenu] = useState(false), [map, setMap] = useState(false);
  const [photo, setPhoto] = useState<PhotoSettings | null>(null);
  const [talking, setTalking] = useState<SceneObject | null>(null);
  const [holding, setHolding] = useState(() => view()?.holdsPointer() ?? false);
  const [nearby, setNearby] = useState<string | null>(null);
  const [swims, setSwims] = useState(false), [breath, setBreath] = useState<number | null>(null);
  const [firstPerson, setFirstPerson] = useState(false);
  const [cycle, setCycle] = useState(true);
  const [quest, setQuest] = useState<PlayQuest | null>(null);
  const [questBusy, setQuestBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [items, setItems] = useState({ taken: 0, total: 0 });
  const greeted = useRef(false);
  const slot = `p2w-play-${projectId}`;

  const options = useCallback((first: boolean, runs: boolean) => {
    setFirstPerson(first);
    setCycle(runs);
    view()?.setPlayOptions(first, runs);
  }, [view]);

  const makeQuest = useCallback(async () => {
    const target = view()?.getPlayTarget() ?? preview.objects.find((item) => item.kind === "building");
    if (!target) { setNotice("This world has nothing to look for yet."); return; }
    setQuestBusy(true);
    setNotice("Thinking of a quest…");
    try {
      setQuest(await api.playQuest(projectId, target.id));
      setNotice("Quest added.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not create a quest.");
    } finally {
      setQuestBusy(false);
    }
  }, [view, preview, projectId]);

  const use = useCallback((object: SceneObject) => {
    if (object.id === "play-guide") {
      if (quest) setNotice(quest.completed ? "Guide: Well done, explorer!" : `Guide: ${quest.description}`);
      else if (greeted.current) void makeQuest();
      else setNotice("Guide: Welcome! Talk to me again and I'll give you a quest.");
      greeted.current = true;
    } else if (quest && quest.targetId === object.id && !quest.completed) {
      setQuest({ ...quest, completed: true });
      view()?.cheer();
      setNotice("Quest completed.");
    } else if (object.kind === "person") {
      setNotice("");
      setTalking(object);
    } else setNotice(`You found: ${object.label}.`);
  }, [quest, makeQuest, view]);

  useEffect(() => view()?.listen({
    use, nearby: setNearby, swims: setSwims, breath: (share) => setBreath(share === null ? null : Math.round(share * 50) / 50), items: (taken, total) => setItems({ taken, total }),
    say: (text, from) => setNotice(from ? `${from}: ${text}` : text),
    win: (text) => setNotice(text || "You did it! This is where the game ends."),
    trouble: setNotice,
  }), [view, use]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const goodbye = useCallback(() => {
    setTalking(null);
    view()?.capturePointer();
  }, [view]);

  const openMenu = useCallback(() => {
    view()?.setPaused(true);
    setMenu(true);
  }, [view]);

  function takePhotos() {
    setMenu(false);
    setNotice("");
    setPhoto(view()?.startPhoto(setPhoto) ?? null);
  }

  const resume = useCallback(() => {
    view()?.stopPhoto();
    setPhoto(null);
    setMenu(false);
    view()?.setPaused(false);
    view()?.capturePointer();
  }, [view]);

  useEffect(() => {
    // With the mouse captured, the browser keeps Esc for itself and only lets the mouse go.
    const onCapture = () => {
      const holds = view()?.holdsPointer() ?? false;
      setHolding(holds);
      if (!holds && !photo && !talking) openMenu();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || menu || photo || talking) return;
      if (event.key === "Escape") {
        event.preventDefault();
        openMenu();
      } else if (event.code === "KeyV") options(!firstPerson, cycle);
      else if (event.code === "KeyM") setMap((open) => !open);
    };
    document.addEventListener("pointerlockchange", onCapture);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerlockchange", onCapture);
      window.removeEventListener("keydown", onKey);
    };
  }, [view, menu, photo, talking, firstPerson, cycle, options, openMenu]);

  function save() {
    const position = view()?.getPlayPosition();
    if (!position) return;
    const saved: PlaySave = { version: 1, seed: preview.terrain.seed, position, quest, world: view()?.getPlayState() };
    try {
      localStorage.setItem(slot, JSON.stringify(saved));
      setNotice("Your place is saved.");
    } catch {
      setNotice("Could not save your place on this PC.");
    }
  }

  function load() {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(slot) ?? "null");
      if (!validPlaySave(saved, preview) || !view()?.restorePlayPosition(saved.position, saved.world)) {
        setNotice("No saved place fits this world.");
        return;
      }
      setFirstPerson(saved.position.firstPerson);
      setCycle(saved.position.cycle);
      setQuest(saved.quest);
      setNotice("You're back at your saved place.");
    } catch {
      setNotice("Could not read your saved place.");
    }
  }

  const keys = [...KEYS, ...fightKeys(preview)];
  if (photo) return <PhotoPanel view={view} settings={photo} onSettings={setPhoto} projectId={projectId} worldName={preview.source.name} onPicture={onPicture} onDone={resume} />;
  return (<>
    <div className="play">
      <ItemCount {...items} />
      {map && !menu && !talking && <PlayMap view={view} preview={preview} />}
      <FightHud view={view} preview={preview} />
      {quest && (
        <aside className="play__quest" aria-label="Quest">
          <strong className="play__questname">{quest.completed ? "✓ " : ""}{quest.title}</strong>
          <span>{quest.completed ? "Completed" : quest.description}</span>
          <small className="play__source">Written by {quest.source === "local AI" ? "your local AI" : "the built-in quest writer"}</small>
        </aside>
      )}

      {!talking && <div className="play__low">
        <div role="status">{notice && !menu && <p className="play__caption">{notice}</p>}</div>
        {!menu && <Breath share={breath} />}
        {!menu && swims && <SwimKeys />}
        {!menu && nearby && <p className="play__prompt"><kbd className="play__key">E</kbd>{nearby}</p>}
        {!menu && !holding && <p className="play__prompt play__fades">Click to look around with the mouse</p>}
        <ul className="play__hints play__fades" aria-label="Controls">
          {keys.map(([key, act]) => <li key={key}><kbd className="play__key">{key}</kbd>{act}</li>)}
        </ul>
      </div>}
    </div>

    {talking && <TalkPanel key={talking.id} person={talking} projectId={projectId} view={view} onProject={onProject} onClose={goodbye} />}

    {menu && (
      <Dialog title="Paused" onClose={resume}>
        <div className="play__menu">
          <Button kind="main" large wide autoFocus onClick={resume}>Keep playing</Button>
          <Button large wide onClick={() => options(!firstPerson, cycle)}>{firstPerson ? "Third person" : "First person"}</Button>
          <Button large wide onClick={() => options(firstPerson, !cycle)}>{cycle ? "Pause daylight" : "Run daylight"}</Button>
          <Button large wide onClick={takePhotos}>Take a photo</Button>
          <Button large wide onClick={save}>Save my place</Button>
          <Button large wide onClick={load}>Go to my saved place</Button>
          <Button large wide disabled={questBusy} onClick={() => void makeQuest()}>{questBusy ? "Creating…" : "Create quest"}</Button>
          <Button large wide onClick={onLeave}>Leave the world</Button>
        </div>
        <p className="play__menunote" role="status">{notice}</p>
        <ul className="play__keys" aria-label="Controls">
          {[...keys, ["← →", "Turn without a mouse"], ["E", "Talk or look closer"]].map(([key, act]) => <li key={key}><kbd className="play__key">{key}</kbd>{act}</li>)}
        </ul>
      </Dialog>
    )}
  </>);
}
