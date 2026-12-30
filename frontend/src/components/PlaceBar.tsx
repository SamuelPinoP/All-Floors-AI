import { useEffect } from "react";
import { Button } from "../ui/Button";
import "./PlaceBar.css";

/** What to do with something that was picked and isn't in the world yet. */
export function PlaceBar({ name, busy, onMiddle, onKeep }: {
  name: string; busy: boolean;
  /** Puts it where the view looks, for somebody without a mouse. */
  onMiddle: () => void;
  onKeep: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      onKeep();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });
  return (
    <div className="place-bar" role="group" aria-label={`Place ${name}`}>
      <p className="place-bar__words" role="status">Click where <strong>{name}</strong> should stand. The right button turns the view.</p>
      <Button disabled={busy} onClick={onMiddle}>In the middle of the view</Button>
      <Button kind="quiet" disabled={busy} onClick={onKeep}>Keep it in Created</Button>
    </div>
  );
}
