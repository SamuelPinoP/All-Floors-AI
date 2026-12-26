import * as THREE from "three";

/** Corners closer than this, next to the part's size, are the same place. */
const CLOSE = 2e-5;
export type Brush = "pull" | "push" | "smooth" | "flatten" | "grab";

/**
 * A part's shape as something to knead. Where a file keeps a corner several times, for its pictures or a hard
 * edge, all of them move together, so nothing tears open.
 */
export class Clay {
  /** Where each place is, three numbers each. */
  readonly places: Float32Array;
  /** Which way is out at each place. */
  readonly out: Float32Array;
  readonly box = new THREE.Box3();
  private corner: Int32Array[] = [];
  private beside: Int32Array;
  private from: Int32Array;
  private firstOut: Float32Array[];

  constructor(private shapes: THREE.BufferGeometry[]) {
    for (const shape of shapes) { shape.computeBoundingBox(); this.box.union(shape.boundingBox!); }
    const step = Math.max(1e-7, this.box.getSize(new THREE.Vector3()).length() * CLOSE), known = new Map<string, number>(), places: number[] = [];
    for (const shape of shapes) {
      const at = shape.getAttribute("position"), corners = new Int32Array(at.count);
      for (let i = 0; i < at.count; i++) {
        const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)], key = `${Math.round(x / step)},${Math.round(y / step)},${Math.round(z / step)}`;
        let place = known.get(key);
        if (place === undefined) { known.set(key, place = places.length / 3); places.push(x, y, z); }
        corners[i] = place;
      }
      this.corner.push(corners);
    }
    this.places = Float32Array.from(places);
    const count = places.length / 3, near = Array.from({ length: count }, () => new Set<number>());
    this.faces((a, b, c) => { near[a].add(b).add(c); near[b].add(a).add(c); near[c].add(a).add(b); });
    this.from = new Int32Array(count + 1);
    near.forEach((set, i) => { this.from[i + 1] = this.from[i] + set.size; });
    this.beside = new Int32Array(this.from[count]);
    near.forEach((set, i) => this.beside.set([...set], this.from[i]));
    this.firstOut = shapes.map((shape) => Float32Array.from({ length: shape.getAttribute("position").count * 3 }, (_, i) => shape.getAttribute("normal")?.getComponent(Math.floor(i / 3), i % 3) ?? 0));
    this.out = new Float32Array(count * 3);
    this.lookOut();
  }

  private faces(each: (a: number, b: number, c: number, shape: number, corners: [number, number, number]) => void) {
    this.shapes.forEach((shape, s) => {
      const corner = this.corner[s], index = shape.index, count = index?.count ?? corner.length;
      for (let i = 0; i + 2 < count; i += 3) {
        const [a, b, c] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
        each(corner[a], corner[b], corner[c], s, [a, b, c]);
      }
    });
  }

  private faceOut(a: number, b: number, c: number, to: THREE.Vector3) {
    const p = this.places, [ux, uy, uz, vx, vy, vz] = [p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2], p[c * 3] - p[a * 3], p[c * 3 + 1] - p[a * 3 + 1], p[c * 3 + 2] - p[a * 3 + 2]];
    return to.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }

  private lookOut() {
    const { out } = this, way = new THREE.Vector3();
    out.fill(0);
    this.faces((a, b, c) => {
      this.faceOut(a, b, c, way);
      for (const i of [a, b, c]) { out[i * 3] += way.x; out[i * 3 + 1] += way.y; out[i * 3 + 2] += way.z; }
    });
    for (let i = 0; i < out.length; i += 3) {
      const long = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
      out[i] /= long; out[i + 1] /= long; out[i + 2] /= long;
    }
  }

  /** Evens out bumps. `weight` says how much of it each place takes. */
  smooth(rounds: number, weight: (place: number) => number = () => 1) {
    const { places, beside, from } = this, next = new Float32Array(places.length);
    for (let round = 0; round < rounds * 2; round++) {
      // Every second pass pushes back out a little, or the part would shrink.
      const by = round % 2 ? -0.53 : 0.5;
      next.set(places);
      for (let i = 0; i + 1 < from.length; i++) {
        const share = weight(i) * by, count = from[i + 1] - from[i];
        if (!share || !count) continue;
        for (let k = 0; k < 3; k++) {
          let sum = 0;
          for (let n = from[i]; n < from[i + 1]; n++) sum += places[beside[n] * 3 + k];
          next[i * 3 + k] = places[i * 3 + k] + (sum / count - places[i * 3 + k]) * share;
        }
      }
      places.set(next);
    }
    this.lookOut();
  }

  /** Moves every place by a rule of its own. */
  bend(rule: (at: THREE.Vector3, share: THREE.Vector3, out: THREE.Vector3) => void) {
    const { places, out } = this, size = this.box.getSize(new THREE.Vector3()), at = new THREE.Vector3(), share = new THREE.Vector3(), way = new THREE.Vector3();
    for (let i = 0; i < places.length; i += 3) {
      at.fromArray(places, i);
      share.copy(at).sub(this.box.min).set(size.x ? (at.x - this.box.min.x) / size.x : 0.5, size.y ? (at.y - this.box.min.y) / size.y : 0.5, size.z ? (at.z - this.box.min.z) / size.z : 0.5);
      rule(at, share, way.fromArray(out, i));
      at.toArray(places, i);
    }
    this.lookOut();
  }

  /** One touch of a brush around `centre`, as wide as `reach`, in the part's own measures. `drag` is how far a grab has moved since the last touch. */
  touch(brush: Brush, centre: THREE.Vector3, reach: number, strength: number, drag = new THREE.Vector3()) {
    const { places, out } = this, touched: number[] = [], shares: number[] = [];
    const middle = new THREE.Vector3(), way = new THREE.Vector3();
    for (let i = 0; i < places.length; i += 3) {
      const away = Math.hypot(places[i] - centre.x, places[i + 1] - centre.y, places[i + 2] - centre.z) / reach;
      if (away >= 1) continue;
      const share = (1 - away * away) ** 2;
      touched.push(i / 3); shares.push(share);
      middle.x += places[i] * share; middle.y += places[i + 1] * share; middle.z += places[i + 2] * share;
      way.x += out[i] * share; way.y += out[i + 1] * share; way.z += out[i + 2] * share;
    }
    if (!touched.length) return;
    if (brush === "smooth") {
      const weight = new Map(touched.map((place, i) => [place, shares[i] * strength]));
      return this.smooth(1, (place) => weight.get(place) ?? 0);
    }
    const total = shares.reduce((sum, share) => sum + share, 0);
    middle.divideScalar(total); way.normalize();
    touched.forEach((place, n) => {
      const i = place * 3, share = shares[n];
      if (brush === "grab") { places[i] += drag.x * share; places[i + 1] += drag.y * share; places[i + 2] += drag.z * share; return; }
      const by = brush === "flatten" ? -((places[i] - middle.x) * way.x + (places[i + 1] - middle.y) * way.y + (places[i + 2] - middle.z) * way.z) * share * strength
        : (brush === "pull" ? 1 : -1) * share * strength * reach * 0.08;
      places[i] += way.x * by; places[i + 1] += way.y * by; places[i + 2] += way.z * by;
    });
    this.lookOut();
  }

  /** The shape as it is now, with the light falling on it as it did: soft where it was soft, sharp at its hard edges. */
  shaped(): THREE.BufferGeometry[] {
    const way = new THREE.Vector3(), sums = this.shapes.map((shape) => new Float32Array(shape.getAttribute("position").count * 3)), sharp = new Map<number, [number, number][]>();
    this.corner.forEach((corner, s) => corner.forEach((place, i) => { const list = sharp.get(place); if (list) list.push([s, i]); else sharp.set(place, [[s, i]]); }));
    const near = (s: number, i: number, t: number, j: number) => {
      const a = this.firstOut[s], b = this.firstOut[t];
      return a[i * 3] * b[j * 3] + a[i * 3 + 1] * b[j * 3 + 1] + a[i * 3 + 2] * b[j * 3 + 2] > 0.7;
    };
    this.faces((a, b, c, s, corners) => {
      this.faceOut(a, b, c, way);
      [a, b, c].forEach((place, k) => { for (const [t, j] of sharp.get(place)!) if ((t === s && j === corners[k]) || near(s, corners[k], t, j)) { sums[t][j * 3] += way.x; sums[t][j * 3 + 1] += way.y; sums[t][j * 3 + 2] += way.z; } });
    });
    return this.shapes.map((shape, s) => {
      const next = new THREE.BufferGeometry(), corner = this.corner[s], at = new Float32Array(corner.length * 3), normal = sums[s];
      for (const [name, attribute] of Object.entries(shape.attributes)) if (name !== "position" && name !== "normal" && name !== "tangent") next.setAttribute(name, attribute);
      corner.forEach((place, i) => {
        at.set(this.places.subarray(place * 3, place * 3 + 3), i * 3);
        const long = Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]) || 1;
        for (let k = 0; k < 3; k++) normal[i * 3 + k] /= long;
      });
      next.setAttribute("position", new THREE.BufferAttribute(at, 3));
      next.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
      next.setIndex(shape.index ?? new THREE.BufferAttribute(Uint32Array.from(corner, (_, i) => i), 1));
      return next;
    });
  }

  /** The pieces that don't touch, largest first: for each, its share of every surface. Specks count with the largest. */
  pieces(most = 24): THREE.BufferGeometry[][] {
    const count = this.places.length / 3, piece = new Int32Array(count).fill(-1), sizes: number[] = [];
    for (let start = 0; start < count; start++) if (piece[start] < 0) {
      const waiting = [start], name = sizes.length;
      let size = 0;
      piece[start] = name;
      while (waiting.length) {
        const i = waiting.pop()!;
        size += 1;
        for (let n = this.from[i]; n < this.from[i + 1]; n++) if (piece[this.beside[n]] < 0) { piece[this.beside[n]] = name; waiting.push(this.beside[n]); }
      }
      sizes.push(size);
    }
    const order = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a]).filter((name, i) => i < most && sizes[name] > count * 0.002), rank = new Map(order.map((name, i) => [name, i]));
    const corners = order.map(() => this.shapes.map((): number[] => []));
    this.faces((a, _b, _c, s, face) => { corners[rank.get(piece[a]) ?? 0][s].push(...face); });
    return corners.map((shares) => shares.map((list, s) => compact(this.shapes[s], list)));
  }
}

/** How a whole part is reshaped, along the way it is tallest. Nothing at zero. */
export interface Form { swell: number; taper: number; twist: number; bend: number; smooth: number }
export const NO_FORM: Form = { swell: 0, taper: 0, twist: 0, bend: 0, smooth: 0 };

/** A part's shapes, reshaped as a whole. `twist` and `bend` are in degrees, the others go from -1 to 1. */
export function formed(shapes: THREE.BufferGeometry[], { swell, taper, twist, bend, smooth }: Form): THREE.BufferGeometry[] {
  const clay = new Clay(shapes), size = clay.box.getSize(new THREE.Vector3()), middle = clay.box.getCenter(new THREE.Vector3());
  const along = size.y >= Math.max(size.x, size.z) * 0.6 ? 1 : size.x >= size.z ? 0 : 2, [u, v] = [[1, 2], [0, 2], [0, 1]][along], long = size.getComponent(along) || 1;
  if (smooth) clay.smooth(Math.round(smooth * 30));
  if (swell) clay.bend((at, _share, out) => { at.addScaledVector(out, swell * size.length() * 0.12); });
  if (taper || twist || bend) clay.bend((at, share) => {
    const up = share.getComponent(along), turn = THREE.MathUtils.degToRad(twist) * up, slim = Math.max(0.02, 1 + (taper > 0 ? -taper * up : taper * (1 - up)));
    const a = (at.getComponent(u) - middle.getComponent(u)) * slim, c = (at.getComponent(v) - middle.getComponent(v)) * slim;
    at.setComponent(u, middle.getComponent(u) + a * Math.cos(turn) - c * Math.sin(turn));
    at.setComponent(v, middle.getComponent(v) + a * Math.sin(turn) + c * Math.cos(turn));
    const over = THREE.MathUtils.degToRad(bend);
    if (Math.abs(over) < 1e-4) return;
    // It bends around a line beside it, and its foot stays where it is.
    const round = long / over, across = at.getComponent(u) - middle.getComponent(u), angle = up * over;
    at.setComponent(u, middle.getComponent(u) + round - (round - across) * Math.cos(angle));
    at.setComponent(along, clay.box.min.getComponent(along) + (round - across) * Math.sin(angle));
  });
  return clay.shaped();
}

/** The corners that some faces use, and nothing else. */
export function compact(shape: THREE.BufferGeometry, corners: number[]): THREE.BufferGeometry {
  const at = new Map<number, number>(), index = corners.map((corner) => { if (!at.has(corner)) at.set(corner, at.size); return at.get(corner)!; }), used = [...at.keys()], next = new THREE.BufferGeometry();
  for (const [name, source] of Object.entries(shape.attributes)) {
    const values = new Float32Array(used.length * source.itemSize);
    used.forEach((from, i) => { for (let k = 0; k < source.itemSize; k++) values[i * source.itemSize + k] = source.getComponent(from, k); });
    next.setAttribute(name, new THREE.BufferAttribute(values, source.itemSize));
  }
  next.setIndex(index);
  return next;
}
