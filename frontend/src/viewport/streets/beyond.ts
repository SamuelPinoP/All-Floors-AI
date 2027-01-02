import type { Road } from "../../types";
import { pathOf, type Lane } from "./roads";

/** Metres between two bends of a road out there, and how far it turns in one of them at most. */
const STEP = 16, TURN = 0.17;

type Height = (x: number, z: number) => number;

/**
 * The roads that end at the edge of the world, led on over the scenery around it, so that none of
 * them stops in the grass. They follow the lie of the land and keep going out. Nobody can walk there.
 */
export function roadsBeyond(roads: Road[], size: number, height: Height): Lane[] {
  const half = size / 2, reach = Math.max(500, size * 0.7), lanes: Lane[] = [], ends: [number, number][] = [];
  for (const road of roads) for (const points of [road.points, [...road.points].reverse()]) {
    const [x, y, z] = points[0], back = points.find((p) => Math.hypot(p[0] - x, p[2] - z) > 9) ?? points[points.length - 1];
    const side = Math.abs(x) > Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z)], run = Math.hypot(x - back[0], z - back[2]);
    if (Math.max(Math.abs(x), Math.abs(z)) < half - 14 || !run || ((x - back[0]) * side[0] + (z - back[2]) * side[1]) / run < 0.2) continue;
    // Two roads that leave at one place go on as one.
    if (ends.some((end) => Math.hypot(end[0] - x, end[1] - z) < 12)) continue;
    ends.push([x, z]);
    let way = Math.atan2(z - back[2], x - back[0]);
    const out = Math.atan2(side[1], side[0]), line: Road["points"] = [[x, y, z]];
    for (let gone = 0; gone < reach; gone += STEP) {
      const [px, py, pz] = line[line.length - 1];
      let best = way, least = Infinity;
      for (let turn = -2; turn <= 2; turn++) {
        const next = way + turn * TURN / 2, off = Math.atan2(Math.sin(next - out), Math.cos(next - out));
        // Looks two bends ahead: the way that climbs least, but never back.
        const climb = Math.abs(height(px + Math.cos(next) * STEP * 2, pz + Math.sin(next) * STEP * 2) - py), cost = climb + off * off * 2.2 + Math.abs(turn) * 0.12;
        if (cost < least) { least = cost; best = next; }
      }
      way = best;
      const nx = px + Math.cos(way) * STEP, nz = pz + Math.sin(way) * STEP;
      line.push([nx, height(nx, nz), nz]);
    }
    const lane = pathOf({ ...road, points: line });
    drape(lane, height, y);
    lanes.push(lane);
  }
  return lanes;
}

/** Lay a road on the ground: just over the highest spot across it, without bumps along the way. */
function drape({ sections, half }: Lane, height: Height, start: number) {
  const wide = half + 0.4, tops = sections.map((s) => Math.max(...[-1, -0.5, 0, 0.5, 1].map((t) => height(s.x + s.rx * wide * t, s.z + s.rz * wide * t))));
  const over = tops.map((_, i) => Math.max(...tops.slice(Math.max(0, i - 2), i + 3)));
  sections.forEach((s, i) => {
    const near = over.slice(Math.max(0, i - 3), i + 4), level = 0.1 + near.reduce((sum, value) => sum + value, 0) / near.length, t = Math.min(1, s.along / 14);
    s.y = start + (level - start) * t;
  });
}
