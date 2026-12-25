import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Alert, Check, Info } from "../components/Icons";
import "./Panel.css";

export function Section({ title, note, action, children }: {
  title: string; note?: string; action?: ReactNode; children: ReactNode;
}) {
  return (
    <section className="section">
      <div className="section__head">
        <h3 className="section__title">{title}</h3>
        {note && <span className="section__note">{note}</span>}
        {action}
      </div>
      {children}
    </section>
  );
}

/** Name and value pairs. A row whose value is null is left out. */
export function Facts({ rows }: { rows: Array<[name: string, value: ReactNode]> }) {
  return (
    <dl className="facts">
      {rows.filter(([, value]) => value !== null && value !== undefined).map(([name, value]) => (
        <div className="facts__row" key={name}>
          <dt className="facts__name">{name}</dt>
          <dd className="facts__value">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Chips({ items }: { items: ReactNode[] }) {
  return <div className="chips">{items.map((item, index) => <span className="chip" key={index}>{item}</span>)}</div>;
}

export function Notice({ tone = "plain", role, children }: {
  tone?: "plain" | "good" | "warn" | "bad"; role?: "status" | "alert"; children: ReactNode;
}) {
  const Mark = tone === "good" ? Check : tone === "plain" ? Info : Alert;
  return (
    <div className={`notice ${tone === "plain" ? "" : `notice--${tone}`}`} role={role}>
      <Mark size={15} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3 className="empty__title">{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Tabs<T extends string>({ label, value, tabs, onChange }: {
  label: string; value: T; tabs: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  function move(event: KeyboardEvent) {
    const at = tabs.findIndex((tab) => tab.id === value);
    const next = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const index = (next + tabs.length) % tabs.length;
    onChange(tabs[index].id);
    list.current?.querySelectorAll("button")[index]?.focus();
  }
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={list} onKeyDown={move}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" className="tabs__tab" aria-selected={tab.id === value}
          tabIndex={tab.id === value ? 0 : -1} onClick={() => onChange(tab.id)}>
          {tab.label}
        </button>
      ))}
    </div>
  );
}
