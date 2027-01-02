import { useEffect, useId, useRef, useState } from "react";
import { freeName, MOST_VIEWS, renamed, sameName, withView } from "../lib/views";
import type { SavedView } from "../types";
import { Button, IconButton } from "../ui/Button";
import { TextField } from "../ui/Field";
import { Eye, Pencil, Trash } from "./Icons";
import "./Views.css";

interface Props {
  views: SavedView[];
  busy: boolean;
  /** What the camera sees now. */
  here: () => Omit<SavedView, "name"> | null;
  onGo: (view: SavedView) => void;
  /** Resolves to whether they were saved. */
  onChange: (views: SavedView[]) => Promise<boolean>;
}

/** The views of a world: go to one, keep what you see now, rename one or take it away. */
export function ViewsBox({ views, busy, here, onGo, onChange }: Props) {
  const [name, setName] = useState(""), title = useId();
  /** The one that is being renamed, by its old name, and its new one. */
  const [renaming, setRenaming] = useState<{ old: string; name: string } | null>(null);
  const taken = views.some((view) => sameName(view.name, name)), full = views.length >= MOST_VIEWS && !taken;

  async function keep() {
    const seen = here();
    if (!seen || full || busy) return;
    if (await onChange(withView(views, { name: name.trim() || freeName(views), ...seen }))) setName("");
  }

  async function rename() {
    if (!renaming) return;
    const list = renamed(views, renaming.old, renaming.name);
    if (!list || await onChange(list)) setRenaming(null);
  }

  return (
    <section className="views__box" role="dialog" aria-labelledby={title} onKeyDown={(event) => {
      if (event.key !== "Escape" || !renaming) return;
      event.stopPropagation();
      setRenaming(null);
    }}>
      <h3 id={title} className="views__title">Views</h3>
      {views.length > 0 && <ol className="views__list">
        {views.map((view) => (
          <li key={view.name} className="views__row">
            {renaming?.old === view.name ? (
              <form className="views__rename" onSubmit={(event) => { event.preventDefault(); void rename(); }}>
                <TextField label={`New name for ${view.name}`} value={renaming.name} maxLength={60} autoFocus onChange={(value) => setRenaming({ old: view.name, name: value })} />
                <Button type="submit" disabled={busy}>Rename</Button>
              </form>
            ) : <>
              <button type="button" className="views__go" onClick={() => onGo(view)}>{view.name}</button>
              <IconButton label={`Rename ${view.name}`} tip="top" disabled={busy} onClick={() => setRenaming({ old: view.name, name: view.name })}><Pencil size={14} /></IconButton>
              <IconButton label={`Take ${view.name} away`} tip="top" disabled={busy} onClick={() => void onChange(views.filter((one) => one !== view))}><Trash size={14} /></IconButton>
            </>}
          </li>
        ))}
      </ol>}
      {!views.length && <p className="views__hint">Keep what you see now under a name, and come back to it at any time.</p>}
      <form className="views__keep" onSubmit={(event) => { event.preventDefault(); void keep(); }}>
        <TextField label="Name" value={name} maxLength={60} placeholder={freeName(views)} onChange={setName} />
        <Button type="submit" disabled={busy || full}>{taken ? "Put it in its place" : "Keep this view"}</Button>
      </form>
      {full && <p className="views__hint">A world keeps {MOST_VIEWS} views. Take one away first.</p>}
    </section>
  );
}

/** The button for them, beside the other ones of the camera. */
export function Views(props: Props) {
  const [open, setOpen] = useState(false), root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  return (
    <div className="views" ref={root} onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.stopPropagation();
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    }}>
      <IconButton label="Views you keep" tip="left" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}><Eye size={16} /></IconButton>
      {open && <ViewsBox {...props} />}
    </div>
  );
}
