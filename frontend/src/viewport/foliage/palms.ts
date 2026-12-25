import * as THREE from "three";
import { dice } from "../dice";
import { Cut, twig, type Foliage } from "./photograph";

/** A long narrow leaflet or a segment of a fan: folded along its middle, with a pointed tip that hangs. */
function strip(cut: Cut, base: THREE.Vector3, way: THREE.Vector3, face: THREE.Vector3, long: number, wide: number, droop: number, light: number, warm: number, from = 0) {
  const side = way.clone().cross(face).normalize(), up = side.clone().cross(way).normalize(), rows = 7;
  let before: number[] | null = null;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, half = wide / 2 * Math.min(1, 0.45 + t * 3.2) * (1 - t ** 3.2);
    const row = [-1, 0, 1].map((x) => cut.point(base.clone().addScaledVector(way, long * (from + (1 - from) * t)).addScaledVector(side, x * half).addScaledVector(up, Math.abs(x) * half * 0.55 - droop * long * t * t), way, x, t, light * (x ? 1.06 : 0.80), warm));
    if (before) cut.join(before, row);
    before = row;
  }
}

/** Where the leaflets of a feather sit along its stem, how they stand off it and how long they are next to the frond. */
export function leaflets(count: number): { at: number; open: number; long: number; side: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const at = 0.10 + 0.89 * Math.floor(i / 2) / (count / 2 - 1);
    return { at, open: THREE.MathUtils.lerp(1.25, 0.32, at ** 1.5), long: 0.235 * Math.sin(Math.PI * Math.min(1, 0.16 + at * 0.74)) ** 0.7, side: i % 2 ? 1 : -1 };
  });
}

/** One leaflet from close by, stretched over its whole square: a tree cuts out its true shape. */
function leafletShape(): THREE.BufferGeometry {
  const cut = new Cut();
  strip(cut, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), 1, 1, 0, 0.92, 0.45);
  return cut.finish();
}

/** A whole feather, spread flat. */
function featherShape(): THREE.BufferGeometry {
  const cut = new Cut(), random = dice(811);
  twig(cut, Array.from({ length: 9 }, (_, i) => new THREE.Vector3(0, i / 8 * 0.97, 0)), 0.011);
  for (const { at, open, long, side } of leaflets(76)) {
    const turn = open + (random() - 0.5) * 0.10, way = new THREE.Vector3(side * Math.sin(turn), Math.cos(turn), (random() - 0.5) * 0.35).normalize();
    strip(cut, new THREE.Vector3(0, at * 0.97, 0), way, new THREE.Vector3((random() - 0.5) * 0.7, 0, 1).normalize(), long * 1.75 * (0.9 + random() * 0.2), 0.030, 0.05, 0.66 + random() * 0.40, random());
  }
  const geometry = cut.finish();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as THREE.Box3, fit = 0.49 / Math.max(max.x, -min.x);
  return geometry.scale(fit, Math.min(1, 0.985 / max.y), fit);
}

/** The leaf of a fan palm: segments grown together around the end of its stem, split towards their tips. */
function fanShape(look: number): THREE.BufferGeometry {
  const cut = new Cut(), random = dice(907 + look * 13), count = 34;
  twig(cut, [0, 0.12, 0.26].map((y) => new THREE.Vector3(0, y, 0)), 0.012);
  for (let i = 0; i < count; i++) {
    const turn = THREE.MathUtils.lerp(-2.05, 2.05, i / (count - 1)) + (random() - 0.5) * 0.03, way = new THREE.Vector3(Math.sin(turn), Math.cos(turn), (random() - 0.5) * 0.12).normalize();
    const long = 0.70 * (0.72 + 0.28 * Math.cos(turn * 0.72)) * (0.93 + random() * 0.10), face = new THREE.Vector3((i % 2 ? 0.55 : -0.55), 0, 1).normalize();
    strip(cut, new THREE.Vector3(0, 0.26, 0), way, face, long, 0.092, 0.03 + random() * 0.08, 0.70 + random() * 0.32, random());
  }
  const geometry = cut.finish();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as THREE.Box3, fit = Math.min(0.49 / Math.max(max.x, -min.x), 0.985 / max.y);
  return geometry.scale(fit, fit, fit);
}

/** Leaves of a palm: single leaflets and fans close by, whole feathers and fans further away. */
export const palmLeaves = (): Foliage => ({
  ribbed: false, sprigs: [leafletShape(), fanShape(0)], boughs: [{ wood: featherShape(), sprigs: [] }, { wood: fanShape(1), sprigs: [] }], depths: [[-0.10, 0.02], [-0.10, 0.03]],
});
