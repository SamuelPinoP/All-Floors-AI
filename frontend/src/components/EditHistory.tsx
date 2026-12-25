import type { EditHistory as History } from "../types";
import { KEYS } from "../lib/shortcuts";
import { timeAgo } from "../lib/format";
import { IconButton, pressable } from "../ui/Button";
import { Section } from "../ui/Panel";
import { Redo, Undo } from "./Icons";
import "./EditHistory.css";

interface Props {
  history?: History;
  busy: boolean;
  onRestore: (cursor: number) => void;
}

export function EditHistoryControls({ history, busy, onRestore }: Props) {
  const cursor = history?.cursor ?? 0;
  const length = history?.entries.length ?? 0;
  return (
    <div className="edit-history">
      <IconButton label="Undo" keys={KEYS.undo} disabled={busy || cursor === 0} onClick={() => onRestore(cursor - 1)}>
        <Undo size={16} />
      </IconButton>
      <IconButton label="Redo" keys={KEYS.redo} disabled={busy || cursor >= length} onClick={() => onRestore(cursor + 1)}>
        <Redo size={16} />
      </IconButton>
    </div>
  );
}

export function EditHistoryList({ history, busy, onRestore }: Props) {
  const cursor = history?.cursor ?? 0;
  const entries = history?.entries ?? [];
  const rows = [{ label: "World as generated", at: "" }, ...entries];
  return (
    <Section title={`${entries.length} ${entries.length === 1 ? "change" : "changes"}`}>
      {rows.map((entry, index) => (
        <button type="button" key={index} {...pressable(busy || cursor === index, () => onRestore(index))}
          aria-current={cursor === index || undefined}
          className={`edit-history__row ${index > cursor ? "edit-history__row--undone" : ""}`}>
          <span>{entry.label}</span>
          <span className="edit-history__when">
            {cursor === index ? "Now" : index > cursor ? "Undone" : entry.at && timeAgo(entry.at)}
          </span>
        </button>
      ))}
    </Section>
  );
}
