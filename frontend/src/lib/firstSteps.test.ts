import { expect, it } from "vitest";
import { firstStepsSeen, rememberFirstSteps, stepsDone, type Step } from "./firstSteps";

function person() {
  const listeners = new Map<string, EventListener>(), did: Step[] = [];
  const stop = stepsDone({
    addEventListener: (name: string, listener: EventListener) => { listeners.set(name, listener); },
    removeEventListener: (name: string) => { listeners.delete(name); },
  } as unknown as Window, (step) => did.push(step));
  const world = { closest: () => ({}) }, panel = { closest: () => null };
  const act = (name: string, event: object, inWorld = true) => listeners.get(name)?.({ target: inWorld ? world : panel, ...event } as unknown as Event);
  return { act, did, stop, listeners };
}

it("ticks off turning the view after a real drag in the world", () => {
  const { act, did } = person();
  act("pointerdown", { button: 0, clientX: 0, clientY: 0 }, false);
  act("pointermove", { clientX: 90, clientY: 0 });
  act("pointerup", {});
  act("pointerdown", { button: 0, clientX: 0, clientY: 0 });
  act("pointermove", { clientX: 5, clientY: 0 });
  expect(did).toEqual([]);
  act("pointermove", { clientX: 40, clientY: 0 });
  expect(did).toEqual(["turn"]);
});

it("ticks off flying only while the right button is held", () => {
  const { act, did, stop, listeners } = person();
  act("keydown", { key: "w" });
  act("pointerdown", { button: 2, clientX: 0, clientY: 0 });
  act("keydown", { key: "x" });
  expect(did).toEqual([]);
  act("keydown", { key: "W" });
  expect(did).toEqual(["fly"]);
  stop();
  expect(listeners.size).toBe(0);
});

it("greets once on each PC", () => {
  const kept = new Map<string, string>(), storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } };
  expect(firstStepsSeen(storage)).toBe(false);
  rememberFirstSteps(storage);
  expect(firstStepsSeen(storage)).toBe(true);
});
