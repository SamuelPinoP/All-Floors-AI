import { useEffect, useRef, useState } from "react";
import type { Project, SceneObject } from "../types";
import { IconButton, Spinner } from "../ui/Button";
import { ArrowUp, X } from "./Icons";
import "./ChatPanel.css";

export interface PendingChat {
  message: string;
  progress: string;
}

interface Props {
  project: Project | null;
  selected: SceneObject | null;
  pending: PendingChat | null;
  busy: boolean;
  onSend: (message: string) => void;
  onSelect: (id: string) => void;
  onClearSelection: () => void;
}

const EDIT_IDEAS = [
  "Add a modern building 10 feet tall with white walls.",
  "Add three streetlights.",
  "Set lighting to dusk.",
];
const WORLD_IDEAS = [
  "Create a coastal town with a harbor, modern buildings and palm trees at sunset.",
  "Generate a mountain island with a lake and dense pine forests.",
  "Create a cyberpunk city at night with futuristic buildings and neon signs.",
];

export function ChatPanel({ project, selected, pending, busy, onSend, onSelect, onClearSelection }: Props) {
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const turns = project?.chat_messages ?? [];
  const objects = new Map((project?.preview?.objects ?? []).map((object) => [object.id, object]));
  const ready = draft.trim().length >= (project?.preview ? 1 : 8);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length, pending]);

  function send() {
    if (busy || !ready) return;
    setDraft("");
    onSend(draft.trim());
  }

  return (
    <div className="chat">
      <div className="chat__turns" aria-live="polite">
        {!turns.length && !pending && <>
          <p className="chat__intro">{project?.preview
            ? "Say what to change in this world. Select something first to talk about it."
            : "Describe a world to create it."}</p>
          <div className="chat__ideas">
            {(project?.preview ? EDIT_IDEAS : WORLD_IDEAS).map((idea) => (
              <button type="button" className="chat__idea" key={idea} onClick={() => setDraft(idea)} disabled={busy}>{idea}</button>
            ))}
          </div>
        </>}
        {turns.map((turn) => (
          <div className="chat__turn" key={turn.id}>
            <p className="chat__you">{turn.message}</p>
            <div className={`chat__reply ${turn.error ? "chat__reply--error" : ""}`}>
              <p>{turn.reply}</p>
              {turn.changes.length > 0 && <div className="chips">
                {turn.changes.map((change, index) => {
                  const object = change.object_id ? objects.get(change.object_id) : undefined;
                  const label = object?.label ?? change.label ?? (change.type === "delete_objects"
                    ? `Removed ${change.object_ids?.length ?? 0} objects` : change.type.replaceAll("_", " "));
                  return object
                    ? <button type="button" key={index} className="chip" onClick={() => onSelect(object.id)}>{label}</button>
                    : <span key={index} className="chip">{label}</span>;
                })}
              </div>}
            </div>
          </div>
        ))}
        {pending && (
          <div className="chat__turn">
            <p className="chat__you">{pending.message}</p>
            <div className="chat__working" role="status"><Spinner /> {pending.progress}</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="chat__compose">
        {selected && (
          <div className="chat__about">
            About {selected.label}
            <IconButton label="Clear selected object" tip="left" onClick={onClearSelection}><X size={14} /></IconButton>
          </div>
        )}
        <div className="chat__box">
          <textarea
            className="chat__input"
            aria-label="Scene edit message"
            placeholder={project?.preview ? "Describe a change…" : "Describe a world…"}
            value={draft}
            maxLength={1200}
            rows={2}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
          />
          <IconButton label="Send" kind="main" tip="left" disabled={busy || !ready} onClick={send}><ArrowUp size={16} /></IconButton>
        </div>
      </div>
    </div>
  );
}
