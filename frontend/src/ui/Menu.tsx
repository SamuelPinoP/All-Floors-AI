import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./Button";
import "./Menu.css";

export interface MenuItem {
  label: string;
  note?: string;
  href?: string;
  onSelect?: () => void;
  /** For a list with one choice: whether this is it. */
  checked?: boolean;
}

/** A button that opens a short list. Arrow keys move, Escape closes. */
export function Menu({ label, items, disabled, up, icon, children }: {
  label: string; items: MenuItem[]; disabled?: boolean; up?: boolean;
  /** The button is only a picture, so the label is its name. */
  icon?: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const rows = () => [...(root.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];

  useEffect(() => {
    if (!open) return;
    rows()[0]?.focus();
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (!open) return;
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape" || event.key === "Tab") {
      setOpen(false);
      if (event.key === "Escape") root.current?.querySelector("button")?.focus();
    } else if (event.key === "ArrowDown") list[(at + 1) % list.length]?.focus();
    else if (event.key === "ArrowUp") list[(at - 1 + list.length) % list.length]?.focus();
    else return;
    event.stopPropagation();
    if (event.key !== "Tab") event.preventDefault();
  }

  return (
    <div className="menu" ref={root} onKeyDown={onKeyDown}>
      <Button kind="quiet" aria-haspopup="menu" aria-expanded={open} aria-label={up || icon ? label : undefined} title={icon ? label : undefined} className={icon ? "button--icon" : undefined} disabled={disabled} onClick={() => setOpen(!open)}>
        {children}
      </Button>
      {open && (
        <div className={`menu__list ${up ? "menu__list--up" : ""}`} role="menu" aria-label={label}>
          {items.map((item) => {
            const body = <>{item.label}{item.note && <span className="menu__note">{item.note}</span>}</>;
            const pick = () => { setOpen(false); item.onSelect?.(); };
            return item.href
              ? <a key={item.label} role="menuitem" className="menu__item" href={item.href} onClick={pick}>{body}</a>
              : <button key={item.label} type="button" className="menu__item" onClick={pick}
                {...(item.checked === undefined ? { role: "menuitem" } : { role: "menuitemradio", "aria-checked": item.checked })}>{body}</button>;
          })}
        </div>
      )}
    </div>
  );
}
