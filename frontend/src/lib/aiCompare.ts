import type { ModelStatus } from "../types";
import type { SpeedResult } from "../viewport/speedTest";

/** The same flight through the same world, with the local AI on the graphics card and without it. */
export interface AiComparison { loaded: SpeedResult; off: SpeedResult; /** Seconds until the AI was there again. */ loading: number }

export type CompareStep = "loading" | "loaded" | "unloading" | "off" | "back";
export const STEP_WORDS: Record<CompareStep, string> = {
  loading: "Loading the local AI…", loaded: "Flying with the AI loaded…", unloading: "Taking the AI off the graphics card…",
  off: "Flying without the AI…", back: "Loading the AI again…",
};

/** Whether this PC has a local AI that the studio may take off the graphics card and bring back. */
export const canCompare = (model: ModelStatus | null | undefined) =>
  Boolean(model?.configured && (model.managed || model.state !== "ready"));

interface Hooks {
  /** Whether the AI is loaded now. It is left the way it was found. */
  loaded: boolean;
  load: () => Promise<unknown>;
  unload: () => Promise<unknown>;
  measure: () => Promise<SpeedResult | null>;
  step: (step: CompareStep) => void;
  now?: () => number;
}

/** Null when something got in the way of a flight. */
export async function compareAi({ loaded, load, unload, measure, step, now = () => performance.now() }: Hooks): Promise<AiComparison | null> {
  let seconds = 0, there = loaded;
  const bring = async (as: CompareStep) => {
    step(as);
    const from = now();
    await load();
    seconds = (now() - from) / 1000;
    there = true;
  };
  try {
    if (!loaded) await bring("loading");
    step("loaded");
    const withAi = await measure();
    if (!withAi) return null;
    step("unloading");
    await unload();
    there = false;
    step("off");
    const off = await measure();
    if (!off) return null;
    if (loaded) await bring("back");
    return { loaded: withAi, off, loading: seconds };
  } finally {
    // Also after a flight that somebody stopped.
    if (there !== loaded) await (loaded ? load() : unload());
  }
}

/** Shares of a better number that aren't chance from one flight to the next. */
const CLEAR = 0.1;

/** What the two flights say, in words. */
export function comparisonSays({ loaded, off, loading }: AiComparison): string {
  const faster = off.fps / Math.max(1, loaded.fps) - 1, calmer = 1 - off.longest / Math.max(1, loaded.longest);
  if (faster < CLEAR && calmer < CLEAR * 2) return "The local AI makes no clear difference to this world, so it can stay loaded.";
  const gains = [faster >= CLEAR && `${Math.round(faster * 100)}% more pictures a second`, calmer >= CLEAR * 2 && `a longest stop of ${off.longest} ms and not ${loaded.longest} ms`].filter(Boolean);
  return `This world runs better without the AI: ${gains.join(", and ")}. Loading it again takes ${Math.max(1, Math.round(loading))} seconds.`;
}
