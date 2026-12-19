export interface JumpMotion {
  height: number;
  velocity: number;
}

export const GROUNDED: JumpMotion = { height: 0, velocity: 0 };

export function beginJump(motion: JumpMotion): JumpMotion {
  return motion.height === 0 && motion.velocity <= 0 ? { height: 0, velocity: 6.2 } : motion;
}

export function advanceJump(motion: JumpMotion, delta: number): JumpMotion {
  if (motion.height === 0 && motion.velocity <= 0) return GROUNDED;
  const height = motion.height + motion.velocity * delta - 9 * delta * delta;
  if (height <= 0 && motion.velocity <= 0) return GROUNDED;
  return { height: Math.max(0, height), velocity: motion.velocity - 18 * delta };
}
