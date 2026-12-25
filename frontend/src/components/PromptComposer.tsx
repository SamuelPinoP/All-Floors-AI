import { useState, type KeyboardEvent } from "react";
import type { PromptPreset } from "../lib/presets";
import { Button, IconButton, Spinner } from "../ui/Button";
import { Sparkles } from "./Icons";
import "./PromptComposer.css";

interface Props {
  value: string;
  busy: boolean;
  presets: PromptPreset[];
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function PromptComposer({ value, busy, presets, onChange, onSubmit }: Props) {
  const [showIdeas, setShowIdeas] = useState(false);
  const ready = !busy && value.trim().length >= 8;
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (ready) onSubmit();
  };
  return (
    <div className="composer">
      {showIdeas && (
        <div className="composer__ideas" role="group" aria-label="Ideas">
          {presets.map((preset) => (
            <Button key={preset.title} disabled={busy} onClick={() => { onChange(preset.text); setShowIdeas(false); }}>
              {preset.title}
            </Button>
          ))}
        </div>
      )}
      <div className="composer__row">
        <IconButton label="Ideas" tip="top" large aria-expanded={showIdeas} disabled={busy}
          onClick={() => setShowIdeas(!showIdeas)}><Sparkles size={18} /></IconButton>
        <textarea className="composer__input" aria-label="Environment prompt" rows={1} maxLength={2000}
          placeholder="Describe a world…" value={value} disabled={busy}
          onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown} />
        <Button kind="main" large onClick={onSubmit} disabled={!ready}>
          {busy && <Spinner />}{busy ? "Building" : "Generate"}
        </Button>
      </div>
    </div>
  );
}
