import { useState } from "react";
import type { ProjectSummary } from "../../types";
import { number, timeAgo } from "../../lib/format";
import { IconButton } from "../../ui/Button";
import { ConfirmDialog } from "../../ui/Dialog";
import { Empty } from "../../ui/Panel";
import { Trash } from "../Icons";
import "./WorldsPanel.css";

export function WorldsPanel({ projects, currentId, busy, onOpen, onDelete }: {
  projects: ProjectSummary[]; currentId: string | null; busy: boolean;
  onOpen: (id: string) => void; onDelete: (id: string) => void;
}) {
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  if (!projects.length) return <Empty title="No worlds yet">Describe one below to make it.</Empty>;
  return (
    <div className="worlds">
      {projects.map((item) => (
        <div key={item.id} className={`worlds__item ${item.id === currentId ? "worlds__item--open" : ""}`}>
          <button type="button" className="worlds__open" onClick={() => onOpen(item.id)} disabled={busy}
            aria-current={item.id === currentId || undefined}>
            <span className="worlds__name">{item.name}</span>
            <span className="worlds__meta">
              {item.has_preview ? `${number(item.object_count)} objects` : "Empty"} · {timeAgo(item.updated_at)}
            </span>
          </button>
          <IconButton label={`Delete ${item.name}`} tip="left" disabled={busy} onClick={() => setDeleting(item)}>
            <Trash size={14} />
          </IconButton>
        </div>
      ))}
      {deleting && (
        <ConfirmDialog title={`Delete ${deleting.name}?`} action="Delete world" onClose={() => setDeleting(null)}
          onConfirm={() => { onDelete(deleting.id); setDeleting(null); }}>
          Its objects, edits and chat are removed from this PC. This can't be undone.
        </ConfirmDialog>
      )}
    </div>
  );
}
