import type { EditHistory as History } from "../types";
import { timeAgo } from "../lib/format";

interface Props {
  history?: History;
  busy: boolean;
  onRestore: (cursor: number) => void;
}

export function EditHistoryControls({ history, busy, onRestore }: Props) {
  const cursor = history?.cursor ?? 0;
  const length = history?.entries.length ?? 0;
  return (
    <div className="edit-history-controls">
      <button className="btn btn-tiny" disabled={busy || cursor === 0} onClick={() => onRestore(cursor - 1)}
        title="Undo edit (Ctrl+Z)">Undo</button>
      <button className="btn btn-tiny" disabled={busy || cursor >= length} onClick={() => onRestore(cursor + 1)}
        title="Redo edit (Ctrl+Y)">Redo</button>
    </div>
  );
}

export function EditHistoryList({ history, busy, onRestore }: Props) {
  const cursor = history?.cursor ?? 0;
  const entries = history?.entries ?? [];
  return (
    <section className="edit-history-list">
      <div className="eyebrow">Scene edits</div>
      <h3>{entries.length} edit {entries.length === 1 ? "batch" : "batches"}</h3>
      <EditHistoryControls history={history} busy={busy} onRestore={onRestore} />
      <button className="edit-history-row" disabled={busy || cursor === 0} onClick={() => onRestore(0)}>
        <span>Original scene</span><small>{cursor === 0 ? "Current" : "Restore"}</small>
      </button>
      {entries.map((entry, index) => (
        <button className="edit-history-row" key={index} disabled={busy || cursor === index + 1}
          onClick={() => onRestore(index + 1)}>
          <span>{entry.label}<small>{timeAgo(entry.at)}</small></span>
          <small>{cursor === index + 1 ? "Current" : index >= cursor ? "Undone" : "Restore"}</small>
        </button>
      ))}
    </section>
  );
}
