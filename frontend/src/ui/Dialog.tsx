import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "../components/Icons";
import { Button, IconButton } from "./Button";
import "./Dialog.css";

/** A modal window. The browser keeps the focus inside it and gives it back on close. */
export function Dialog({ title, large, wide, full, bare, live, onClose, children, actions }: {
  title: string; large?: boolean; wide?: boolean; onClose: () => void; children: ReactNode; actions?: ReactNode;
  /** As large as the window allows, for work that needs room. */
  full?: boolean;
  /** The world behind it keeps drawing, so a change shows. */
  live?: boolean;
  /** Without its title bar, near the top of the window. */
  bare?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // Left alone, the browser starts on the close button, with its ring and its hint. Start where someone types, or on the window.
    const field = element?.querySelector<HTMLInputElement>("input[type=text]");
    if (field) field.select(); else element?.focus();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} tabIndex={-1} className={`dialog ${large ? "dialog--large" : ""} ${wide ? "dialog--wide" : ""} ${full ? "dialog--full" : ""} ${bare ? "dialog--bare" : ""}`}
      aria-label={bare ? title : undefined} aria-labelledby={bare ? undefined : heading} data-live={live || undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => { if (event.target === dialog.current) onClose(); }}>
      {!bare && <div className="dialog__head">
        <h2 className="dialog__title" id={heading}>{title}</h2>
        <IconButton label={`Close ${title.toLowerCase()}`} tip="left" onClick={onClose}><X size={16} /></IconButton>
      </div>}
      <div className="dialog__body">{children}</div>
      {actions && <div className="dialog__actions">{actions}</div>}
    </dialog>
  );
}

export function ConfirmDialog({ title, action, onConfirm, onClose, children }: {
  title: string; action: string; onConfirm: () => void; onClose: () => void; children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose} actions={<>
      <Button onClick={onClose}>Cancel</Button>
      <Button kind="danger" onClick={onConfirm}>{action}</Button>
    </>}>{children}</Dialog>
  );
}
