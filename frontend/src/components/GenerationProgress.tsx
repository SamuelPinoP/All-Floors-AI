import type { StageRow } from "../types";
import { Spinner } from "../ui/Button";
import "./GenerationProgress.css";

interface Props {
  stages: StageRow[];
  headline: string;
}

export function GenerationProgress({ stages, headline }: Props) {
  const finished = stages.filter((stage) => stage.status === "done" || stage.status === "warning").length;
  return (
    <div className="progress" role="status" aria-live="polite">
      <div className="progress__head"><Spinner /> {headline}</div>
      <div className="progress__track" role="progressbar" aria-label="World progress"
        aria-valuemin={0} aria-valuemax={stages.length} aria-valuenow={finished}>
        <div className="progress__fill" style={{ width: `${Math.max(4, (finished / stages.length) * 100)}%` }} />
      </div>
    </div>
  );
}
