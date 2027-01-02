import * as THREE from "three";
import { dice } from "../dice";
import { LEAVES, outline, type BroadLeaf, type LeafPlan } from "./leafPlans";
import { Cut, LOOKS, twig, type Foliage } from "./photograph";

const ACROSS = [-1, -0.55, 0, 0.55, 1];
/** A leaf that stands in the world has few corners. It is as wide all along, and what draws it cuts it to its shape. */
const SPARE_ACROSS = [-1, 0, 1], SPARE_ALONG = 3;
/** How much smaller each sprig is made to fit its picture. Its spare twin follows it, so that it lies on that picture leaf by leaf. */
const FITS = new Map<string, number>();

/** One leaf: folded along its middle, wavy at its edge and bent down at its tip. */
function leaf(cut: Cut, plan: LeafPlan, base: THREE.Vector3, way: THREE.Vector3, face: THREE.Vector3, long: number, wide: number, random: () => number, spare = false) {
  const side = way.clone().cross(face).normalize(), up = side.clone().cross(way).normalize();
  const light = 0.62 + random() * 0.42, warm = random(), fold = 0.18 + random() * 0.30, bend = 0.10 + random() * 0.38, wave = random() * 6;
  let before: number[] | null = null;
  const steps = spare ? SPARE_ALONG : plan.along;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, half = wide / 2 * (spare ? 1 : outline(plan, t));
    const row = (spare ? SPARE_ACROSS : ACROSS).map((x) => {
      const lift = Math.abs(x) * half * fold - bend * long * t * t + Math.sin(t * 9 + wave + x * 1.5) * Math.abs(x) * long * 0.018;
      return cut.point(base.clone().addScaledVector(way, long * t * (1 - bend * 0.18 * t)).addScaledVector(side, x * half).addScaledVector(up, lift), way, x, t, light, warm);
    });
    if (before) cut.join(before, row);
    before = row;
  }
}

/** Leaves on both sides of a twig, from `from` on, with one at its end. */
function leaves(cut: Cut, plan: LeafPlan, at: (t: number) => THREE.Vector3, [count, from, size]: LeafPlan["leaves"], first: number, random: () => number, spare: boolean) {
  for (let i = 0; i < count; i++) {
    const t = from + (1 - from) * (i / (count - 1)), here = at(t), way = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02))).normalize();
    const turn = i === count - 1 ? (random() - 0.5) * 0.5 : ((i + first) % 2 ? 1 : -1) * (plan.turn + random() * 0.55);
    way.applyAxisAngle(new THREE.Vector3(0, 0, 1), turn).add(new THREE.Vector3(0, -plan.hang, (random() - 0.45) * 0.9)).normalize();
    // Most leaves show their face, but each one is turned its own way.
    const face = new THREE.Vector3((random() - 0.5) * 1.3, (random() - 0.35) * 1.1, 1).normalize(), long = size * (0.78 + random() * 0.44);
    const base = here.clone().addScaledVector(way, long * plan.stalk);
    if (!spare) twig(cut, [here, base], 0.0028);
    leaf(cut, plan, base, way, face, long, long * (plan.wide[0] + random() * plan.wide[1]), random, spare);
  }
}

/** A sprig from (0, 0) upwards, one tall and at most one wide: a stem with side shoots, and leaves on all of them. A `spare` one has the same leaves with few corners. */
export function sprigShape(look: number, spare = false, kind: BroadLeaf = "broadleaf"): THREE.BufferGeometry {
  const plan = LEAVES[kind], gap = 0.828 / plan.shoots, own = `${kind}-${look}`;
  const cut = new Cut(), random = dice(977 + look * 31), lean = (random() - 0.5) * 0.16;
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.6), t * 0.84, Math.sin(t * 3) * 0.05);
  const steps = spare ? 3 : 8;
  twig(cut, Array.from({ length: steps + 1 }, (_, i) => stem(i / steps)), 0.0085);
  for (let shoot = 0; shoot < plan.shoots; shoot++) {
    const t = 0.10 + shoot * gap, side = shoot % 2 ? 1 : -1, from = stem(t), long = (0.47 - Math.abs(t - 0.30) * 0.42) * (0.86 + random() * 0.24) * plan.reach * (plan.ragged ? 1 - random() * plan.ragged : 1), angle = plan.open + random() * 0.25 - t * 0.5;
    const away = new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), (random() - 0.5) * 0.9), bow = side * -0.08;
    const at = (s: number) => from.clone().addScaledVector(away, long * s).add(new THREE.Vector3(bow * s * s, 0.05 * s * s, 0));
    twig(cut, (spare ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map(at), 0.0048);
    leaves(cut, plan, at, plan.leaves, shoot, random, spare);
  }
  leaves(cut, plan, stem, plan.stem, 0, random, spare);
  const geometry = cut.finish();
  if (!spare) {
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox as THREE.Box3;
    FITS.set(own, Math.min(0.485 / Math.max(max.x, -min.x), 0.985 / max.y));
  } else if (!FITS.has(own)) sprigShape(look, false, kind);
  const fit = FITS.get(own)!;
  return geometry.scale(fit, fit, fit);
}

/** Where the sprigs of a bough grow, in a square of one by one whose lower middle is (0, 0), and the branch that carries them. */
function boughShape(look: number): { wood: THREE.BufferGeometry; sprigs: THREE.Matrix4[] } {
  const cut = new Cut(), random = dice(411 + look * 57), lean = (random() - 0.5) * 0.2, sprigs: THREE.Matrix4[] = [], size = 0.40;
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.4), t * 0.66, -0.12 + Math.sin(t * 2.6) * 0.08);
  const grow = (at: THREE.Vector3, turn: number) => {
    const tilt = new THREE.Euler((random() - 0.5) * 0.9, (random() - 0.5) * 1.3, turn, "ZXY"), scale = size * (0.82 + random() * 0.3);
    // Every other one is mirrored, so that the same sprig doesn't show twice.
    sprigs.push(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(scale * (sprigs.length % 2 ? -1 : 1), scale, scale)));
  };
  twig(cut, Array.from({ length: 9 }, (_, i) => stem(i / 8)), 0.0095);
  for (let shoot = 0; shoot < 8; shoot++) {
    const t = 0.10 + shoot * 0.108, side = shoot % 2 ? 1 : -1, from = stem(t), long = (0.34 - Math.abs(t - 0.35) * 0.26) * (0.85 + random() * 0.3), angle = 1.12 + random() * 0.3 - t * 0.45;
    const away = new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), (random() - 0.35) * 0.9), at = (s: number) => from.clone().addScaledVector(away, long * s);
    twig(cut, [0, 0.33, 0.66, 1].map(at), 0.0052);
    for (const s of [0.25, 0.62, 0.95]) grow(at(s), -side * (angle * (0.35 + random() * 0.75)) + (random() - 0.5) * 0.5);
  }
  for (const t of [0.45, 0.7, 1]) grow(stem(t), (random() - 0.5) * 0.7);
  // Keep all of it inside the square.
  const box = new THREE.Box3(), leafy = new THREE.Box3(new THREE.Vector3(-0.40, 0, 0), new THREE.Vector3(0.40, 0.94, 0));
  for (const sprig of sprigs) box.union(leafy.clone().applyMatrix4(sprig));
  const fit = Math.min(0.49 / Math.max(box.max.x, -box.min.x), 0.985 / box.max.y), smaller = new THREE.Matrix4().makeScale(fit, fit, 1);
  for (const sprig of sprigs) sprig.premultiply(smaller);
  return { wood: cut.finish().applyMatrix4(smaller), sprigs };
}

/** Leaves of a broadleaf tree, like those of an elm or a hornbeam where its kind isn't named. */
export const broadLeaves = (kind: BroadLeaf = "broadleaf") => (): Foliage => {
  const looks = Array.from({ length: LOOKS }, (_, look) => look);
  return { ribbed: true, teeth: LEAVES[kind].teeth, sprigs: looks.map((look) => sprigShape(look, false, kind)), boughs: looks.map(boughShape), depths: [[-0.16, 0.10], [-0.24, 0.10]] };
};
