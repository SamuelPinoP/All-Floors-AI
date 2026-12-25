import type { Preview } from "../../types";
import { crossings, pathOf, type Lane } from "../streets/roads";
import { waterLevelAt } from "../water";
import { gridHeight, type GroundShape } from "./shape";

/** The ground ends this far under a road, so it never comes through. */
const UNDER = 0.12;
/** Metres of level ground beside a road before the land rises or falls. */
const VERGE = { town: 2.6, country: 0.7 };
/** Metres out for each metre up or down between a road and the land beside it. */
const BANK = 1.6;
/** How strongly a road follows the land at each step of two metres. Smaller numbers make smoother roads. */
const HOLD = 0.035;
const ROUNDS = 90;
/** Metres over which a road comes to the height of one that it meets. */
const MEET = 9;

const ease = (value: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** Metres from every point of the ground to the nearest river's water, as far as it matters, or null without a river. */
function wetness({ rivers, hidden_water_ids: hidden }: Preview, side: number, cell: number): Float32Array | null {
  const half = (side - 1) * cell / 2, flowing = (rivers ?? []).filter(({ id }) => !hidden?.includes(id));
  if (!flowing.length) return null;
  const away = new Float32Array(side * side).fill(9);
  for (const { points, width_m, widths_m } of flowing) for (let i = 1; i < points.length; i++) {
    const [ax, , az] = points[i - 1], [bx, , bz] = points[i], wide = (widths_m?.[i] ?? width_m) / 2, reach = wide + 5, dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz || 1;
    const cells = (from: number, to: number) => [Math.max(0, Math.ceil((Math.min(from, to) - reach + half) / cell)), Math.min(side - 1, Math.floor((Math.max(from, to) + reach + half) / cell))];
    const [x0, x1] = cells(ax, bx), [z0, z1] = cells(az, bz);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const px = ix * cell - half - ax, pz = iz * cell - half - az, t = Math.min(1, Math.max(0, (px * dx + pz * dz) / length)), index = iz * side + ix;
      away[index] = Math.min(away[index], Math.hypot(dx * t - px, dz * t - pz) - wide);
    }
  }
  return away;
}

/** Heights that a car could drive: the land, without its small ups and downs, and level where two roads meet. */
function smooth(lanes: Lane[], land: (x: number, z: number) => number, wet: (x: number, z: number) => boolean) {
  const wanted = lanes.map(({ sections, half }) => sections.map((s) => {
    // A bridge is as high as it was planned.
    if (wet(s.x, s.z)) return { y: s.y, hold: 0.5 };
    let sum = 0;
    for (let across = -1; across <= 1; across += 0.5) sum += land(s.x + s.rx * half * across, s.z + s.rz * half * across) / 5;
    return { y: sum, hold: HOLD };
  }));
  lanes.forEach(({ sections }, i) => sections.forEach((s, k) => { s.y = wanted[i][k].y; }));
  // Level where they meet. Around that they are drawn to its height, less and less further out.
  const meets = lanes.flatMap((one, i) => lanes.slice(i + 1).flatMap((other) => crossings(one, other).map(({ x, z }) => {
    const flat = Math.hypot(one.half, other.half) + 1;
    return [...one.sections, ...other.sections].map((s) => { const away = Math.hypot(s.x - x, s.z - z); return { s, pull: away < flat ? 1 : 0.06 * (1 - ease(away, flat, flat + MEET)) }; }).filter(({ pull }) => pull > 0);
  })));
  const settle = () => {
    for (const meet of meets) {
      const middle = meet.filter(({ pull }) => pull === 1), level = middle.reduce((sum, { s }) => sum + s.y, 0) / (middle.length || 1);
      if (middle.length) for (const { s, pull } of meet) s.y += (level - s.y) * pull;
    }
  };
  for (let round = 0; round < ROUNDS; round++) {
    lanes.forEach(({ sections }, i) => {
      // At the end every kink that is left is rounded off.
      const last = round >= ROUNDS - 10;
      let before = sections[0].y;
      sections.forEach((s, k) => {
        const { y, hold } = wanted[i][k], next = sections[k + 1]?.y ?? s.y, now = s.y, between = (before + next) / 2;
        s.y = last ? (now + between) / 2 : y * hold + between * (1 - hold);
        before = now;
      });
    });
    settle();
  }
}

/**
 * Lay every road into the land: cut into a slope on one side and banked up on the other, as real
 * roads are. The land before that is kept in `bare`, so a road that moves leaves nothing behind.
 */
export function layRoads(shape: GroundShape, preview: Preview) {
  const roads = (preview.roads ?? []).filter(({ points }) => points.length > 1), key = JSON.stringify([roads, roads.length ? [preview.rivers, preview.hidden_water_ids] : 0]);
  if (shape.roads?.of === key || (!roads.length && !shape.roads)) return;
  const { side, size, heights } = shape, cell = size / (side - 1), half = size / 2, before = shape.natural ?? heights, bare = shape.bare ??= before.slice(), land = bare.slice();
  const lanes = roads.map(pathOf), beds = lanes.length ? wetness(preview, side, cell) : null, points = side * side;
  smooth(lanes, (x, z) => gridHeight(bare, side, size, x, z), (x, z) => (beds !== null && gridHeight(beds, side, size, x, z) < 1.5) || (waterLevelAt(preview, x, z) ?? -Infinity) > gridHeight(bare, side, size, x, z) - 0.1);
  // For each point: the most any road asks for, and the mean of their heights, the nearest counting most.
  const most = new Float32Array(points), sums = new Float32Array(points), weights = new Float32Array(points), asked: number[] = [];
  const nearest = new Float32Array(points).fill(Infinity), level = new Float32Array(points), where = new Float32Array(points);
  for (const { sections, half: wide, town } of lanes) {
    const verge = Math.max(town ? VERGE.town : VERGE.country, cell * 1.2), reach = wide + verge + 12, near: number[] = [];
    for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1], b = sections[i], dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz || 1;
      const cells = (from: number, to: number) => [Math.max(1, Math.ceil((Math.min(from, to) - reach + half) / cell)), Math.min(side - 2, Math.floor((Math.max(from, to) + reach + half) / cell))];
      const [x0, x1] = cells(a.x, b.x), [z0, z1] = cells(a.z, b.z);
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const px = ix * cell - half - a.x, pz = iz * cell - half - a.z, t = Math.min(1, Math.max(0, (px * dx + pz * dz) / length)), ox = dx * t - px, oz = dz * t - pz, off = ox * ox + oz * oz;
        if (off > reach * reach) continue;
        const index = iz * side + ix, away = Math.sqrt(off) - wide, known = nearest[index], y = a.y + (b.y - a.y) * t, along = a.along + (b.along - a.along) * t;
        // Where a road comes back beside itself, the ground is as low as the lower of the two.
        const lower = away < 0.8 && known < 0.8 && Math.abs(along - where[index]) > wide * 3 + 6 ? y < level[index] : away < known;
        if (!lower) continue;
        if (known === Infinity) near.push(index);
        nearest[index] = away; level[index] = y; where[index] = along;
      }
    }
    for (const index of near) {
      const away = nearest[index], to = level[index] - UNDER, run = Math.min(12, Math.max(1.5, Math.abs(bare[index] - to) * BANK)), share = 1 - ease(away, verge, verge + run);
      nearest[index] = Infinity;
      if (share <= 0) continue;
      const weight = 1 / (0.3 + Math.max(0, away)) ** 4;
      if (!weights[index]) asked.push(index);
      most[index] = Math.max(most[index], share); sums[index] += to * weight; weights[index] += weight;
    }
  }
  for (const index of asked) {
    const x = (index % side) * cell - half, z = Math.floor(index / side) * cell - half, water = waterLevelAt(preview, x, z);
    // Rivers keep their beds, lakes and the sea their shores, and the world its rim.
    if (water !== null && water > bare[index] - 0.3) continue;
    const share = most[index] * ease(half - Math.max(Math.abs(x), Math.abs(z)), cell, cell * 5) * (beds ? ease(beds[index], 0.5, 3.5) : 1);
    land[index] = bare[index] + (sums[index] / weights[index] - bare[index]) * share;
  }
  const old = shape.natural ?? heights.slice();
  for (let i = 0; i < land.length; i++) if (Math.abs(land[i] - old[i]) > 1e-4) { heights[i] = land[i]; shape.moved.push(i); }
  shape.natural = land;
  shape.laid = undefined;
  shape.roads = { of: key, lanes };
}

