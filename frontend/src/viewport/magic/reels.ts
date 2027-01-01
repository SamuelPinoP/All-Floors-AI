import type { Spell } from "../../engine/spells";
import type { Reel } from "./reel";

/** The code that draws spells only comes when somebody looks at one, and its renderer goes again with the last of them. */
let reel: Promise<Reel | null> | null = null, pages = 0;

const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Casts a spell on a page again and again, until what comes back is called. `trouble` hears when it can't be drawn. */
export function playSpell(spell: Spell, page: HTMLCanvasElement, trouble: (text: string) => void): () => void {
  let here = true, stop = () => {};
  pages++;
  reel ??= import("./reel").then(({ Reel }) => new Reel(still(), trouble)).catch(() => { trouble("These spells can't be drawn on this PC. Pick one by its words, and try it in Play."); return null; });
  void reel.then((made) => { if (here && made) stop = made.show(spell, page); });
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
