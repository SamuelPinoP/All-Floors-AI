import type { Frame } from "./frames";

/** A rectangle on a floor, in the building's own metres: `x` to the right, `z` to the front. */
export interface Rect { x0: number; z0: number; x1: number; z1: number }

/** Half of a wall between two rooms. */
export const HALF = 0.07;

export const mix = (low: number, high: number, share: number) => low + (high - low) * share;

export const meets = (a: Rect, b: Rect, gap = 0) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;

/** Where the rooms of a floor can be: inside its outer walls. */
export const innerOf = ({ x, z, w, d, thick }: Frame): Rect => ({ x0: x - w / 2 + thick, x1: x + w / 2 - thick, z0: z - d / 2 + thick, z1: z + d / 2 - thick });

/** Whether a line across the building misses every window and door of the two walls it meets. */
export const clearOf = (frame: Frame, at: number, across: "x" | "z") => {
  const walls = across === "x" ? [0, 2] : [1, 3], start = across === "x" ? frame.x - frame.w / 2 : frame.z - frame.d / 2, long = across === "x" ? frame.w : frame.d;
  return walls.every((wall) => [...frame.windows[wall], ...frame.doors.filter((door) => (door.wall ?? 0) === wall)].every(({ u0, u1 }) => {
    const [a, b] = wall === 0 || wall === 3 ? [start + u0, start + u1] : [start + long - u1, start + long - u0];
    return at < a - 0.12 || at > b + 0.12;
  }));
};

/** The best place for a wall between two rooms, near `wish`, or null. */
export function cutAt(frame: Frame, across: "x" | "z", low: number, high: number, wish: number): number | null {
  let best: number | null = null;
  for (let at = low; at <= high; at += 0.1) if (clearOf(frame, at, across) && (best === null || Math.abs(at - wish) < Math.abs(best - wish))) best = at;
  return best;
}
