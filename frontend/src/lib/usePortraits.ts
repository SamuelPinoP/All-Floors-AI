import { useEffect, useState } from "react";
import type { SceneObject } from "../types";
import type { Addable } from "./starters";

/** Drawn once for as long as the studio is open. The id of a thing says what it is made of. */
const drawn = new Map<string, string>();

/**
 * Draws pictures of things one by one, between the frames of the world. Returns how to stop.
 *
 * A picture may take a hundredth of a second or, without a graphics card, a few seconds.
 * Either way the world gets most of the time, so it never waits for them.
 */
export function drawInTurn(things: Addable[], has: (id: string) => boolean, draw: (thing: SceneObject) => string | null, done: (id: string, picture: string) => void): () => void {
  let live = true, timer: ReturnType<typeof setTimeout>, waits = 0;
  const next = () => {
    const item = live && things.find(({ id, thing }) => thing && !has(id));
    if (!item) return;
    const start = performance.now(), picture = draw(item.thing!), took = performance.now() - start;
    if (picture) done(item.id, picture);
    else if (++waits > 600) return;
    // Nothing to draw with yet: the world may still be on its way.
    timer = setTimeout(next, picture ? Math.max(16, took * 3) : 300);
  };
  timer = setTimeout(next, 16);
  return () => { live = false; clearTimeout(timer); };
}

export function usePortraits(things: Addable[], draw: (thing: SceneObject) => string | null): (id: string) => string | undefined {
  const [, setCount] = useState(0);
  useEffect(() => drawInTurn(things, (id) => drawn.has(id), draw, (id, picture) => {
    drawn.set(id, picture);
    setCount((count) => count + 1);
  }), [things, draw]);
  return (id) => drawn.get(id);
}
