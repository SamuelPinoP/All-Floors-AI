import type { Preview } from "../types";
import { advanceJump, beginJump, GROUNDED, type JumpMotion } from "./jumpMotion";
import { canWalk, floorAt, groundHeight, hitsObject, landAt, letGo, lidOver, STEP, TALL, type Blocked } from "./playWorld";

export const JOG = 4.2;
export const SPRINT = 7.5;
/** Rise over run that can still be walked up: about 47 degrees. */
export const STEEPEST = 1.08;

/** How much of its speed a body keeps in water that is so many metres deep: all of it in a puddle, a little over a third up to the waist. */
export const wading = (deep: number) => 1 - 0.62 * Math.min(1, Math.max(0, (deep - 0.08) / 0.95));

export interface Walker {
  x: number;
  z: number;
  /** Speed over the ground in metres per second, along x and z. */
  vx: number;
  vz: number;
  /** How far above the floor the feet are, and how fast they rise. */
  jump: JumpMotion;
  /** The height of the floor under the feet, and the object it belongs to. Without one it's the ground. */
  floor?: number;
  on?: string | null;
}

export const standing = (x: number, z: number): Walker => ({ x, z, vx: 0, vz: 0, jump: GROUNDED });

/** Whether a step from one place to the next is allowed: free, dry and not up a cliff. */
function open(preview: Preview, x: number, z: number, toX: number, toZ: number, feet: number, blocked?: Blocked): boolean {
  if (!canWalk({ x: toX, z: toZ }, preview, blocked, feet)) return false;
  const run = Math.hypot(toX - x, toZ - z), land = landAt(preview, toX, toZ), rise = land - feet;
  // The edge of a street is a kerb, which a foot steps up on.
  return rise <= Math.max(run * STEEPEST, 0.0005) || rise <= STEP && land > groundHeight(preview.terrain, toX, toZ) + 0.01;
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
  const before = walker.floor ?? landAt(preview, x, z), feet = before + motion.height, startX = x, startZ = z;
  // Something that moved into the body, such as a closing door, never holds it there.
  if (preview.objects.some((object) => hitsObject({ x, z }, object, undefined, feet))) {
    preview = { ...preview, drawn: preview.drawn ?? preview, objects: letGo(preview.objects, { x, z }, feet) };
  }
  const steps = Math.max(1, Math.ceil(Math.hypot(vx, vz) * dt / 0.2));
  const move = (dx: number, dz: number) => {
    if (!open(preview, x, z, x + dx, z + dz, Math.max(feet, landAt(preview, x, z)), blocked) || !passes(x, z, x + dx, z + dz)) return false;
    x += dx;
    z += dz;
    return true;
  };
  for (let i = 0; i < steps; i++) {
    const dx = vx * dt / steps, dz = vz * dt / steps, acrossX = move(dx, 0), acrossZ = move(0, dz);
    if (acrossX && acrossZ || !dx && !dz) continue;
    // A wall that stands at an angle: go along it, on the side that is nearer to where the body wants to go.
    if (!acrossX && !acrossZ) for (const turn of [0.5, -0.5, 1, -1]) {
      const cos = Math.cos(turn), sin = Math.sin(turn);
      if (move((dx * cos - dz * sin) * cos, (dx * sin + dz * cos) * cos)) break;
    }
  }
  if (dt > 0) {
    // What a wall took away is gone; the body doesn't push on when it ends.
    vx = (x - startX) / dt;
    vz = (z - startZ) / dt;
  }
  const { height: floor, object } = floorAt(preview, x, z, feet, blocked), on = object?.id ?? null;
  const drop = before - floor, run = Math.hypot(x - startX, z - startZ);
  // Down a step or with a lift that sinks, the feet stay on the floor.
  const stepsDown = drop <= STEP && Boolean(on || walker.on);
  if (motion.height > 0 || motion.velocity > 0) motion = { ...motion, height: Math.max(0, motion.height + drop) };
  else if (drop > run * 1.5 && drop > 0.02 && !stepsDown) motion = { height: drop, velocity: 0 };
  let next = advanceJump(motion, dt);
  if (next.height > 0) {
    // A head stops at the ceiling.
    const room = lidOver(preview, x, z, floor + motion.height) - TALL - floor;
    if (next.height > room) next = { ...next, height: Math.max(0.001, room), velocity: Math.min(0, next.velocity) };
  }
  return { x, z, vx, vz, jump: next, floor, on };
}
