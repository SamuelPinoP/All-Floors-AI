import { useImperativeHandle, useLayoutEffect, useRef, type PointerEvent, type Ref } from "react";
import { axisSpots, type AxisEnd, type Facing } from "../lib/axisBall";
import type { Side } from "../viewport/SceneView";
import "./AxisBall.css";

const REACH = 29, DRAG = 3;
const LOOKS: Array<{ end: AxisEnd; axis: "x" | "y" | "z"; side?: Side; label?: string; letter?: string }> = [
  { end: "right", axis: "x", side: "right", label: "Look from the right", letter: "X" }, { end: "left", axis: "x", side: "left", label: "Look from the left" },
  { end: "above", axis: "y", side: "above", label: "Look from above", letter: "Y" }, { end: "below", axis: "y" },
  { end: "front", axis: "z", side: "front", label: "Look from the front", letter: "Z" }, { end: "back", axis: "z", side: "back", label: "Look from the back" },
];

/** A ball in the corner that turns with the view. A click on an axis looks along it, and dragging the ball turns the view. */
export function AxisBall({ facing, onLook, onTurn, turned }: {
  /** Which way the view faces when the ball appears. */
  facing: () => Facing | null;
  onLook: (side: Side) => void;
  /** How far the ball was dragged, in pixels. */
  onTurn: (across: number, down: number) => void;
  /** Called for every new direction. It moves the ball without drawing the page again. */
  turned: Ref<(facing: Facing) => void>;
}) {
  const ball = useRef<HTMLDivElement>(null);
  const held = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  function turn(now: Facing) {
    for (const { end, x, y, near, covered } of axisSpots(now)) {
      const spot = ball.current?.querySelector<HTMLElement>(`[data-end="${end}"]`), line = ball.current?.querySelector(`[data-line="${end}"]`);
      if (!spot) continue;
      spot.style.transform = `translate(${(x * REACH).toFixed(1)}px, ${(y * REACH).toFixed(1)}px)`;
      spot.style.zIndex = String(Math.round(near * 10) + 11);
      spot.style.opacity = (0.72 + near * 0.28).toFixed(2);
      // One that lies under another can't be clicked, so it isn't offered. The keyboard keeps its place.
      if (document.activeElement !== spot) spot.style.visibility = covered ? "hidden" : "";
      line?.setAttribute("x2", (x * REACH).toFixed(1));
      line?.setAttribute("y2", (y * REACH).toFixed(1));
    }
  }
  useImperativeHandle(turned, () => turn);
  useLayoutEffect(() => {
    const now = facing();
    if (now) turn(now);
  }, [facing]);

  function drag(event: PointerEvent<HTMLDivElement>) {
    const from = held.current;
    if (!from) return;
    const across = event.clientX - from.x, down = event.clientY - from.y;
    if (!from.moved && Math.hypot(across, down) < DRAG) return;
    if (!from.moved) event.currentTarget.setPointerCapture(event.pointerId);
    held.current = { x: event.clientX, y: event.clientY, moved: true };
    onTurn(across, down);
  }

  return (
    <div className="axes" ref={ball} role="group" aria-label="Look along an axis"
      onPointerDown={(event) => { if (event.button === 0) held.current = { x: event.clientX, y: event.clientY, moved: false }; }}
      onPointerMove={drag} onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }} onPointerLeave={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) held.current = null;
      }}>
      <svg className="axes__lines" width="84" height="84" viewBox="-42 -42 84 84" aria-hidden="true">
        {LOOKS.filter(({ letter }) => letter).map(({ end, axis }) => <line key={end} data-line={end} className={`axes__line axes__line--${axis}`} x1="0" y1="0" x2="0" y2="0" />)}
      </svg>
      {LOOKS.map(({ end, axis, side, label, letter }) => side
        ? <button key={end} type="button" data-end={end} className={`axes__end axes__end--${axis} ${letter ? "" : "axes__end--far"}`} aria-label={label} title={label}
          tabIndex={letter ? 0 : -1} onClick={() => onLook(side)}>{letter}</button>
        : <span key={end} data-end={end} className={`axes__end axes__end--${axis} axes__end--far`} aria-hidden="true" />)}
    </div>
  );
}
