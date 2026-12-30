import { useEffect, useMemo, useRef, useState } from "react";
import { placeNames, withRoom } from "../lib/placeNames";
import type { Preview } from "../types";
import type { SceneView } from "../viewport/SceneView";
import { Button } from "../ui/Button";
import "./WholeWorld.css";

/** The names over a world that is looked at from outside, and what can be shown there. A click on the land goes there. */
export function WholeWorld({ view, preview, onLeave }: { view: () => SceneView | null; preview: Preview; onLeave: () => void }) {
  const [named, setNamed] = useState(true), [tinted, setTinted] = useState(false);
  const names = useMemo(() => placeNames(preview), [preview]), layer = useRef<HTMLDivElement>(null);

  // The names follow the view, so their places are set on the page itself and not through React.
  useEffect(() => {
    if (!named) return;
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const tags = layer.current?.children, spots = view()?.onScreen(names.map(({ at }) => at));
      if (!tags || !spots) return;
      const free = withRoom(spots.map((spot, i) => spot && { ...spot, wide: (tags[i] as HTMLElement).offsetWidth }));
      spots.forEach((spot, i) => {
        const tag = tags[i] as HTMLElement;
        tag.style.visibility = free[i] ? "visible" : "hidden";
        if (spot) tag.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px) translate(-50%, -100%)`;
      });
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [named, names, view]);

  useEffect(() => { view()?.tintByHeight(tinted); }, [tinted, view, preview]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      onLeave();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onLeave]);

  return <>
    {named && <div ref={layer} className="whole-world__names" aria-label="Names of places" role="list">
      {names.map(({ id, text, kind }) => <span key={id} role="listitem" className={`whole-world__name whole-world__name--${kind}`}>{text}</span>)}
    </div>}
    <div className="whole-world" role="group" aria-label="Whole world">
      <p className="whole-world__words">Click a place to go there.</p>
      <Button aria-pressed={named} onClick={() => setNamed(!named)}>Names</Button>
      <Button aria-pressed={tinted} onClick={() => setTinted(!tinted)}>Heights</Button>
      <Button kind="main" onClick={onLeave}>Back</Button>
    </div>
  </>;
}
