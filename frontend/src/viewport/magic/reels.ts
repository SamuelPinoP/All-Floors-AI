import type { Spell } from "../../engine/spells";
import type { SceneObject } from "../../types";
import type { Reel } from "./reel";

/** The code that draws spells only comes when somebody looks at one, and its renderer goes again with the last of them. */
let reel: Promise<Reel | null> | null = null, pages = 0;

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Casts a spell on a page again and again, or lets an enemy fight there, until what comes back is called. `trouble` hears when it can't be drawn, and `file` gives the model of something that a spell sends. */
export function playDesign(what: Spell | SceneObject, page: HTMLCanvasElement, trouble: (text: string) => void, file: ((thing: SceneObject) => Promise<Blob>) | null = null): () => void {
  let here = true, stop = () => {};
  pages++;
  reel ??= import("./reel").then(({ Reel }) => new Reel(still(), trouble, file)).catch(() => { trouble("These designs can't be drawn on this PC. Pick one by its words, and try it in Play."); return null; });
  void reel.then((made) => { if (here && made) stop = made.show(what, page); });
  return () => {
    if (!here) return;
    here = false;
    stop();
    pages--;
    // Another round comes right after this one, and takes over the renderer.
    setTimeout(() => {
      if (pages || !reel) return;
      const last = reel;
      reel = null;
      void last.then((made) => made?.dispose());
    }, 400);
  };
}
