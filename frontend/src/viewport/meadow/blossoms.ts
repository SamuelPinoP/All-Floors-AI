import { HEADS } from "./flowers";

/** An open flower: where a butterfly sits on it while there is no wind, where its stem stands, and how far its head swings. */
export interface Blossom { x: number; y: number; z: number; foot: [x: number, z: number]; swing: number }

/** More than a few hundred near somebody make no difference to those who visit them. */
const MOST = 900;

/**
 * The flowers that stand within `reach` metres of a place, from what places.ts worked out on the graphics card: `roots` holds
 * the foot of each plant and how much room it needs, `kinds` which flower it is, which way it turns and its size.
 */
export function blossoms(roots: Float32Array, kinds: Float32Array, x: number, z: number, reach: number): Blossom[] {
  const near: number[] = [];
  // Those that need nearly all the room there is are still small.
  for (let i = 0; i < roots.length; i += 4) if (roots[i + 3] < 0.7 && Math.hypot(roots[i] - x, roots[i + 2] - z) < reach) near.push(i);
  const step = Math.max(1, near.length / MOST);
  return Array.from({ length: Math.min(near.length, MOST) }, (_, k) => {
    const i = near[Math.floor(k * step)], [hx, hy, hz] = HEADS[Math.min(HEADS.length - 1, Math.max(0, Math.round(kinds[i])))];
    const turn = (Math.floor(kinds[i + 2]) + 0.5) / 64 * 6.2831, size = 0.78 + (kinds[i + 2] % 1) * 0.44, c = Math.cos(turn), s = Math.sin(turn);
    return {
      x: roots[i] + (c * hx - s * hz) * size, y: roots[i + 1] + hy * size, z: roots[i + 2] + (s * hx + c * hz) * size,
      foot: [roots[i], roots[i + 2]], swing: hy * size * Math.min(1.2, hy / 0.5) * 0.9,
    };
  });
}
