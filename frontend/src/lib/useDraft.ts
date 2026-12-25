import { useEffect, useRef, useState } from "react";

/**
 * A setting that shows its effect while it changes, and is saved once at the end.
 *
 * `show` draws a value that isn't saved yet, and draws the saved one again for null.
 * `save` resolves to something falsy when it failed.
 */
export function useDraft<T>(saved: T, show: (value: T | null) => void, save: (value: T) => Promise<unknown>) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const latest = useRef<{ value: T } | null>(null);
  const showing = useRef(show);
  useEffect(() => { showing.current = show; });
  // Leaving in the middle of a change gives it up.
  useEffect(() => () => { if (latest.current) showing.current(null); }, []);

  function change(value: T) {
    latest.current = { value };
    setDraft(latest.current);
    show(value);
  }

  async function commit(): Promise<boolean> {
    const mine = latest.current;
    if (!mine) return false;
    const ok = Boolean(await save(mine.value));
    // A newer change may have started meanwhile. It stays on screen.
    if (latest.current === mine) {
      latest.current = null;
      setDraft(null);
      if (!ok) show(null);
    }
    return ok;
  }

  return {
    value: draft ? draft.value : saved,
    /** Shows a value without saving it. */
    change,
    /** Saves what is shown, as one undo step. */
    commit,
    /** Shows and saves at once, for a press instead of a drag. */
    choose: (value: T) => { change(value); return commit(); },
  };
}
