import type { River } from "../../types";

type Height = (x: number, z: number) => number;

/** A river past the edge of the world, from there on out. Its points lie at water level. */
export interface Stream {
  id: string;
  points: [number, number, number][];
  widths: number[];
}

/** Metres between two bends of a river out there, and how far it turns in one of them at most. */
const STEP = 12, TURN = 0.2;
/** How a river lies in the land, as `backend/app/engines/rivers.py` lays it: banks over the water, and valley sides that rise from them. */
const BANK = 0.9, UNDER = 0.35, SLOPE = 0.42;
/** How far from its edge a river shapes the land at most. */
const REACH = 260;
/** The last stretch, in which a river grows into a brook where it comes from, or thins out in the haze. */
const END = 160;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, value: number) => { const t = clamp((value - from) / (to - from), 0, 1); return t * t * (3 - 2 * t); };

/** How deep the water is, `share` of the way from its middle to its edge. */
export const depthOf = (width: number, share: number) => (share < 1 ? UNDER + clamp(width * 0.04, 0.4, 0.75) * (1 - share * share) : UNDER * Math.max(0.1, 1 - (share - 1) / 0.35));

/**
 * The rivers that reach the edge of the world, led on over the land around it: one that leaves runs
 * downhill to the sea or into the haze, and one that comes in is followed back uphill to where it rises.
 */
export function riversBeyond(rivers: River[], size: number, height: Height, sea: number | null): Stream[] {
  const half = size / 2, reach = Math.max(600, size * 0.9), streams: Stream[] = [], ends: [number, number][] = [];
  for (const river of rivers) for (const down of [true, false]) {
    const points = down ? [...river.points].reverse() : river.points, widths = down ? [...river.widths_m ?? []].reverse() : river.widths_m ?? [];
    if (points.length < 2) continue;
    const [x, y, z] = points[0], back = points.find((p) => Math.hypot(p[0] - x, p[2] - z) > 12) ?? points[points.length - 1], run = Math.hypot(x - back[0], z - back[2]);
    const side = Math.abs(x) > Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z)];
    // Only one that really runs out of the world, and none that ends in the sea.
    if (Math.max(Math.abs(x), Math.abs(z)) < half - 14 || !run || ((x - back[0]) * side[0] + (z - back[2]) * side[1]) / run < 0.1 || (sea !== null && y <= sea + 0.2)) continue;
    if (ends.some((end) => Math.hypot(end[0] - x, end[1] - z) < 40)) continue;
    ends.push([x, z]);
    const width = widths[0] ?? river.width_m, out = Math.atan2(side[1], side[0]), phase = (x * 0.13 + z * 0.29) % 6.283;
    let way = Math.atan2(z - back[2], x - back[0]), done = false;
    const line: [number, number][] = [[x, z]], levels = [y];
    const lowest = (px: number, pz: number, to: number) => Math.min(...[-1, -0.5, 0, 0.5, 1].map((s) => height(px - Math.sin(to) * s * width * 0.55, pz + Math.cos(to) * s * width * 0.55)));
    for (let gone = 0; gone < reach && !done; gone += STEP) {
      const [px, pz] = line[line.length - 1], level = levels[levels.length - 1];
      let best = way, least = Infinity;
      for (let turn = -2; turn <= 2; turn++) {
        const next = way + turn * TURN / 2, off = Math.atan2(Math.sin(next - out), Math.cos(next - out));
        // It looks for the lowest way ahead, winds a little on its own, and never turns back.
        const cost = height(px + Math.cos(next) * STEP * 3, pz + Math.sin(next) * STEP * 3) * 0.5 + off * off * 2.4 + Math.abs(turn - 1.5 * Math.sin(gone / 80 + phase)) * 0.3;
        if (cost < least) { least = cost; best = next; }
      }
      way = best;
      const nx = px + Math.cos(way) * STEP, nz = pz + Math.sin(way) * STEP, ground = lowest(nx, nz, way);
      if (down) {
        // Under both banks, and never higher than upstream. Where the land rises, it has cut its way through.
        done = sea !== null && ground < sea - 0.3;
        levels.push(Math.max(sea ?? -Infinity, done ? sea! : Math.min(level - STEP * 0.0015, ground - BANK)));
      } else {
        // It comes down from there: never steeper than rapids, and the land may not fall away under it.
        if (ground < level - 5) break;
        levels.push(clamp(ground - BANK, level + STEP * 0.0015, level + STEP * 0.07));
      }
      line.push([nx, nz]);
    }
    if (line.length < 6) continue;
    // A sudden drop becomes rapids. An average of a falling line still only falls.
    for (let pass = 0; pass < 8; pass++) for (let i = 1, before = levels[0]; i < levels.length - 1; i++) { const own = levels[i]; levels[i] = (before + own * 2 + levels[i + 1]) / 4; before = own; }
    const long = (line.length - 1) * STEP, end = Math.min(END, long * 0.5);
    streams.push({
      id: river.id, points: line.map(([px, pz], i) => [px, levels[i], pz]),
      widths: line.map((_, i) => width * (done ? 1 : 0.2 + 0.8 * ease(0, end, long - i * STEP))),
    });
  }
  return streams;
}

/** The nearest river to a spot: metres to its edge, below 0 in it, and what it is like there. */
interface Near { off: number; level: number; width: number; share: number; left: number }

/** What the rivers out there do to the land. `edge` is how far a spot is from the edge of the world. */
export interface Banks {
  /** The valley around a river, wide enough for the land's own triangles. */
  valley: (x: number, z: number, height: number, edge: number) => number;
  /** Its bed and its banks, which only reach `BEDSIDE` metres from the water, on land that is a valley already. */
  bed: (x: number, z: number, height: number, edge: number) => number;
  nearest: (x: number, z: number) => Near | null;
}
export const BEDSIDE = 14;

/** Lets rivers lie in the land. `steep` land has canyons with sheer walls, and other land has open valleys. */
export function banksOf(streams: Stream[], steep: boolean): Banks {
  const boxes = streams.map(({ points, widths }) => {
    const wide = Math.max(...widths) / 2 + REACH, xs = points.map((p) => p[0]), zs = points.map((p) => p[2]);
    return [Math.min(...xs) - wide, Math.max(...xs) + wide, Math.min(...zs) - wide, Math.max(...zs) + wide];
  });
  const nearest = (x: number, z: number) => {
    let best: Near | null = null;
    streams.forEach(({ points, widths }, k) => {
      const [x0, x1, z0, z1] = boxes[k], last = points.length - 1;
      if (x < x0 || x > x1 || z < z0 || z > z1) return;
      let about = 0, least = Infinity;
      for (let i = 0; i <= last; i += 4) { const away = (points[i][0] - x) ** 2 + (points[i][2] - z) ** 2; if (away < least) { least = away; about = i; } }
      for (let i = Math.max(1, about - 5); i <= Math.min(last, about + 6); i++) {
        const [ax, ay, az] = points[i - 1], [bx, by, bz] = points[i], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const width = widths[i - 1] + (widths[i] - widths[i - 1]) * t, away = Math.hypot(x - ax - dx * t, z - az - dz * t), off = away - width / 2;
        if (off < (best?.off ?? REACH)) best = { off, level: ay + (by - ay) * t, width, share: away / (width / 2), left: (last + 1 - i - t) * STEP };
      }
    });
    return best as Near | null;
  };
  /** At the edge the land is the world's own, and where a river ends it lies as it always did. */
  const weight = (edge: number, left: number) => ease(0, 10, edge) * ease(0, 50, left);
  return {
    nearest,
    valley(x, z, height, edge) {
      const near = edge > 0 ? nearest(x, z) : null;
      if (!near) return height;
      const off = Math.max(0, near.off), floor = near.level + BANK, side = Math.max(0, off - 7);
      // Land that lies lower than the water gets a bank that holds it, and slopes away behind it.
      const ground = floor > height ? height + (floor - height) * (1 - ease(6, 60, off)) : Math.min(height, floor + off * 0.04 + side * (steep ? 1.3 : SLOPE) + (side / 16) ** 2);
      return height + (ground - height) * (1 - ease(REACH * 0.75, REACH, off)) * weight(edge, near.left);
    },
    bed(x, z, height, edge) {
      const near = edge > 0 ? nearest(x, z) : null;
      if (!near || near.off >= BEDSIDE) return height;
      const { off, level, width, share, left } = near;
      const ground = off <= 0 ? level - depthOf(width, share) : level - UNDER + (UNDER + BANK) * ease(0, 2.4, off) + off * 0.04;
      return height + (ground - height) * (1 - ease(3, BEDSIDE, off)) * weight(edge, left);
    },
  };
}

/** A river of the world with what goes on of it out there, as one line from its source to its mouth. */
export function ledOn(river: Pick<River, "points" | "width_m" | "widths_m"> & { id?: string }, streams: Stream[]): { points: River["points"]; widths_m: number[] } {
  let points = [...river.points], widths = river.points.map((_, i) => river.widths_m?.[i] ?? river.width_m);
  for (const stream of streams) {
    if (stream.id !== river.id) continue;
    const meets = (end: number[]) => Math.hypot(end[0] - stream.points[0][0], end[2] - stream.points[0][2]) < 1;
    const more = stream.points.slice(1), wide = stream.widths.slice(1);
    if (meets(river.points[river.points.length - 1])) { points = [...points, ...more]; widths = [...widths, ...wide]; }
    else if (meets(river.points[0])) { points = [...more.reverse(), ...points]; widths = [...wide.reverse(), ...widths]; }
  }
  return { points, widths_m: widths };
}
