import { useEffect } from "react";
import type { HandleMode } from "../viewport/handles";
import { KEYS } from "../lib/shortcuts";
import { IconButton } from "../ui/Button";
import { Magnet, Move, Resize, Turn } from "./Icons";
import "./TransformBar.css";

const MODES = [
  { mode: "move", label: "Move", keys: KEYS.move, icon: Move },
  { mode: "turn", label: "Turn", keys: KEYS.turn, icon: Turn },
  { mode: "resize", label: "Resize", keys: KEYS.resize, icon: Resize },
] as const;

/** Chooses what the handles in the scene do. W, E and R switch between them. */
export function TransformBar({ mode, snap, steps, note, onMode, onSnap }: {
  mode: HandleMode; snap: boolean; steps: { moveStep: number; turnStep: number };
  /** What the drag going on has done so far. */
  note: string | null;
  onMode: (mode: HandleMode) => void; onSnap: (on: boolean) => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]"))) return;
      const chosen = MODES.find((item) => item.keys.toLowerCase() === event.key.toLowerCase());
      if (chosen) onMode(chosen.mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onMode]);

  return (
    <div className="transform">
      <div className="transform__bar" role="toolbar" aria-label="Handles">
        {MODES.map(({ mode: item, label, keys, icon: Icon }) => (
          <IconButton key={item} label={label} keys={keys} aria-pressed={mode === item} onClick={() => onMode(item)}><Icon size={16} /></IconButton>
        ))}
        <span className="transform__gap" />
        <IconButton label={snap ? `Snapping to ${steps.moveStep} m and ${steps.turnStep}°` : "Moving freely"} aria-pressed={snap} onClick={() => onSnap(!snap)}><Magnet size={16} /></IconButton>
      </div>
      {note && <span className="transform__note" role="status">{note}</span>}
    </div>
  );
}
