import type { Preview } from "../types";

type Vec3 = [number, number, number];

/**
 * Where to stand to see the world's landmark: near enough that it is what you notice, with
 * nothing in the way, and with the light, the water and the far hills on a good side.
 */
export function firstView(preview: Pick<Preview, "terrain" | "landmark" | "lighting">,
  waterAt: (x: number, z: number) => boolean): { camera: Vec3; target: Vec3 } | null {
  const landmark = preview.landmark;
  if (!landmark?.object_id) return null;
  const { terrain, lighting } = preview;
  const size = terrain.size_m, n = terrain.resolution - 1;
  const heightAt = (x: number, z: number) => {
    const at = (v: number) => Math.min(n, Math.max(0, Math.round((v / size + 0.5) * n)));
    return terrain.heights[at(z) * terrain.resolution + at(x)];
  };
  const [x, ground, z] = landmark.position, tall = landmark.height_m;
  const distance = Math.min(size * 0.45, Math.max(tall * 2, landmark.reach_m * 1.9) + 16);
  const target: Vec3 = [x, ground + tall * 0.42, z];
  const sun = Math.hypot(lighting.direction[0], lighting.direction[2]) || 1;
  let best: Vec3 | null = null, bestScore = -Infinity;
  for (let k = 0; k < 24; k++) {
    const dx = Math.cos(k / 24 * Math.PI * 2), dz = Math.sin(k / 24 * Math.PI * 2);
    const cx = x + dx * distance, cz = z + dz * distance;
    if (Math.max(Math.abs(cx), Math.abs(cz)) > size * 0.5) continue;
    // High enough to see the place's layout, and over any hill on the way.
    let y = Math.max(ground + distance * 0.42, heightAt(cx, cz) + 9);
    const lowest = y;
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      y = Math.max(y, (heightAt(x + dx * distance * t, z + dz * distance * t) + 5 - target[1] * (1 - t)) / t);
    }
    let hills = 0, water = 0;
    for (const reach of [0.6, 1.2, 2, 3]) {
      const far = Math.min(size * 0.5, distance * reach);
      hills = Math.max(hills, heightAt(x - dx * far, z - dz * far) - ground);
      if (waterAt(x - dx * far, z - dz * far)) water = 1;
      if (reach < 1 && waterAt(x + dx * far, z + dz * far)) water = Math.max(water, 0.8);
    }
    const lit = (dx * lighting.direction[0] + dz * lighting.direction[2]) / sun;
    // Light from one side shows shapes best. From behind the camera it flattens them.
    const score = 0.6 * Math.min(1, hills / 60) + 0.5 * water - (y - lowest) / distance * 2 - Math.abs(lit - 0.35) * 0.55;
    if (score > bestScore) { bestScore = score; best = [cx, y, cz]; }
  }
  return best && { camera: best, target };
}
