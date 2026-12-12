import type { StageRow } from "../types";
import { Alert, Check, ChevronRight } from "./Icons";

interface Props {
  stages: StageRow[];
  headline: string;
}

export function GenerationProgress({ stages, headline }: Props) {
  const completed = stages.filter((s) => s.status === "done" || s.status === "warning").length;
  const total = stages.length;
  const percent = Math.max(4, (completed / total) * 100);

  return (
    <div className="generation-card panel-glass" role="status" aria-live="polite">
      <div className="generation-head">
        <span className="spinner" />
        <div>
          <div className="generation-title">Generating environment</div>
          <div className="generation-sub">{headline}</div>
        </div>
      </div>
      <div className="generation-bar">
        <div className="generation-fill" style={{ width: `${percent}%` }} />
      </div>
      <div className="generation-steps">
        {stages.map((stage) => (
          <div key={stage.key} className={`generation-step ${stage.status}`}>
            <span className="step-state">
              {stage.status === "done" ? (
                <Check size={12} />
              ) : stage.status === "warning" ? (
                <Alert size={12} />
              ) : stage.status === "running" ? (
                <span className="mini-spinner" />
              ) : (
                <ChevronRight size={11} />
              )}
            </span>
            <span className="step-label">{stage.label}</span>
            <span className="step-detail">
              {stage.status === "done" && stage.duration_ms != null
                ? `${stage.duration_ms} ms`
                : stage.status === "running"
                  ? "working"
                  : ""}
            </span>
          </div>
        ))}
      </div>
      <div className="generation-note">
        Local execution · stages and timings come from the backend, not a simulated animation.
      </div>
    </div>
  );
}
