export type Step = "turn" | "fly" | "click";
export const STEPS: ReadonlyArray<{ id: Step; keys: string; does: string }> = [
  { id: "turn", keys: "Drag", does: "to turn the view" },
  { id: "fly", keys: "Right button W A S D", does: "to fly" },
  { id: "click", keys: "Click", does: "anything to change it" },
];
/** How far a drag goes, in pixels, before it counts as turning the view. */
const TURNED = 30;
const KEY = "p2w-first-steps";

export function firstStepsSeen(storage: Pick<Storage, "getItem">): boolean {
  try { return storage.getItem(KEY) !== null; } catch { return true; }
}

export function rememberFirstSteps(storage: Pick<Storage, "setItem">): void {
  try { storage.setItem(KEY, "1"); } catch { /* It greets again next time. */ }
}

type Listens = Pick<Window, "addEventListener" | "removeEventListener">;
const inView = (event: Event) => (event.target as Element | null)?.closest?.(".viewport-host");

/** Tells when somebody turned the view or flew, by listening to the same mouse and keys. Returns how to stop. */
export function stepsDone(on: Listens, done: (step: Step) => void): () => void {
  let from: [number, number] | null = null, flying = false;
  const down = (event: PointerEvent) => {
    if (!inView(event)) return;
    if (event.button === 0 && !event.shiftKey) from = [event.clientX, event.clientY];
    if (event.button === 2) flying = true;
  };
  const move = (event: PointerEvent) => {
    if (!from || Math.hypot(event.clientX - from[0], event.clientY - from[1]) < TURNED) return;
    from = null;
    done("turn");
  };
  const up = () => { from = null; flying = false; };
  const key = (event: KeyboardEvent) => { if (flying && "wasd".includes(event.key.toLowerCase())) done("fly"); };
  const events: Array<[string, EventListener]> = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["keydown", key]]
    .map(([name, listener]) => [name as string, listener as EventListener]);
  for (const [name, listener] of events) on.addEventListener(name, listener, true);
  return () => { for (const [name, listener] of events) on.removeEventListener(name, listener, true); };
}
