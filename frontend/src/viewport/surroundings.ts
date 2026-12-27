import type { Preview } from "../types";

/** The land or sea bed around the editable terrain, out to where haze hides it. */
export interface Surroundings {
  positions: Float32Array;
  indices: Uint32Array;
  /** Which terrain grid point each vertex of the innermost ring sits on. */
  edge: Uint32Array;
  /** Ground height anywhere outside the terrain. */
  heightAt: (x: number, z: number) => number;
  /** The same as its triangles are drawn, which far away are wide. What lies on the ground out there follows this. */
  drawnAt: (x: number, z: number) => number;
}

/** How far the land and the sea reach past the terrain, in terrain sizes. */
const LAND_REACH = 12.5;
export const SEA_REACH = 22;

type Terrain = Pick<Preview["terrain"], "resolution" | "size_m" | "heights" | "relief_m" | "preset" | "seed">;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

function noiseField(seed: number) {
  const directions = Float32Array.from({ length: 512 }, (_, i) => (i % 2 ? Math.sin : Math.cos)((i >> 1) / 256 * Math.PI * 2));
  const dot = (ix: number, iy: number, dx: number, dy: number) => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    const turn = ((h ^ (h >>> 16)) & 255) * 2;
    return directions[turn] * dx + directions[turn + 1] * dy;
  };
  /** Smooth noise from about -1 to 1. */
  const single = (x: number, y: number) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return 1.5 * mix(mix(dot(ix, iy, fx, fy), dot(ix + 1, iy, fx - 1, fy), u),
      mix(dot(ix, iy + 1, fx, fy - 1), dot(ix + 1, iy + 1, fx - 1, fy - 1), u), v);
  };
  return {
    rolling: (x: number, y: number, octaves: number) => {
      let sum = 0, weight = 0.5;
      for (let i = 0; i < octaves; i++, weight *= 0.5) sum += weight * single(x * 2 ** i + i * 17.3, y * 2 ** i - i * 9.1);
      return sum;
    },
    /** Sharp crests with smooth sides, from 0 to 1. Each finer crest only grows on a coarser one. */
    ridged: (x: number, y: number, octaves: number) => {
      let sum = 0, weight = 0.55, carry = 1;
      for (let i = 0; i < octaves; i++, weight *= 0.5) {
        const crest = (1 - Math.abs(single(x * 2.03 ** i + i * 31.7, y * 2.03 ** i + i * 11.9))) ** 2;
        sum += weight * crest * carry;
        carry = clamp(crest * 1.4, 0, 1);
      }
      return clamp(sum * 1.02, 0, 1);
    },
  };
}

/** The terrain's rim, walked once around, with ever wider averages of its height and slope. */
function rim(terrain: Terrain) {
  const { resolution: n, heights } = terrain, count = 4 * (n - 1), last = n - 1;
  const index = new Uint32Array(count), inner = new Uint32Array(count);
  for (let i = 0; i < last; i++) {
    index[i] = i; inner[i] = i + n;
    index[last + i] = i * n + last; inner[last + i] = i * n + last - 1;
    index[2 * last + i] = last * n + last - i; inner[2 * last + i] = (last - 1) * n + last - i;
    index[3 * last + i] = (last - i) * n; inner[3 * last + i] = (last - i) * n + 1;
  }
  const height = (at: number) => heights[at] ?? 0;
  const blur = (source: Float32Array, reach: number) => {
    const sums = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += source[(i + k + count) % count];
      sums[i] = sum / (2 * reach + 1);
    }
    return sums;
  };
  const levels = [Float32Array.from(index, height)], slopes = [blur(Float32Array.from(index, (at, i) => height(at) - height(inner[i])), 1)];
  // Twice a running average is close to a bell curve, so no edges show in the ground it makes.
  for (let level = 1; level <= 6; level++) {
    const reach = Math.min(2 ** (level - 1), Math.floor(count / 4));
    levels.push(blur(blur(levels[level - 1], reach), reach));
    slopes.push(blur(blur(slopes[level - 1], reach), reach));
  }
  const sample = (set: Float32Array[], at: number, level: number) => {
    const low = Math.min(5, Math.floor(level)), share = Math.min(1, level - low);
    const a = Math.floor(at) % count, b = (a + 1) % count, t = at - Math.floor(at);
    return mix(mix(set[low][a], set[low][b], t), mix(set[low + 1][a], set[low + 1][b], t), share);
  };
  return { index, count, sample, levels, slopes };
}

/**
 * Continue a terrain past its edge in its own style: peaks behind peaks, rolling hills, mesas,
 * a coast that runs on, or open sea with far islands. Next to the terrain it follows the
 * edge's own height and slope, so the join doesn't show. `spacing` is the widest gap between
 * two rings of points near the terrain, in terrain sizes.
 */
export function surroundings(terrain: Terrain, sea: number | null, spacing: number): Surroundings {
  const { resolution: n, size_m: size, preset } = terrain;
  const half = size / 2, cell = size / (n - 1), relief = Math.max(terrain.relief_m, size * 0.02);
  const noise = noiseField(terrain.seed), edge = rim(terrain);
  const sorted = Float32Array.from(edge.levels[0]).sort();
  const at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))];
  const lowland = at(0.25), middle = at(0.5), high = Math.max(at(0.9), lowland + relief * 0.1);
  const mountains = preset === "mountains" || preset === "valley";
  const mesas = preset === "canyon" || preset === "plateau";
  const islands = preset === "island" || preset === "mountainous_island";

  /** The ground far away, where the terrain's edge no longer matters. `away` is in terrain sizes. */
  const farGround = (x: number, z: number, away: number, near: number) => {
    const u = x / size, v = z / size;
    const bend = noise.rolling(u * 0.6 + 3.1, v * 0.6 - 7.7, 2) * 0.5;
    if (islands) {
      const bed = (sea ?? 0) - relief * 0.5;
      const place = noise.rolling(u * 0.42 + 5.2, v * 0.42 + 1.4, 2);
      const land = ease(0.14, 0.42, place) * ease(1.6, 3.4, away);
      return bed + land * relief * (0.75 + 1.5 * noise.ridged(u * 0.9 + bend, v * 0.9 - bend, 5));
    }
    const hills = noise.rolling(u * 0.75 + bend, v * 0.75, 5);
    if (mesas) {
      const plain = middle + hills * relief * 0.25;
      const step = noise.rolling(u * 0.55 - bend + 9.2, v * 0.55 + 4.4, 4) + noise.rolling(u * 6, v * 6, 2) * 0.05;
      const tops = ease(0.10, 0.145, step) * 0.6 + ease(0.24, 0.275, step) * 0.5;
      return plain + tops * relief * (0.55 + 0.6 * ease(0.6, 3, away));
    }
    const crest = noise.ridged(u * 0.62 + bend, v * 0.62 - bend * 0.7, 6);
    if (mountains) {
      // Low stretches of the edge stay lowland for a while, so a valley runs on before it closes.
      const wall = mix(ease(lowland, high, near), 1, ease(1.2, 4.5, away));
      return lowland + hills * relief * 0.3 + wall * relief * (crest ** 1.5) * (0.85 + 1.5 * ease(0.3, 4, away));
    }
    const rolling = preset === "flat" ? 0.7 : 0.95;
    const ranges = (crest ** 1.6) * ease(2.2, 6, away) * Math.max(relief * 1.4, size * 0.2);
    if (sea !== null) {
      const land = ease(sea - relief * 0.06, sea + relief * 0.16, near + hills * relief * 0.3);
      return mix(sea - relief * 0.5, Math.max(near, sea + relief * 0.12) + (hills + 0.25) * relief * 0.8 + ranges, land);
    }
    return middle + hills * relief * rolling + ranges;
  };

  const heightAt = (x: number, z: number) => {
    const cx = clamp(x, -half, half), cz = clamp(z, -half, half);
    const distance = Math.hypot(x - cx, z - cz), last = n - 1;
    const column = (cx + half) / cell, row = (cz + half) / cell;
    // The nearest place on the rim, walking it the way `rim` does.
    const side = Math.abs(cx) - half < Math.abs(cz) - half ? (cz < 0 ? 0 : 2) : (cx > 0 ? 1 : 3);
    const along = [column, last + row, 3 * last - column, 4 * last - row][side];
    const level = Math.min(6, Math.log2(1 + 0.4 * distance / cell));
    const near = edge.sample(edge.levels, along, level);
    const slope = clamp(edge.sample(edge.slopes, along, Math.min(6, level + 1)) / cell, -0.7, 0.7);
    const run = cell * 9;
    const natural = noise.rolling(x / size * 7, z / size * 7, 4) * relief * 0.22 * ease(0, size * 0.16, distance);
    const close = near + slope * run * (1 - Math.exp(-distance / run)) + natural;
    if (distance === 0) return near;
    const away = distance / size;
    return mix(close, farGround(x, z, away, near), ease(0.02, 0.95, away));
  };

  // Rings one grid cell apart at the edge that grow wider, from a square to a circle.
  const distances = [0];
  for (let step = cell, distance = 0; distance < LAND_REACH * size;) {
    distance += step;
    distances.push(distance);
    step = Math.min(step * 1.09, spacing * size * (1 + distance / size * 0.12));
  }
  const rings = distances.length - 1, count = edge.count;
  const positions = new Float32Array(count * (rings + 1) * 3), indices = new Uint32Array(count * rings * 6);
  const scaleAt = (ring: number, x: number, z: number) => ring ? mix(1 + distances[ring] / half, (half + distances[ring]) * 1.1 / Math.hypot(x, z), ease(0, size * 2.5, distances[ring])) : 1;
  distances.forEach((_, ring) => {
    for (let i = 0; i < count; i++) {
      const point = edge.index[i], x = (point % n) * cell - half, z = Math.floor(point / n) * cell - half;
      const scale = scaleAt(ring, x, z), offset = (ring * count + i) * 3;
      positions[offset] = x * scale;
      positions[offset + 2] = z * scale;
      positions[offset + 1] = ring ? heightAt(x * scale, z * scale) : edge.levels[0][i];
    }
  });
  let next = 0;
  for (let ring = 0; ring < rings; ring++) for (let i = 0; i < count; i++) {
    const a = ring * count + i, b = ring * count + (i + 1) % count;
    indices.set([a, b, a + count, b, b + count, a + count], next);
    next += 6;
  }
  const drawnAt = (x: number, z: number) => {
    // Every point of the rim has a row of points straight out from it, one on each ring.
    const out = Math.max(Math.abs(x), Math.abs(z)) / half, ex = x / out, ez = z / out, last = n - 1;
    if (!(out > 1)) return heightAt(x, z);
    const column = (ex + half) / cell, row = (ez + half) / cell;
    const along = [column, last + row, 3 * last - column, 4 * last - row][Math.abs(ez) >= Math.abs(ex) ? (ez < 0 ? 0 : 2) : ex > 0 ? 1 : 3];
    const i = Math.floor(along) % count, f = along - Math.floor(along);
    let ring = 0;
    while (ring < rings - 1 && scaleAt(ring + 1, ex, ez) < out) ring++;
    const inner = scaleAt(ring, ex, ez), g = clamp((out - inner) / (scaleAt(ring + 1, ex, ez) - inner), 0, 1);
    const up = (r: number, k: number) => positions[(r * count + k % count) * 3 + 1];
    const a = up(ring, i), b = up(ring, i + 1), c = up(ring + 1, i), d = up(ring + 1, i + 1);
    return f + g <= 1 ? a + (b - a) * f + (c - a) * g : d + (c - d) * (1 - f) + (b - d) * (1 - g);
  };
  return { positions, indices, edge: edge.index, heightAt, drawnAt };
}
