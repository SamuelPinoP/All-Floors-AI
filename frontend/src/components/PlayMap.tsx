import { useEffect, useMemo, useRef } from "react";
import { placeNames } from "../lib/placeNames";
import { drawWorldMap } from "../lib/worldMap";
import type { Preview } from "../types";
import type { SceneView } from "../viewport/SceneView";
import "./PlayMap.css";

const PIXELS = 640;

/** The world from above while it is played, north up, with the player on it. */
export function PlayMap({ view, preview }: { view: () => SceneView | null; preview: Preview }) {
  const land = useRef<HTMLCanvasElement>(null), player = useRef<HTMLSpanElement>(null), size = preview.terrain.size_m;
  const names = useMemo(() => placeNames(preview).filter(({ kind }) => kind !== "low").slice(0, 14), [preview]);
  useEffect(() => { if (land.current) drawWorldMap(land.current, preview, PIXELS); }, [preview]);
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const spot = view()?.getPlayPosition(), dot = player.current;
      if (!spot || !dot) return;
      dot.style.left = `${(spot.x / size + 0.5) * 100}%`;
      dot.style.top = `${(spot.z / size + 0.5) * 100}%`;
      dot.style.transform = `translate(-50%, -50%) rotate(${-spot.yaw}rad)`;
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [view, size]);
  return (
    <aside className="play-map" aria-label="Map">
      <canvas ref={land} className="play-map__land" role="img" aria-label="The world from above, north up" />
      {names.map(({ id, text, at: [x, , z] }) => <span key={id} className="play-map__name" style={{ left: `${(x / size + 0.5) * 100}%`, top: `${(z / size + 0.5) * 100}%` }}>{text}</span>)}
      <span ref={player} className="play-map__you" role="img" aria-label="You" />
    </aside>
  );
}
