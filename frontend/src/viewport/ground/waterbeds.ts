import * as THREE from "three";
import type { Preview, River, WaterFeature } from "../../types";
import { inBody, riverLevelAt, standingAt } from "../waters/standing";
import { gridHeight, shapeOf, type GroundShape } from "./shape";

type Point = [number, number, number];
type Land = (x: number, z: number) => number;

/** Flowing water with its width at each point. */
export type Stream = Pick<River, "id" | "label" | "points" | "width_m"> & {
  widths_m: number[];
  /** Whether it begins and ends on dry land, where its water has a round end. */
  ends?: [boolean, boolean];
};

/** Water that somebody drew, as it lies in the ground. */
export interface DrawnWater {
  feature: WaterFeature;
  /** Lines at the height of the water, about every two metres, and how wide the water is there. A lake has none, a waterfall one over its cliff and one from its pool. */
  streams: Stream[];
  /** One of the world's own rivers, which keeps its line. */
  own?: boolean;
  lake?: { center: [number, number]; level: number; shore: [number, number][] };
  /** Where a waterfall leaves its cliff and where it lands, over and over from the top down. */
  fall?: Point[];
}

/** How far past its edge drawn water reaches into its banks, where the ground hides it. */
export const HIDDEN = 1.5;
/** The water stays this far under the lowest ground beside it. */
const CLEAR = 0.3;
/** How deep a river of the world's own is taken for, so that one whose depth nobody changed keeps its bed. */
const USUAL_DEPTH = 1;
/** Metres beside the water that the ground is looked after. */
const BESIDE = 7;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** The highest that ground may be some metres from the water: a bank that gets steeper further out. */
const cutting = (beyond: number) => 0.02 + beyond * 0.5 + beyond * beyond / 12;
/** How far from the water a bank meets ground that stands `over` metres above it. */
const cutReach = (over: number) => clamp(-3 + Math.sqrt(9 + 12 * Math.max(0, over)), BESIDE, 20);

/** How far behind a waterfall's edge the water is seen to come, in metres. */
const LIP = 2.4;

/** One row across a river: where it is, how high the water is, and half its width. */
interface Row { x: number; z: number; y: number; half: number; wet?: boolean }

/** What is known of each point of the ground near drawn water: how high that water is, and how far its edge, negative in it. */
type Cells = Map<number, [level: number, beyond: number]>;

/** A smooth line through the points that somebody clicked, without bends that are tighter than the water is wide. */
function lineOf(points: readonly Point[], width: number): { x: number; z: number }[] {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, , z]) => new THREE.Vector3(x, 0, z)), false, "centripetal");
  curve.arcLengthDivisions = 400;
  const long = curve.getLength(), count = clamp(Math.ceil(long / clamp(width / 4, 1.5, 4)), 4, 900), step = long / count;
  const line = curve.getSpacedPoints(count).map(({ x, z }) => ({ x, z }));
  const tight = () => line.some((b, i) => {
    const a = line[i - 1], c = line[i + 1];
    if (!a || !c) return false;
    const turn = Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)));
    return turn * width * 0.62 > step;
  });
  const least = Math.min(60, Math.round((width / step) ** 2 / 4));
  for (let pass = 0; pass < 240 && (pass < least || pass % 8 !== 0 || tight()); pass++) {
    for (let i = 1, before = line[0]; i < count; i++) {
      const { x, z } = line[i], next = line[i + 1], old = before;
      before = { x, z };
      line[i] = { x: (old.x + 2 * x + next.x) / 4, z: (old.z + 2 * z + next.z) / 4 };
    }
  }
  return line;
}

/** Which way a line runs at each of its points, as [x, z] with length 1. */
const waysOf = (line: { x: number; z: number }[]) => line.map((_, i) => {
  const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  return [(b.x - a.x) / long, (b.z - a.z) / long] as const;
});

/**
 * A river that finds its own level: under both banks all along, never uphill, and at the height of
 * a lake, a river or the sea that it runs into. Whoever draws it from the mouth up gets the same river.
 */
function riverRows(feature: WaterFeature, land: Land, before: Land, water: (x: number, z: number) => number, cell: number): Row[] {
  const line = lineOf(feature.points, feature.width), ways = waysOf(line), seed = feature.points[0][0] * 0.7 + feature.points[0][2] * 1.3;
  const wet: boolean[] = [], raw = line.map(({ x, z }, i) => {
    const level = water(x, z);
    wet[i] = land(x, z) < level - 0.05;
    if (wet[i]) return level;
    const [wx, wz] = ways[i], side = feature.width / 2 + 0.8;
    let low = Infinity;
    for (const s of [-1, -0.6, -0.2, 0.2, 0.6, 1]) low = Math.min(low, before(x - wz * side * s, z + wx * side * s));
    return low - CLEAR;
  });
  if (raw[raw.length - 1] > raw[0] + 0.2) { line.reverse(); raw.reverse(); wet.reverse(); }
  const levels = raw.slice();
  for (let i = 1; i < levels.length; i++) levels[i] = wet[i] ? raw[i] : Math.min(levels[i - 1], raw[i]);
  // It comes down gently where its banks allow it, and not in one step where it leaves a pool.
  for (let i = 1; i < levels.length; i++) if (!wet[i]) levels[i] = Math.max(levels[i], Math.min(levels[i - 1] - 0.012 * Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z), raw[i] + CLEAR * 0.7));
  // What it runs into may stand higher than the last ground before it.
  for (let i = levels.length - 2; i >= 0; i--) levels[i] = Math.max(levels[i], levels[i + 1]);
  let along = 0;
  const whole = line.reduce((sum, { x, z }, i) => sum + (i ? Math.hypot(x - line[i - 1].x, z - line[i - 1].z) : 0), 0), spring = wet[0] ? 0 : Math.min(18, whole * 0.2);
  return line.map(({ x, z }, i) => {
    if (i) along += Math.hypot(x - line[i - 1].x, z - line[i - 1].z);
    // It rises as a brook, and no bank is a ruler's edge.
    const grown = spring && along < spring ? 0.5 + 0.5 * along / spring : 1, wander = feature.width < 3 ? 1 : 1 + 0.07 * Math.sin(along / 11 + seed) + 0.04 * Math.sin(along / 4.7 + seed * 2);
    return { x, z, y: levels[i], wet: wet[i], half: Math.max(cell * 1.1, feature.width / 2 * grown * wander) };
  });
}

/** Give a line of water its bed and its banks. `may` says which ground it may change, and `filled` how far beside it an old bed is filled up. */
function dig(heights: Float32Array, side: number, cell: number, rows: Row[], depth: number, water: (index: number) => number, cells: Cells, land: Land,
  may: (x: number, z: number) => boolean = () => true, filled = 0) {
  const middle = (side - 1) * cell / 2, near = new Map<number, [away: number, level: number, half: number]>();
  /** How far beside each row the ground stands so high that it has to be cut back, and as far beside the rows around it, so that no step is left where one ends. */
  const cut = rows.map((b, i) => {
    const a = rows[Math.max(0, i - 1)], c = rows[Math.min(rows.length - 1, i + 1)], long = Math.hypot(c.x - a.x, c.z - a.z) || 1;
    let over = 0;
    for (const s of [-1, 1]) for (const out of [2, 5, 9, 14]) over = Math.max(over, land(b.x - (c.z - a.z) / long * s * (b.half + out), b.z + (c.x - a.x) / long * s * (b.half + out)) - b.y);
    return cutReach(over);
  });
  const wider = cut.map((_, i) => { let most = 0; for (let k = Math.max(0, i - 8); k <= Math.min(rows.length - 1, i + 8); k++) most = Math.max(most, cut[k]); return most; });
  rows.forEach((b, i) => {
    const a = rows[Math.max(0, i - 1)], dx = b.x - a.x, dz = b.z - a.z, length = dx * dx + dz * dz || 1, wide = Math.max(a.half, b.half);
    const reach = wide + Math.max(wider[i], filled + 3), span = (from: number, to: number) => [Math.max(1, Math.ceil((Math.min(from, to) - reach + middle) / cell)), Math.min(side - 2, Math.floor((Math.max(from, to) + reach + middle) / cell))];
    const [x0, x1] = span(a.x, b.x), [z0, z1] = span(a.z, b.z);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const x = ix * cell - middle, z = iz * cell - middle, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / length, 0, 1);
      const half = a.half + (b.half - a.half) * t, away = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (away > reach) continue;
      const index = iz * side + ix, known = near.get(index);
      if (known && known[0] - known[2] <= away - half || !may(x, z)) continue;
      near.set(index, [away, a.y + (b.y - a.y) * t, half]);
    }
  });
  for (const [index, [away, level, half]] of near) {
    const beyond = away - half, ground = heights[index], standing = water(index);
    if (beyond < BESIDE + 1) { const known = cells.get(index); if (!known || beyond < known[1]) cells.set(index, [level, beyond]); }
    if (beyond <= 0) {
      const bed = level - 0.04 - (Math.max(0.1, Math.min(depth, half * 1.5 + 0.2)) - 0.04) * (1 - (away / half) ** 2.4);
      heights[index] = standing > ground ? Math.min(ground, bed) : bed;
      continue;
    }
    // Where it has reached a lake or another river it has no banks any more.
    if (standing > ground) continue;
    const least = filled ? level + Math.min(0.9, beyond * 0.4) - Math.max(0, beyond - filled - 2) * 0.6 : level + Math.min(0.3, beyond * 0.4) - Math.max(0, beyond - 2.5) * 0.5;
    heights[index] = Math.max(Math.min(ground, level + cutting(beyond)), least);
  }
}

/** How far a lake's shore is from its middle, by the direction. Shores swing in and out a little. */
function shoreOf(feature: WaterFeature): (angle: number) => number {
  const [a, b] = feature.points, dx = b[0] - a[0], dz = b[2] - a[2], long = Math.max(1, Math.hypot(dx, dz)), wide = Math.max(1, feature.width / 2), turned = Math.atan2(dz, dx);
  const seed = a[0] * 0.31 + a[2] * 0.17, swing = Math.min(long, wide) > 4 ? 1 : 0;
  return (angle) => {
    const way = angle - turned;
    return (1 + swing * (0.05 * Math.sin(3 * angle + seed) + 0.03 * Math.sin(5 * angle + seed * 2))) / Math.hypot(Math.cos(way) / long, Math.sin(way) / wide);
  };
}

function digLake(feature: WaterFeature, heights: Float32Array, side: number, cell: number, land: Land, water: (x: number, z: number) => number, cells: Cells): DrawnWater {
  const [cx, , cz] = feature.points[0], radius = shoreOf(feature), middle = (side - 1) * cell / 2, turns = Array.from({ length: 64 }, (_, i) => i / 64 * Math.PI * 2);
  const beside = turns.map((angle) => land(cx + Math.cos(angle) * (radius(angle) + 0.8), cz + Math.sin(angle) * (radius(angle) + 0.8))), low = Math.min(...beside), high = Math.max(...beside);
  // On a slope it is dug in above and dammed below, as a pond on a hill is.
  const level = Math.max(low - CLEAR + Math.min(1.2, (high - low) * 0.3), land(cx, cz) < water(cx, cz) ? water(cx, cz) : -Infinity);
  const reach = Math.max(...turns.map(radius)) + cutReach(high - level), cellsOf = (at: number) => [Math.max(1, Math.ceil((at - reach + middle) / cell)), Math.min(side - 2, Math.floor((at + reach + middle) / cell))];
  const [x0, x1] = cellsOf(cx), [z0, z1] = cellsOf(cz);
  for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
    const dx = ix * cell - middle - cx, dz = iz * cell - middle - cz, away = Math.hypot(dx, dz), edge = radius(Math.atan2(dz, dx)), beyond = away - edge, index = iz * side + ix, ground = heights[index];
    if (beyond > reach - edge) continue;
    if (beyond < BESIDE + 1) { const known = cells.get(index); if (!known || beyond < known[1]) cells.set(index, [level, beyond]); }
    if (beyond <= 0) { heights[index] = Math.min(ground, level - 0.04 - Math.max(0.06, feature.depth - 0.04) * (1 - (away / edge) ** 2.2)); continue; }
    if (water(dx + cx, dz + cz) > ground) continue;
    heights[index] = Math.max(Math.min(ground, level + cutting(beyond)), level + Math.min(0.3, beyond * 0.4) - Math.max(0, beyond - 2.5) * 0.5);
  }
  return { feature, streams: [], lake: { center: [cx, cz], level, shore: turns.map((angle) => [cx + Math.cos(angle) * radius(angle), cz + Math.sin(angle) * radius(angle)]) } };
}

/** A cliff to fall from, a pool to fall into, and a run from there to the place where somebody clicked its foot. */
function digFall(feature: WaterFeature, heights: Float32Array, side: number, cell: number, land: Land, water: (x: number, z: number) => number, wet: (index: number) => number, cells: Cells): DrawnWater {
  const half = Math.max(cell, feature.width / 2), fall: Point[] = [], streams: Stream[] = [];
  const surface = (x: number, z: number, under: number) => (land(x, z) < water(x, z) ? water(x, z) : land(x, z) - under);
  for (let k = 1; k < feature.points.length; k++) {
    const [ax, , az] = feature.points[k - 1], [bx, , bz] = feature.points[k], top = k > 1 ? fall[fall.length - 1][1] : surface(ax, az, 0.25), lowest = Math.min(...[-1.2, -0.6, 0, 0.6, 1.2].map((turn) => {
      const way = Math.atan2(bz - az, bx - ax) + turn;
      return surface(bx + Math.cos(way) * (half + 3), bz + Math.sin(way) * (half + 3), CLEAR);
    }));
    // As low as the ground all around the pool, so that what runs on from there doesn't begin with a step.
    const foot = Math.min(surface(bx, bz, CLEAR), lowest, top - 0.3);
    const dx = bx - ax, dz = bz - az, flat = Math.hypot(dx, dz) || 1, ux = dx / flat, uz = dz / flat, out = clamp(0.5 + (top - foot) * 0.16, 0.7, Math.max(0.8, flat)), round = Math.max(half * 1.1 + 0.6, 2.2), centre = out + round * 0.3;
    // The lip that the water runs over, as high as the water behind it.
    const middle = (side - 1) * cell / 2, room = half + 4, span = (at: number) => [Math.max(1, Math.ceil((at - room + middle) / cell)), Math.min(side - 2, Math.floor((at + room + middle) / cell))];
    const [x0, x1] = span(ax), [z0, z1] = span(az);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const px = ix * cell - middle - ax, pz = iz * cell - middle - az, d = px * ux + pz * uz, across = Math.abs(px * uz - pz * ux), index = iz * side + ix;
      if (d > cell * 0.5 || d < -LIP || across > half + 1 || k > 1) continue;
      heights[index] = across < half ? Math.min(heights[index], top - 0.3) : Math.max(heights[index], top + 0.15);
      if (across < half) cells.set(index, [top, across - half]);
    }
    if (k === 1) streams.push(strip(feature, [-LIP, -LIP / 2, 0.05].map((d) => ({ x: ax + ux * d, z: az + uz * d, y: top, half }))));
    const dry = land(bx, bz) >= water(bx, bz), run: Row[] = [], seen: Row[] = [], long = Math.max(flat, centre + round * 0.9), steps = Math.max(4, Math.ceil(long / 1.2));
    for (let i = 0; i <= steps; i++) {
      const d = 0.2 + (long - 0.2) * i / steps, pool = (more: number) => Math.sqrt(Math.max(0, (round + more) ** 2 - (d - centre) ** 2)), row = { x: ax + ux * d, z: az + uz * d, y: foot };
      run.push({ ...row, half: Math.max(cell, pool(0), d > centre ? half * 0.9 : 0) });
      seen.push({ ...row, half: Math.max(cell, pool(HIDDEN) - HIDDEN, d > centre ? half * 0.9 : 0) });
    }
    dig(heights, side, cell, run, Math.max(0.9, feature.depth), wet, cells, land, (x, z) => (x - ax) * ux + (z - az) * uz > cell * 0.5);
    // The rock on both sides of the water runs on without the steps that the ground's own points leave.
    const wide = half + 12, box = (at: number) => [Math.max(2, Math.ceil((at - wide + middle) / cell)), Math.min(side - 3, Math.floor((at + wide + middle) / cell))], [u0, u1] = box(ax), [v0, v1] = box(az);
    for (let pass = 0; pass < 3; pass++) {
      const was = heights.slice();
      for (let iz = v0; iz <= v1; iz++) for (let ix = u0; ix <= u1; ix++) {
        const px = ix * cell - middle - ax, pz = iz * cell - middle - az, d = px * ux + pz * uz, across = Math.abs(px * uz - pz * ux), index = iz * side + ix;
        if (across < half + 0.6 || across > wide || d < -3 || d > 6) continue;
        const mean = (was[index] * 2 + was[index - 1] + was[index + 1] + was[index - side] + was[index + side]) / 6, known = cells.get(index);
        // Beside the pool the bank stays over the water.
        heights[index] = known && known[1] <= cell * 2 ? was[index] : mean;
      }
    }
    fall.push([ax, top, az], [ax + ux * out, foot, az + uz * out]);
    streams.push({ ...strip(feature, seen), ends: [false, k === feature.points.length - 1 && dry] });
  }
  return { feature, fall, streams };
}

const strip = ({ id, label, width }: WaterFeature, rows: Row[]): Stream => ({ id: id ?? "new-water", label, width_m: width,
  // Where it has run into other water it lies just under that.
  points: rows.map(({ x, y, z, wet }): Point => [x, wet ? y - 0.06 : y, z]), widths_m: rows.map(({ half }) => half * 2) });

/** The parts of a river outside of other water, each with a step into it, so that no water lies on water. */
function dryParts(rows: Row[], size: number): [rows: Row[], ends: [boolean, boolean]][] {
  const parts: [Row[], [boolean, boolean]][] = [], rim = ({ x, z }: Row) => Math.max(Math.abs(x), Math.abs(z)) > size / 2 - 4;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].wet) continue;
    const from = i;
    while (i + 1 < rows.length && !rows[i + 1].wet) i++;
    const part = rows.slice(Math.max(0, from - 1), i + 2);
    if (part.length > 1) parts.push([part, [!part[0].wet && !rim(part[0]), !part[part.length - 1].wet && !rim(part[part.length - 1])]]);
  }
  return parts;
}

/** One of the world's own rivers that somebody changed, as long as they left its path alone. */
function ownRiver({ rivers }: Preview, feature: WaterFeature): River | undefined {
  const river = feature.kind === "river" ? rivers?.find(({ id }) => id === feature.id) : undefined;
  return river && feature.points.every(([x, , z]) => river.points.some((p) => Math.abs(p[0] - x) < 1e-3 && Math.abs(p[2] - z) < 1e-3)) ? river : undefined;
}

const shaping = ({ id, kind, points, width, depth }: WaterFeature) => [id, kind, points.map(([x, , z]) => [x, z]), width, depth];

/**
 * Dig a bed for all water that people drew: rivers with banks, lakes with a shore, and waterfalls
 * with a cliff behind them and a pool under them. The land before that is kept in `dry`, so water
 * that is moved or taken away leaves nothing behind. Roads and buildings are laid after it.
 */
export function layWaters(shape: GroundShape, preview: Preview) {
  const features = preview.water_features ?? [], of = features.length ? JSON.stringify([features.map(shaping), preview.hidden_water_ids]) : "";
  if ((shape.drawn?.of ?? "") === of) return;
  const { side, size, heights } = shape, cell = size / (side - 1), under = shape.bare ?? shape.natural ?? heights, dry = shape.dry ??= under.slice(), dug = dry.slice(), cells: Cells = new Map();
  const land: Land = (x, z) => gridHeight(dug, side, size, x, z), place = (value: number) => Math.round((clamp(value / size, -0.5, 0.5) + 0.5) * (side - 1));
  // Water that is there already: the world's own, and what was drawn before.
  const lakes = preview.water.visible ? (preview.water.bodies ?? []).filter(({ kind }) => kind === "lake") : [];
  /** A lake of the world fills its whole basin, which is wider than the circle that it's saved with (lakeMesh). */
  const filled = (x: number, z: number) => Math.max(-Infinity, ...lakes.filter((lake) => {
    if (!inBody(lake, x, z, 1.6)) return false;
    for (let t = 0; t <= 1; t += 0.1) if (land(x + (lake.center[0] - x) * t, z + (lake.center[1] - z) * t) > lake.level_m) return false;
    return true;
  }).map(({ level_m }) => level_m));
  const water = (x: number, z: number) => {
    const known = cells.get(place(z) * side + place(x));
    return Math.max(standingAt(preview, x, z) ?? -Infinity, filled(x, z), riverLevelAt(preview, x, z) ?? -Infinity, known && known[1] <= 0 ? known[0] : -Infinity);
  };
  const wet = (index: number) => water((index % side) * cell - size / 2, Math.floor(index / side) * cell - size / 2);
  const waters: DrawnWater[] = [], order = { surface: 0, waterfall: 1, river: 2 };
  for (const feature of [...features].sort((a, b) => order[a.kind] - order[b.kind])) {
    const river = ownRiver(preview, feature);
    if (feature.kind === "surface") waters.push(digLake(feature, dug, side, cell, land, water, cells));
    else if (feature.kind === "waterfall") waters.push(digFall(feature, dug, side, cell, land, water, wet, cells));
    else if (river) {
      // Its line and its level stay. Only another width or depth changes its bed, whose edge the water reaches a little past.
      const share = feature.width / Math.max(0.5, river.width_m), apart = preview.terrain.size_m / (preview.terrain.resolution - 1), before = river.points.map((_, i) => river.widths_m?.[i] ?? river.width_m);
      const same = Math.abs(share - 1) < 0.02 && Math.abs(feature.depth - USUAL_DEPTH) < 0.02;
      const rows = river.points.map(([x, y, z], i): Row => ({ x, y, z, half: Math.max(cell * 1.1, (before[i] * share - apart * 0.9 * Math.min(1, share)) / 2 + 0.4) }));
      dig(same ? dug.slice() : dug, side, cell, rows, feature.depth, () => -Infinity, cells, land, undefined, Math.max(...before) / 2 * Math.max(0, 1 - share) + 1);
      waters.push({ feature, own: true, streams: [{ id: river.id, label: feature.label, width_m: feature.width, points: river.points, widths_m: before.map((width) => width * share) }] });
    } else {
      const rows = riverRows(feature, land, (x, z) => gridHeight(dry, side, size, x, z), water, cell);
      dig(dug, side, cell, rows, feature.depth, wet, cells, land);
      waters.push({ feature, streams: dryParts(rows, size).map(([part, ends]) => ({ ...strip(feature, part), ends })) });
    }
  }
  const moved: number[] = [];
  for (let i = 0; i < dug.length; i++) if (Math.abs(dug[i] - under[i]) > 1e-4) moved.push(i);
  // The layers above it: roads are laid again, and the level ground of buildings after them.
  if (shape.bare) { shape.bare = dug; if (shape.roads) shape.roads.of = ""; }
  else {
    if (shape.natural) { shape.natural = dug; shape.laid = undefined; }
    for (const i of moved) { heights[i] = dug[i]; shape.moved.push(i); }
  }
  shape.drawn = features.length ? { of, waters, cells } : undefined;
}

/** How high drawn water stands at a spot, or null beside it. */
export function drawnLevel({ side, size, drawn }: GroundShape, x: number, z: number): number | null {
  const at = (value: number) => Math.round((value / size + 0.5) * (side - 1)), ix = at(x), iz = at(z);
  if (!drawn || ix < 0 || iz < 0 || ix >= side || iz >= side) return null;
  const known = drawn.cells.get(iz * side + ix);
  return known && known[1] <= size / (side - 1) ? known[0] : null;
}

/** All that flows through a world: its own rivers and those that people drew, where they are now. */
export function flowing({ rivers, hidden_water_ids: hidden, water_features: features, terrain }: Preview): Array<Pick<River, "id" | "points" | "width_m" | "widths_m">> {
  const drawn = features?.length ? shapeOf(terrain)?.drawn : undefined;
  return [...(rivers ?? []).filter(({ id }) => !hidden?.includes(id) && !(drawn && features!.some((feature) => feature.id === id))), ...(drawn?.waters.flatMap(({ streams }) => streams) ?? [])];
}
