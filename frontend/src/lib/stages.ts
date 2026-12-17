import type { StageEvent, StageRow } from "../types";

/** The generation stages the studio lists, in order. Keys match the backend's stage events. */
export const STAGE_DEFS: ReadonlyArray<{ key: string; label: string }> = [
  { key: "parse", label: "Parse request" },
  { key: "model", label: "Local model" },
  { key: "inference", label: "AI blueprint" },
  { key: "validate", label: "Schema validation" },
  { key: "validation", label: "Semantic checks" },
  { key: "planning", label: "Task planning" },
  { key: "build", label: "Terrain + assets" },
  { key: "save", label: "Save project" },
];

export function initialStages(): StageRow[] {
  return STAGE_DEFS.map((stage) => ({ ...stage, status: "idle" }));
}

/** The rows with one stage event applied. A stage the studio doesn't list changes nothing. */
export function mergeStage(rows: StageRow[], event: StageEvent): StageRow[] {
  return rows.map((row) =>
    row.key === event.stage
      ? {
          ...row,
          status: event.status,
          message: event.message,
          duration_ms: event.duration_ms ?? row.duration_ms,
        }
      : row,
  );
}
