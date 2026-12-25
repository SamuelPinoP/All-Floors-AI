import { describe, expect, it } from "vitest";
import { JOBS, labelOf, READS, STUDIOS, studiosFor, WRITES, type Kind } from "./studios";

const KINDS = Object.keys(WRITES) as Kind[];

describe("the programs that the studio suggests", () => {
  it("have a label only with a reason, a source and a day", () => {
    for (const { name, page, checked, for: uses } of STUDIOS) {
      expect(page, name).toMatch(/^https:\/\//);
      expect(checked, name).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(Date.parse(checked), name).toBeLessThanOrEqual(Date.now());
      for (const { job } of uses) expect(JOBS, name).toHaveProperty(job);
      for (const { label, why, source } of uses) if (label) {
        expect(why, name).toBeTruthy();
        expect(source, name).toMatch(/^https:\/\//);
      }
    }
  });

  it("open what the studio writes and give back what it reads", () => {
    for (const kind of KINDS) for (const { studio } of studiosFor(kind)) {
      expect(studio.reads, studio.name).toContain(WRITES[kind]);
      expect(studio.gives.some((format) => READS[kind].includes(format)), studio.name).toBe(true);
    }
  });

  it("have one recommendation for each job, and something free for each kind", () => {
    for (const kind of KINDS) {
      const choices = studiosFor(kind), jobs = choices.filter(({ use }) => use.label === "recommended").map(({ use }) => use.job);
      expect(new Set(jobs).size, kind).toBe(jobs.length);
      expect(jobs.length, kind).toBeGreaterThan(0);
      expect(choices.some(({ studio }) => studio.free), kind).toBe(true);
      expect(labelOf(choices[0].use), kind).toMatch(/^Recommended for /);
    }
  });
});
