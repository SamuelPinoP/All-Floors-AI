import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { DOCK, dockKey, fitDock, readDock, saveDock } from "../lib/dockWidth";
import { IconButton } from "../ui/Button";
import { X } from "./Icons";
import "./Dock.css";

/** A panel beside the world. It takes room from the scene instead of covering it. */
export function Dock({ side, title, action, onClose, children }: {
  side: "left" | "right"; title: string; action?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  const [width, setWidth] = useState(() => readDock(localStorage, side));
  const held = useRef<{ x: number; width: number; rem: number } | null>(null);
  const settle = (next: number) => { setWidth(next); saveDock(localStorage, side, next); };

  function drag(event: PointerEvent) {
    const from = held.current;
    if (from) setWidth(fitDock(from.width + (event.clientX - from.x) * (side === "left" ? 1 : -1) / from.rem));
  }

  // Closing a panel gives the keyboard back to what opened it, unless the focus has moved on.
  useEffect(() => {
    const opener = document.activeElement;
    return () => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <aside className={`dock dock--${side}`} aria-label={title} style={{ width: `${width}rem` }}>
      <div className="dock__head">
        <h2 className="dock__title">{title}</h2>
        {action}
        <IconButton label={`Close ${title.toLowerCase()}`} tip="left" onClick={onClose}><X size={16} /></IconButton>
      </div>
      <div className="dock__body">{children}</div>
      <div className="dock__edge" role="separator" aria-orientation="vertical" aria-label="Width of the panel" tabIndex={0}
        aria-valuemin={DOCK.least} aria-valuemax={DOCK.most} aria-valuenow={width} title="Drag to resize, double-click for the usual width"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          held.current = { x: event.clientX, width, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 };
        }}
        onPointerMove={drag} onLostPointerCapture={() => { held.current = null; saveDock(localStorage, side, width); }} onDoubleClick={() => settle(DOCK.usual)}
        onKeyDown={(event) => {
          const next = dockKey(event.key, side, width);
          if (next === null) return;
          event.preventDefault();
          event.stopPropagation();
          settle(next);
        }} />
    </aside>
  );
}
