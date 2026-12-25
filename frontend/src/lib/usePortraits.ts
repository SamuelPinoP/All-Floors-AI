import { useEffect, useState } from "react";
import type { SceneObject } from "../types";
import type { Addable } from "./starters";

/** Drawn once for as long as the studio is open. The id of a thing says what it is made of. */
const drawn = new Map<string, string>();

/** Pictures of things, drawn one by one between the frames of the world. */
export function usePortraits(things: Addable[], draw: (thing: SceneObject) => string | null): (id: string) => string | undefined {
  const [, setCount] = useState(0);
  useEffect(() => {
    let live = true, timer = 0, waits = 0, ended = performance.now();
    const next = () => {
      // Without a graphics card a frame takes seconds. One picture after each would take minutes, so they get as long as the frame did.
      const began = performance.now(), until = began + Math.min(1000, began - ended - 16);
      let picture: string | null, some = false;
      do {
        const item = live && things.find(({ id, thing }) => thing && !drawn.has(id));
        if (!item) break;
        picture = draw(item.thing!);
        if (picture) { drawn.set(item.id, picture); some = true; }
      } while (picture && performance.now() < until);
      if (some) setCount((count) => count + 1);
      ended = performance.now();
      if (!live || !things.some(({ id, thing }) => thing && !drawn.has(id)) || (!some && ++waits > 100)) return;
      // The world may still be on its way.
      timer = window.setTimeout(next, some ? 16 : 300);
    };
    timer = window.setTimeout(next, 16);
    return () => { live = false; window.clearTimeout(timer); };
  }, [things, draw]);
  return (id) => drawn.get(id);
}
