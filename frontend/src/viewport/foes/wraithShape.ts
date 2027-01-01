import * as THREE from "three";
import { chance } from "../../engine/spells";

/** How tall the wraith was made, with the tips of its ring, and the height of its neck and its shoulders. */
export const STANDS = 2.75, NECK = 2.06;
/** Where its arms turn, on its left side, and how far down its hand is. */
export const SHOULDER = [0.36, 1.90, 0.03] as const, WRIST = [0.05, -0.74, 0.10] as const;

type Spot = [x: number, y: number, z: number];
/** A piece of cloth: `u` goes round it and `v` down it, both from 0 to 1. */
interface Cloth {
  around: number;
  down: number;
  closed?: boolean;
  at(u: number, v: number): Spot;
  /** How much light gets to it, from 0 in a deep fold to 1 on a ridge. */
  light(u: number, v: number): number;
  /** How freely it moves, from 0 where it is held to 1 at the hem. */
  loose(u: number, v: number): number;
  /** How far it is from its frayed end, from 0 to 1. Without one it ends where `v` is 1. */
  ends?(u: number, v: number): number;
}

const TURN = Math.PI * 2, { lerp, smoothstep, clamp } = THREE.MathUtils;
/** Waves that close again after one round. */
const waves = (u: number, seed: number, rounds: readonly number[]) => rounds.reduce((sum, n, i) => sum + Math.sin(TURN * (n * u + chance(seed, i))) / (i + 1), 0) / 1.8;
/** Folds with soft ridges and narrow valleys: 1 on a ridge, 0 in a valley. */
const folds = (u: number, n: number, seed: number) => Math.abs(Math.sin(Math.PI * (n * u + 0.34 * waves(u, seed, [2, 3, 5])))) ** 0.62;
/** Tears in a hem: how much of the length is missing at each place. */
function torn(u: number, seed: number, many: number, deep: number): number {
  let gone = 0;
  for (let i = 0; i < many; i++) {
    const away = Math.abs(((u - (i + chance(seed, i) * 0.8) / many + 1.5) % 1) - 0.5) * many;
    gone = Math.max(gone, deep * (0.35 + 0.65 * chance(seed, i + 40)) * Math.max(0, 1 - away / (0.22 + 0.25 * chance(seed, i + 80))));
  }
  return gone;
}
const along = (points: readonly (readonly number[])[], t: number): number[] => {
  const at = clamp(t, 0, 1) * (points.length - 1), i = Math.min(points.length - 2, Math.floor(at)), share = smoothstep(at - i, 0, 1) * 0.5 + (at - i) * 0.5;
  return points[i].map((value, k) => lerp(value, points[i + 1][k], share));
};

/** A cloak that hangs from the neck: `rings` lists its half width, half depth and height on the way down. */
function cloak({ seed, rings, many, deep, gap, folded, hem, around, down }: {
  seed: number; rings: readonly (readonly [number, number, number])[]; many: number; deep: number; gap: number; folded: number; hem: [number, number]; around: number; down: number;
}): Cloth {
  const long = (u: number) => 0.90 + 0.10 * waves(u, seed + 3, [1, 3, 7]) - torn(u, seed + 5, hem[0], hem[1]);
  return {
    around, down,
    at(u, v) {
      const t = v * long(u), [wide, thick, y] = along(rings, t), open = gap * (0.35 + 0.65 * t), a = lerp(open, TURN - open, u), fold = (folds(u, many, seed) - 0.55) * folded * smoothstep(t, 0.05, 1);
      const out = 1 + fold + 0.05 * waves(u, seed + 9, [1, 2, 4]) * t, twist = 0.10 * waves(u, seed + 11, [2, 5]) * t;
      return [Math.sin(a + twist) * wide * out, y - 0.02 * fold, Math.cos(a + twist) * thick * out];
    },
    light: (u, v) => clamp(0.30 + 0.70 * folds(u, many, seed) * (1 - 0.15 * v) + deep * (v - 0.5), 0, 1),
    loose: (_, v) => v,
  };
}

/** What hangs to the ground. */
export const CLOAK = cloak({
  seed: 3, many: 15, folded: 0.34, deep: 0.05, gap: 0.16, hem: [13, 0.36], around: 120, down: 40,
  rings: [[0.13, 0.12, 2.10], [0.38, 0.22, 1.96], [0.37, 0.27, 1.62], [0.28, 0.25, 1.24], [0.33, 0.33, 0.84], [0.50, 0.50, 0.42], [0.66, 0.68, 0.06]],
});
/** Older rags under it. */
export const RAGS = cloak({
  seed: 21, many: 9, folded: 0.42, deep: -0.3, gap: 0, hem: [8, 0.55], around: 72, down: 22,
  rings: [[0.15, 0.12, 1.98], [0.28, 0.19, 1.66], [0.20, 0.18, 1.24], [0.23, 0.24, 0.78], [0.34, 0.36, 0.32], [0.44, 0.46, -0.04]],
});
/** A short cape over its shoulders. */
export const CAPE = cloak({
  seed: 47, many: 11, folded: 0.20, deep: 0.1, gap: 0.10, hem: [9, 0.42], around: 96, down: 16,
  rings: [[0.15, 0.14, 2.14], [0.30, 0.22, 2.06], [0.47, 0.30, 1.93], [0.53, 0.35, 1.70], [0.54, 0.38, 1.44]],
});

/** The hood: `u` runs round the opening from the chin, `v` from its rim to the back of the head. */
export const HOOD: Cloth = {
  around: 64, down: 22, closed: true,
  at(u, v) {
    const a = TURN * u, side = Math.sin(a), up = -Math.cos(a), top = smoothstep(up, 0.1, 1), low = smoothstep(-up, 0.1, 1), t = v * v * 0.35 + v * 0.65;
    // Over the forehead it hangs forward to a tip, at the back it ends in a second one that droops.
    const angle = lerp(0.98 - 0.16 * top - 0.10 * low, Math.PI, t), wide = Math.sin(angle), fold = (0.06 - 0.045 * top) * (folds(u, 8, 61) - 0.5) * smoothstep(t, 0, 0.5) * (1 - t * t) + 0.03 * waves(u + t * 0.3, 63, [2, 3]) * smoothstep(t, 0.1, 0.5) * (1 - t);
    const x = side * wide * (0.205 + fold), y = up * wide * (0.285 + 0.05 * top + fold) + 0.02 * top, z = Math.cos(angle) * (0.25 + 0.10 * top * (1 - t));
    const droop = smoothstep(t, 0.62, 1);
    return [x, y + 0.30 - 0.10 * droop - 0.16 * low * smoothstep(t, 0.1, 0.9) * (1 - droop) - 0.105 * top * (1 - smoothstep(t, 0, 0.34)), z + 0.06 - 0.15 * droop + 0.085 * top * (1 - smoothstep(t, 0, 0.34))];
  },
  light: (u, v) => clamp(0.35 + 0.65 * folds(u, 8, 61) + 0.25 * smoothstep(v, 0.12, 0) - 0.1 * v, 0, 1),
  loose: (_, v) => 0.25 * v,
  ends: (_, v) => 0.13 + v,
};

/** A wide sleeve, from the shoulder to past the wrist, in the frame of its arm. */
export const SLEEVE: Cloth = {
  around: 44, down: 20, closed: true,
  at(u, v) {
    const a = TURN * u, back = Math.cos(a), long = 0.86 + 0.06 * waves(u, 71, [1, 3]) - torn(u, 73, 6, 0.24) + 0.34 * smoothstep(-back, -0.2, 1) * v, t = v * long;
    const wide = along([[0.085], [0.105], [0.095], [0.10], [0.15], [0.22]], t)[0] * (1 + 0.30 * (folds(u, 7, 79) - 0.5) * t);
    return [WRIST[0] * t + Math.sin(a) * wide * 0.82, WRIST[1] * t * 1.02 - 0.10 * smoothstep(-back, 0, 1) * t * t, WRIST[2] * t + back * wide];
  },
  light: (u, v) => clamp(0.35 + 0.65 * folds(u, 7, 79) - 0.1 * v, 0, 1),
  loose: (_, v) => 0.75 * v * v,
};

/** Cloth as triangles, with how it moves (`hangs`: how freely, how far from the hem, and a number of its own). */
export function sew({ around, down, closed, at, light, loose, ends = (_, v) => 1 - v }: Cloth, finer = 1): THREE.BufferGeometry {
  const across = Math.max(8, Math.round(around * finer)), rows = Math.max(6, Math.round(down * finer)), many = (across + 1) * (rows + 1);
  const place = new Float32Array(many * 3), uv = new Float32Array(many * 2), colour = new Float32Array(many * 3), hangs = new Float32Array(many * 3), index: number[] = [];
  for (let r = 0, i = 0; r <= rows; r++) for (let c = 0; c <= across; c++, i++) {
    const u = c / across, v = r / rows, round = closed && c === across ? 0 : u;
    place.set(at(round, v), i * 3);
    uv.set([u, v], i * 2);
    colour.fill(lerp(0.34, 1, light(round, v)), i * 3, i * 3 + 3);
    hangs.set([loose(round, v), ends(round, v), round], i * 3);
    if (r < rows && c < across) index.push(i, i + across + 1, i + 1, i + 1, i + across + 1, i + across + 2);
  }
  const shape = new THREE.BufferGeometry();
  for (const [name, list, size] of [["position", place, 3], ["uv", uv, 2], ["color", colour, 3], ["hangs", hangs, 3]] as const) shape.setAttribute(name, new THREE.BufferAttribute(list, size));
  shape.setIndex(index);
  shape.computeVertexNormals();
  if (closed) {
    // The seam gets one normal on both sides.
    const normal = shape.getAttribute("normal"), one = new THREE.Vector3(), other = new THREE.Vector3();
    for (let r = 0; r <= rows; r++) {
      const a = r * (across + 1), b = a + across;
      one.fromBufferAttribute(normal, a).add(other.fromBufferAttribute(normal, b)).normalize();
      normal.setXYZ(a, one.x, one.y, one.z);
      normal.setXYZ(b, one.x, one.y, one.z);
    }
  }
  return shape;
}

/** Puts shapes together that have a place, a normal and a colour. */
function joined(parts: { place: number[]; colour: number[]; index: number[] }[]): THREE.BufferGeometry {
  const place: number[] = [], colour: number[] = [], index: number[] = [];
  for (const part of parts) {
    const from = place.length / 3;
    for (const value of part.place) place.push(value);
    for (const value of part.colour) colour.push(value);
    for (const value of part.index) index.push(value + from);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(place, 3));
  shape.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  shape.setIndex(index);
  shape.computeVertexNormals();
  return shape;
}

/** A bone through these places, thick where they say, with knuckles at the places between. */
function bone(points: readonly Spot[], thick: readonly number[], sides = 7) {
  const place: number[] = [], colour: number[] = [], index: number[] = [], at = new THREE.Vector3(), way = new THREE.Vector3(), one = new THREE.Vector3(), two = new THREE.Vector3(), rings: [THREE.Vector3, number, number][] = [];
  const spots = points.map((point) => new THREE.Vector3(...point));
  spots.slice(1).forEach((to, i) => {
    const from = spots[i];
    for (const [t, more] of [[0.02, 1.22], [0.18, 0.86], [0.55, 0.74], [0.85, 0.92]] as const) rings.push([from.clone().lerp(to, t), lerp(thick[i], thick[i + 1], t) * (i === 0 && t < 0.1 ? 0.9 : more), t < 0.1 || t > 0.8 ? 0.62 : 1]);
  });
  rings.push([spots[spots.length - 1], thick[thick.length - 1] * 0.25, 0.8]);
  rings.forEach(([middle, radius, light], i) => {
    way.copy(rings[Math.min(rings.length - 1, i + 1)][0]).sub(rings[Math.max(0, i - 1)][0]).normalize();
    one.set(way.y, -way.x, 0.3).cross(way).normalize();
    two.crossVectors(way, one);
    for (let k = 0; k < sides; k++) {
      const a = k / sides * TURN;
      at.copy(middle).addScaledVector(one, Math.cos(a) * radius).addScaledVector(two, Math.sin(a) * radius);
      place.push(at.x, at.y, at.z);
      colour.push(light, light, light);
      if (i) { const b = (k + 1) % sides, low = (i - 1) * sides, high = i * sides; index.push(low + k, low + b, high + k, high + k, low + b, high + b); }
    }
  });
  return { place, colour, index };
}

/** A long hand of bone, in the frame of its arm. The left one; the right one is its mirror image. */
export function hand(sides = 7): THREE.BufferGeometry {
  const [x, y, z] = WRIST, parts = [bone([[x * 0.55, y * 0.62, z * 0.55], [x, y, z]], [0.022, 0.026], sides)];
  for (let i = 0; i < 4; i++) {
    const side = (i - 1.5) * 0.030, long = [0.9, 1.08, 1.12, 0.94][i], spread = side * 0.9;
    parts.push(bone([[x + side * 0.4, y, z], [x + side, y - 0.11, z + 0.02], [x + side + spread * 0.5, y - 0.11 - 0.105 * long, z + 0.055], [x + side + spread * 0.8, y - 0.11 - 0.185 * long, z + 0.05], [x + side + spread, y - 0.11 - 0.265 * long, z + 0.01]],
      [0.016, 0.0155, 0.012, 0.0095, 0.005], sides));
  }
  parts.push(bone([[x - 0.02, y - 0.01, z + 0.01], [x - 0.055, y - 0.06, z + 0.045], [x - 0.07, y - 0.125, z + 0.085], [x - 0.066, y - 0.19, z + 0.10]], [0.018, 0.014, 0.011, 0.005], sides));
  return joined(parts);
}

/** Half the width of its mask at a height from -1 at the chin to 1 at the brow: a long shield. */
const maskWide = (y: number) => 0.086 * (1 - Math.abs(y > 0 ? y * 0.96 : y * 0.99) ** 2.4) ** 0.55 * (0.62 + 0.38 * smoothstep(y, -1, 0.35));
/** Where its eyes are: two narrow slits. */
export const EYES = [-1, 1].map((side) => ({ x: side * 0.039, y: 0.038, turn: side * 0.26 }));

/** A mask of old bone without a mouth, only slots to breathe through, in the frame of its head. Its back is open. */
export function mask(n = 36, m = 56): THREE.BufferGeometry {
  const place: number[] = [], colour: number[] = [], index: number[] = [];
  for (let r = 0; r <= m; r++) for (let c = 0; c <= n; c++) {
    const v = r / m * 2 - 1, s = c / n * 2 - 1, x = s * maskWide(v), y = v * 0.178;
    // A ridge runs down the middle, and a brow throws shade on its eyes.
    const ridge = 0.016 * Math.max(0, 1 - Math.abs(x) / 0.030) * smoothstep(v, -1, -0.4), brow = 0.012 * smoothstep(v, 0.26, 0.42) * (1 - smoothstep(v, 0.42, 1.0)) * (1 - Math.abs(s) ** 3);
    let sunk = 0, slot = 0;
    for (const eye of EYES) {
      const dx = x - eye.x, dy = y - eye.y, along = dx * Math.cos(eye.turn) + dy * Math.sin(eye.turn), over = dy * Math.cos(eye.turn) - dx * Math.sin(eye.turn), near = Math.hypot(along / 0.034, over / 0.015);
      sunk = Math.max(sunk, 1 - smoothstep(near, 0.75, 1.3));
    }
    for (let i = -2; i <= 2; i++) slot = Math.max(slot, (1 - smoothstep(Math.abs(x - i * 0.0135), 0.0018, 0.0042)) * (1 - smoothstep(Math.abs(y + 0.088 + Math.abs(i) * 0.006), 0.020, 0.027)));
    const crack = Math.exp(-(((x - 0.044 - 0.010 * Math.sin(v * 11) - 0.010 * Math.sin(v * 27) * 0.4 + 0.016 * v) / 0.0026) ** 2)) * smoothstep(v, -0.9, -0.7) * (v < 0.12 ? 1 : 0);
    const old = 0.5 + 0.5 * waves(s * 0.5 + v * 0.31, 131, [2, 5, 9]), light = (0.50 + 0.30 * smoothstep(v, -0.9, 0.3) + 0.20 * old - 0.34 * Math.abs(s) ** 4) * (1 - 0.92 * sunk) * (1 - 0.8 * crack) * (1 - 0.9 * slot);
    place.push(x, y + 0.255, 0.185 - 4.2 * x * x - 0.055 * v * v + ridge + brow - 0.020 * sunk - 0.005 * crack - 0.010 * slot);
    colour.push(light, light * 0.97, light * 0.90);
    if (r < m && c < n) { const i = r * (n + 1) + c; index.push(i, i + 1, i + n + 1, i + 1, i + n + 2, i + n + 1); }
  }
  return joined([{ place, colour, index }]);
}

/** One broken piece of the iron ring that hangs behind its head, pointing up. */
export function shard(): THREE.BufferGeometry {
  const rough = (i: number) => 0.8 + 0.4 * chance(i, 5), place: number[] = [0.006, 0.155, 0, -0.004, -0.085, 0];
  for (const [y, wide, thick] of [[0.045, 0.030, 0.015], [-0.03, 0.040, 0.020]]) for (let k = 0; k < 4; k++) {
    const a = k / 4 * TURN;
    place.push(Math.cos(a) * wide * rough(k + y * 100), y + 0.014 * (chance(k, 9) - 0.5), Math.sin(a) * thick * rough(k + 7));
  }
  const index: number[] = [];
  for (let k = 0; k < 4; k++) { const b = (k + 1) % 4; index.push(0, 2 + b, 2 + k, 2 + k, 2 + b, 6 + k, 2 + b, 6 + b, 6 + k, 1, 6 + k, 6 + b); }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(place, 3));
  shape.setIndex(index);
  const flat = shape.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** Where each piece of the ring hangs in the frame of its head: nearly a circle, with a gap where some are lost. */
export const RING = Array.from({ length: 11 }, (_, i) => {
  const a = -2.25 + i / 10 * 4.5 + (chance(i, 91) - 0.5) * 0.08, out = 0.43 + 0.03 * (chance(i, 93) - 0.5);
  return { x: Math.sin(a) * out, y: 0.27 + Math.cos(a) * out, z: -0.17 - 0.03 * chance(i, 95), turn: -a, size: 0.8 + 0.55 * chance(i, 97) };
});
