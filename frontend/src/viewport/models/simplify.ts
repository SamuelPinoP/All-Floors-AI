/** How light a copy should be, and how far its surface may be from the full model's, next to the model's own size. */
export interface Goal { triangles: number; error: number }

/** A lighter copy: its corners, and for every point of the full model the one that stands for it now. */
export interface Light { corners: Uint32Array<ArrayBuffer>; into: Uint32Array<ArrayBuffer> }

/** What a place on the surface is part of: skin alone, an open rim, an edge between two pictures, colours or hard faces, or anything that has to stay. */
const enum At { Skin, Rim, Edge, Fixed }

/** Places closer together than this are one place. */
const GRID = 131072;
/** How much a rim and an edge resist to be moved sideways. */
const RIM = 10, EDGE = 1;

/** Finds the number of a side between two places. The same side has the same number from both ends. */
class Sides {
  count = 0;
  readonly low: Int32Array; readonly high: Int32Array;
  private slots: Int32Array; private mask: number;
  constructor(most: number) {
    let room = 16;
    while (room < most * 2) room *= 2;
    this.slots = new Int32Array(room).fill(-1); this.mask = room - 1;
    this.low = new Int32Array(most); this.high = new Int32Array(most);
  }
  of(a: number, b: number): number {
    const low = a < b ? a : b, high = a < b ? b : a;
    let slot = (Math.imul(low, 0x9e3779b1) ^ Math.imul(high, 0x85ebca6b)) >>> 0;
    for (slot = (slot ^ (slot >>> 15)) & this.mask; ; slot = (slot + 1) & this.mask) {
      const known = this.slots[slot];
      if (known < 0) { this.slots[slot] = this.count; this.low[this.count] = low; this.high[this.count] = high; return this.count++; }
      if (this.low[known] === low && this.high[known] === high) return known;
    }
  }
}

/**
 * Lighter copies of a shape, each from the one before. Sides are folded away one at a time, the ones that
 * change the surface least first (Garland and Heckbert, "Surface simplification using quadric error metrics", 1997).
 *
 * No point is moved and none is made: what comes back are lists of corners into the same points, so
 * pictures and colours stay right. A hard edge, a border between two pictures and an open rim are
 * only folded along themselves. `position` has the model's true proportions, with a largest side of about 1,
 * and `looks` has six numbers per point that should stay alike along a fold.
 */
export function lighter(position: ArrayLike<number>, looks: ArrayLike<number>, corners: ArrayLike<number>, goals: Goal[]): Light[] {
  const count = position.length / 3, place = new Int32Array(count), known = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [0, 1, 2].map((k) => Math.round((position[i * 3 + k] + 2) / 4 * GRID)), key = (x * GRID + y) * GRID + z, first = known.get(key);
    if (first === undefined) known.set(key, i);
    place[i] = first ?? i;
  }
  let index = Uint32Array.from(corners);
  index = whole(index, place);

  // How far a point is from all the planes that met at a place: ten sums, and the area that they stand for.
  const sums = new Float64Array(count * 11);
  const plane = (at: number, a: number, b: number, c: number, d: number, weight: number) => {
    let i = at * 11;
    for (const value of [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d, 1]) sums[i++] += value * weight;
  };
  const error = (from: number, to: number) => {
    const i = from * 11, x = position[to * 3], y = position[to * 3 + 1], z = position[to * 3 + 2], weight = sums[i + 10];
    const far = sums[i] * x * x + 2 * sums[i + 1] * x * y + 2 * sums[i + 2] * x * z + 2 * sums[i + 3] * x + sums[i + 4] * y * y + 2 * sums[i + 5] * y * z + 2 * sums[i + 6] * y + sums[i + 7] * z * z + 2 * sums[i + 8] * z + sums[i + 9];
    return weight > 0 ? Math.abs(far) / weight : 0;
  };
  const face = (a: number, b: number, c: number, out: Float64Array) => {
    const ax = position[a * 3], ay = position[a * 3 + 1], az = position[a * 3 + 2], ux = position[b * 3] - ax, uy = position[b * 3 + 1] - ay, uz = position[b * 3 + 2] - az, vx = position[c * 3] - ax, vy = position[c * 3 + 1] - ay, vz = position[c * 3 + 2] - az;
    out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
  };
  const was = new Float64Array(3), will = new Float64Array(3);
  for (let i = 0; i < index.length; i += 3) {
    const a = place[index[i]], b = place[index[i + 1]], c = place[index[i + 2]];
    face(a, b, c, was);
    const long = Math.hypot(was[0], was[1], was[2]);
    if (!long) continue;
    const [x, y, z] = [was[0] / long, was[1] / long, was[2] / long], d = -(x * position[a * 3] + y * position[a * 3 + 1] + z * position[a * 3 + 2]);
    for (const at of [a, b, c]) plane(at, x, y, z, d, long / 2);
  }

  const kind = new Uint8Array(count), rims = new Uint8Array(count), edges = new Uint8Array(count), broken = new Uint8Array(count), points = new Uint8Array(count), seen = new Uint8Array(count);
  const goesTo = new Uint32Array(count), stands = new Int32Array(count), used = new Uint8Array(count), starts = new Uint32Array(count + 1);
  let firstTime = true;
  const out: Light[] = [], into = Uint32Array.from({ length: count }, (_, i) => i);
  for (const { triangles: goal, error: most } of goals) {
    while (index.length / 3 > goal) {
      const total = index.length, sides = new Sides(total);
      // The points at both ends of a side, on the triangle that runs from the lower place to the higher, and on the other one.
      const ends = new Int32Array(total * 4).fill(-1), times = new Uint8Array(total);
      for (const list of [kind, rims, edges, broken, points, seen, used]) list.fill(0);
      starts.fill(0);
      for (let i = 0; i < total; i++) {
        const point = index[i], after = index[i % 3 === 2 ? i - 2 : i + 1], a = place[point], b = place[after], side = sides.of(a, b), turned = a > b ? 2 : 0;
        if (!seen[point]) { seen[point] = 1; if (points[a] < 9) points[a]++; }
        starts[a + 1]++;
        if (times[side] < 9) times[side]++;
        if (ends[side * 4 + turned] >= 0) times[side] = 9;
        ends[side * 4 + turned] = turned ? after : point;
        ends[side * 4 + turned + 1] = turned ? point : after;
      }
      for (let i = 0; i < count; i++) starts[i + 1] += starts[i];
      const around = new Uint32Array(total), next = starts.slice();
      for (let i = 0; i < total; i++) around[next[place[index[i]]]++] = i - i % 3;
      const isRim = (side: number) => times[side] === 1, isEdge = (side: number) => times[side] === 2 && (ends[side * 4] !== ends[side * 4 + 2] || ends[side * 4 + 1] !== ends[side * 4 + 3]);
      for (let side = 0; side < sides.count; side++) for (const at of [sides.low[side], sides.high[side]]) {
        if (times[side] > 2) broken[at] = 1; else if (isRim(side)) rims[at]++; else if (isEdge(side)) edges[at]++;
      }
      for (let i = 0; i < count; i++) {
        kind[i] = broken[i] ? At.Fixed : !rims[i] && !edges[i] && points[i] === 1 ? At.Skin : rims[i] === 2 && !edges[i] && points[i] === 1 ? At.Rim : edges[i] === 2 && !rims[i] && points[i] === 2 ? At.Edge : At.Fixed;
      }
      if (firstTime) {
        // Planes that stand on rims and edges keep them where they are.
        firstTime = false;
        for (let i = 0; i < total; i++) {
          const j = i % 3 === 2 ? i - 2 : i + 1, a = place[index[i]], b = place[index[j]], side = sides.of(a, b), weight = isRim(side) ? RIM : isEdge(side) ? EDGE : 0;
          if (!weight) continue;
          face(place[index[i - i % 3]], place[index[i - i % 3 + 1]], place[index[i - i % 3 + 2]], was);
          const ex = position[b * 3] - position[a * 3], ey = position[b * 3 + 1] - position[a * 3 + 1], ez = position[b * 3 + 2] - position[a * 3 + 2];
          const x = ey * was[2] - ez * was[1], y = ez * was[0] - ex * was[2], z = ex * was[1] - ey * was[0], long = Math.hypot(x, y, z);
          if (!long) continue;
          const d = -(x * position[a * 3] + y * position[a * 3 + 1] + z * position[a * 3 + 2]) / long, much = weight * (ex * ex + ey * ey + ez * ez);
          for (const at of [a, b]) plane(at, x / long, y / long, z / long, d, much);
        }
      }

      // The better way to fold each side that may be folded.
      const folds = new Uint32Array(sides.count), costs = new Float64Array(sides.count), from = new Uint8Array(sides.count);
      let may = 0;
      const limit = most * most;
      for (let side = 0; side < sides.count; side++) {
        if (times[side] > 2) continue;
        const rim = isRim(side), edge = !rim && isEdge(side), low = sides.low[side], high = sides.high[side], e = side * 4 + (ends[side * 4] < 0 ? 2 : 0);
        const free = (a: number, b: number) => kind[a] === At.Skin || kind[a] === At.Rim && rim && (kind[b] === At.Rim || kind[b] === At.Fixed) || kind[a] === At.Edge && edge && (kind[b] === At.Edge || kind[b] === At.Fixed);
        const x = position[low * 3] - position[high * 3], y = position[low * 3 + 1] - position[high * 3 + 1], z = position[low * 3 + 2] - position[high * 3 + 2];
        let unlike = 0;
        for (let k = 0; k < 6; k++) unlike += (looks[ends[e] * 6 + k] - looks[ends[e + 1] * 6 + k]) ** 2;
        unlike *= x * x + y * y + z * z;
        const up = free(low, high) ? error(low, high) + unlike : Infinity, down = free(high, low) ? error(high, low) + unlike : Infinity, cost = Math.min(up, down);
        if (cost > limit) continue;
        costs[side] = cost; from[side] = down < up ? 1 : 0; folds[may++] = side;
      }
      if (!may) break;
      const order = folds.subarray(0, may).sort((a, b) => costs[a] - costs[b]), spare = total / 3 - goal;
      // Not much further than what has to go at best, so that the next round chooses again from what is left.
      const stop = spare / 2 < may ? costs[order[Math.floor(spare / 2)]] * 1.5 + 1e-18 : Infinity;
      for (let i = 0; i < count; i++) { goesTo[i] = i; stands[i] = i; }
      let gone = 0;
      for (const side of order) {
        if (costs[side] > stop || gone >= spare) break;
        const turned = from[side], a = turned ? sides.high[side] : sides.low[side], b = turned ? sides.low[side] : sides.high[side];
        if (used[a] || used[b]) continue;
        // A fold that would turn a triangle over, or stand it up, is left for later.
        let bad = false;
        for (let i = starts[a]; i < starts[a + 1] && !bad; i++) {
          const t = around[i], p = stands[place[index[t]]], q = stands[place[index[t + 1]]], r = stands[place[index[t + 2]]];
          if (p === b || q === b || r === b || p === q || q === r || r === p) continue;
          face(p, q, r, was);
          face(p === a ? b : p, q === a ? b : q, r === a ? b : r, will);
          bad = was[0] * will[0] + was[1] * will[1] + was[2] * will[2] <= 0.25 * Math.hypot(was[0], was[1], was[2]) * Math.hypot(will[0], will[1], will[2]);
        }
        if (bad) continue;
        for (const half of [0, 2]) if (ends[side * 4 + half] >= 0) goesTo[ends[side * 4 + half + turned]] = ends[side * 4 + half + 1 - turned];
        stands[a] = b; used[a] = used[b] = 1;
        for (let k = 0; k < 11; k++) sums[b * 11 + k] += sums[a * 11 + k];
        gone += isRim(side) ? 1 : 2;
      }
      if (!gone) break;
      for (let i = 0; i < total; i++) index[i] = goesTo[index[i]];
      for (let i = 0; i < count; i++) into[i] = goesTo[into[i]];
      index = whole(index, place);
    }
    // Pieces smaller than the distance that a surface may be off can go as a whole, the smallest first.
    if (index.length / 3 > goal) index = withoutSpecks(index, place, position, goal, most);
    out.push({ corners: index.slice(), into: into.slice() });
  }
  return out;
}

function withoutSpecks(index: Uint32Array<ArrayBuffer>, place: Int32Array, position: ArrayLike<number>, goal: number, most: number): Uint32Array<ArrayBuffer> {
  const piece = Int32Array.from(place), first = (i: number) => { while (piece[i] !== i) i = piece[i] = piece[piece[i]]; return i; };
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) piece[first(index[i + k])] = first(index[i]);
  const pieces = new Map<number, { low: number[]; high: number[]; triangles: number }>();
  for (let i = 0; i < index.length; i++) {
    const at = first(index[i]), known = pieces.get(at) ?? { low: [Infinity, Infinity, Infinity], high: [-Infinity, -Infinity, -Infinity], triangles: 0 };
    pieces.set(at, known);
    known.triangles += 1 / 3;
    for (let k = 0; k < 3; k++) { const value = position[index[i] * 3 + k]; known.low[k] = Math.min(known.low[k], value); known.high[k] = Math.max(known.high[k], value); }
  }
  const sized = [...pieces].map(([at, { low, high, triangles }]) => ({ at, triangles, size: Math.hypot(...high.map((value, k) => value - low[k])) })).sort((a, b) => a.size - b.size), gone = new Set<number>();
  let left = index.length / 3;
  for (const { at, size, triangles } of sized) {
    if (left <= goal || size > most) break;
    gone.add(at);
    left -= triangles;
  }
  return gone.size ? index.filter((_, i) => !gone.has(first(index[i - i % 3]))) : index;
}

/** The triangles that still have three places. */
function whole(index: Uint32Array, place: Int32Array): Uint32Array<ArrayBuffer> {
  const kept = new Uint32Array(index.length);
  let at = 0;
  for (let i = 0; i + 2 < index.length; i += 3) {
    const a = place[index[i]], b = place[index[i + 1]], c = place[index[i + 2]];
    if (a !== b && b !== c && c !== a) { kept[at++] = index[i]; kept[at++] = index[i + 1]; kept[at++] = index[i + 2]; }
  }
  return kept.slice(0, at);
}
