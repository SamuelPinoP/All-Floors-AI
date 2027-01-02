import * as THREE from "three";
import { dice } from "../dice";
import { Cut, LOOKS, twig, type Foliage } from "./photograph";

const FORWARD = new THREE.Vector3(0, 0, 1);
/** How much smaller each spray is made to fit its picture. Its spare twin follows it. */
const FITS = new Map<number, number>();

/** Needles all around a twig, except below it. */
function needles(cut: Cut, at: (t: number) => THREE.Vector3, from: number, length: number, size: number, random: () => number, spare: boolean) {
  const count = Math.max(1, Math.round(length * (1 - from) / 0.0078)), twigLight = 0.62 + random() * 0.56;
  for (let i = 0; i <= count; i++) {
    const t = from + (1 - from) * i / count, here = at(t), way = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02))).normalize();
    const across = way.clone().cross(FORWARD).normalize(), light = twigLight * (0.80 + random() * 0.40), warm = random() * 0.6 + t * 0.4;
    for (const side of [-1, 1]) {
      const open = 0.72 + random() * 0.4 - t * 0.25, long = size * (0.75 + random() * 0.5) * (1 - 0.3 * t ** 4), rise = random() * 0.8;
      const run = way.clone().multiplyScalar(Math.cos(open)).addScaledVector(across, side * Math.sin(open)).addScaledVector(FORWARD, rise).normalize();
      const wide = across.clone().multiplyScalar(Math.cos(open)).addScaledVector(way, -side * Math.sin(open)).multiplyScalar(spare ? 0.0052 : 0.0029);
      if (spare) {
        // Every other needle, twice as wide and with three corners.
        if ((i + (side > 0 ? 1 : 0)) % 2) continue;
        const [left, right] = [-1, 1].map((x) => cut.point(here.clone().addScaledVector(wide, x), run, x, 0, light, warm));
        cut.index.push(left, right, cut.point(here.clone().addScaledVector(run, long), run, 0, 1, light, warm));
        continue;
      }
      const row = [-1, 0, 1].map((x) => cut.point(here.clone().addScaledVector(run, long * 0.4).addScaledVector(wide, x).setZ(here.z + long * 0.4 * run.z + (x ? 0 : 0.0012)), run, x, 0.4, light, warm));
      const base = cut.point(here, run, 0, 0, light, warm), tip = cut.point(here.clone().addScaledVector(run, long), run, 0, 1, light, warm);
      cut.index.push(base, row[1], row[0], base, row[2], row[1], row[0], row[1], tip, row[1], row[2], tip);
    }
  }
}

/** A flat spray of a fir: a stem with side twigs that get shorter towards its tip, needles on all of them. */
export function firSpray(look: number, spare = false): THREE.BufferGeometry {
  const cut = new Cut(), random = dice(601 + look * 47), lean = (random() - 0.5) * 0.10, pairs = 9;
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.6), t * 0.95, Math.sin(t * 2.8) * 0.03);
  const steps = spare ? 3 : 8;
  twig(cut, Array.from({ length: steps + 1 }, (_, i) => stem(i / steps)), 0.0065);
  needles(cut, stem, 0.03, 0.95, 0.040, random, spare);
  for (let i = 0; i < pairs * 2; i++) {
    const side = i % 2 ? 1 : -1, t = 0.05 + (i + random() * 0.6) / (pairs * 2) * 0.86, from = stem(t);
    const long = (0.44 * (1 - t) ** 0.75 * Math.min(1, 0.62 + t * 2.6) + 0.035) * (0.72 + random() * 0.46), angle = 0.96 - t * 0.30 + random() * 0.14;
    const away = new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), (random() - 0.6) * 0.35), at = (s: number) => from.clone().addScaledVector(away, long * s).add(new THREE.Vector3(side * -0.05 * s * s * long * 4, 0.05 * s * s, 0));
    twig(cut, (spare ? [0, 1] : [0, 0.35, 0.7, 1]).map(at), 0.0034);
    needles(cut, at, 0.04, long, 0.036, random, spare);
    // Long twigs carry short ones of their own.
    for (let k = 1; k < long / 0.14; k++) {
      const s = k * 0.14 / long, start = at(s), turn = (k % 2 ? 1 : -1) * (0.75 + random() * 0.25), short = Math.min(0.11, long * (1 - s) * 0.6) * (0.8 + random() * 0.4);
      const off = away.clone().applyAxisAngle(FORWARD, turn).normalize();
      needles(cut, (q) => start.clone().addScaledVector(off, short * q), 0.05, short, 0.032, random, spare);
    }
  }
  const geometry = cut.finish();
  if (!spare) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as THREE.Box3;
    FITS.set(look, Math.min(0.49 / Math.max(max.x, -min.x), 0.985 / max.y));
  } else if (!FITS.has(look)) firSpray(look);
  const fit = FITS.get(look)!;
  return geometry.scale(fit, fit, fit);
}

/** A whole branch of a fir, seen from above: sprays on both sides of it, longest near the trunk. */
function firBranch(look: number): { wood: THREE.BufferGeometry; sprigs: THREE.Matrix4[] } {
  const cut = new Cut(), random = dice(733 + look * 61), lean = (random() - 0.5) * 0.08, sprigs: THREE.Matrix4[] = [];
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.6), t * 0.86, -0.08);
  twig(cut, Array.from({ length: 9 }, (_, i) => stem(i / 8)), 0.0085);
  const grow = (at: THREE.Vector3, turn: number, size: number) => sprigs.push(new THREE.Matrix4().compose(
    at, new THREE.Quaternion().setFromEuler(new THREE.Euler((random() - 0.5) * 0.5, (random() - 0.5) * 0.9, turn, "ZXY")), new THREE.Vector3(size * (sprigs.length % 2 ? -1 : 1), size, size),
  ));
  for (let i = 0; i < 15; i++) {
    const t = 0.03 + i / 15 * 0.88, side = i % 2 ? 1 : -1;
    grow(stem(t), -side * (0.98 - t * 0.36 + (random() - 0.5) * 0.2), (0.50 * (1 - t) ** 0.62 * Math.min(1, 0.62 + t * 3) + 0.08) * (0.86 + random() * 0.24));
  }
  grow(stem(0.62), 0, 0.36);
  const box = new THREE.Box3(), spray = new THREE.Box3(new THREE.Vector3(-0.45, 0, 0), new THREE.Vector3(0.45, 0.95, 0));
  for (const sprig of sprigs) box.union(spray.clone().applyMatrix4(sprig));
  const fit = Math.min(0.49 / Math.max(box.max.x, -box.min.x), 0.985 / box.max.y), smaller = new THREE.Matrix4().makeScale(fit, fit, 1);
  for (const sprig of sprigs) sprig.premultiply(smaller);
  return { wood: cut.finish().applyMatrix4(smaller), sprigs };
}

/** Needles of a spruce or a fir. */
export const firNeedles = (): Foliage => {
  const looks = Array.from({ length: LOOKS }, (_, look) => look);
  return { ribbed: false, sprigs: looks.map((look) => firSpray(look)), boughs: looks.map(firBranch), depths: [[-0.09, 0.03], [-0.20, -0.02]] };
};
