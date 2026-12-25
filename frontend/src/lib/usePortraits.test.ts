import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Addable } from "./starters";
import { drawInTurn } from "./usePortraits";

const THINGS = ["tree", "house", "lamp"].map((id) => ({ id, thing: { id } })) as unknown as Addable[];

describe("pictures in the Add panel", () => {
  let clock = 0;
  beforeEach(() => { clock = 0; vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); vi.spyOn(performance, "now").mockImplementation(() => clock); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  const run = (draw: () => string | null) => { const made = new Map<string, string>(), stop = drawInTurn(THINGS, (id) => made.has(id), draw, (id, picture) => made.set(id, picture)); return { made, stop }; };

  it("leaves the world three times as long as a picture took", () => {
    const { made } = run(() => { clock += 2000; return "picture"; });
    vi.advanceTimersByTime(16);
    expect(made.size).toBe(1);
    vi.advanceTimersByTime(5900);
    expect(made.size).toBe(1);
    vi.advanceTimersByTime(100);
    expect(made.size).toBe(2);
  });

  it("waits for a world that takes minutes, and then draws everything", () => {
    let there = false;
    const { made } = run(() => (there ? "picture" : null));
    vi.advanceTimersByTime(120_000);
    expect(made.size).toBe(0);
    there = true;
    vi.advanceTimersByTime(400);
    expect([...made.keys()]).toEqual(["tree", "house", "lamp"]);
  });

  it("stops when the panel closes", () => {
    const { made, stop } = run(() => "picture");
    stop();
    vi.advanceTimersByTime(1000);
    expect(made.size).toBe(0);
  });
});
