import type { Preview, SceneObject } from "../types";
import { canWalk, groundHeight, type Blocked } from "./playWorld";
import { gapTo } from "./playSession";
import { STEEPEST } from "./walker";

type Spot = { x: number; z: number };

const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * Whether a player can walk from a place to within `near` metres of an object, past water, cliffs and
 * buildings, and whatever else is `blocked`. It looks along the straight way first (A*), so a world with an open way answers at once.
 */
export function canReach(preview: Preview, from: Spot, goal: SceneObject, near: number, blocked?: Blocked): boolean {
  const { size_m: size } = preview.terrain, cell = Math.max(1.5, size / 420), side = Math.ceil(size / cell) + 1, half = size / 2;
  // Without the things that don't stand in the way, each question below is asked of fewer objects.
  const solid = { ...preview, objects: preview.objects.filter((object) => !object.foliage || !["grass", "moss", "shrub"].includes(object.foliage.species)) };
  const at = (index: number): Spot => ({ x: (index % side) * cell - half, z: Math.floor(index / side) * cell - half });
  const index = ({ x, z }: Spot) => Math.round((z + half) / cell) * side + Math.round((x + half) / cell);
  const free = new Map<number, boolean>();
  const open = (place: number) => {
    let answer = free.get(place);
    if (answer === undefined) free.set(place, answer = canWalk(at(place), solid, blocked));
    return answer;
  };
  const start = index(from), walked = new Map([[start, 0]]), done = new Set<number>();
  // Buckets of places by the metres they still promise, so the next best one is found without sorting.
  const buckets: number[][] = [];
  const put = (place: number, metres: number) => { (buckets[Math.floor(metres / cell)] ??= []).push(place); };
  put(start, gapTo(goal, from.x, from.z));
  for (let b = 0; b < buckets.length; b++) {
    for (let place = buckets[b]?.pop(); place !== undefined; place = buckets[b].pop()) {
      if (done.has(place)) continue;
      done.add(place);
      const here = place === start ? from : at(place), height = groundHeight(preview.terrain, here.x, here.z);
      if (gapTo(goal, here.x, here.z) <= near) return true;
      for (const [dx, dz] of WAYS) {
        const x = place % side + dx, next = place + dx + dz * side;
        if (x < 0 || x >= side || next < 0 || next >= side * side || done.has(next) || !open(next)) continue;
        const there = at(next), run = Math.hypot(there.x - here.x, there.z - here.z);
        if (groundHeight(preview.terrain, there.x, there.z) - height > run * STEEPEST) continue;
        const metres = walked.get(place)! + run;
        if (metres >= (walked.get(next) ?? Infinity)) continue;
        walked.set(next, metres);
        // Never into a bucket that is already behind.
        put(next, Math.max(b * cell, metres + gapTo(goal, there.x, there.z)));
      }
    }
  }
  return false;
}
