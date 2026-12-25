import type { Rapier } from "../engine/rapier";
import { loadScript } from "./script";

let loading: Promise<Rapier> | null = null;

/** In a finished game the physics library is a script beside the page. It takes the place of `src/engine/rapier.ts`. */
export function loadRapier(): Promise<Rapier> {
  return loading ??= loadScript("physics.js").then(async () => {
    const library = (window as { AllFloorsPhysics?: Rapier }).AllFloorsPhysics;
    if (!library) throw new Error("physics.js can't be read");
    await library.init();
    return library;
  });
}
