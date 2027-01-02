import * as THREE from "three";
import { mergeGeometries, mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { COVERS, type Stuff } from "./stuff";

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];
/** One part: its shape, what it's made of, how light each place of it is, and from which angle on an edge is sharp. */
interface Part { shape: THREE.BufferGeometry; stuff: Stuff; light?: (at: THREE.Vector3, way: THREE.Vector3) => number; sharp?: number; /** How far out it is, for something round: its pictures go around it. */ round?: number }

const ease = (low: number, high: number, value: number) => { const t = Math.min(1, Math.max(0, (value - low) / (high - low))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A skin over rings of points, one after the other, closed at both ends. */
function skin(rings: P3[][], ends = true): THREE.BufferGeometry {
  const around = rings[0].length, spots: number[] = [], faces: number[] = [];
  for (const ring of rings) for (const at of ring) spots.push(...at);
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < around; i++) { const a = r * around + i, b = r * around + (i + 1) % around; faces.push(a, b, b + around, a, b + around, a + around); }
  if (ends) for (const [r, turned] of [[0, true], [rings.length - 1, false]] as const) {
    const middle = spots.length / 3, ring = rings[r];
    spots.push(...[0, 1, 2].map((k) => ring.reduce((sum, at) => sum + at[k], 0) / around));
    for (let i = 0; i < around; i++) { const a = r * around + i, b = r * around + (i + 1) % around; faces.push(...(turned ? [middle, b, a] : [middle, a, b])); }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  shape.setIndex(faces);
  return shape;
}

/** Points around a shape between an ellipse, at 2, and a box with round corners, further up. They go the way that faces out along `+y`, or `+x`. */
const oval = (n: number, a: number, b: number, square: number): P2[] => Array.from({ length: n }, (_, i) => {
  const t = (i + 0.5) / n * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), r = (Math.abs(c) ** square + Math.abs(s) ** square) ** (-1 / square);
  return [a * c * r, b * s * r];
});
/** Level rings on top of each other: how high, the middle, half as wide and deep, and how square. */
const stacked = (n: number, levels: readonly (readonly [y: number, x: number, a: number, b: number, square?: number])[]) => skin(levels.map(([y, x, a, b, square = 6]) => oval(n, a, b, square).map(([u, w]): P3 => [x + u, y, -w])));
/** Upright rings one beside the other, along x. */
const beside = (n: number, levels: readonly (readonly [x: number, y: number, a: number, b: number, square?: number])[]) => skin(levels.map(([x, y, a, b, square = 6]) => oval(n, a, b, square).map(([u, w]): P3 => [x, y + u, w])));

/** Something turned on a wheel: how far out, and how high. */
const turned = (profile: readonly P2[], n: number) => skin(profile.map(([r, y]) => Array.from({ length: n }, (_, i): P3 => { const t = i / n * Math.PI * 2; return [Math.cos(t) * r, y, -Math.sin(t) * r]; })));

/** A bar that is bent along a way. `size` says how wide it is in the plane of the way and across it, from 0 to 1. */
function bent(way: readonly P3[], many: number, n: number, size: (t: number) => readonly [number, number], square = 2.4, flat: P3 = [0, 0, 1]): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(way.map((at) => new THREE.Vector3(...at)), false, "centripetal"), across = new THREE.Vector3(...flat);
  return skin(Array.from({ length: many + 1 }, (_, i) => {
    const t = i / many, at = line.getPointAt(t), ahead = line.getTangentAt(t), side = new THREE.Vector3().crossVectors(across, ahead).normalize(), up = new THREE.Vector3().crossVectors(ahead, side).normalize(), [a, b] = size(t);
    return oval(n, a, b, square).map(([u, w]): P3 => [at.x + side.x * u + up.x * w, at.y + side.y * u + up.y * w, at.z + side.z * u + up.z * w]);
  }));
}
const ring = (x: number, y: number, z: number, radius: number, thick: number, fine: number, lies: "side" | "front") => {
  const shape = new THREE.TorusGeometry(radius, thick, Math.max(6, Math.round(12 * fine)), Math.max(12, Math.round(36 * fine)));
  if (lies === "side") shape.rotateY(Math.PI / 2);
  return shape.translate(x, y, z);
};
/** A flat shape with its edges broken. */
function plate(outline: readonly P2[], thick: number, bevel: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, bevel - thick / 2);
}

/** A grip with a strap wound around it. */
function wound(low: number, high: number, radius: number, strap: number, n: number, oval_ = 1): THREE.BufferGeometry {
  const rows = Math.round((high - low) / strap * 7);
  return skin(Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: n }, (_, i): P3 => {
    const turn = i / n, y = mix(low, high, r / rows), t = (((y - low) / strap + turn) % 1 + 1) % 1, out = radius * (1 + 0.10 * Math.sin(Math.PI * t) ** 0.6) * (1 - 0.3 * ease(0.985, 1, Math.abs(r / rows * 2 - 1))), a = turn * Math.PI * 2;
    return [Math.cos(a) * out * oval_, y, -Math.sin(a) * out];
  })));
}
/** A handle that swells a little where a hand holds it. */
const shaft = (low: number, high: number, radius: number, n: number, swells = 0.12, deep = 1.25) => stacked(n, Array.from({ length: 13 }, (_, i): [number, number, number, number, number] => { const t = i / 12, r = radius * (1 + swells * Math.cos(t * Math.PI * 2.4 + 0.4)) * (t === 0 || t === 1 ? 0.86 : 1); return [mix(low, high, t), 0, r, r * deep, 2.3]; }));

const DARK = 0.10;
/** Edges that hands and blows rubbed bright, and hollows that stay dark. */
const rubbed = (from: number, to: number, where: (at: THREE.Vector3) => number) => (at: THREE.Vector3) => mix(from, to, Math.min(1, Math.max(0, where(at))));

export const RELICS = ["anvil", "hammer", "axe", "sword", "spear", "anchor", "bell", "cannonball"] as const;
export type Relic = (typeof RELICS)[number];

/** Each in metres, with the middle of its underside at the origin. Blades stand on their point. */
const MADE: Record<Relic, { size: P3; parts: (fine: number) => Part[] }> = {
  anvil: { size: [1.02, 0.56, 0.36], parts: (fine) => {
    const n = Math.round(44 * fine), face = (at: THREE.Vector3) => ease(0.535, 0.555, at.y) + ease(0.30, 0.50, at.x) * 0.45;
    return [
      { stuff: "iron", sharp: 0.62, light: rubbed(0.5, 1, face), shape: stacked(n, [[0, 0.03, 0.275, 0.170, 9], [0.008, 0.03, 0.285, 0.180, 9], [0.052, 0.03, 0.285, 0.180, 9], [0.062, 0.03, 0.272, 0.170, 8], [0.085, 0.03, 0.235, 0.145, 6], [0.125, 0.03, 0.180, 0.112, 5], [0.18, 0.03, 0.145, 0.090, 5], [0.235, 0.03, 0.140, 0.086, 5], [0.29, 0.03, 0.160, 0.092, 5], [0.34, 0.02, 0.215, 0.106, 6], [0.385, 0.00, 0.285, 0.122, 8], [0.42, -0.02, 0.325, 0.128, 11], [0.548, -0.02, 0.335, 0.130, 14], [0.556, -0.02, 0.331, 0.126, 14], [0.560, -0.02, 0.322, 0.118, 12]]) },
      // The heel, with the hole that holds other tools.
      { stuff: "iron", sharp: 0.5, light: rubbed(0.5, 1, (at) => ease(0.53, 0.555, at.y)), shape: plate([[-0.33, 0.552], [-0.502, 0.552], [-0.502, 0.478], [-0.44, 0.452], [-0.33, 0.395]], 0.224, 0.008) },
      { stuff: "iron", light: () => DARK, shape: new THREE.BoxGeometry(0.038, 0.002, 0.038).translate(-0.415, 0.5607, 0.03) },
      { stuff: "iron", light: () => DARK, shape: new THREE.CylinderGeometry(0.012, 0.012, 0.002, 16).translate(-0.462, 0.5607, -0.05) },
      // The horn, round below and flat on top.
      { stuff: "iron", sharp: 0.9, light: rubbed(0.55, 0.95, (at) => ease(0.46, 0.53, at.y)), shape: beside(Math.round(30 * fine), Array.from({ length: 15 }, (_, i): [number, number, number, number, number] => { const t = i / 14, r = 0.084 * (1 - t ** 1.9) + 0.006; return [0.29 + 0.22 * t, 0.512 - r * 0.92 + t * 0.022, r, r * 1.16 * (1 - 0.12 * t), 2.35]; })) },
    ];
  } },
  hammer: { size: [0.52, 1.3, 0.26], parts: (fine) => {
    const n = Math.round(36 * fine), faces = (at: THREE.Vector3) => ease(0.205, 0.225, Math.abs(at.x));
    return [
      { stuff: "iron", sharp: 0.45, light: rubbed(0.5, 1, faces), shape: beside(n, [[-0.26, 1.15, 0.100, 0.100, 12], [-0.255, 1.15, 0.112, 0.112, 12], [-0.235, 1.15, 0.126, 0.126, 12], [-0.172, 1.15, 0.130, 0.130, 12], [-0.160, 1.15, 0.122, 0.122, 12], [-0.135, 1.15, 0.100, 0.100, 10], [-0.110, 1.15, 0.094, 0.094, 9], [0.110, 1.15, 0.094, 0.094, 9], [0.135, 1.15, 0.100, 0.100, 10], [0.160, 1.15, 0.122, 0.122, 12], [0.172, 1.15, 0.130, 0.130, 12], [0.235, 1.15, 0.126, 0.126, 12], [0.255, 1.15, 0.112, 0.112, 12], [0.26, 1.15, 0.100, 0.100, 12]]) },
      // Bands around its middle, straps down the handle with their rivets, and a cap on top.
      ...[-0.062, 0.062].map((x): Part => ({ stuff: "iron", sharp: 0.5, light: () => 0.82, shape: beside(n, [[x - 0.017, 1.15, 0.098, 0.098, 10], [x - 0.012, 1.15, 0.106, 0.106, 10], [x + 0.012, 1.15, 0.106, 0.106, 10], [x + 0.017, 1.15, 0.098, 0.098, 10]]) })),
      { stuff: "iron", sharp: 0.5, light: () => 0.72, shape: stacked(n, [[1.236, 0, 0.050, 0.050, 5], [1.262, 0, 0.046, 0.046, 5], [1.276, 0, 0.030, 0.030, 3], [1.3, 0, 0.007, 0.007, 2]]) },
      ...[-1, 1].flatMap((side): Part[] => [
        { stuff: "iron", sharp: 0.5, light: () => 0.66, shape: plate([[-0.014, 0.80], [0, 0.775], [0.014, 0.80], [0.016, 1.06], [-0.016, 1.06]], 0.010, 0.003).translate(0, 0, side * 0.0395) },
        ...[0.83, 0.93, 1.02].map((y): Part => ({ stuff: "iron", light: () => 1, shape: new THREE.SphereGeometry(0.0085, 10, 6).translate(0, y, side * 0.044) })),
      ]),
      { stuff: "wood", round: 0.03, sharp: 0.8, shape: shaft(0.05, 1.08, 0.027, Math.round(22 * fine)) },
      { stuff: "leather", round: 0.036, sharp: 0.9, shape: wound(0.10, 0.44, 0.034, 0.034, Math.round(24 * fine)) },
      { stuff: "iron", sharp: 0.5, light: () => 0.8, shape: stacked(n, [[0, 0, 0.018, 0.018, 2], [0.010, 0, 0.032, 0.032, 2], [0.034, 0, 0.041, 0.041, 2], [0.056, 0, 0.038, 0.038, 2], [0.066, 0, 0.032, 0.032, 2]]) },
    ];
  } },
  axe: { size: [0.78, 1.3, 0.12], parts: (fine) => {
    const rows = Math.round(14 * fine), cols = Math.round(26 * fine);
    /** One blade: from its eye, which is thick, to an edge that was ground sharp. */
    const blade = (side: 1 | -1) => {
      const at = (u: number, v: number, face: number): P3 => {
        const half = mix(0.062, 0.232, u ** 1.7), out = 0.03 + u * (0.36 - 0.085 * v * v - 0.02 * Math.abs(v) ** 5), thick = u > 0.86 ? 0.0085 * (1 - (u - 0.86) / 0.14) + 0.0004 : mix(0.030, 0.0085, ease(0, 0.55, u));
        return [side * out, 1.03 + half * v + 0.018 * u * v, -face * side * thick];
      };
      const us = Array.from({ length: rows + 1 }, (_, i) => (i < rows - 2 ? 0.86 * i / (rows - 2) : 0.86 + 0.14 * (i - rows + 2) / 2)), vs = Array.from({ length: cols + 1 }, (_, i) => i / cols * 2 - 1);
      // Round the blade once for each step from its eye to its edge.
      return skin(us.map((u) => [...vs.map((v) => at(u, v, 1)), ...[...vs].reverse().map((v) => at(u, v, -1))]));
    };
    return [
      ...([1, -1] as const).map((side): Part => ({ stuff: "iron", sharp: 0.30, light: (at) => mix(0.52, 1, ease(0.285, 0.30, Math.abs(at.x) + 0.085 * ((at.y - 1.03) / 0.235) ** 2)), shape: blade(side) })),
      { stuff: "iron", sharp: 0.5, light: () => 0.62, shape: stacked(Math.round(28 * fine), [[0.945, 0, 0.040, 0.046, 5], [0.955, 0, 0.046, 0.052, 5], [1.105, 0, 0.046, 0.052, 5], [1.115, 0, 0.040, 0.046, 5]]) },
      { stuff: "iron", sharp: 0.5, light: () => 0.9, shape: stacked(Math.round(20 * fine), [[1.112, 0, 0.030, 0.034, 3], [1.14, 0, 0.030, 0.034, 3], [1.15, 0, 0.020, 0.022, 3], [1.3, 0, 0.002, 0.002, 3]]) },
      { stuff: "wood", round: 0.026, sharp: 0.8, shape: shaft(0.04, 1.12, 0.022, Math.round(22 * fine), 0.14, 1.4) },
      { stuff: "leather", round: 0.032, sharp: 0.9, shape: wound(0.09, 0.40, 0.030, 0.030, Math.round(24 * fine), 0.9) },
      { stuff: "iron", sharp: 0.5, light: () => 0.8, shape: stacked(Math.round(24 * fine), [[0, 0, 0.014, 0.018, 2], [0.012, 0, 0.028, 0.036, 2], [0.045, 0, 0.032, 0.042, 2], [0.056, 0, 0.026, 0.036, 2]]) },
    ];
  } },
  sword: { size: [0.3, 1.3, 0.09], parts: (fine) => {
    const many = Math.round(34 * fine);
    /** Half of a cut through the blade, from its edge to the groove in its middle. */
    const blade = skin(Array.from({ length: many + 1 }, (_, i) => {
      const t = i / many, y = 0.985 * t, point = Math.min(1, y / 0.16), wide = mix(0.026, 0.034, ease(0.1, 0.985, y)) * Math.sin(point * Math.PI / 2) ** 0.75 + 0.0006, thick = 0.0062 * Math.min(1, point * 1.1) + 0.0004, groove = 0.0030 * ease(0.30, 0.42, y);
      const half: P2[] = [[wide, 0], [wide * 0.72, thick * 0.62], [wide * 0.36, thick], [wide * 0.24, thick - groove * 0.8], [0, thick - groove]];
      return [...half, ...half.slice(0, 4).reverse().map(([x, z]): P2 => [-x, z]), ...half.slice(1).map(([x, z]): P2 => [-x, -z]), ...half.slice(1, 4).reverse().map(([x, z]): P2 => [x, -z])].map(([x, z]): P3 => [x, y, -z]);
    }));
    return [
      { stuff: "iron", sharp: 0.16, light: (at) => 0.82 + 0.18 * ease(0.018, 0.026, Math.abs(at.x)), shape: blade },
      // The guard bends towards the blade, with a knob at each end.
      { stuff: "iron", sharp: 0.7, light: (at) => 0.50 + 0.3 * ease(0.11, 0.15, Math.abs(at.x)), shape: bent([[-0.136, 0.968, 0], [-0.07, 0.992, 0], [0, 1.0, 0], [0.07, 0.992, 0], [0.136, 0.968, 0]], Math.round(26 * fine), Math.round(16 * fine), (t) => { const out = Math.abs(t * 2 - 1); return [0.0125 - 0.003 * out, 0.019 - 0.007 * out]; }, 3.5) },
      ...[-1, 1].map((side): Part => ({ stuff: "iron", light: () => 0.8, shape: new THREE.SphereGeometry(0.017, Math.round(18 * fine), Math.round(12 * fine)).scale(0.9, 1, 1).translate(side * 0.1345, 0.967, 0) })),
      { stuff: "iron", sharp: 0.5, light: () => 0.62, shape: stacked(Math.round(20 * fine), [[0.975, 0, 0.040, 0.014, 4], [0.99, 0, 0.042, 0.020, 5], [1.012, 0, 0.040, 0.020, 5], [1.022, 0, 0.022, 0.016, 3]]) },
      { stuff: "leather", round: 0.02, sharp: 0.9, shape: wound(1.018, 1.212, 0.0165, 0.019, Math.round(22 * fine), 1.15) },
      { stuff: "iron", sharp: 0.55, light: (at) => 0.6 + 0.35 * ease(0.026, 0.034, Math.hypot(at.x, at.y - 1.256)), shape: skin([[-0.0155, 0.016], [-0.0165, 0.026], [-0.011, 0.040], [0, 0.0435], [0.011, 0.040], [0.0165, 0.026], [0.0155, 0.016]].map(([z, r]) => Array.from({ length: Math.round(28 * fine) }, (_, i, { length } = { length: Math.round(28 * fine) }): P3 => { const a = i / length * Math.PI * 2; return [Math.cos(a) * r, 1.256 + Math.sin(a) * r, z]; }))) },
      { stuff: "iron", sharp: 0.5, light: () => 0.9, shape: stacked(Math.round(14 * fine), [[1.205, 0, 0.014, 0.014, 2], [1.214, 0, 0.022, 0.019, 2], [1.222, 0, 0.018, 0.015, 2]]) },
    ];
  } },
  spear: { size: [0.16, 2.3, 0.09], parts: (fine) => {
    const many = Math.round(28 * fine), n = Math.round(20 * fine);
    const blade = skin(Array.from({ length: many + 1 }, (_, i) => {
      const y = 0.34 * i / many, t = y / 0.34, wide = 0.0785 * Math.sin(Math.PI * Math.min(1, t * 0.93 + 0.012) ** 0.72) ** 1.05 + 0.0008, rib = 0.004 + 0.017 * ease(0.1, 1, t), plane = 0.0036 * Math.min(1, t * 6);
      const half: P2[] = [[wide, 0], [wide * 0.62, plane], [wide * 0.22, plane + 0.0016], [0, rib]];
      return [...half, ...half.slice(0, 3).reverse().map(([x, z]): P2 => [-x, z]), ...half.slice(1).map(([x, z]): P2 => [-x, -z]), ...half.slice(1, 3).reverse().map(([x, z]): P2 => [x, -z])].map(([x, z]): P3 => [x, y, -z]);
    }));
    return [
      { stuff: "iron", sharp: 0.20, light: (at) => 0.66 + 0.34 * ease(0.028, 0.05, Math.abs(at.x) + 0.012 * ease(0.1, 0, at.y)), shape: blade },
      { stuff: "iron", sharp: 0.5, light: () => 0.62, shape: stacked(n, [[0.315, 0, 0.014, 0.016, 2], [0.34, 0, 0.019, 0.020, 2], [0.47, 0, 0.0235, 0.0235, 2], [0.486, 0, 0.028, 0.028, 2], [0.505, 0, 0.028, 0.028, 2], [0.512, 0, 0.024, 0.024, 2]]) },
      { stuff: "wood", round: 0.02, sharp: 0.8, shape: stacked(n, Array.from({ length: 15 }, (_, i): [number, number, number, number, number] => { const t = i / 14, r = 0.0195 * (1 - 0.10 * t) * (1 + 0.02 * Math.sin(t * 21)); return [mix(0.5, 2.255, t), 0.0022 * Math.sin(t * 7), r, r, 2]; })) },
      { stuff: "leather", round: 0.024, sharp: 0.9, shape: wound(0.53, 0.66, 0.0225, 0.014, n) },
      { stuff: "leather", round: 0.024, sharp: 0.9, shape: wound(1.18, 1.50, 0.0215, 0.026, n) },
      { stuff: "iron", sharp: 0.5, light: () => 0.78, shape: stacked(n, [[2.20, 0, 0.020, 0.020, 2], [2.205, 0, 0.0235, 0.0235, 2], [2.262, 0, 0.0225, 0.0225, 2], [2.3, 0, 0.004, 0.004, 2]]) },
    ];
  } },
  anchor: { size: [1.3, 1.75, 0.5], parts: (fine) => {
    const n = Math.round(22 * fine), arm = (side: 1 | -1): P3[] => [[0, 0.065, 0], [side * 0.17, 0.082, 0], [side * 0.34, 0.158, 0], [side * 0.475, 0.285, 0], [side * 0.565, 0.455, 0], [side * 0.60, 0.56, 0]];
    /** A shovel that digs into the ground, seen from its side as it leans. */
    const palm = (side: 1 | -1) => plate([[0, 0.17], [0.062, 0.10], [0.105, -0.01], [0.10, -0.095], [0.045, -0.14], [-0.045, -0.14], [-0.10, -0.095], [-0.105, -0.01], [-0.062, 0.10]], 0.022, 0.006).rotateY(Math.PI / 2).translate(-0.030, 0, 0).rotateZ(-0.30).scale(side, 1, 1).translate(side * 0.530, 0.437, 0);
    const fixed = (shape: THREE.BufferGeometry, side: 1 | -1) => { if (side < 0) { const index = shape.index; const spots = shape.getAttribute("position"); if (!index) for (let i = 0; i < spots.count; i += 3) { const [x, y, z] = [spots.getX(i + 1), spots.getY(i + 1), spots.getZ(i + 1)]; spots.setXYZ(i + 1, spots.getX(i + 2), spots.getY(i + 2), spots.getZ(i + 2)); spots.setXYZ(i + 2, x, y, z); } } return shape; };
    return [
      { stuff: "iron", sharp: 0.5, light: (at) => 0.62 + 0.16 * ease(0.3, 1.2, at.y), shape: stacked(n, [[0.02, 0, 0.082, 0.052, 5], [0.10, 0, 0.078, 0.055, 5], [0.24, 0, 0.058, 0.046, 5], [0.9, 0, 0.046, 0.040, 5], [1.42, 0, 0.042, 0.040, 5], [1.47, 0, 0.056, 0.052, 5], [1.60, 0, 0.056, 0.052, 5], [1.625, 0, 0.044, 0.040, 4], [1.632, 0, 0.030, 0.026, 3]]) },
      // Its crown comes to a point below.
      { stuff: "iron", sharp: 0.6, light: () => 0.66, shape: stacked(n, [[0, 0, 0.012, 0.012, 2], [0.03, 0, 0.060, 0.045, 4], [0.07, 0, 0.088, 0.060, 5], [0.12, 0, 0.082, 0.058, 5]]) },
      ...([1, -1] as const).flatMap((side): Part[] => [
        { stuff: "iron", sharp: 0.7, light: (at) => 0.60 + 0.25 * ease(0.3, 0.5, at.y), shape: bent(arm(side), Math.round(30 * fine), n, (t) => { const r = mix(0.060, 0.026, t ** 1.1) * (t > 0.97 ? 0.35 : 1); return [r, r * 0.86]; }, 4) },
        { stuff: "iron", sharp: 0.5, light: () => 0.74, shape: fixed(palm(side), side) },
      ]),
      // The bar at its top lies the other way, so that one arm always digs in.
      { stuff: "iron", sharp: 0.7, light: () => 0.7, shape: bent([[0, 1.535, -0.225], [0, 1.535, 0], [0, 1.535, 0.225]], Math.round(10 * fine) + 2, n, (t) => { const r = 0.020 + 0.006 * Math.cos((t - 0.5) * Math.PI); return [r, r]; }, 2.2, [0, 1, 0]) },
      ...[-1, 1].map((side): Part => ({ stuff: "iron", light: () => 0.82, shape: new THREE.SphereGeometry(0.030, n, Math.round(12 * fine)).translate(0, 1.535, side * 0.22) })),
      { stuff: "iron", light: () => 0.9, shape: ring(0, 1.665, 0, 0.0715, 0.0135, fine, "front") },
    ];
  } },
  bell: { size: [1, 1.12, 1], parts: (fine) => {
    const n = Math.round(64 * fine), outer: P2[] = [[0.455, 0], [0.49, 0.006], [0.50, 0.024], [0.494, 0.046], [0.468, 0.082], [0.462, 0.094], [0.466, 0.100], [0.460, 0.108], [0.432, 0.158], [0.398, 0.235], [0.394, 0.243], [0.398, 0.250], [0.390, 0.258], [0.362, 0.35], [0.338, 0.47], [0.322, 0.60], [0.314, 0.69], [0.318, 0.697], [0.312, 0.705], [0.300, 0.775], [0.268, 0.836], [0.205, 0.876], [0.110, 0.894], [0.095, 0.902], [0.0001, 0.905]];
    const inner: P2[] = [[0.0001, 0.86], [0.18, 0.84], [0.245, 0.79], [0.272, 0.70], [0.285, 0.5], [0.315, 0.32], [0.370, 0.16], [0.420, 0.05], [0.455, 0]];
    return [
      { stuff: "iron", round: 0.4, sharp: 0.42, light: (at, way) => (way.y < -0.2 && Math.hypot(at.x, at.z) < 0.44 || Math.hypot(at.x, at.z) < 0.29 && at.y < 0.74 ? 0.26 : 0.60 + 0.40 * ease(0.05, 0.0, at.y) + 0.24 * (Math.abs(at.y - 0.10) < 0.01 || Math.abs(at.y - 0.25) < 0.01 || Math.abs(at.y - 0.697) < 0.008 ? 1 : 0)), shape: turned([...inner, ...outer.slice(1)], n) },
      // What it hangs from: a loop in the middle, and two across it.
      { stuff: "iron", light: () => 0.7, sharp: 0.9, shape: bent([[-0.062, 0.885, 0], [-0.066, 0.98, 0], [-0.04, 1.06, 0], [0, 1.092, 0], [0.04, 1.06, 0], [0.066, 0.98, 0], [0.062, 0.885, 0]], Math.round(26 * fine), Math.round(14 * fine), () => [0.026, 0.030], 3) },
      ...[-1, 1].map((side): Part => ({ stuff: "iron", light: () => 0.66, sharp: 0.9, shape: bent([[0, 0.885, side * 0.13], [0, 0.965, side * 0.135], [0, 1.02, side * 0.09], [0, 1.03, side * 0.03]], Math.round(16 * fine), Math.round(12 * fine), () => [0.020, 0.024], 3, [1, 0, 0]) })),
      // The clapper.
      { stuff: "iron", light: () => 0.42, sharp: 0.9, shape: turned([[0.0001, 0.02], [0.028, 0.024], [0.034, 0.05], [0.030, 0.075], [0.052, 0.095], [0.070, 0.135], [0.062, 0.18], [0.034, 0.215], [0.020, 0.25], [0.016, 0.6], [0.014, 0.87], [0.0001, 0.875]], Math.round(20 * fine)) },
    ];
  } },
  cannonball: { size: [0.5, 0.5, 0.5], parts: (fine) => [
    { stuff: "iron", round: 0.22, light: (at) => 0.62 + 0.2 * ease(0.006, 0.002, Math.abs(at.y - 0.25)), shape: new THREE.SphereGeometry(0.25, Math.round(56 * fine), Math.round(40 * fine)).translate(0, 0.25, 0) },
    { stuff: "iron", light: () => 0.9, shape: new THREE.TorusGeometry(0.2495, 0.0018, 6, Math.round(64 * fine)).rotateX(Math.PI / 2).translate(0, 0.25, 0) },
  ] },
};
export const sizeOfRelic = (kind: Relic): P3 => MADE[kind].size;

/** Lays the pictures of its stuff over a part, from the side that each of its faces looks to. */
function covered({ shape, stuff, light = () => 0.9, sharp = 0.9, round }: Part): THREE.BufferGeometry {
  const made = toCreasedNormals(shape.index ? shape.toNonIndexed() : shape, sharp), at = made.getAttribute("position"), ways = made.getAttribute("normal"), uv = new Float32Array(at.count * 2), colours = new Float32Array(at.count * 3), covers = COVERS[stuff];
  const [a, b, c, way, normal] = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
  for (let i = 0; i < at.count; i += 3) {
    a.fromBufferAttribute(at, i); b.fromBufferAttribute(at, i + 1); c.fromBufferAttribute(at, i + 2);
    way.subVectors(b, a).cross(normal.subVectors(c, a));
    const [x, y, z] = [Math.abs(way.x), Math.abs(way.y), Math.abs(way.z)];
    // A whole number of pictures fits around it, so nobody sees where the last one ends.
    const fits = round ? Math.max(1, Math.round(Math.PI * 2 * round / covers)) : 0, from = Math.atan2(-(a.z + b.z + c.z), a.x + b.x + c.x);
    [a, b, c].forEach((spot, k) => {
      const turn = Math.atan2(-spot.z, spot.x) - from, [u, v] = round ? [(from + Math.atan2(Math.sin(turn), Math.cos(turn))) / (Math.PI * 2) * fits * covers, spot.y * 1.1 - Math.hypot(spot.x, spot.z) * 0.9] : y > x && y > z ? [spot.x, spot.z] : x > z ? [spot.z + 0.13, spot.y] : [spot.x + 0.29, spot.y];
      uv.set([u / covers, v / covers], (i + k) * 2);
      colours.fill(light(spot, normal.fromBufferAttribute(ways, i + k)), (i + k) * 3, (i + k) * 3 + 3);
    });
  }
  const done = new THREE.BufferGeometry();
  done.setAttribute("position", at);
  done.setAttribute("normal", ways);
  done.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  done.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return done;
}

/** A thing made of iron as one shape for each stuff. It fills a box of one metre, and the object that shows it says how large it is. `fine` is 1 up close, and less further away. */
export function relicShapes(kind: Relic, fine: number): Partial<Record<Stuff, THREE.BufferGeometry>> {
  const { parts } = MADE[kind], by = new Map<Stuff, THREE.BufferGeometry[]>(), box = new THREE.Box3();
  for (const part of parts(fine)) {
    const shape = covered(part);
    shape.computeBoundingBox();
    box.union(shape.boundingBox!);
    by.set(part.stuff, [...by.get(part.stuff) ?? [], shape]);
    part.shape.dispose();
  }
  // It fills its box to the last millimetre, so that it stands on the ground and not in it.
  const middle = box.getCenter(new THREE.Vector3()), whole = box.getSize(new THREE.Vector3()), fits = new THREE.Matrix4().makeScale(1 / whole.x, 1 / whole.y, 1 / whole.z).multiply(new THREE.Matrix4().makeTranslation(-middle.x, -box.min.y, -middle.z));
  return Object.fromEntries([...by].map(([stuff, shapes]) => [stuff, mergeVertices(mergeGeometries(shapes)!.applyMatrix4(fits), 1e-5)]));
}
