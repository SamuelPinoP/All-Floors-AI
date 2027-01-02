import { describe, expect, it } from "vitest";
import type { SpeedResult } from "../viewport/speedTest";
import { compareAi, comparisonSays } from "./aiCompare";

const result = (fps: number, longest: number) => ({ fps, longest, slowest: fps / 2, frames: 900, gpu: 5, gpuSlow: 9, level: "high", width: 1, height: 1, triangles: 1, calls: 1 }) as SpeedResult;

function pc(loaded: boolean, flights: (SpeedResult | null)[]) {
  const did: string[] = [];
  let clock = 0;
  return { did, run: () => compareAi({ loaded, load: async () => { did.push("load"); clock += 21_000; }, unload: async () => { did.push("unload"); },
    measure: async () => { did.push("fly"); return flights.shift() ?? null; }, step: () => undefined, now: () => clock }) };
}

describe("a world with and without the AI", () => {
  it("flies once each way and leaves the AI as it was", async () => {
    const on = pc(true, [result(60, 80), result(61, 78)]), off = pc(false, [result(60, 80), result(90, 20)]);
    expect(await on.run()).toMatchObject({ loading: 21, loaded: { fps: 60 }, off: { fps: 61 } });
    expect(on.did).toEqual(["fly", "unload", "fly", "load"]);
    expect(await off.run()).toMatchObject({ loading: 21 });
    expect(off.did).toEqual(["load", "fly", "unload", "fly"]);
  });

  it("puts the AI back when a flight is stopped", async () => {
    const on = pc(true, [result(60, 80)]), off = pc(false, []);
    expect(await on.run()).toBeNull();
    expect(on.did.at(-1)).toBe("load");
    expect(await off.run()).toBeNull();
    expect(off.did.at(-1)).toBe("unload");
  });

  it("says what that means, and calls chance no gain", () => {
    expect(comparisonSays({ loaded: result(60, 80), off: result(62, 76), loading: 21 })).toContain("no clear difference");
    expect(comparisonSays({ loaded: result(60, 80), off: result(90, 20), loading: 21.4 })).toBe(
      "This world runs better without the AI: 50% more pictures a second, and a longest stop of 20 ms and not 80 ms. Loading it again takes 21 seconds.");
  });
});
