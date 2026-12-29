import { useEffect, useState } from "react";
import type { SceneObject } from "../types";
import type { Addable } from "./starters";

/** Drawn once for as long as the studio is open. The id of a thing says what it is made of. */
const drawn = new Map<string, string>();
const keyOf = ({ id, look }: Addable) => look ?? id;

/** How many milliseconds pictures get after a frame of the world that took this many. The world keeps the larger share. */
export const portraitTime = (frame: number) => Math.min(1000, Math.max(0, frame) * 0.4);

/** Pictures of things, drawn one by one between the frames of the world, once the world itself is there. */
export function usePortraits(things: Addable[], draw: (thing: SceneObject) => string | null): (id: string) => string | undefined {
  const [, setCount] = useState(0);
  useEffect(() => {
    let live = true, timer = 0, waits = 0, ended = performance.now();
    const next = () => {
      // Without a graphics card a frame takes seconds, and one picture after each would take minutes.
      const began = performance.now(), until = began + portraitTime(began - ended - 16);
      let picture: string | null, some = false;
      do {
        const item = live && things.find((one) => one.thing && !drawn.has(keyOf(one)));
        if (!item) break;
        picture = draw(item.thing!);
        if (picture) { drawn.set(keyOf(item), picture); some = true; }
      } while (picture && performance.now() < until);
      if (some) setCount((count) => count + 1);
      ended = performance.now();
      if (!live || !things.some((one) => one.thing && !drawn.has(keyOf(one))) || (!some && ++waits > 2000)) return;
      // The world comes first, and on a slow PC that takes minutes.
      timer = window.setTimeout(next, some ? 16 : 300);
    };
    timer = window.setTimeout(next, 16);
    return () => { live = false; window.clearTimeout(timer); };
  }, [things, draw]);
  return (id) => { const one = things.find((thing) => thing.id === id); return one && drawn.get(keyOf(one)); };
}
