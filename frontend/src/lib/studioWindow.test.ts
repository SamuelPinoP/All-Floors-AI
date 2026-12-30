import { describe, expect, it } from "vitest";
import { updateWords, type UpdateNews } from "./studioWindow";

const NEWS: UpdateNews = { state: "current", version: "0.6.0", installed: "0.5.9", share: 0, why: "", automatic: true };

describe("what Settings says about updates", () => {
  it("says how far a new version is without rounding up to done", () => {
    expect(updateWords({ ...NEWS, state: "getting", share: 0.999 })).toBe("Getting version 0.6.0: 99%. You can go on working.");
  });
  it("says why a version waits for a press", () => {
    expect(updateWords({ ...NEWS, state: "found" })).toBe("Version 0.6.0 is out.");
    expect(updateWords({ ...NEWS, state: "found", why: "It waits for you." })).toBe("Version 0.6.0 is out. It waits for you.");
  });
  it("names the version that is here now after an update", () => {
    expect(updateWords({ ...NEWS, state: "updated", version: "0.5.9" })).toBe("Updated to version 0.5.9 just now.");
  });
});
