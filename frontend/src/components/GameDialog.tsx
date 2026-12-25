import { useEffect, useMemo, useRef, useState } from "react";
import type { Project } from "../types";
import { api } from "../api";
import { modelFiles } from "../lib/gameModels";
import { peopleFiles } from "../lib/gamePeople";
import { goalsOf } from "../lib/goals";
import { fileName, saveFile } from "../lib/saveFile";
import { Button, Spinner } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Select, TextField } from "../ui/Field";
import "./GameDialog.css";

const AUTHOR_KEY = "p2w-game-author";
/** How many places are tried before the game starts out without a goal. */
const TRIES = 6;
/** Picking up everything is a goal too. */
const ALL = "*all";

/** Asks for the few things a game needs beside its world, and hands over the ZIP. */
export function GameDialog({ project, canReach, onBack, onClose }: {
  project: Project; canReach: (id: string) => boolean; onBack: () => void; onClose: () => void;
}) {
  const goals = useMemo(() => (project.preview ? goalsOf(project.preview) : []), [project]);
  const [title, setTitle] = useState(project.name);
  const [author, setAuthor] = useState(() => localStorage.getItem(AUTHOR_KEY) ?? "");
  const [about, setAbout] = useState("");
  const items = project.preview?.objects.filter(({ parts }) => parts?.item).length ?? 0;
  const [goal, setGoal] = useState(items ? ALL : "");
  const chosen = useRef(false);
  /** What is known about the way to each goal. */
  const [ways, setWays] = useState<Record<string, boolean>>({});
  const [windows, setWindows] = useState(false);
  const [kind, setKind] = useState<"browser" | "windows">("browser");
  const [making, setMaking] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState("");

  // Starts out with the first thing that a player can really get to.
  useEffect(() => {
    if (items) return;
    const timer = window.setTimeout(() => {
      const known: Record<string, boolean> = {};
      const first = goals.slice(0, TRIES).find(({ id }) => (known[id] = canReach(id)));
      setWays((before) => ({ ...before, ...known }));
      // Never in place of what somebody picked in the meantime.
      if (first && !chosen.current) setGoal(first.id);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [goals, items, canReach]);

  // The program for a Windows app comes with the installed studio.
  useEffect(() => {
    let here = true;
    api.gameKinds().then((kinds) => { if (here) setWindows(kinds.windows); }).catch(() => {});
    return () => { here = false; };
  }, []);

  function choose(id: string) {
    chosen.current = true;
    setGoal(id);
    if (id && id !== ALL && !(id in ways)) setWays({ ...ways, [id]: canReach(id) });
  }

  async function make() {
    setMaking(true);
    setProblem("");
    localStorage.setItem(AUTHOR_KEY, author.trim());
    try {
      const people = await peopleFiles(project.preview!);
      const file = await api.game(project.id, { people, models: modelFiles(project.preview!), title: title.trim(), author: author.trim(), about: about.trim(), goal: goal === ALL ? null : goal || null, collect: goal === ALL, windows: kind === "windows" });
      saveFile(file, `${fileName(title, "game")}-game.zip`);
      setDone(true);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The game could not be made.");
    } finally {
      setMaking(false);
    }
  }

  return (
    <Dialog title="Make a game" onClose={onClose} actions={<>
      <Button onClick={onBack}>Back</Button>
      <Button kind="main" disabled={making || !title.trim()} onClick={() => void make()}>
        {making ? <><Spinner /> Making…</> : "Download game"}
      </Button>
    </>}>
      <div className="gamemaker">
        <TextField label="Title" value={title} maxLength={60} autoFocus onChange={setTitle} />
        <TextField label="Made by" value={author} maxLength={60} placeholder="Your name, shown on the title screen" onChange={setAuthor} />
        <TextField label="Opening words" value={about} maxLength={240} placeholder="What the player reads first" onChange={setAbout} />
        <Select label="What to find" value={goal} onChange={choose}
          options={[{ value: "", label: "Nothing, just explore" }, ...(items ? [{ value: ALL, label: `Everything to pick up (${items})` }] : []), ...goals.map(({ id, label }) => ({ value: id, label }))]} />
        {windows && (
          <Select label="Play it" value={kind} onChange={(next) => { setKind(next); setDone(false); }}
            options={[{ value: "browser", label: "In a web browser" }, { value: "windows", label: "As a Windows app" }]} />
        )}
        {goal && ways[goal] === false && (
          <p className="gamemaker__warn">A player can't walk there from the start. Move it, or pick something else.</p>
        )}
        <p role="status" className={problem ? "gamemaker__bad" : undefined}>
          {problem || (done ? `Your game is in your downloads. Unzip it, then double-click ${kind === "windows" ? "the program with its name. Windows may warn that it isn't signed" : "index.html"}.` : "It gets a title screen, a menu, settings and saves. An arrow shows the way to what players look for.")}
        </p>
      </div>
    </Dialog>
  );
}
