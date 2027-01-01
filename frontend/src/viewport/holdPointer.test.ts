import { describe, expect, it } from "vitest";
import { holdPointer } from "./holdPointer";

/** A page whose browser answers when `answer` is called. `raw` says whether it knows movements without Windows' speed. */
function page(raw: boolean) {
  const asked: unknown[] = [], waiting: Array<() => void> = [], doc = { pointerLockElement: null as unknown, exitPointerLock() { doc.pointerLockElement = null; } };
  const canvas = {
    ownerDocument: doc,
    requestPointerLock(how?: unknown) {
      asked.push(how);
      return new Promise<void>((done, fail) => waiting.push(() => {
        if (how && !raw) return fail(Object.assign(new Error("no"), { name: "NotSupportedError" }));
        doc.pointerLockElement = canvas;
        done();
      }));
    },
  };
  const answer = async () => { waiting.shift()?.(); for (let i = 0; i < 5; i++) await Promise.resolve(); };
  return { canvas: canvas as unknown as HTMLElement, asked, answer, held: () => doc.pointerLockElement === canvas };
}

describe("holding the mouse in Play", () => {
  it("asks for the hand's own movement, and for the usual one where there is none", async () => {
    const good = page(true), old = page(false);
    void holdPointer(good.canvas, () => true);
    void holdPointer(old.canvas, () => true);
    await good.answer();
    await old.answer();
    expect([good.held(), old.held()]).toEqual([true, false]);
    await old.answer();
    expect(old.held()).toBe(true);
    expect(good.asked).toEqual([{ unadjustedMovement: true }]);
    expect(old.asked).toEqual([{ unadjustedMovement: true }, undefined]);
  });

  it.each([true, false])("lets go when a window opened before the browser answered", async (raw) => {
    let open = false;
    const slow = page(raw);
    void holdPointer(slow.canvas, () => !open);
    open = true;
    await slow.answer();
    await slow.answer();
    expect(slow.held()).toBe(false);
  });

  it("lets go when the window opens while it asks a second time", async () => {
    let open = false;
    const slow = page(false);
    void holdPointer(slow.canvas, () => !open);
    await slow.answer();
    open = true;
    await slow.answer();
    expect(slow.held()).toBe(false);
  });
});
