import { useSyncExternalStore } from "react";

/** How many answers of an AI somebody waits for right now. */
let waiting = 0;
const heard = new Set<() => void>();
const change = (by: number) => { waiting += by; for (const tell of heard) tell(); };

/**
 * The world stands still until `answer` is there. An AI and a world that moves would share one graphics card, and
 * then both are slow. Its last picture stays on the screen meanwhile.
 */
export async function standStill<T>(answer: () => Promise<T>): Promise<T> {
  change(1);
  try { return await answer(); } finally { change(-1); }
}

export const standsStill = () => waiting > 0;

function listen(tell: () => void) {
  heard.add(tell);
  return () => { heard.delete(tell); };
}

export const useStandsStill = () => useSyncExternalStore(listen, standsStill);
