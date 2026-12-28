import { describe, expect, it } from "vitest";
import { portraitTime } from "./usePortraits";

describe("pictures in the Add panel", () => {
  it("take less time than the world does, however slow it is drawn", () => {
    for (const frame of [16, 40, 250, 2000]) expect(portraitTime(frame)).toBeLessThan(frame * 0.5);
    // A second is as long as anybody should wait for the next frame.
    expect(portraitTime(60_000)).toBe(1000);
    expect(portraitTime(-3)).toBe(0);
  });
});
