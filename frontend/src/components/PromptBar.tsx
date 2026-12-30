import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import type { ChatTurn, EditHistory, Project, SceneObject } from "../types";
import { answeredBy, answerParts, answerStep } from "../lib/answers";
import { Button, IconButton, Spinner } from "../ui/Button";
import { joined, pictureIn } from "../lib/pictures";
import { usePicture } from "../lib/usePicture";
import { ArrowUp, Chat, Picture, Sparkles, X } from "./Icons";
import { PictureNote } from "./PictureNote";
import "./PromptBar.css";

export interface PendingChat {
  message: string;
  progress: string;
}

interface Props {
  /** The open world to change, or null to make a new one. */
  project: Project | null;
  value: string;
  selected: SceneObject | null;
  pending: PendingChat | null;
  busy: boolean;
  notice: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onSelect?: (ids: string[]) => void;
  /** Undo or redo up to a place in the edit history. */
  onRestore?: (cursor: number) => void;
  /** Opens the way to another program for the sound that an answer speaks of. */
  onFurther?: (further: NonNullable<ChatTurn["further"]>) => void;
  onClearSelection?: () => void;
  /** Gives up on the answer that is being worked on. */
  onStop?: () => void;
  /** Opens the designs that a message was answered with. */
  onDesigns?: (turn: string) => void;
}

const CHANGES = ["Add three streetlights.", "Set lighting to dusk.", "Add a farmer who walks around.", "Add a modern building 10 feet tall with white walls."];

function Turn({ turn, objects, history, busy, onSelect, onRestore, onDesigns, onFurther }: {
  turn: ChatTurn; objects: Set<string>; history?: EditHistory; busy: boolean;
  onSelect?: (ids: string[]) => void; onRestore?: (cursor: number) => void; onDesigns?: (turn: string) => void; onFurther?: Props["onFurther"];
}) {
  const step = answerStep(turn, history), by = answeredBy(turn), word = step?.undone ? "Redo" : "Undo";
  return (
    <div className="prompt__turn">
      <p className="prompt__you">{turn.message}</p>
      <div className={`prompt__reply ${turn.error ? "prompt__reply--error" : ""}`}>
        <p className={`prompt__answer ${step?.undone ? "prompt__answer--undone" : ""}`}>
          {answerParts(turn, (id) => objects.has(id)).map((part, index) => (part.ids
            ? <button type="button" key={index} className="prompt__link" onClick={() => onSelect?.(part.ids!)}>{part.text}</button>
            : <span key={index}>{part.text}</span>))}
        </p>
        {by && <span className="prompt__by" title={by.long}>{by.short}</span>}
        {turn.designs && <Button kind="quiet" disabled={busy} aria-label={`See the designs: ${turn.message}`}
          onClick={() => onDesigns?.(turn.id)}>See the designs</Button>}
        {step && step.cursor !== null && <Button kind="quiet" disabled={busy} aria-label={`${word}: ${turn.message}`}
          onClick={() => onRestore?.(step.cursor!)}>{word}</Button>}
        {turn.further && <Button disabled={busy} aria-label={`Take it further: ${turn.message}`} onClick={() => onFurther?.(turn.further!)}>Take it further</Button>}
      </div>
    </div>
  );
}

/** The one place to type: it makes worlds and changes them, and shows what came of it. */
export function PromptBar({
  project, value, selected, pending, busy, notice, onChange, onSubmit, onSelect, onRestore, onFurther, onClearSelection, onDesigns, onStop,
}: Props) {
  const [talk, setTalk] = useState<"closed" | "latest" | "all">("closed");
  const [ideas, setIdeas] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  // Typing goes on while a picture is read, so its words join what is there by then.
  const typed = useRef(value);
  useEffect(() => { typed.current = value; });
  const { state: picture, look, clear } = usePicture(({ prompt }) => { onChange(joined(typed.current, prompt)); input.current?.focus(); });
  const log = useRef<HTMLDivElement>(null);
  const turns = project?.chat_messages ?? [];
  const objects = new Set((project?.preview?.objects ?? []).map((object) => object.id));
  const changing = project !== null;
  const ready = !busy && value.trim().length >= (changing ? 1 : 8);
  const shown = talk === "all" ? turns : talk === "latest" ? turns.slice(-1) : [];
  // What was asked elsewhere, such as in Add, is answered here too.
  const working = changing && pending !== null, [wasWorking, setWasWorking] = useState(false);
  if (working !== wasWorking) {
    setWasWorking(working);
    if (working && talk === "closed") setTalk("latest");
  }

  useEffect(() => {
    log.current?.scrollTo?.({ top: log.current.scrollHeight });
  }, [turns.length, talk, pending]);

  // "/" jumps to the prompt from anywhere, like a search box.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, dialog")) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function submit() {
    if (!ready) return;
    setIdeas(false);
    onSubmit();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  function take(event: ClipboardEvent | DragEvent, from: DataTransfer | null) {
    const file = changing || busy ? null : pictureIn(from?.files);
    if (!file) return;
    event.preventDefault();
    void look(file);
  }

  return (
    <div className="prompt">
      <div role="status">{notice && <div className="prompt__notice">{notice}</div>}</div>
      {(shown.length > 0 || pending) && (
        <div ref={log} className="prompt__talk" role="log" aria-label="Conversation">
          {shown.map((turn) => <Turn key={turn.id} turn={turn} objects={objects} history={project?.edit_history} busy={busy}
            onSelect={onSelect} onRestore={onRestore} onDesigns={onDesigns} onFurther={onFurther} />)}
          {pending && (
            <div className="prompt__turn">
              <p className="prompt__you">{pending.message}</p>
              <div className="prompt__reply"><Spinner /> <span className="prompt__progress">{pending.progress}</span>
                {onStop && <Button kind="quiet" onClick={onStop}>Stop</Button>}</div>
            </div>
          )}
        </div>
      )}
      <div className={`prompt__box ${over ? "prompt__box--over" : ""}`}
        onDragOver={(event) => { if (!changing && event.dataTransfer.types.includes("Files")) { event.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)} onDrop={(event) => { setOver(false); take(event, event.dataTransfer); }}>
        {!changing && <PictureNote state={picture} onClear={clear} />}
        {(ideas || selected) && (
          <div className="prompt__extras">
            {ideas && CHANGES.map((idea) => (
              <Button key={idea} disabled={busy} onClick={() => { onChange(idea); setIdeas(false); input.current?.focus(); }}>
                {idea}
              </Button>
            ))}
            {!ideas && selected && <span className="prompt__about">{selected.label}
              <IconButton label="Clear selected object" tip="top" onClick={onClearSelection}><X size={13} /></IconButton></span>}
          </div>
        )}
        <div className="prompt__row">
          {changing && <IconButton label="Ideas" tip="top" large aria-expanded={ideas} disabled={busy}
            onClick={() => setIdeas(!ideas)}><Sparkles size={18} /></IconButton>}
          {turns.length > 0 && (
            <IconButton label="Conversation" tip="top" large aria-expanded={talk === "all"}
              onClick={() => setTalk(talk === "all" ? "closed" : "all")}><Chat size={18} /></IconButton>
          )}
          {!changing && <>
            <input ref={files} type="file" hidden accept="image/*" aria-label="Picture for a new world"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void look(file); }} />
            <IconButton label="Start from a photo or a sketch" tip="top" large disabled={busy || picture.at === "reading"}
              onClick={() => files.current?.click()}><Picture size={18} /></IconButton>
          </>}
          <textarea ref={input} className="prompt__input" rows={1} maxLength={changing ? 1200 : 2000}
            aria-label={changing ? "Change this world" : "Describe a world"} aria-keyshortcuts="/"
            placeholder={changing ? (selected ? `Change ${selected.label}…` : "Change this world…") : "Describe a world…"}
            value={value} readOnly={busy} aria-busy={busy} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown}
            onPaste={(event) => take(event, event.clipboardData)} />
          {changing
            ? <IconButton label="Send" kind="main" large tip="top" disabled={!ready} onClick={submit}><ArrowUp size={18} /></IconButton>
            : <Button kind="main" large disabled={!ready} onClick={submit}>Generate</Button>}
        </div>
      </div>
    </div>
  );
}
