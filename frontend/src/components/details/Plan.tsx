import type { PlanTask, Project } from "../../types";
import { duration } from "../../lib/format";
import { Button } from "../../ui/Button";
import { Empty, Section } from "../../ui/Panel";
import { Alert, Check, Clock, Refresh } from "../Icons";

const TONE: Record<PlanTask["status"], string> = {
  done: "good", failed: "bad", deferred: "plain", planned: "plain", running: "plain",
};

/** The steps the engines ran, with the time each one took. */
export function Plan({ project, busy, onRebuild }: { project: Project | null; busy: boolean; onRebuild: () => void }) {
  const plan = project?.plan;
  if (!plan) return <Empty title="No build steps yet">Generate a world to see how it was built.</Empty>;
  return (
    <div className="details">
      <Section title={`${plan.tasks.length} build steps`} action={
        <Button onClick={onRebuild} disabled={busy}><Refresh size={13} /> Rebuild</Button>
      }>
        {plan.tasks.map((task) => {
          const Mark = task.status === "done" ? Check : task.status === "failed" ? Alert : Clock;
          return (
            <div className={`details__row details__row--${TONE[task.status]}`} key={task.id}>
              <Mark size={14} />
              <div>
                {task.title}
                <div className="details__sub">{task.op}{task.params && ` · ${task.params}`}</div>
                {task.status === "deferred" && <div className="details__sub">{task.detail ?? "Planned, not built yet."}</div>}
              </div>
              <span className="details__time">
                {task.status === "deferred" ? "planned" : task.duration_ms != null ? duration(task.duration_ms) : task.status}
              </span>
            </div>
          );
        })}
      </Section>
    </div>
  );
}
