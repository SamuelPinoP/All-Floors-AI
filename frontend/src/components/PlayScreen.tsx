import { useCallback, useEffect, useState } from "react";
import { Breath, SwimKeys } from "./Swim";
import type { Preview, Project, SceneObject } from "../types";
import { validPlaySave, type PlaySave } from "../viewport/playSession";
import type { PhotoSettings } from "../viewport/photo";
import type { SceneView } from "../viewport/SceneView";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Slider } from "../ui/Field";
import { LIMITS } from "../lib/settings";
import { FightHud, fightKeys } from "./FightHud";
import { PlayMap } from "./PlayMap";
import { TalkPanel } from "./TalkPanel";
import { ItemCount } from "./ItemCount";
import { PhotoPanel } from "./PhotoPanel";
import "./PlayScreen.css";

const KEYS: [string, string][] = [["W A S D", "Walk"], ["Shift", "Run"], ["Space", "Jump"], ["Mouse", "Look"], ["V", "Change view"], ["M", "Map"], ["Esc", "Menu"]];

/** What lies over the world in Play: hints that fade, what's close enough to use, and a menu on Esc. */
export function PlayScreen({ view, preview, projectId, look, onLook, onPicture, onProject, onLeave }: {
  view: () => SceneView | null; preview: Preview; projectId: string;
  /** How fast the mouse turns the view, next to 1. */
  look: number; onLook: (look: number) => void; onPicture: (id: string, picture: Blob) => void; onProject: (project: Project) => void; onLeave: () => void;
}) {
  const [menu, setMenu] = useState(false), [map, setMap] = useState(false);
  const [photo, setPhoto] = useState<PhotoSettings | null>(null);
  const [talking, setTalking] = useState<SceneObject | null>(null);
  const [holding, setHolding] = useState(() => view()?.holdsPointer() ?? false);
  const [nearby, setNearby] = useState<string | null>(null);
  const [swims, setSwims] = useState(false), [breath, setBreath] = useState<number | null>(null);
  const [firstPerson, setFirstPerson] = useState(false);
  const [cycle, setCycle] = useState(true);
  const [notice, setNotice] = useState("");
  const [items, setItems] = useState({ taken: 0, total: 0 });
  const slot = `p2w-play-${projectId}`;

  const options = useCallback((first: boolean, runs: boolean) => {
    setFirstPerson(first);
    setCycle(runs);
    view()?.setPlayOptions(first, runs);
  }, [view]);

  const use = useCallback((object: SceneObject) => {
    if (object.id === "play-guide") setNotice("Guide: Welcome! Walk wherever you like. Esc opens the menu.");
    else if (object.kind === "person") {
      setNotice("");
      setTalking(object);
    } else setNotice(`You found: ${object.label}.`);
  }, []);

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
    const saved: PlaySave = { version: 1, seed: preview.terrain.seed, position, world: view()?.getPlayState() };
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
          <Button large wide onClick={onLeave}>Leave the world</Button>
        </div>
        <Slider label="Mouse speed" min={LIMITS.look[0]} max={LIMITS.look[1]} step={0.1} value={look} onChange={onLook} />
        <p className="play__menunote" role="status">{notice}</p>
        <ul className="play__keys" aria-label="Controls">
          {[...keys, ["← →", "Turn without a mouse"], ["E", "Talk or look closer"]].map(([key, act]) => <li key={key}><kbd className="play__key">{key}</kbd>{act}</li>)}
        </ul>
      </Dialog>
    )}
  </>);
}
