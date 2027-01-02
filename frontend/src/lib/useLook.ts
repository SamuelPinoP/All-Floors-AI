import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { api, type Handover } from "../api";

export const words = (error: unknown, otherwise: string) => (error instanceof Error && error.message ? error.message : otherwise);

/** Looks into a folder that went out, now and then, so whoever comes back from the other program sees at once what changed. */
export function useLook(place: string | undefined, found: Dispatch<SetStateAction<Handover | null>>, trouble: (text: string) => void) {
  const look = useCallback(async () => {
    if (!place) return;
    try {
      const now = await api.lookFurther(place);
      found((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
    } catch (error) {
      trouble(words(error, "The folder can't be read."));
    }
  }, [place, found, trouble]);
  useEffect(() => {
    if (!place) return;
    const timer = setInterval(() => { if (!document.hidden) void look(); }, 4000);
    window.addEventListener("focus", look);
    return () => { clearInterval(timer); window.removeEventListener("focus", look); };
  }, [place, look]);
}

/** Which of the suggested programs are on this PC. */
export function useHere(): string[] {
  const [here, setHere] = useState<string[]>([]);
  useEffect(() => { api.programsHere().then(({ installed }) => setHere(installed), () => undefined); }, []);
  return here;
}
