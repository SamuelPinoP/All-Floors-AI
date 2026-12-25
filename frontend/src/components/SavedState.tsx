import { Button } from "../ui/Button";
import { Check } from "./Icons";
import "./SavedState.css";

export type Saving = "saved" | "saving" | "failed";

/** Says beside the world's name that its changes are kept, so nobody looks for a Save button. */
export function SavedState({ state, onRetry }: { state: Saving; onRetry: () => void }) {
  return (
    <span className={`saved saved--${state}`} role="status">
      {state === "saving" ? "Saving…" : state === "saved" ? <><Check size={14} />Saved</> : "Not saved"}
      {state === "failed" && <Button kind="quiet" onClick={onRetry}>Try again</Button>}
    </span>
  );
}
