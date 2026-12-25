import { describe, expect, it } from "vitest";
import generationSource from "../../../backend/app/services/generation.py?raw";
import type { StageEvent } from "../types";
import { STAGE_DEFS, initialStages, mergeStage, saying } from "./stages";

const event = (stage: string, status: StageEvent["status"], message: string, duration_ms?: number): StageEvent => ({
  event: "stage",
  stage,
  status,
  message,
  duration_ms,
});

describe("initialStages", () => {
  it("lists every stage in order, all idle", () => {
    const rows = initialStages();
    expect(rows.map((row) => row.key)).toEqual(STAGE_DEFS.map((stage) => stage.key));
    expect(rows.every((row) => row.status === "idle" && row.message === undefined)).toBe(true);
  });

  it("returns fresh rows each time", () => {
    expect(initialStages()).not.toBe(initialStages());
    expect(initialStages()[0]).not.toBe(initialStages()[0]);
  });
});

describe("mergeStage", () => {
  it("updates only the stage the event names", () => {
    const rows = mergeStage(initialStages(), event("model", "running", "Loading weights…"));
    expect(rows.find((row) => row.key === "model")).toMatchObject({ status: "running", message: "Loading weights…" });
    expect(rows.filter((row) => row.status !== "idle")).toHaveLength(1);
  });

  it("keeps the last known duration when an event has none", () => {
    const done = mergeStage(initialStages(), event("build", "done", "Built.", 812));
    const again = mergeStage(done, event("build", "warning", "Rebuilt with warnings."));
    expect(again.find((row) => row.key === "build")).toMatchObject({ status: "warning", duration_ms: 812 });
  });

  it("ignores a stage the studio doesn't list and never mutates its input", () => {
    const rows = initialStages();
    const snapshot = structuredClone(rows);
    const merged = mergeStage(rows, event("unknown", "done", "?"));
    expect(merged).toEqual(snapshot);
    mergeStage(rows, event("parse", "done", "ok", 0));
    expect(rows).toEqual(snapshot);
  });
});

describe("saying", () => {
  it("has plain words for every stage", () => {
    for (const { key, label } of STAGE_DEFS) {
      expect(saying(key)).toMatch(/…$/);
      expect(saying(key)).not.toContain(label);
      expect(saying(key)).not.toMatch(/schema|semantic|blueprint|SQLite|deterministic/i);
    }
  });
});

describe("the backend's stages", () => {
  // The studio and the backend name stages separately; a stage the studio doesn't
  // list would never show its progress (AGENTS.md, mistake 9: two sides drifted).
  it("are all listed in the studio", () => {
    const emitted = new Set([...generationSource.matchAll(/await stage\(\s*"([a-z_]+)"/g)].map((match) => match[1]));
    expect(emitted.size).toBeGreaterThanOrEqual(5);
    expect([...emitted].filter((key) => !STAGE_DEFS.some((stage) => stage.key === key))).toEqual([]);
  });
});
