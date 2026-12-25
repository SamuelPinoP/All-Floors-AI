import type { Project } from "../../types";
import { number, timeAgo } from "../../lib/format";
import { Empty, Section } from "../../ui/Panel";
import { EditHistoryList } from "../EditHistory";

export function History({ project, busy, onRestore }: {
  project: Project | null; busy: boolean; onRestore: (cursor: number) => void;
}) {
  if (!project || (!project.history.length && !project.edit_history?.entries.length)) {
    return <Empty title="No history yet">Every world you generate and every change you make is listed here.</Empty>;
  }
  return (
    <div className="details">
      <EditHistoryList history={project.edit_history} busy={busy} onRestore={onRestore} />
      <Section title="Generated worlds" note={String(project.history.length)}>
        {[...project.history].reverse().map((entry, index) => (
          <div key={`${entry.at}-${index}`}>
            {entry.name}
            <div className="details__sub">
              {timeAgo(entry.at)} · {number(entry.objects)} objects · {entry.ai ? "local AI" : "without AI"}
            </div>
            <div className="details__sub">{entry.prompt}</div>
          </div>
        ))}
      </Section>
    </div>
  );
}
