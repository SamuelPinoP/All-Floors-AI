import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Breath, SwimKeys } from "../components/Swim";
import type { SceneObject } from "../types";
import { FOUND_AT } from "../viewport/playSession";
import { SceneView, type Loading } from "../viewport/SceneView";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { LoadingWorld } from "../components/LoadingWorld";
import { Check, Play } from "../components/Icons";
import { FightHud, fightKeys } from "../components/FightHud";
import { ItemCount } from "../components/ItemCount";
import { ControlsDialog, SettingsDialog } from "./dialogs";
import type { GameFile } from "./gameFile";
import { PadReader } from "./gamepad";
import { bearing, duration, named, readSave, readSettings, writeSave, writeSettings, type GameSave } from "./session";
import { TouchPad } from "./TouchPad";
import "../components/PlayScreen.css";
import "./Game.css";

type Stage = "opening" | "title" | "playing";
type Window = "menu" | "settings" | "controls" | "ending" | null;

const HINTS: [string, string][] = [["W A S D", "Walk"], ["Shift", "Run"], ["Space", "Jump"], ["Mouse", "Look"], ["Esc", "Menu"]];
const SAVE_EVERY = 5;
/** Whether the game is a Windows app (packaging/windows/game). A web page can't close itself. */
const IN_A_WINDOW = Boolean((window as { chrome?: { webview?: unknown } }).chrome?.webview);

/** Moves between the buttons on screen, for people who hold a gamepad. */
function step(by: number) {
  const inside = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document;
  const controls = [...inside.querySelectorAll<HTMLElement>("button, select, input")];
  const at = controls.indexOf(document.activeElement as HTMLElement);
  controls[(at + by + controls.length) % controls.length]?.focus();
}

/** A world as a finished game: a title screen, Play, a menu, saves and an ending. */
export function Game({ game }: { game: GameFile }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<SceneView | null>(null);
  const needle = useRef<HTMLSpanElement>(null), metres = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState<Stage>("opening");
  const [loading, setLoading] = useState<Loading | null>(null);
  const [open, setOpen] = useState<Window>(null);
  const [problem, setProblem] = useState("");
  const [saved, setSaved] = useState(() => readSave(localStorageOrNone(), game.id, game.preview));
  const [settings, setSettings] = useState(() => readSettings(localStorageOrNone()));
  /** The picture quality the world on screen was built with. Another one needs a new viewport. */
  const [quality, setQuality] = useState(settings.quality);
  const [nearby, setNearby] = useState<string | null>(null);
  const [swims, setSwims] = useState(false), [breath, setBreath] = useState<number | null>(null);
  const [firstPerson, setFirstPerson] = useState(false);
  const [holding, setHolding] = useState(false);
  const [caption, setCaption] = useState("");
  const [found, setFound] = useState(false);
  const [items, setItems] = useState({ taken: 0, total: 0 });
  /** The words at the end, when a rule of the world brings it. */
  const [ending, setEnding] = useState<string | null>(null);
  const goal = useMemo(() => game.preview.objects.find((object) => object.id === game.goal) ?? null, [game]);
  const touch = useMemo(() => window.matchMedia("(pointer: coarse)").matches, []);
  /** What the timers read, so that they don't start again with every change on screen. */
  const now = useRef({ open: null as Window, stage: "opening" as Stage, found: false, seconds: 0, held: false });
  /** Where to go on when the world has been built again. */
  const resume = useRef<GameSave | null>(null);

  const seen = useCallback(() => view.current, []);

  const show = useCallback((next: Window) => {
    now.current.open = next;
    setOpen(next);
  }, []);

  const save = useCallback(() => {
    const position = view.current?.getPlayPosition();
    if (!position) return null;
    const { seconds, found: done } = now.current;
    const place: GameSave = { version: 1, seed: game.preview.terrain.seed, position, seconds, found: done, world: view.current?.getPlayState() };
    writeSave(localStorageOrNone(), game.id, place);
    setSaved(place);
    return place;
  }, [game]);

  const pause = useCallback((next: Window) => {
    if (now.current.open || now.current.stage !== "playing") return;
    save();
    show(next);
    view.current?.setPaused(true);
  }, [save, show]);

  const goOn = useCallback(() => {
    show(null);
    view.current?.setPaused(false);
    if (!touch) view.current?.capturePointer();
  }, [show, touch]);

  const begin = useCallback((from: GameSave | null) => {
    const world = view.current;
    if (!world?.startPlay()) {
      setProblem("There's nowhere to stand in this world.");
      return;
    }
    if (from) world.restorePlayPosition(from.position, from.world);
    const { look, inverted, sound, music } = readSettings(localStorageOrNone());
    world.setLook(look, inverted);
    world.setVolume(sound, music);
    now.current = { open: null, stage: "playing", found: from?.found ?? false, seconds: from?.seconds ?? 0, held: false };
    setFirstPerson(from?.position.firstPerson ?? false);
    setFound(from?.found ?? false);
    setCaption(from ? "" : game.about || (goal ? `Find ${named(goal.label)}.` : game.collect ? "Find everything there is to pick up." : ""));
    setStage("playing");
  }, [game, goal]);

  // The world on screen. It is built after the page has drawn, because that keeps the page busy for a moment.
  useEffect(() => {
    let world: SceneView | null = null, ready = false;
    const timer = window.setTimeout(() => {
      try {
        world = view.current = new SceneView(host.current!, {
          onLoading: setLoading,
          onStats: ({ triangles }) => {
            if (ready || !triangles) return;
            ready = true;
            const place = resume.current;
            resume.current = null;
            if (place) begin(place);
            else {
              world!.toggleAutoRotate();
              now.current.stage = "title";
              setStage("title");
            }
          },
        });
        world.load(game.preview);
      } catch {
        setProblem("This browser can't draw 3D right now. Update it, or turn on hardware acceleration in its settings.");
      }
    }, 50);
    return () => {
      window.clearTimeout(timer);
      world?.dispose();
      view.current = null;
    };
  }, [game, begin, quality]);

  useEffect(() => {
    if (stage !== "playing") return;
    const win = (text: string | null) => {
      if (now.current.found) return;
      now.current.found = true;
      setFound(true);
      setEnding(text);
      pause("ending");
    };
    return view.current?.listen({
      nearby: setNearby, swims: setSwims, breath: (share) => setBreath(share === null ? null : Math.round(share * 50) / 50),
      say: (text, from) => setCaption(from ? `${from}: ${text}` : text),
      win,
      items: (taken, total) => {
        setItems({ taken, total });
        if (game.collect && total && taken >= total) win(null);
      },
      use: (object: SceneObject) => {
        if (object.id !== "play-guide") setCaption(object.label);
        else if (now.current.found) setCaption("Well done! Stay as long as you like.");
        else setCaption([game.about, goal && `Look for ${named(goal.label)}. The arrow shows the way.`, game.collect && "Find everything there is to pick up."].filter(Boolean).join(" ") || "Have a look around!");
      },
    });
  }, [stage, game, goal, quality, pause]);

  // The arrow to the goal, the clock and the saves.
  useEffect(() => {
    if (stage !== "playing") return;
    let last = performance.now(), unsaved = 0;
    const timer = window.setInterval(() => {
      const time = performance.now(), seconds = Math.min(1, (time - last) / 1000), state = now.current;
      last = time;
      const position = view.current?.getPlayPosition();
      if (!position || state.open) return;
      state.seconds += seconds;
      unsaved += seconds;
      if (goal && !state.found) {
        const way = bearing(goal, position);
        if (needle.current) needle.current.style.transform = `rotate(${way.turn}rad)`;
        if (metres.current) metres.current.textContent = `${Math.max(1, Math.round(way.metres))} m`;
        if (way.metres <= FOUND_AT) {
          state.found = true;
          view.current?.cheer();
          setFound(true);
          pause("ending");
        }
      }
      if (unsaved >= SAVE_EVERY) {
        unsaved = 0;
        save();
      }
    }, 100);
    const leave = () => { save(); };
    window.addEventListener("pagehide", leave);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", leave);
    };
  }, [stage, goal, save, pause]);

  useEffect(() => {
    if (!caption) return;
    // Counted in short steps, so a moment when the PC stands still doesn't use up the time to read.
    let left = 4000 + caption.length * 55;
    const timer = window.setInterval(() => { if ((left -= 250) <= 0) setCaption(""); }, 250);
    return () => window.clearInterval(timer);
  }, [caption]);

  const turnView = useCallback(() => {
    setFirstPerson((first) => {
      const position = view.current?.getPlayPosition();
      view.current?.setPlayOptions(!first, position?.cycle ?? true);
      return !first;
    });
  }, []);

  useEffect(() => {
    // With the mouse captured, the browser keeps Esc for itself and only lets the mouse go.
    const onCapture = () => {
      const holds = view.current?.holdsPointer() ?? false, held = now.current.held;
      now.current.held = holds;
      setHolding(holds);
      if (held && !holds) pause("menu");
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || now.current.open || now.current.stage !== "playing") return;
      if (event.key === "Escape") {
        event.preventDefault();
        pause("menu");
      } else if (event.code === "KeyV") turnView();
    };
    document.addEventListener("pointerlockchange", onCapture);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerlockchange", onCapture);
      window.removeEventListener("keydown", onKey);
    };
  }, [pause, turnView]);

  // A gamepad has no events of its own: the page has to ask it, once per frame.
  useEffect(() => {
    if (!navigator.getGamepads) return;
    const reader = new PadReader();
    let frame = 0, last = performance.now();
    const ask = (time: number) => {
      frame = requestAnimationFrame(ask);
      const delta = Math.min(0.1, Math.max(0, time - last) / 1000), pad = reader.read(navigator.getGamepads(), delta);
      last = time;
      if (!pad) return;
      const state = now.current, world = view.current;
      if (state.stage === "playing" && !state.open) {
        world?.steerBy(pad.forward, pad.right, pad.run);
        world?.lookBy(pad.lookAcross, pad.lookDown);
        if (pad.pressed.has("jump")) world?.jump();
        world?.swimBy(pad.held.has("jump"), pad.held.has("back"));
        if (pad.pressed.has("use")) world?.useNearby();
        if (pad.pressed.has("view")) turnView();
        if (pad.pressed.has("aim")) world?.aimNext();
        for (const [at, button] of (["cast", "back"] as const).entries()) {
          // In the water the same button dives.
          const spell = !(button === "back" && world?.swimming) && pad.pressed.has(button) && world?.fight?.spells[at];
          if (spell) world?.castSpell(spell.key);
        }
        if (pad.pressed.has("menu")) pause("menu");
        return;
      }
      if (pad.pressed.has("down")) step(1);
      if (pad.pressed.has("up")) step(-1);
      if (pad.pressed.has("jump")) (document.activeElement as HTMLElement | null)?.click();
      if (pad.pressed.has("back") || pad.pressed.has("menu")) {
        document.querySelector("dialog[open]")?.dispatchEvent(new Event("cancel", { cancelable: true }));
      }
    };
    frame = requestAnimationFrame(ask);
    return () => cancelAnimationFrame(frame);
  }, [pause, turnView]);

  function leave() {
    save();
    show(null);
    view.current?.stopPlay();
    now.current.stage = "title";
    setStage("title");
    setNearby(null);
  }

  function change(next: typeof settings) {
    setSettings(next);
    writeSettings(localStorageOrNone(), next);
    view.current?.setLook(next.look, next.inverted);
    view.current?.setVolume(next.sound, next.music);
  }

  function closeSettings() {
    const playing = now.current.stage === "playing";
    if (settings.quality !== quality) {
      resume.current = playing ? save() : null;
      show(null);
      now.current.stage = "opening";
      setStage("opening");
      setQuality(settings.quality);
    } else show(playing ? "menu" : null);
  }

  return (
    <main className={`game game--${stage}`} data-stage={stage}>
      <div ref={host} key={quality} className="game__world" />

      {stage === "opening" && (
        <div className="game__opening" role="status" style={{ backgroundImage: "url(picture.jpg)" }}>
          {problem ? <p className="game__problem">{problem}</p> : loading ? <LoadingWorld loading={loading} /> : <p>Opening the world…</p>}
        </div>
      )}

      {stage === "title" && (
        <div className="game__title">
          <h1 className="game__name">{game.title}</h1>
          {game.author && <p className="game__author">by {game.author}</p>}
          {game.about && <p className="game__about">{game.about}</p>}
          <div className="game__buttons">
            {saved && <Button kind="main" large wide autoFocus onClick={() => begin(saved)}><Play size={16} /> Continue</Button>}
            <Button kind={saved ? "plain" : "main"} large wide autoFocus={!saved} onClick={() => begin(null)}>
              {!saved && <Play size={16} />} {saved ? "Start again" : "Play"}
            </Button>
            <Button large wide onClick={() => show("settings")}>Settings</Button>
            <Button large wide onClick={() => show("controls")}>Controls</Button>
            {IN_A_WINDOW && <Button large wide onClick={() => window.close()}>Quit</Button>}
          </div>
          {problem && <p className="game__problem" role="alert">{problem}</p>}
          <p className="game__made">Made with All Floors AI</p>
        </div>
      )}

      {stage === "playing" && (
        <div className="play">
          <ItemCount {...items} />
          <FightHud view={seen} preview={game.preview} touch={touch} />
          {goal && (
            <div className="game__goal">
              {found ? <><Check size={16} /> You found {named(goal.label)}</> : <>
                <span ref={needle} className="game__needle" aria-hidden="true">
                  <svg viewBox="0 0 16 16" width={16} height={16}><path d="M8 1l5 13-5-3-5 3z" fill="currentColor" /></svg>
                </span>
                Find {named(goal.label)} <span ref={metres} className="game__metres" />
              </>}
            </div>
          )}
          <div className="play__low">
            <div role="status">{caption && !open && <p className="play__caption">{caption}</p>}</div>
            {!open && <Breath share={breath} />}
            {!open && swims && !touch && <SwimKeys />}
            {!open && nearby && !touch && <p className="play__prompt"><kbd className="play__key">E</kbd>{nearby}</p>}
            {!open && !holding && !touch && <p className="play__prompt play__fades">Click to look around with the mouse</p>}
            {!touch && (
              <ul className="play__hints play__fades" aria-label="Controls">
                {[...HINTS, ...fightKeys(game.preview)].map(([key, act]) => <li key={key}><kbd className="play__key">{key}</kbd>{act}</li>)}
              </ul>
            )}
          </div>
          {touch && !open && <TouchPad canUse={Boolean(nearby)} swims={swims} onDive={(on) => view.current?.dive(on)} onSteer={(forward, right, run) => view.current?.steerBy(forward, right, run)}
            onJump={() => view.current?.jump()} onUse={() => view.current?.useNearby()} onMenu={() => pause("menu")} />}
        </div>
      )}

      {open === "menu" && (
        <Dialog title="Paused" onClose={goOn}>
          <div className="play__menu">
            <Button kind="main" large wide autoFocus onClick={goOn}>Keep playing</Button>
            <Button large wide onClick={turnView}>{firstPerson ? "Third person" : "First person"}</Button>
            <Button large wide onClick={() => show("settings")}>Settings</Button>
            <Button large wide onClick={() => show("controls")}>Controls</Button>
            <Button large wide onClick={leave}>Save and go to the title</Button>
          </div>
        </Dialog>
      )}
      {open === "settings" && <SettingsDialog settings={settings} music={Boolean(game.preview.music)} onChange={change} onClose={closeSettings} />}
      {open === "controls" && <ControlsDialog spells={game.preview.spells ?? []} onClose={() => show(now.current.stage === "playing" ? "menu" : null)} />}
      {open === "ending" && (
        <Dialog title={ending !== null || !(goal || game.collect) ? "You did it!" : goal ? `You found ${named(goal.label)}!` : "You found everything!"} onClose={goOn}>
          {ending && <p>{ending}</p>}
          <p>It took you {duration(saved?.seconds ?? 0)}.</p>
          <div className="play__menu">
            <Button kind="main" large wide autoFocus onClick={goOn}>Keep exploring</Button>
            <Button large wide onClick={leave}>Go to the title</Button>
          </div>
        </Dialog>
      )}
    </main>
  );
}

/** Some browsers refuse to even name the storage. Those play without saves. */
function localStorageOrNone(): Storage {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 };
  }
}
