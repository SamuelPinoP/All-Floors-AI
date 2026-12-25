import type { ReactNode } from "react";
import { IconButton } from "../ui/Button";
import { X } from "./Icons";
import "./Dock.css";

/** A panel beside the world. It takes room from the scene instead of covering it. */
export function Dock({ side, title, action, onClose, children }: {
  side: "left" | "right"; title: string; action?: ReactNode; onClose: () => void; children: ReactNode;
}) {
  return (
    <aside className={`dock dock--${side}`} aria-label={title}>
      <div className="dock__head">
        <h2 className="dock__title">{title}</h2>
        {action}
        <IconButton label={`Close ${title.toLowerCase()}`} tip="left" onClick={onClose}><X size={16} /></IconButton>
      </div>
      <div className="dock__body">{children}</div>
    </aside>
  );
}
