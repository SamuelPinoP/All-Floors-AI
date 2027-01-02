import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Turning, type Stand } from "../lib/designs";
import { Spinner } from "../ui/Button";
import "./DesignPicker.css";

/** A model that turns when it is dragged. `near` goes from all of it, 0, to the part people look at first, 1. */
export function OnStand({ open, name, near = 0, together }: { open: () => Promise<Stand | null>; name: string; near?: number; together?: Turning }) {
  const canvas = useRef<HTMLCanvasElement>(null), [alone] = useState(() => new Turning()), turn = together ?? alone, from = useRef<number | null>(null), redraw = useRef(() => {});
  const [stand, setStand] = useState<Stand | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true, made: Stand | null = null;
    open().then((next) => {
      made = next;
      if (live && next) setStand(next); else next?.dispose();
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; made?.dispose(); };
    // It opens once: `open` is made anew on every render of the panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const page = canvas.current;
    if (!stand || !page) return;
    let asked = 0;
    const draw = () => {
      asked = 0;
      const dots = Math.min(2, window.devicePixelRatio || 1), wide = Math.round(page.clientWidth * dots), tall = Math.round(page.clientHeight * dots);
      if (!wide || !tall) return;
      const picture = stand.draw({ turn: turn.at, near }, wide, tall);
      page.width = wide;
      page.height = tall;
      page.getContext("2d")?.drawImage(picture, 0, 0);
    };
    redraw.current = () => { asked ||= requestAnimationFrame(draw); };
    redraw.current();
    const again = () => redraw.current();
    const leave = turn.join(again);
    const sizes = new ResizeObserver(() => redraw.current());
    sizes.observe(page);
    return () => { cancelAnimationFrame(asked); sizes.disconnect(); leave(); };
  }, [stand, near, turn]);

  const drag = (event: PointerEvent) => {
    if (from.current === null) return;
    turn.by((event.clientX - from.current) * 0.011);
    from.current = event.clientX;
  };
  if (failed) return <p className="design__note">The picture could not be made.</p>;
  return <>
    {!stand && <Spinner />}
    <canvas ref={canvas} className="design__model" role="img" aria-label={name} data-ready={stand ? "" : undefined}
      onPointerDown={(event) => { from.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={drag} onLostPointerCapture={() => { from.current = null; }} />
  </>;
}
