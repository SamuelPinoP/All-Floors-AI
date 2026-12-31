import { useEffect, useState } from "react";
import type { SceneObject } from "../types";
import { keepPicture, keptPictures } from "./keptPictures";
import type { Addable } from "./starters";

/** Drawn once, and kept for the next time the studio opens. The id of a thing says what it is made of. */
const drawn = new Map<string, string>();
let read: Promise<void> | null = null;
const readKept = () => read ??= keptPictures().then((kept) => { for (const [key, picture] of kept) drawn.set(key, picture); });
/** What `draw` says when the graphics card has yet to build the look of a thing: ask again in a moment. */
export type Portrait = string | null | "soon";
const keyOf = ({ id, look }: Addable) => look ?? id;

/** How many milliseconds pictures get after a frame of the world that took this many. The world keeps the larger share. */
export const portraitTime = (frame: number) => Math.min(1000, Math.max(0, frame) * 0.4);

/** Pictures of things, drawn one by one between the frames of the world, once the world itself is there. */
export function usePortraits(things: Addable[], draw: (thing: SceneObject) => Portrait): (id: string) => string | undefined {
  const [, setCount] = useState(0);
  useEffect(() => {
    let live = true, timer = 0, waits = 0, ended = performance.now();
    const next = () => {
      // Without a graphics card a frame takes seconds, and one picture after each would take minutes.
      const began = performance.now(), until = began + portraitTime(began - ended - 16);
      let picture: Portrait, some = false, soon = false;
      do {
        const item = live && things.find((one) => one.thing && !drawn.has(keyOf(one)));
        if (!item) break;
        picture = draw(item.thing!);
        soon = picture === "soon";
        if (picture && !soon) { drawn.set(keyOf(item), picture); void keepPicture(keyOf(item), picture); some = true; }
      } while (picture && !soon && performance.now() < until);
      if (some) setCount((count) => count + 1);
      ended = performance.now();
      if (!live || !things.some((one) => one.thing && !drawn.has(keyOf(one))) || (!some && !soon && ++waits > 2000)) return;
      // The world comes first, and on a slow PC that takes minutes.
      timer = window.setTimeout(next, some || soon ? 16 : 300);
    };
    void readKept().then(() => {
      if (!live) return;
      setCount((count) => count + 1);
      timer = window.setTimeout(next, 16);
    });
    return () => { live = false; window.clearTimeout(timer); };
  }, [things, draw]);
  return (id) => { const one = things.find((thing) => thing.id === id); return one && drawn.get(keyOf(one)); };
}
