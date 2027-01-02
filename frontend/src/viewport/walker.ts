import type { Preview } from "../types";
import { advanceJump, beginJump, GROUNDED, type JumpMotion } from "./jumpMotion";
import { canWalk, floorAt, groundHeight, hitsObject, landAt, letGo, lidOver, STEP, TALL, type Blocked } from "./playWorld";
import { currentAt, WADE, waterOver } from "./water";

export const JOG = 4.2;
export const SPRINT = 7.5;
/** Rise over run that can still be walked up: about 47 degrees. */
export const STEEPEST = 1.08;

/** How much of its speed a body keeps in water that is so many metres deep: all of it in a puddle, a little over a third up to the waist. */
export const wading = (deep: number) => 1 - 0.62 * Math.min(1, Math.max(0, (deep - 0.08) / 0.95));

/** Metres per second of somebody who swims, and of one who hurries. */
export const SWIM = 2, CRAWL = 3.4;
/** How far over the water a swimmer pulls themselves up onto a bank, a log or a pier, in metres. */
export const CLIMB = 0.55;
/** How fast a swimmer goes down or up, and how fast they leave the water to jump, in metres per second. */
const DIVE = 1.7, LEAP = 4.6;
/** Water that falls away further than this under a swimmer in one frame is a waterfall. */
const FALLS = 0.6;

/** How fast somebody wants to go: on their feet, held back by the water around their legs, or swimming. */
export const paceOf = (run: boolean, deep: number, swims: boolean) => swims ? run ? CRAWL : SWIM : (run ? SPRINT : JOG) * wading(deep);

/** Somebody in water too deep to stand in. */
export interface Swim {
  /** Metres below where they float with their head out, and how fast that grows. */
  dive: number;
  sink: number;
  /** Whether they went down themselves. Whoever only fell in comes up again. */
  chose?: boolean;
}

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
  swim?: Swim | null;
  /** The surface of the water around them, under them in the air, or beside them while they climb its bank. */
  level?: number | null;
  /** How far below the bank they just climbed the body still is: 0 or less. */
  lift?: number;
}

/** How high the feet are, on land, in the air and in the water. In water the body hangs from the surface. */
export const feetOf = ({ floor = 0, jump, swim, lift = 0 }: Walker) => floor + jump.height - (swim?.dive ?? 0) + lift;

export const standing = (x: number, z: number): Walker => ({ x, z, vx: 0, vz: 0, jump: GROUNDED });

/** Whether a step from one place to the next is allowed: free and not up a cliff. */
function open(preview: Preview, x: number, z: number, toX: number, toZ: number, feet: number, blocked?: Blocked): boolean {
  if (!canWalk({ x: toX, z: toZ }, preview, blocked, feet, true)) return false;
  const run = Math.hypot(toX - x, toZ - z), land = landAt(preview, toX, toZ), rise = land - feet;
  // The edge of a street is a kerb, which a foot steps up on.
  return rise <= Math.max(run * STEEPEST, 0.0005) || rise <= STEP && land > groundHeight(preview.terrain, toX, toZ) + 0.01;
}

/** Whether somebody who wants to go on stands before land that is too steep to climb, and hardly moves. */
export function tooSteep({ x, z, vx, vz, jump, swim, on }: Walker, wishX: number, wishZ: number, preview: Preview): boolean {
  const wish = Math.hypot(wishX, wishZ);
  if (!wish || swim || on || jump.height > 0 || (vx * wishX + vz * wishZ) / wish > wish * 0.3) return false;
  const rise = (far: number) => landAt(preview, x + wishX / wish * far, z + wishZ / wish * far) - landAt(preview, x, z);
  return rise(0.4) > 0.4 * STEEPEST && rise(0.9) > 0.9 * STEEPEST;
}

/** Whether a swimmer gets from one place to the next. `grip` is how high feet would have to be to step on what the hands reach. */
function swims(preview: Preview, x: number, z: number, toX: number, toZ: number, feet: number, grip: number, blocked?: Blocked): boolean {
  const land = landAt(preview, toX, toZ), to = { x: toX, z: toZ };
  // Under water a slope lifts them. At the surface they climb out where the bank is low.
  if (land > (grip > feet ? grip + STEP : feet + Math.max(Math.hypot(toX - x, toZ - z) * 2.5, STEP))) return false;
  return canWalk(to, preview, blocked, Math.max(feet, land), true) || grip > feet && canWalk(to, preview, blocked, grip, true);
}

/**
 * Move a body for one frame. It speeds up and slows down instead of starting at full speed,
 * slides along walls, stops below cliffs and falls off edges.
 */
export function advance(walker: Walker, wishX: number, wishZ: number, jump: boolean, delta: number, preview: Preview, blocked?: Blocked,
  /** Whether nobody is in the way of a step. */
  passes: (x: number, z: number, toX: number, toZ: number) => boolean = () => true,
  /** For a swimmer: 1 to go down, -1 to come up, or a part of it. */
  down = 0): Walker {
  const dt = Math.min(delta, 0.1), flying = walker.jump.height > 0, level = walker.level ?? null;
  // Out of the water with a kick, from the surface only.
  const leaps = Boolean(walker.swim) && jump && walker.swim!.dive < 0.35, swim = leaps ? null : walker.swim ?? null;
  const wishing = wishX !== 0 || wishZ !== 0, follow = 1 - Math.exp(-dt * (swim ? wishing ? 3.2 : 1.6 : flying ? 1.6 : wishing ? 9 : 13));
  let { x, z, vx, vz } = walker, motion = leaps ? { height: 0.001, velocity: LEAP } : jump && !swim ? beginJump(walker.jump) : walker.jump;
  vx += (wishX - vx) * follow;
  vz += (wishZ - vz) * follow;
  if (!wishing && Math.hypot(vx, vz) < 0.05) vx = vz = 0;
  const before = walker.floor ?? landAt(preview, x, z), feet = before + motion.height - (swim?.dive ?? 0), startX = x, startZ = z;
  const grip = level !== null && (swim?.dive ?? 0) < 0.45 ? Math.max(feet, level + CLIMB - STEP) : feet;
  const pull = swim && dt > 0 ? currentAt(preview, x, z) : { x: 0, z: 0 };
  // Something that moved into the body, such as a closing door, never holds it there.
  if (preview.objects.some((object) => hitsObject({ x, z }, object, undefined, grip))) {
    preview = { ...preview, drawn: preview.drawn ?? preview, objects: letGo(preview.objects, { x, z }, grip) };
  }
  const goX = vx + pull.x, goZ = vz + pull.z, steps = Math.max(1, Math.ceil(Math.hypot(goX, goZ) * dt / 0.2));
  const move = (dx: number, dz: number) => {
    if (level !== null ? !swims(preview, x, z, x + dx, z + dz, feet, grip, blocked) || !passes(x, z, x + dx, z + dz) : !open(preview, x, z, x + dx, z + dz, Math.max(feet, landAt(preview, x, z)), blocked) || !passes(x, z, x + dx, z + dz)) return false;
    x += dx;
    z += dz;
    return true;
  };
  for (let i = 0; i < steps; i++) {
    const dx = goX * dt / steps, dz = goZ * dt / steps, acrossX = move(dx, 0), acrossZ = move(0, dz);
    if (acrossX && acrossZ || !dx && !dz) continue;
    // A wall that stands at an angle: go along it, on the side that is nearer to where the body wants to go.
    if (!acrossX && !acrossZ) for (const turn of [0.5, -0.5, 1, -1]) {
      const cos = Math.cos(turn), sin = Math.sin(turn);
      if (move((dx * cos - dz * sin) * cos, (dx * sin + dz * cos) * cos)) break;
    }
  }
  if (dt > 0) {
    // What a wall took away is gone; the body doesn't push on when it ends.
    vx = (x - startX) / dt - pull.x;
    vz = (z - startZ) / dt - pull.z;
  }
  const { height: hard, object } = floorAt(preview, x, z, grip, blocked), surface = waterOver(preview, x, z);
  // A swimmer finds their feet in water that is a little shallower than where they lost them.
  const floats = surface !== null && surface - hard > (swim ? WADE - 0.15 : WADE), floor = floats ? Math.max(hard, surface - WADE) : hard, on = floats ? null : object?.id ?? null;
  const beside = surface !== null && surface > hard ? surface : level !== null && hard > level - 0.05 && hard < level + CLIMB ? level : null;
  const next = { x, z, vx, vz, floor, on, level: beside, lift: Math.min(0, (walker.lift ?? 0) + dt * 2.8) };
  if (swim && floats && before - floor < FALLS) {
    // A world can say how deep they dive. Whoever falls in goes under a little all the same.
    const deepest = Math.min(Math.max(0, floor - hard) + 0.75, Math.max(preview.swimming?.depth ?? Infinity, swim.chose || down > 0 ? 0 : 1.4));
    // Nobody sinks by themselves: near the surface they come up, and further down they stay about where they are.
    const chose = down > 0 || Boolean(swim.chose) && swim.dive > 0, wanted = down ? down * DIVE : chose && swim.dive >= 1 ? -0.12 : -0.7;
    let sink = swim.sink + (wanted - swim.sink) * (1 - Math.exp(-dt * 3)), dive = swim.dive + sink * dt;
    if (dive <= 0 || dive >= deepest) sink = 0;
    dive = Math.max(0, Math.min(deepest, dive));
    return { ...next, jump: GROUNDED, swim: { dive, sink, chose } };
  }
  // Out onto a bank, a log or a pier: the body follows its hands.
  if (level !== null && !floats && feet < floor - 0.04) next.lift = Math.min(next.lift, feet - floor);
  if (swim && floats) motion = { height: 0.001, velocity: 0 };
  const drop = before - floor, run = Math.hypot(x - startX, z - startZ);
  // Down a step or with a lift that sinks, the feet stay on the floor.
  const stepsDown = drop <= STEP && Boolean(on || walker.on);
  if (motion.height > 0 || motion.velocity > 0) motion = { ...motion, height: Math.max(0, motion.height + drop) };
  else if (drop > run * 1.5 && drop > 0.02 && !stepsDown) motion = { height: drop, velocity: 0 };
  let air = advanceJump(motion, dt);
  if (air.height > 0) {
    // A head stops at the ceiling.
    const room = lidOver(preview, x, z, floor + motion.height) - TALL - floor;
    if (air.height > room) air = { ...air, height: Math.max(0.001, room), velocity: Math.min(0, air.velocity) };
  }
  // Whoever falls into deep water goes under, the faster the deeper, and comes up again.
  return { ...next, jump: air, swim: floats && air.height === 0 ? { dive: 0, sink: Math.max(0, Math.min(5.5, -motion.velocity * 0.55)) } : null };
}
