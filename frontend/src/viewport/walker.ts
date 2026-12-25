import type { Preview } from "../types";
import { advanceJump, beginJump, GROUNDED, type JumpMotion } from "./jumpMotion";
import { canWalk, groundHeight, type Blocked } from "./playWorld";

export const JOG = 4.2;
export const SPRINT = 7.5;
/** Rise over run that can still be walked up: about 47 degrees. */
export const STEEPEST = 1.08;

export interface Walker {
  x: number;
  z: number;
  /** Speed over the ground in metres per second, along x and z. */
  vx: number;
  vz: number;
  jump: JumpMotion;
}

export const standing = (x: number, z: number): Walker => ({ x, z, vx: 0, vz: 0, jump: GROUNDED });

/** Whether a step from one place to the next is allowed: free, dry and not up a cliff. */
function open(preview: Preview, x: number, z: number, toX: number, toZ: number, above: number, blocked?: Blocked): boolean {
  if (!canWalk({ x: toX, z: toZ }, preview, blocked)) return false;
  const run = Math.hypot(toX - x, toZ - z), rise = groundHeight(preview.terrain, toX, toZ) - groundHeight(preview.terrain, x, z);
  return rise - above <= Math.max(run * STEEPEST, 0.0005);
}

/**
 * Move a body for one frame. It speeds up and slows down instead of starting at full speed,
 * slides along walls, stops below cliffs and falls off edges.
 */
export function advance(walker: Walker, wishX: number, wishZ: number, jump: boolean, delta: number, preview: Preview, blocked?: Blocked,
  /** Whether nobody is in the way of a step. */
  passes: (x: number, z: number, toX: number, toZ: number) => boolean = () => true): Walker {
  const dt = Math.min(delta, 0.1), flying = walker.jump.height > 0;
  const wishing = wishX !== 0 || wishZ !== 0, follow = 1 - Math.exp(-dt * (flying ? 1.6 : wishing ? 9 : 13));
  let { x, z, vx, vz } = walker, motion = jump ? beginJump(walker.jump) : walker.jump;
  vx += (wishX - vx) * follow;
  vz += (wishZ - vz) * follow;
  if (!wishing && Math.hypot(vx, vz) < 0.05) vx = vz = 0;
  const before = groundHeight(preview.terrain, x, z), startX = x, startZ = z;
  const steps = Math.max(1, Math.ceil(Math.hypot(vx, vz) * dt / 0.2));
  for (let i = 0; i < steps; i++) {
    const nextX = x + vx * dt / steps;
    if (open(preview, x, z, nextX, z, motion.height, blocked) && passes(x, z, nextX, z)) x = nextX;
    const nextZ = z + vz * dt / steps;
    if (open(preview, x, z, x, nextZ, motion.height, blocked) && passes(x, z, x, nextZ)) z = nextZ;
  }
  if (dt > 0) {
    // What a wall took away is gone; the body doesn't push on when it ends.
    vx = (x - startX) / dt;
    vz = (z - startZ) / dt;
  }
  const drop = before - groundHeight(preview.terrain, x, z), run = Math.hypot(x - startX, z - startZ);
  if (motion.height > 0 || motion.velocity > 0) motion = { ...motion, height: Math.max(0, motion.height + drop) };
  else if (drop > run * 1.5 && drop > 0.02) motion = { height: drop, velocity: 0 };
  return { x, z, vx, vz, jump: advanceJump(motion, dt) };
}
