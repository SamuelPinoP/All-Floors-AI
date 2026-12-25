import { useEffect, useLayoutEffect, useRef, type PointerEvent } from "react";
import { flushSync } from "react-dom";

/** The number after pulling `pixels` to the side. Shift is for exact work, Ctrl for long ways. */
export const pulled = (from: number, pixels: number, step: number, { shiftKey = false, ctrlKey = false } = {}, min = -Infinity) =>
  Math.max(min, from + pixels * step * (shiftKey ? 0.1 : ctrlKey ? 10 : 1));

/** Pull a label sideways to change the number beside it. Letting go saves it, and Esc goes back. */
export function useScrub({ value, step, min, disabled, onChange, onCommit }: {
  /** What one pixel changes. Without it, there is nothing to pull. */
  value: number | string; step?: number; min?: number; disabled?: boolean; onChange: (value: string) => void; onCommit?: () => void;
}) {
  const latest = useRef({ onChange, onCommit });
  useLayoutEffect(() => { latest.current = { onChange, onCommit }; });
  // Drawn at once, so that what is saved is the last number shown.
  const change = (next: string) => flushSync(() => latest.current.onChange(next));
  // What was reached so far, so that Shift and Ctrl change the speed from here on.
  const dragged = useRef(false);
  const pull = useRef<{ id: number; from: string; at: number; now: number; moved: boolean; stop: () => void } | null>(null);

  function finish(back: boolean) {
    const mine = pull.current;
    if (!mine) return;
    pull.current = null;
    mine.stop();
    if (!mine.moved) return;
    if (back) change(mine.from);
    latest.current.onCommit?.();
  }
  useEffect(() => () => pull.current?.stop(), []);

  return {
    "data-scrub": disabled || !step ? undefined : true,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !step || disabled || value === "" || !Number.isFinite(Number(value))) return;
      dragged.current = false;
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        finish(true);
      };
      window.addEventListener("keydown", onKey, true);
      event.currentTarget.setPointerCapture(event.pointerId);
      pull.current = { id: event.pointerId, from: String(value), at: event.clientX, now: Number(value), moved: false,
        stop: () => window.removeEventListener("keydown", onKey, true) };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const mine = pull.current;
      if (!mine || event.pointerId !== mine.id) return;
      const by = event.clientX - mine.at;
      if (!mine.moved && Math.abs(by) < 3) return;
      mine.moved = dragged.current = true;
      mine.now = pulled(mine.now, by, step ?? 0, event, min);
      mine.at = event.clientX;
      change(String(Number(mine.now.toFixed(2))));
    },
    onPointerUp: () => finish(false),
    onPointerCancel: () => finish(true),
    // A label would put the cursor in its field after a pull.
    onClick: (event: { preventDefault: () => void }) => { if (dragged.current) event.preventDefault(); },
  };
}
