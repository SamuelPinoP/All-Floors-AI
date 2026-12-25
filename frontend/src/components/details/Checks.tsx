import type { Project } from "../../types";
import { clockTime, duration, number, titleCase } from "../../lib/format";
import { ButtonLink } from "../../ui/Button";
import { Empty, Facts, Notice, Section } from "../../ui/Panel";
import { Alert, Check, Download } from "../Icons";

/** Who made the world (local AI, the built-in planner or a sample) and what was checked. */
export function Checks({ project }: { project: Project | null }) {
  const engine = project?.engine;
  if (!project || !engine) return <Empty title="Nothing checked yet">Generate a world to see how it was made.</Empty>;
  const { preview, validation } = project;
  const slowest = Math.max(1, ...Object.values(preview?.stage_ms ?? {}));
  return (
    <div className="details">
      <Notice tone={engine.ai ? "good" : "plain"}>
        {engine.ai ? "Planned by the local AI model on this PC."
          : engine.provider === "bundled" ? "A sample made by hand and shipped with the studio. Not AI."
            : "Planned without AI, by the studio's built-in planner."}
        {engine.fallback_reason && <div className="details__sub">{engine.fallback_reason}</div>}
      </Notice>
      <Section title="Planning">
        <Facts rows={[
          ["Planner", engine.name],
          ["Time", duration(engine.duration_ms)],
          ["Output tokens", engine.completion_tokens ? number(engine.completion_tokens) : null],
          ["Tokens per second", engine.tokens_per_second || null],
          ["Tries", engine.attempts],
          ["Seed", preview?.stats.seed ?? null],
          ["Finished", clockTime(project.updated_at)],
        ]} />
      </Section>
      {preview && (
        <Section title="Build time" note={duration(preview.total_ms)}>
          {Object.entries(preview.stage_ms).map(([stage, ms]) => (
            <div className="details__bar" key={stage}>
              <span>{titleCase(stage)}</span>
              <span className="details__track">
                <span className="details__fill" style={{ width: `${Math.max(2, (ms / slowest) * 100)}%` }} />
              </span>
              <span className="details__bar-value">{ms} ms</span>
            </div>
          ))}
        </Section>
      )}
      {validation && (
        <Section title="Checks" note={validation.ok ? "all passed" : "worth a look"}>
          {validation.checks.map((check) => (
            <div key={check.id}
              className={`details__row details__row--${check.status === "pass" ? "good" : check.status === "warn" ? "warn" : "bad"}`}>
              {check.status === "pass" ? <Check size={14} /> : <Alert size={14} />}
              <div>{check.label}<div className="details__sub">{check.detail}</div></div>
              <span className="details__time">{check.status === "pass" ? "" : check.status}</span>
            </div>
          ))}
          {validation.repairs.length > 0 && (
            <ul className="details__list">{validation.repairs.map((repair, index) => <li key={index}>{repair}</li>)}</ul>
          )}
        </Section>
      )}
      <Section title="Export">
        <div className="details__actions">
          {preview && <>
            <ButtonLink href={`/api/projects/${project.id}/play/export/glb`}><Download size={14} /> GLB</ButtonLink>
            <ButtonLink href={`/api/projects/${project.id}/play/export/godot`}><Download size={14} /> Godot project</ButtonLink>
          </>}
          <ButtonLink href={`/api/projects/${project.id}/export`}><Download size={14} /> Project file</ButtonLink>
        </div>
      </Section>
    </div>
  );
}
