import { useState } from "react";
import type { PromptPreset } from "../lib/presets";
import { Sparkles } from "./Icons";

interface Props {
  value: string;
  busy: boolean;
  aiAvailable: boolean;
  modelState: string;
  presets: PromptPreset[];
  onChange: (value: string) => void;
  onSubmit: () => void;
  onUsePrompt: (text: string) => void;
}

export function PromptComposer({
  value,
  busy,
  aiAvailable,
  modelState,
  presets,
  onChange,
  onSubmit,
  onUsePrompt,
}: Props) {
  const [focused, setFocused] = useState(false);
  const ready = aiAvailable && modelState === "ready";

  const engineText = !aiAvailable
    ? "Deterministic planner · no AI"
    : modelState === "ready"
      ? "Qwen3-VL 8B · this GPU"
      : modelState === "loading"
        ? "Loading local model…"
        : "Qwen3-VL 8B · loads on demand";

  const handleKey = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className={`composer ${focused ? "focused" : ""}`}>
      <div className="composer-head">
        <div className="composer-title">
          <span className="spark-mark">
            <Sparkles size={13} />
          </span>
          Describe a world
        </div>
        <div className="composer-flow">text → validated blueprint → terrain + detailed assets</div>
      </div>

      <textarea
        className="composer-input"
        value={value}
        rows={2}
        maxLength={2000}
        placeholder="Create an 800m × 800m cyberpunk city at night with a river, 12 futuristic buildings, neon signs and streetlights…"
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={handleKey}
        disabled={busy}
        aria-label="Environment prompt"
      />

      <div className="composer-foot">
        <div className="composer-presets">
          {presets.slice(0, 3).map((preset) => (
            <button
              key={preset.title}
              className="preset-chip"
              onClick={() => onUsePrompt(preset.text)}
              disabled={busy}
              title={preset.text}
            >
              {preset.title}
            </button>
          ))}
        </div>
        <div className="composer-actions">
          <span className={`engine-note ${ready ? "ok" : aiAvailable ? "idle" : "warn"}`}>
            <i />
            {engineText}
          </span>
          <button className="btn btn-primary" onClick={onSubmit} disabled={busy || value.trim().length < 8}>
            {busy ? (
              <>
                <span className="button-spinner" /> Generating
              </>
            ) : (
              <>
                <Sparkles size={14} /> Generate
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
