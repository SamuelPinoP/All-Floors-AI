import type { Object3D } from "three";
import type { Preview } from "../types";

/** The parts of a new world, in the order they appear. */
export type ArrivalPart = "Land" | "Water" | "Plants" | "Buildings" | "Things";

/** What a world is made of. Parts it doesn't have are left out. */
export function arrivalParts(preview: Preview): ArrivalPart[] {
  const has = (test: (kind: string) => boolean) => preview.objects.some((object) => test(object.kind));
  const parts: Array<[ArrivalPart, boolean]> = [
    ["Land", true],
    ["Water", preview.water.visible || (preview.rivers?.length ?? 0) > 0 || (preview.water_features?.length ?? 0) > 0],
    ["Plants", has((kind) => kind === "tree")],
    ["Buildings", has((kind) => kind === "building")],
  ];
  const shown = parts.filter(([, present]) => present).map(([part]) => part);
  // Signs, cars and benches come up with the buildings, or on their own.
  return !shown.includes("Buildings") && has((kind) => kind !== "tree") ? [...shown, "Things"] : shown;
}

export interface ArrivalStep {
  part: ArrivalPart;
  seconds: number;
  /** Builds the part and says what rises, and from how far down. It may take a moment. */
  begin: () => { rise: Object3D[]; depth: number; later?: Object3D[] };
}

/** Lets a new world come up out of the ground one part at a time. */
export class Arrival {
  private steps: ArrivalStep[] = [];
  private step: ArrivalStep | null = null;
  private since: number | null = null;
  private rising: Array<{ item: Object3D; home: number }> = [];
  private depth = 0;
  private later: Object3D[] = [];
  private waiting: Array<() => void> = [];

  constructor(private onPart: (part: ArrivalPart | null) => void) {}

  get active(): boolean {
    return this.step !== null || this.steps.length > 0;
  }

  start(steps: ArrivalStep[]) {
    this.stop();
    this.steps = [...steps];
    if (steps.length) this.onPart(steps[0].part);
  }

  /** Call once per frame, with seconds. Returns true while something moves. */
  update(now: number): boolean {
    if (!this.active) return false;
    if (!this.step) {
      this.step = this.steps.shift()!;
      this.onPart(this.step.part);
      for (const item of this.later) item.visible = true;
      const { rise, depth, later = [] } = this.step.begin();
      this.rising = rise.map((item) => ({ item, home: item.position.y }));
      this.depth = depth;
      this.later = later;
      for (const item of later) item.visible = false;
      this.since = null;
      this.lift(0);
      return true;
    }
    // Building a part can take longer than a frame, so its time starts once it has been drawn.
    this.since ??= now;
    const done = Math.min(1, (now - this.since) / this.step.seconds);
    this.lift(1 - (1 - done) ** 3);
    if (done === 1) {
      this.rising = [];
      this.step = null;
      if (!this.steps.length) this.finish();
    }
    return true;
  }

  /** Puts everything in place at once. */
  stop() {
    if (!this.active) return;
    this.lift(1);
    this.steps = [];
    this.step = null;
    this.rising = [];
    this.finish();
  }

  /** Resolves when nothing is on its way up any more. */
  settled(): Promise<void> {
    return this.active ? new Promise((resolve) => this.waiting.push(resolve)) : Promise.resolve();
  }

  private lift(share: number) {
    for (const { item, home } of this.rising) item.position.y = home - this.depth * (1 - share);
  }

  private finish() {
    for (const item of this.later) item.visible = true;
    this.later = [];
    this.onPart(null);
    for (const resolve of this.waiting.splice(0)) resolve();
  }
}
