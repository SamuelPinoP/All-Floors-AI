import * as THREE from "three";

/** A mesh laid out flat for a picture. */
export interface Flat {
  /** The same surface with `uv`, and for whoever draws its pictures the way that each piece was looked at: `flatU` is its right, `flatN` is towards the eye. */
  geometry: THREE.BufferGeometry;
  /** How much of the picture is used, from 0 to 1, and how many metres one dot of it is. */
  used: number; dot: number; pieces: number;
}

/** Faces may lean this much away from the way their piece is looked at, as a cosine. What leans further is drawn squeezed. */
const LEANS = 0.60;
/** How much of its box a piece has to fill. */
const FILLS = 0.52;

/**
 * Cuts a surface into pieces that are nearly flat, looks at each from the front, and lays them side by side on a picture
 * of `side` dots with `gap` dots between them. `detail` says how many times larger than the rest a face is drawn, such as an eye;
 * faces of different detail never share a piece.
 */
export function unwrap(source: THREE.BufferGeometry, side: number, gap = 8, detail: (vertex: number) => number = () => 1): Flat {
  const index = source.index!.array, position = source.attributes.position.array as Float32Array, many = index.length / 3, corners = source.attributes.position.count;
  const normals = new Float32Array(many * 3), areas = new Float32Array(many), sizes = new Float32Array(many);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const spot = (into: THREE.Vector3, vertex: number) => into.set(position[vertex * 3], position[vertex * 3 + 1], position[vertex * 3 + 2]);
  for (let t = 0; t < many; t++) {
    spot(a, index[t * 3]); spot(b, index[t * 3 + 1]); spot(c, index[t * 3 + 2]);
    n.crossVectors(b.sub(a), c.sub(a));
    const double = n.length();
    areas[t] = double / 2;
    n.multiplyScalar(double > 1e-14 ? 1 / double : 0).toArray(normals, t * 3);
    sizes[t] = Math.max(detail(index[t * 3]), detail(index[t * 3 + 1]), detail(index[t * 3 + 2]));
  }

  // Which faces lie beside each other. Corners in one place count as one, whatever else they know.
  const same = new Map<string, number>(), one = new Uint32Array(corners);
  for (let v = 0; v < corners; v++) {
    const key = `${Math.round(position[v * 3] * 2e4)} ${Math.round(position[v * 3 + 1] * 2e4)} ${Math.round(position[v * 3 + 2] * 2e4)}`, known = same.get(key);
    if (known === undefined) { same.set(key, v); one[v] = v; } else one[v] = known;
  }
  const beside = new Int32Array(many * 3).fill(-1), edges = new Map<number, number>();
  for (let e = 0; e < many * 3; e++) {
    const from = one[index[e]], to = one[index[e % 3 === 2 ? e - 2 : e + 1]], key = Math.min(from, to) * corners + Math.max(from, to), other = edges.get(key);
    if (other === undefined) edges.set(key, e);
    else if (beside[other] < 0) { beside[other] = e / 3 | 0; beside[e] = other / 3 | 0; }
  }

  // Pieces grow from a face over its neighbours, the ones that lean least first.
  const piece = new Int32Array(many).fill(-1), sums: THREE.Vector3[] = [], lean = (t: number, p: number) => (normals[t * 3] * sums[p].x + normals[t * 3 + 1] * sums[p].y + normals[t * 3 + 2] * sums[p].z) / (sums[p].length() || 1);
  const bins: number[][] = Array.from({ length: 24 }, () => []);
  for (let seed = 0; seed < many; seed++) {
    if (piece[seed] >= 0) continue;
    const p = sums.length;
    sums.push(new THREE.Vector3(normals[seed * 3], normals[seed * 3 + 1], normals[seed * 3 + 2]).multiplyScalar(areas[seed] + 1e-12));
    bins[0].push(seed);
    for (let level = 0; level < bins.length;) {
      const t = bins[level].pop();
      if (t === undefined) { level++; continue; }
      if (piece[t] >= 0) continue;
      const flat = lean(t, p);
      if (t !== seed && flat < LEANS) continue;
      piece[t] = p;
      if (t !== seed) sums[p].add(n.set(normals[t * 3], normals[t * 3 + 1], normals[t * 3 + 2]).multiplyScalar(areas[t]));
      for (let k = 0; k < 3; k++) {
        const next = beside[t * 3 + k];
        if (next < 0 || piece[next] >= 0 || sizes[next] !== sizes[t]) continue;
        const at = Math.max(0, Math.min(bins.length - 1, Math.floor((1 - lean(next, p)) * 48)));
        bins[at].push(next);
        if (at < level) level = at;
      }
    }
  }
  tidy(piece, sums, beside, normals, areas, sizes, lean);

  // Each piece is looked at from the front, turned so that it takes the least room.
  const pieces = new Map<number, number[]>();
  for (let t = 0; t < many; t++) { const own = pieces.get(piece[t]); if (own) own.push(t); else pieces.set(piece[t], [t]); }
  const looked = (faces: number[]) => {
    const front = new THREE.Vector3();
    for (const t of faces) front.add(n.fromArray(normals, t * 3).multiplyScalar(areas[t]));
    if (front.lengthSq() < 1e-20) front.fromArray(normals, faces[0] * 3);
    if (front.lengthSq() < 1e-20) front.set(0, 1, 0);
    front.normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(front);
    if (right.lengthSq() < 0.01) right.set(1, 0, 0).addScaledVector(front, -front.x);
    right.normalize();
    const up = front.clone().cross(right), used = [...new Set(faces.flatMap((t) => [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]]))];
    const flat = used.map((v) => { spot(a, v); return [a.dot(right), a.dot(up)] as const; });
    let best = { room: Infinity, turn: 0, x: 0, y: 0, w: 0, h: 0 };
    for (let k = 0; k < 18; k++) {
      const turn = k / 18 * Math.PI, cos = Math.cos(turn), sin = Math.sin(turn);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of flat) { const u = x * cos + y * sin, v = y * cos - x * sin; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
      const room = (x1 - x0) * (y1 - y0);
      // Upright pieces fill their rows better.
      if (room < best.room - 1e-12 && y1 - y0 >= (x1 - x0) * 0.999) best = { room, turn, x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    if (best.room === Infinity) best = { room: 0, turn: 0, x: flat[0][0], y: flat[0][1], w: 0, h: 0 };
    const u = right.clone().multiplyScalar(Math.cos(best.turn)).addScaledVector(up, Math.sin(best.turn)), v = up.clone().multiplyScalar(Math.cos(best.turn)).addScaledVector(right, -Math.sin(best.turn));
    return { faces, used, front, u, v, x: best.x, y: best.y, w: best.w, h: best.h, size: sizes[faces[0]], area: faces.reduce((sum, t) => sum + areas[t], 0) };
  };
  // One that is bent like a bow would waste most of its box, so it is cut across its middle.
  const charts: ReturnType<typeof looked>[] = [], open = [...pieces.values()].map(looked), whole = areas.reduce((sum, area) => sum + area, 0);
  for (let chart = open.pop(); chart; chart = open.pop()) {
    const { faces, v, y, h, w, area } = chart;
    if (area > w * h * FILLS || area < whole * 0.004) { charts.push(chart); continue; }
    const middle = y + h / 2, halves: [number[], number[]] = [[], []];
    for (const t of faces) halves[[0, 1, 2].reduce((sum, j) => sum + spot(a, index[t * 3 + j]).dot(v), 0) / 3 > middle ? 1 : 0].push(t);
    if (!halves[0].length || !halves[1].length) charts.push(chart); else open.push(...halves.map(looked));
  }

  // The largest scale at which all of them fit.
  const order = charts.map((_, i) => i).sort((i, j) => charts[j].h * charts[j].size - charts[i].h * charts[i].size);
  const room = charts.reduce((sum, { w, h, size }) => sum + w * h * size * size, 0);
  let low = 0, high = side / Math.sqrt(room || 1) * 1.1, places = pack(order.map(() => [1, 1]), side)!;
  for (let k = 0; k < 14; k++) {
    const middle = (low + high) / 2, found = pack(order.map((i) => [Math.ceil(charts[i].w * charts[i].size * middle) + gap, Math.ceil(charts[i].h * charts[i].size * middle) + gap]), side);
    if (found) { low = middle; places = found; } else high = middle;
  }

  const old: number[] = [], uv: number[] = [], flatU: number[] = [], flatN: number[] = [], faces: number[] = [];
  let drawn = 0;
  order.forEach((i, k) => {
    const { used, faces: own, front, u, v, x, y, size } = charts[i], [px, py] = places[k], known = new Map<number, number>();
    for (const vertex of used) {
      known.set(vertex, old.length);
      old.push(vertex);
      spot(a, vertex);
      uv.push((px + gap / 2 + (a.dot(u) - x) * size * low) / side, (py + gap / 2 + (a.dot(v) - y) * size * low) / side);
      flatU.push(u.x, u.y, u.z); flatN.push(front.x, front.y, front.z);
    }
    for (const t of own) {
      for (let j = 0; j < 3; j++) faces.push(known.get(index[t * 3 + j])!);
      drawn += areas[t] * Math.abs(n.fromArray(normals, t * 3).dot(front)) * (size * low) ** 2;
    }
  });
  const geometry = new THREE.BufferGeometry();
  for (const [name, { array, itemSize, normalized }] of Object.entries(source.attributes as Record<string, THREE.BufferAttribute>)) {
    const values = new (array.constructor as Float32ArrayConstructor)(old.length * itemSize);
    old.forEach((vertex, i) => { for (let j = 0; j < itemSize; j++) values[i * itemSize + j] = array[vertex * itemSize + j]; });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize, normalized));
  }
  for (const [name, values, each] of [["uv", uv, 2], ["flatU", flatU, 3], ["flatN", flatN, 3]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(values), each));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(faces), 1));
  return { geometry, used: drawn / side / side, dot: 1 / (low || 1), pieces: charts.length };
}

/** Gives crumbs to the piece beside them, and straightens the lines between pieces. */
function tidy(piece: Int32Array, sums: THREE.Vector3[], beside: Int32Array, normals: Float32Array, areas: Float32Array, sizes: Float32Array, lean: (t: number, p: number) => number) {
  const many = piece.length, whole = areas.reduce((sum, area) => sum + area, 0);
  for (let round = 0; round < 6; round++) {
    const area = new Float64Array(sums.length);
    for (let t = 0; t < many; t++) area[piece[t]] += areas[t];
    let moved = 0;
    for (let t = 0; t < many; t++) {
      const own = piece[t], near = [0, 1, 2].map((k) => beside[t * 3 + k]).filter((next) => next >= 0 && piece[next] !== own && sizes[next] === sizes[t]).map((next) => piece[next]);
      if (!near.length) continue;
      const crumb = area[own] < whole * 0.0012, twice = near.find((p, i) => near.indexOf(p) !== i);
      // A face with two sides on another piece belongs there. A crumb goes to the piece it leans least from.
      const to = twice ?? (crumb ? near.reduce((best, p) => (lean(t, p) > lean(t, best) ? p : best)) : undefined);
      if (to === undefined || lean(t, to) < (crumb ? 0.22 : LEANS * 0.85) || crumb && area[to] < area[own]) continue;
      piece[t] = to; area[own] -= areas[t]; area[to] += areas[t]; moved++;
    }
    for (const sum of sums) sum.set(0, 0, 0);
    for (let t = 0; t < many; t++) { const sum = sums[piece[t]]; sum.x += normals[t * 3] * areas[t]; sum.y += normals[t * 3 + 1] * areas[t]; sum.z += normals[t * 3 + 2] * areas[t]; }
    if (!moved) break;
  }
  // What was cut in two by that becomes two pieces.
  const own = new Int32Array(many).fill(-1);
  let next = 0;
  for (let seed = 0; seed < many; seed++) {
    if (own[seed] >= 0) continue;
    const stack = [seed];
    own[seed] = next;
    while (stack.length) { const t = stack.pop()!; for (let k = 0; k < 3; k++) { const other = beside[t * 3 + k]; if (other >= 0 && own[other] < 0 && piece[other] === piece[t]) { own[other] = next; stack.push(other); } } }
    next++;
  }
  piece.set(own);
}

/** Lays boxes into a square, each as low as it goes. Null when they don't fit. They come with the tallest first. */
function pack(boxes: number[][], side: number): [number, number][] | null {
  // The line of what is taken so far: from `x` on, for `w` dots, up to `y`.
  let line = [{ x: 0, w: side, y: 0 }];
  const places: [number, number][] = [];
  for (const [w, h] of boxes) {
    let best: { x: number; y: number } | null = null;
    for (let i = 0; i < line.length; i++) {
      const { x } = line[i];
      if (x + w > side) break;
      let y = 0;
      for (let k = i; k < line.length && line[k].x < x + w; k++) y = Math.max(y, line[k].y);
      if (y + h <= side && (!best || y < best.y)) best = { x, y };
    }
    if (!best) return null;
    places.push([best.x, best.y]);
    const end = best.x + w, rest: typeof line = [];
    for (const part of line) {
      const stop = part.x + part.w;
      if (stop <= best.x || part.x >= end) { rest.push(part); continue; }
      if (part.x < best.x) rest.push({ x: part.x, w: best.x - part.x, y: part.y });
      if (stop > end) rest.push({ x: end, w: stop - end, y: part.y });
    }
    rest.push({ x: best.x, w, y: best.y + h });
    line = rest.sort((one, other) => one.x - other.x);
  }
  return places;
}
