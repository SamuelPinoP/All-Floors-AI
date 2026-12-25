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

/** Metres from a spot to the nearest river's water, at most `most`. */
function riverAway({ rivers, hidden_water_ids: hidden }: Preview, x: number, z: number, most: number): number {
  let away = most;
  for (const { id, points, width_m, widths_m } of rivers ?? []) {
    if (hidden?.includes(id)) continue;
    for (let i = 1; i < points.length; i++) {
      const [ax, , az] = points[i - 1], [bx, , bz] = points[i], reach = away + (widths_m?.[i] ?? width_m) / 2;
      if (Math.min(ax, bx) - reach > x || Math.max(ax, bx) + reach < x || Math.min(az, bz) - reach > z || Math.max(az, bz) + reach < z) continue;
      const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      away = Math.min(away, Math.hypot(ax + dx * t - x, az + dz * t - z) - (widths_m?.[i] ?? width_m) / 2);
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
  // Level where they meet, and more and more like the road itself further out.
  const meets = lanes.flatMap((one, i) => lanes.slice(i + 1).flatMap((other) => crossings(one, other).map(({ x, z }) => {
    const flat = Math.hypot(one.half, other.half) + 1;
    return [...one.sections, ...other.sections].map((s) => ({ s, pull: 1 - ease(Math.hypot(s.x - x, s.z - z), flat, flat + MEET) })).filter(({ pull }) => pull > 0);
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
      const last = round >= ROUNDS - 6;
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
  const lanes = roads.map(pathOf);
  smooth(lanes, (x, z) => gridHeight(bare, side, size, x, z), (x, z) => riverAway(preview, x, z, 2) < 1.5 || (waterLevelAt(preview, x, z) ?? -Infinity) > gridHeight(bare, side, size, x, z) - 0.1);
  // For each point: the nearest road counts most.
  const asked = new Map<number, [share: number, level: number, weight: number]>();
  for (const { sections, half: wide, town } of lanes) {
    const verge = town ? VERGE.town : VERGE.country, near = new Map<number, { away: number; y: number; along: number }>(), reach = wide + verge + 13;
    for (let i = 1; i < sections.length; i++) {
      const a = sections[i - 1], b = sections[i], dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz || 1;
      const cells = (from: number, to: number) => [Math.max(1, Math.ceil((Math.min(from, to) - reach + half) / cell)), Math.min(side - 2, Math.floor((Math.max(from, to) + reach + half) / cell))];
      const [x0, x1] = cells(a.x, b.x), [z0, z1] = cells(a.z, b.z);
      for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
        const px = ix * cell - half, pz = iz * cell - half, t = Math.min(1, Math.max(0, ((px - a.x) * dx + (pz - a.z) * dz) / length)), away = Math.hypot(a.x + dx * t - px, a.z + dz * t - pz) - wide;
        const index = iz * side + ix, known = near.get(index);
        if (away > reach - wide) continue;
        const y = a.y + (b.y - a.y) * t, along = a.along + (b.along - a.along) * t;
        // Where a road comes back beside itself, the ground is as low as the lower of the two.
        if (known && away < 0.8 && known.away < 0.8 && Math.abs(along - known.along) > wide * 3 + 6) { if (y < known.y) near.set(index, { away, y, along }); }
        else if (!known || away < known.away) near.set(index, { away, y, along });
      }
    }
    for (const [index, { away, y }] of near) {
      const to = y - UNDER, step = Math.abs(bare[index] - to), run = Math.min(12, Math.max(1.5, step * BANK));
      const weight = 1 / (0.3 + Math.max(0, away)) ** 4, share = 1 - ease(away, Math.max(verge, cell * 1.2), Math.max(verge, cell * 1.2) + run);
      if (share <= 0) continue;
      const known = asked.get(index);
      if (!known) asked.set(index, [share, to * weight, weight]);
      else { known[0] = Math.max(known[0], share); known[1] += to * weight; known[2] += weight; }
    }
  }
  for (const [index, [most, sum, weight]] of asked) {
    const x = (index % side) * cell - half, z = Math.floor(index / side) * cell - half, water = waterLevelAt(preview, x, z);
    // Rivers keep their beds, lakes and the sea their shores, and the world its rim.
    let share = most * ease(half - Math.max(Math.abs(x), Math.abs(z)), cell, cell * 5);
    if (preview.rivers?.length) share *= ease(riverAway(preview, x, z, 4), 0.5, 3.5);
    if (water !== null && water > bare[index] - 0.3) continue;
    land[index] = bare[index] + (sum / weight - bare[index]) * share;
  }
  const old = shape.natural ?? heights.slice();
  for (let i = 0; i < land.length; i++) if (Math.abs(land[i] - old[i]) > 1e-4) { heights[i] = land[i]; shape.moved.push(i); }
  shape.natural = land;
  shape.laid = undefined;
  shape.roads = { of: key, lanes };
}

