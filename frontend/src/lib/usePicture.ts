import { useRef, useState } from "react";
import { api } from "../api";
import type { EngineInfo } from "../types";
import { lookAt } from "./pictures";

/** What a picture shows, in words. */
export interface Seen {
  saw: string;
  prompt: string;
  engine: EngineInfo;
}

export type PictureState =
  | { at: "none" }
  | { at: "reading"; picture: string | null }
  | { at: "seen"; picture: string; seen: Seen }
  | { at: "failed"; why: string };

/** Lets the studio look at a picture. The newest one counts, and one that was taken away says nothing any more. */
export function usePicture(onSeen: (seen: Seen) => void) {
  const [state, setState] = useState<PictureState>({ at: "none" }), turn = useRef(0);

  async function look(file: Blob) {
    const mine = ++turn.current, still = () => mine === turn.current;
    setState({ at: "reading", picture: null });
    try {
      const look = await lookAt(file);
      if (!still()) return;
      setState({ at: "reading", picture: look.picture });
      const seen = await api.readPicture(look);
      if (!still()) return;
      setState({ at: "seen", picture: look.picture, seen });
      onSeen(seen);
    } catch (error) {
      if (still()) setState({ at: "failed", why: error instanceof Error ? error.message : "The studio couldn't read this picture." });
    }
  }

  return { state, look, clear: () => { turn.current += 1; setState({ at: "none" }); } };
}
