import { describe, expect, it } from "vitest";
import { standsStill, standStill } from "./stillWorld";

describe("a world that waits for an AI", () => {
  it("stands still from the question to the last answer, also when one goes wrong", async () => {
    let answer!: (words: string) => void, fail!: (cause: Error) => void;
    expect(standsStill()).toBe(false);
    const one = standStill(() => new Promise<string>((resolve) => { answer = resolve; }));
    const two = standStill(() => new Promise<string>((_, reject) => { fail = reject; }));
    expect(standsStill()).toBe(true);
    answer("yes");
    expect(await one).toBe("yes");
    expect(standsStill()).toBe(true);
    fail(new Error("no"));
    await expect(two).rejects.toThrow("no");
    expect(standsStill()).toBe(false);
  });
});
