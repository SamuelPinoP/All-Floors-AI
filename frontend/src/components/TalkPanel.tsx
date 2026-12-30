import { useEffect, useRef, useState } from "react";
import { api, type Meeting } from "../api";
import type { Project, SceneObject } from "../types";
import type { SceneView } from "../viewport/SceneView";
import { Button, IconButton, Spinner } from "../ui/Button";
import { sayAloud, setVoicesOn, stopTalking, voicesOn } from "../lib/voices";
import { Speaker, SpeakerOff, X } from "./Icons";
import { standStill } from "../lib/stillWorld";
import "./TalkPanel.css";

const IDEAS = ["Who are you?", "What is there to see here?", "Who else lives here?", "Do you remember me?"];
/** Letters that somebody says in a second. */
const PACE = 26;

/** A talk with somebody in the world. They turn to you, answer in words, and do what they agree to. */
export function TalkPanel({ person, projectId, view, onProject, onClose }: {
  person: SceneObject; projectId: string; view: () => SceneView | null; onProject: (project: Project) => void; onClose: () => void;
}) {
  const [met, setMet] = useState<Meeting | null>(null);
  const [said, setSaid] = useState("");
  const [asked, setAsked] = useState("");
  const [source, setSource] = useState<"local AI" | "rules" | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [aloud, setAloud] = useState(voicesOn);
  const [problem, setProblem] = useState("");
  const field = useRef<HTMLInputElement>(null), leaving = useRef(0);

  useEffect(() => {
    let live = true;
    view()?.talkTo(person.id);
    field.current?.focus();
    api.meet(projectId, person.id).then((meeting) => {
      if (!live) return;
      setMet(meeting);
      setSaid(meeting.greeting);
    }, (cause: Error) => { if (live) setProblem(cause.message); });
    return () => { live = false; window.clearTimeout(leaving.current); view()?.talkTo(null); };
  }, [person.id, projectId, view]);

  // Their mouth moves while they speak, or for about as long as it takes to read.
  useEffect(() => {
    if (!said || !person.person) return;
    const quiet = () => view()?.saySomething(false);
    view()?.saySomething(true);
    if (aloud && sayAloud(said, person.id, person.person, quiet)) return () => { stopTalking(); quiet(); };
    const timer = window.setTimeout(quiet, Math.min(12_000, 400 + (said.length / PACE) * 1000));
    return () => window.clearTimeout(timer);
  }, [said, aloud, person, view]);

  async function ask(words: string) {
    const text = words.trim(), here = view()?.whereIs(person.id);
    if (!text || busy) return;
    setBusy(true);
    setProblem("");
    setMessage("");
    setAsked(text);
    setSaid("");
    try {
      const answer = await standStill(() => api.talk(projectId, person.id, { message: text, here: here ?? [person.position[0], person.position[2]], hour: (view()?.getPlayPosition()?.time ?? 0.5) * 24 }));
      setSaid(answer.say);
      setSource(answer.source);
      if (answer.project) {
        onProject(answer.project);
        // Whoever agreed to go somewhere goes, once their words are out.
        const doing = answer.project.preview?.objects.find(({ id }) => id === person.id)?.person?.doing;
        if (doing === "walk" || doing === "stroll") leaving.current = window.setTimeout(onClose, 1500 + (answer.say.length / PACE) * 1000);
      }
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "They didn't hear you. Try again.");
      setMessage(text);
    } finally {
      setBusy(false);
      field.current?.focus();
    }
  }

  async function forget() {
    try {
      await api.forget(projectId, person.id);
      const meeting = await api.meet(projectId, person.id);
      setMet(meeting);
      setAsked("");
      setSource(null);
      setSaid(meeting.greeting);
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "That didn't work. Try again.");
    }
  }

  const known = Boolean(met?.turns.length || source);
  return (
    <section className="talk" role="dialog" aria-label={`Talking to ${person.label}`} onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Escape") onClose();
    }}>
      <header className="talk__head">
        <h2 className="talk__name">{person.label}</h2>
        {source && <span className="talk__source">{source === "local AI" ? "Answered by your local AI" : "Answered by simple rules, not AI"}</span>}
        <IconButton label={aloud ? "Turn voices off" : "Turn voices on"} tip="left" onClick={() => { setVoicesOn(!aloud); setAloud(!aloud); }}>
          {aloud ? <Speaker size={16} /> : <SpeakerOff size={16} />}
        </IconButton>
        <IconButton label="Say goodbye" keys="Esc" tip="left" onClick={onClose}><X size={16} /></IconButton>
      </header>
      {asked && <p className="talk__you">{asked}</p>}
      <p className="talk__said" role="status">{busy ? <><Spinner /> Thinking…</> : said}</p>
      {problem && <p className="talk__problem" role="alert">{problem}</p>}
      <form className="talk__form" onSubmit={(event) => { event.preventDefault(); void ask(message); }}>
        <input ref={field} className="field__input" aria-label={`Say something to ${person.label}`} placeholder={`Say something, or ask them to go somewhere`}
          value={message} maxLength={400} autoComplete="off" onChange={(event) => setMessage(event.target.value)} />
        <Button kind="main" type="submit" disabled={busy || !message.trim()}>Say</Button>
      </form>
      <div className="talk__ideas">
        {IDEAS.slice(0, known ? 4 : 3).map((idea) => <Button key={idea} kind="quiet" disabled={busy} onClick={() => void ask(idea)}>{idea}</Button>)}
        {known && <Button kind="quiet" disabled={busy} onClick={() => void forget()}>Forget what I said</Button>}
      </div>
    </section>
  );
}
