import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import "./Menu.css";

export interface Action { label: string; keys?: string; disabled?: boolean; danger?: boolean; run: () => void }

/** What a right-click opens: groups of actions with a line between them. */
export function ContextMenu({ label, at, groups, onClose }: {
  label: string; at: { x: number; y: number }; groups: Action[][]; onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];

  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect(), edge = 8;
    element.style.left = `${Math.max(edge, Math.min(at.x, window.innerWidth - width - edge))}px`;
    element.style.top = `${Math.max(edge, Math.min(at.y, window.innerHeight - height - edge))}px`;
  }, [at]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    menu.current?.focus();
    const outside = (event: Event) => { if (!menu.current?.contains(event.target as Node)) onClose(); };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("wheel", outside, true);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("wheel", outside, true);
      window.removeEventListener("blur", onClose);
      // An action may have moved the focus on purpose, such as to a name.
      if (!document.activeElement || document.activeElement === document.body) before?.focus();
    };
  }, [onClose]);

  function onKeyDown(event: KeyboardEvent) {
    const list = items(), index = list.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") list[(index + 1) % list.length]?.focus();
    else if (event.key === "ArrowUp") list[(index - 1 + list.length) % list.length]?.focus();
    else if (event.key === "Home") list[0]?.focus();
    else if (event.key === "End") list.at(-1)?.focus();
    else if (event.key === "Escape" || event.key === "Tab") onClose();
    else { event.stopPropagation(); return; }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div ref={menu} className="menu__list menu__list--here" role="menu" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}>
      {groups.filter((group) => group.length).map((group, index) => (
        <div key={index} role="group" className="menu__group">
          {group.map(({ label: name, keys, disabled, danger, run }) => (
            <button key={name} type="button" role="menuitem" aria-disabled={disabled || undefined} tabIndex={-1}
              className={`menu__item menu__item--row ${danger ? "menu__item--danger" : ""}`}
              onClick={() => { if (!disabled) { onClose(); run(); } }}>
              {name}{keys && <kbd>{keys}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
