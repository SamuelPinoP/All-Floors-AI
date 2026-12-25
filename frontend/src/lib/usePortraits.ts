import { useEffect, useState } from "react";
import type { SceneObject } from "../types";
import type { Addable } from "./starters";

/** Drawn once for as long as the studio is open. The id of a thing says what it is made of. */
const drawn = new Map<string, string>();

/** Pictures of things, drawn one by one between the frames of the world. */
export function usePortraits(things: Addable[], draw: (thing: SceneObject) => string | null): (id: string) => string | undefined {
  const [, setCount] = useState(0);
  useEffect(() => {
    let live = true, timer = 0, waits = 0;
    const next = () => {
      const item = live && things.find(({ id, thing }) => thing && !drawn.has(id));
      if (!item) return;
      const picture = draw(item.thing!);
      if (picture) {
        drawn.set(item.id, picture);
        setCount((count) => count + 1);
      } else if (++waits > 100) return;
      // The world may still be on its way.
      timer = window.setTimeout(next, picture ? 16 : 300);
    };
    timer = window.setTimeout(next, 16);
    return () => { live = false; window.clearTimeout(timer); };
  }, [things, draw]);
  return (id) => drawn.get(id);
}
