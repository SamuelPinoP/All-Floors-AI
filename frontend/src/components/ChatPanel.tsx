import { useEffect, useRef, useState } from "react";
import type { Project, SceneObject } from "../types";
import { ArrowRight, Sparkles, X } from "./Icons";
import { EditHistoryControls } from "./EditHistory";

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
  onRestore: (cursor: number) => void;
}

const EDIT_SUGGESTIONS = [
  "Add a modern building 10 feet tall with white walls.",
  "Add three streetlights.",
  "Set lighting to dusk.",
];
const WORLD_SUGGESTIONS = [
  "Create a coastal town with a harbor, modern buildings and palm trees at sunset.",
  "Generate a mountain island with a lake and dense pine forests.",
  "Create a cyberpunk city at night with futuristic buildings and neon signs.",
];

export function ChatPanel({ project, selected, pending, busy, onSend, onSelect, onClearSelection, onRestore }: Props) {
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const turns = project?.chat_messages ?? [];
  const objects = new Map((project?.preview?.objects ?? []).map((object) => [object.id, object]));

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns.length, pending]);

  function send() {
    const message = draft.trim();
    if (!message || busy || (!project?.preview && message.length < 8)) return;
    setDraft("");
    onSend(message);
  }

  return (
    <div className="panel-body chat-panel">
      <div className="chat-heading">
        <span className="chat-mark"><Sparkles size={19} /></span>
        <div><div className="eyebrow">Scene assistant</div><h3>World chat</h3></div>
      </div>
      <EditHistoryControls history={project?.edit_history} busy={busy} onRestore={onRestore} />
      <p className="chat-intro">{project?.preview
        ? "Ask for changes to this world. Select an object to give the assistant context."
        : "Describe a world to create your first scene."}</p>
      {!turns.length && !pending && (
        <div className="chat-suggestions">
          <div className="eyebrow">Try a prompt</div>
          {(project?.preview ? EDIT_SUGGESTIONS : WORLD_SUGGESTIONS).map((suggestion) => (
            <button key={suggestion} onClick={() => setDraft(suggestion)} disabled={busy}>
              <span>{suggestion}</span><ArrowRight size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="chat-turns" aria-live="polite">
        {turns.map((turn) => (
          <div className="chat-turn" key={turn.id}>
            <div className="chat-user"><b>You</b><p>{turn.message}</p></div>
            <div className={`chat-reply ${turn.error ? "chat-error" : ""}`}>
              <b>{turn.error ? "Edit failed" : "Studio"}</b><p>{turn.reply}</p>
              <div className="chat-chips">
                {turn.changes.map((change, index) => {
                  const object = change.object_id ? objects.get(change.object_id) : undefined;
                  const label = object?.label ?? change.label ?? (change.type === "delete_objects"
                    ? `Removed ${change.object_ids?.length ?? 0} objects` : change.type.replaceAll("_", " "));
                  return object ? (
                    <button key={index} className="chat-chip" onClick={() => onSelect(object.id)} title="Select and focus object">
                      {label}
                    </button>
                  ) : <span key={index} className="chat-chip">{label}</span>;
                })}
              </div>
            </div>
          </div>
        ))}
        {pending && (
          <div className="chat-turn">
            <div className="chat-user"><b>You</b><p>{pending.message}</p></div>
            <div className="chat-reply" role="status"><span className="button-spinner" /> {pending.progress}</div>
          </div>
        )}
        <div ref={end} />
      </div>
      {selected && (
        <div className="chat-context">
          <span>Selected {selected.label}</span>
          <button className="icon-btn" onClick={onClearSelection} aria-label="Clear selected object"><X size={13} /></button>
        </div>
      )}
      <textarea
        className="chat-input"
        aria-label="Scene edit message"
        placeholder={selected ? `Ask about ${selected.label}…` : project?.preview ? "Describe a change to this world…" : "Describe the world you want to create…"}
        value={draft}
        maxLength={1200}
        rows={3}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      <div className="chat-actions">
        <span>Shift+Enter for a new line</span>
        <button className="btn btn-primary" disabled={busy || !draft.trim() || (!project?.preview && draft.trim().length < 8)} onClick={send}>
          <Sparkles size={13} /> Send
        </button>
      </div>
    </div>
  );
}
