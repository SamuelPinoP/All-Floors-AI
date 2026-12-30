import { describe, expect, it } from "vitest";
import { REST, shadowTurns, type ShadowNeed } from "./shadowTurns";

const need = (more: Partial<ShadowNeed> = {}): ShadowNeed => ({ drawn: true, at: 0, wanted: true, always: false, ...more });

describe("the turns of the sun's shadows", () => {
  it("draws at most one layer for a picture while somebody flies, and forgets none", () => {
    const needs = [need(), need(), need()], drawn = [0, 0, 0];
    for (let now = 1000; now < 11_000; now += 16) {
      const turns = shadowTurns(needs, now);
      expect(turns.length).toBeLessThanOrEqual(1);
      for (const index of turns) { needs[index].at = now; drawn[index] += 1; }
    }
    drawn.forEach((times, index) => {
      expect(times).toBeGreaterThan(10_000 / REST[index] * 0.7);
      expect(times).toBeLessThanOrEqual(10_000 / REST[index] + 1);
    });
  });

  it("draws nothing when nothing changed", () => expect(shadowTurns([need({ wanted: false }), need({ wanted: false })], 9999)).toEqual([]));

  it("never shows a layer that was not drawn yet", () => {
    expect(shadowTurns([need({ drawn: false }), need({ drawn: false }), need({ drawn: false })], 0)).toEqual([0, 1, 2]);
  });

  it("follows somebody who walks in every picture, with one of the others at most", () => {
    expect(shadowTurns([need({ always: true, at: 990 }), need({ at: 500 }), need({ at: 10 })], 1000)).toEqual([0, 2]);
  });

  it("lets nothing wait for a photo", () => expect(shadowTurns([need({ at: 999 }), need({ at: 999 }), need({ wanted: false })], 1000, true)).toEqual([0, 1]));
});
