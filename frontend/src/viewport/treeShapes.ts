import * as THREE from "three";
import { dice } from "./dice";
import { branchesOf, depthIn, growCrown, type Joint, type Mass } from "./foliage/crown";
import type { BroadLeaf } from "./foliage/leafPlans";
import { leaflets } from "./foliage/palms";
import { BOUGH, cellAt, SPRIG } from "./foliage/photograph";
import { habitOf, isNamed, type Habit, type NamedTree } from "./treeHabits";

export { dice };

export type TreeKind = "pine" | "broadleaf" | "palm" | "dead" | "bush" | "scrub" | NamedTree;
/** Kinds with leaves and bark of their own. Bushes borrow them. */
export type LeafKind = "pine" | "palm" | BroadLeaf;
export type BarkKind = "pine" | "broadleaf" | "palm" | "dead" | "oak" | "birch";
/** 0 close by, 1 across a field, 2 far away. */
export type TreeDetail = 0 | 1 | 2;

/**
 * One leafy card of a tree close by, so that leaves with a shape of their own can grow in its place. Its picture's stem
 * starts at `base`. `across`, `way` and `up` are as long as the card, all in shares of the tree's height and width.
 */
export interface SprigPlace {
  base: THREE.Vector3; across: THREE.Vector3; way: THREE.Vector3; up: THREE.Vector3;
  /** Which way the crown faces there, how much light reaches it, its colour next to the tree's own, and which picture it shows. */
  crown: THREE.Vector3; shade: number; tone: [number, number, number]; cell: number; fold: number;
  hinge: THREE.Vector4;
}

export interface TreeShape { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null; sprigs?: SprigPlace[]; /** What hangs in it, in its own colours. */ fruit?: THREE.BufferGeometry }

/** Height and crown width in metres that each kind is drawn for. Shapes are then scaled to 1 by 1. */
export const NATURAL_SIZE: Record<Exclude<TreeKind, NamedTree>, { height: number; width: number }> = {
  pine: { height: 17, width: 5.4 }, broadleaf: { height: 11, width: 7.8 }, palm: { height: 13, width: 4.9 }, dead: { height: 10, width: 6 },
  bush: { height: 1.5, width: 1.9 }, scrub: { height: 0.8, width: 1.1 },
};

/** The same for one of a kind's shapes. A young tree isn't a small old one, so its size is its own. */
export const naturalSize = (kind: TreeKind, variant: number): { height: number; width: number } => isNamed(kind) ? habitOf(kind, variant) : NATURAL_SIZE[kind];

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

/** Where a limb is joined to thicker wood. All that grows on it swings around this place together; `beat` tells it from other limbs. */
export interface Hinge { at: THREE.Vector3; beat: number }

/** Shrinks a shape, the places that its limbs swing around included. */
function resize(geometry: THREE.BufferGeometry, x: number, y: number, z: number) {
  for (const name of ["hinge", "heart"]) {
    const place = geometry.getAttribute(name);
    for (let i = 0; i < (place?.count ?? 0); i++) place.setXYZ(i, place.getX(i) * x, place.getY(i) * y, place.getZ(i) * z);
  }
  return geometry.scale(x, y, z);
}

/**
 * Collects points. `sway` is how far the whole tree carries each one in the wind, `flutter` how
 * loosely it hangs on its twig (0 to 1), `shade` how much light reaches it. Points swing around `hinge`.
 */
export class Sheet {
  hinge: Hinge | null = null;
  /** The middle of the card that is being drawn. A card comes and goes as one: it grows from there, and close by it gives way to leaves with a shape. */
  heart: THREE.Vector3 | null = null;
  readonly sprigs: SprigPlace[] = [];
  private hearts: number[] = [];
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private sway: number[] = [];
  private hinges: number[] = [];
  private index: number[] = [];

  get count() { return this.position.length / 3; }

  point(at: THREE.Vector3, normal: THREE.Vector3, u: number, v: number, shade: number, sway: number, tone: [number, number, number] = [1, 1, 1], flutter = 0) {
    const { at: pivot, beat } = this.hinge ?? { at, beat: 0 };
    this.position.push(at.x, at.y, at.z);
    this.normal.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.color.push(shade * tone[0], shade * tone[1], shade * tone[2]);
    this.sway.push(sway, flutter);
    this.hinges.push(pivot.x, pivot.y, pivot.z, beat);
    if (this.heart) this.hearts.push(...this.heart.toArray());
    return this.count - 1;
  }

  face(...corners: number[]) { this.index.push(...corners); }

  finish({ height, width } = { height: 1, width: 1 }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute("sway", new THREE.Float32BufferAttribute(this.sway, 2));
    geometry.setAttribute("hinge", new THREE.Float32BufferAttribute(this.hinges, 4));
    if (this.hearts.length) geometry.setAttribute("heart", new THREE.Float32BufferAttribute(this.hearts, 3));
    geometry.setIndex(this.index);
    // Normals are scaled back by the same factors when an instance is drawn.
    return resize(geometry, 1 / width, 1 / height, 1 / width);
  }
}

/** How far a picture of bark has come after a stretch of limb: it covers the way round once for each time in `around`. */
const barkStep = (stretch: number, radius: number, around: number) => stretch * around / (TAU * Math.max(0.03, radius));

/** How many pictures of bark stand side by side round wood this thick, so that a limb's bark is about as coarse as its trunk's. */
const barkRound = (radius: number) => Math.max(1, Math.round(radius * 11));

/** A round limb along some points, thinner towards its end, with `around` pictures of bark side by side round it. `ring` is called before each point is drawn. */
export function limb(sheet: Sheet, points: THREE.Vector3[], thick: (t: number) => number, sides: number, swayAt: (y: number) => number, around = 1, ring: (i: number) => void = () => {}) {
  const rings: number[][] = [], last = points.length - 1;
  let along = 0, across = new THREE.Vector3(1, 0, 0);
  points.forEach((point, i) => {
    const way = points[Math.min(last, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    if (Math.abs(way.dot(across)) > 0.95) across = new THREE.Vector3(0, 0, 1);
    const side = across.clone().sub(way.clone().multiplyScalar(way.dot(across))).normalize(), other = way.clone().cross(side);
    across = side;
    const radius = thick(i / last);
    if (i) along += barkStep(point.distanceTo(points[i - 1]), radius, around);
    ring(i);
    rings.push(Array.from({ length: sides + 1 }, (_, k) => {
      const turn = k / sides * TAU, out = side.clone().multiplyScalar(Math.cos(turn)).addScaledVector(other, Math.sin(turn));
      return sheet.point(point.clone().addScaledVector(out, radius), out, k / sides * around, along, 1, swayAt(point.y));
    }));
  });
  for (let i = 0; i < last; i++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
    sheet.face(a, b, c, a, c, d);
  }
}

interface Root { angle: number; size: number; reach: number }

/** Chance for one part of a tree alone, so that the rest of it falls out the same where that part isn't drawn. */
const apart = (random: () => number) => dice(Math.floor(random() * 2 ** 31));

/** Roots around a trunk of this thickness, no two alike and none on top of another. */
function rootsOf(random: () => number, count: number, thick: number): Root[] {
  // The roots of a very thick trunk are thicker too, but not as much, or its foot would be a hill.
  const start = random() * TAU, full = thick * Math.min(1, 0.27 / thick) ** 0.55;
  return Array.from({ length: count }, (_, i) => ({
    angle: start + (i + (random() - 0.5) * 0.55) / count * TAU, size: full * (0.42 + random() * 0.34), reach: full * (3.4 + random() * 3.8),
  }));
}

/**
 * A trunk to stand next to: never quite round, and wide at its foot where its roots leave it.
 * They run over the ground for a while, then sink into it.
 */
function trunk(
  sheet: Sheet, at: (t: number) => THREE.Vector3, thick: (t: number) => number, roots: Root[], [sides, rings]: [number, number],
  swayAt: (y: number) => number, around: number, random: () => number, joint = 1, near = true,
) {
  const [first, second, third] = [random(), random(), random()].map((value) => value * TAU), foot = at(0).y, spread = 0.34 + Math.min(0.3, thick(0)) * 0.9 + Math.max(0, thick(0) - 0.3) * 0.25, between = 0.22 * Math.min(1, 6 / roots.length);
  // Rings lie close together at the foot, where the shape changes most.
  const places = Array.from({ length: rings + 1 }, (_, i) => (i / rings) ** 1.7 * joint);
  if (joint < 1) places.push(1);
  const surface = (t: number, angle: number) => {
    const middle = at(t), up = middle.y - foot, wide = thick(t);
    // Round again at its top, where limbs take over.
    const uneven = 1 - Math.min(1, t / joint) ** 5;
    let out = wide * (1 + uneven * (0.045 * Math.sin(3 * angle + first + up * 0.6) + 0.03 * Math.sin(5 * angle + second - up * 0.9) + 0.02 * Math.sin(2 * angle + third + up * 1.7)));
    for (const root of roots) {
      const away = Math.atan2(Math.sin(angle - root.angle), Math.cos(angle - root.angle));
      out += root.size * (1.5 * Math.exp(-((away / 0.34) ** 2)) + between) * Math.exp(-((up / spread) ** 0.95) * 1.5);
    }
    return middle.add(new THREE.Vector3(Math.cos(angle) * out, 0, Math.sin(angle) * out));
  };
  let along = 0;
  const lines = places.map((t, i) => {
    if (i) along += barkStep(at(t).distanceTo(at(places[i - 1])), thick(t), around);
    return Array.from({ length: sides + 1 }, (_, k) => {
      const angle = k / sides * TAU, point = surface(t, angle), step = 0.004;
      const round = surface(t, angle + 0.02).sub(surface(t, angle - 0.02)), up = surface(Math.min(t > joint ? 1 : joint, t + step), angle).sub(surface(Math.max(0, t - step), angle));
      return sheet.point(point, up.cross(round).normalize(), k / sides * around, along, 1, swayAt(point.y));
    });
  });
  for (let i = 0; i < places.length - 1; i++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [lines[i][k], lines[i][k + 1], lines[i + 1][k + 1], lines[i + 1][k]];
    sheet.face(a, c, b, a, d, c);
  }
  if (near) creep(sheet, roots, thick(0), random);
}

/** Roots from the foot of a trunk of this thickness, over the ground and down into it. */
function creep(sheet: Sheet, roots: Root[], thick: number, random: () => number) {
  for (const { angle, size, reach } of roots) {
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x), bend = (random() - 0.5) * 0.9, wave = random() * TAU;
    const from = thick * 0.7, points = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7, far = from + reach * t;
      const high = lerp(size * 1.25, -size * 1.5, t ** 0.8) + Math.sin(t * 5 + wave) * size * 0.22 * (1 - t);
      return out.clone().multiplyScalar(far).addScaledVector(side, bend * reach * t * t + Math.sin(t * 7 + wave) * size * 0.35 * t).setY(high);
    });
    limb(sheet, points, (t) => size * lerp(0.92, 0.26, t ** 0.8), 8, () => 0);
  }
}

function pine(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.pine, R = width / 2, wood = new Sheet(), leaves = new Sheet();
  const lean = (random() - 0.5) * 0.5, turn = random() * TAU, full = 0.92 + random() * 0.32, bareTo = 0.05 + random() * 0.09;
  const trunkAt = (t: number) => new THREE.Vector3(Math.cos(turn) * lean * t * t, H * t, Math.sin(turn) * lean * t * t);
  const steps = [7, 4, 2][detail];
  const thick = (t: number) => lerp(0.23, 0.02, t ** 0.8), swaying = (y: number) => Math.max(0, y / H) ** 2;
  const feet = apart(random);
  if (detail === 0) trunk(wood, (t) => trunkAt(t * 0.98 - 0.01), thick, rootsOf(feet, 5, 0.23), [16, 18], swaying, 3, feet);
  else limb(wood, Array.from({ length: steps + 1 }, (_, i) => trunkAt(i / steps * 0.97)), (t) => thick(t) + 0.09 * Math.exp(-t * 26), [8, 5, 3][detail], swaying, 3);
  const whorls = [20, 27, 21][detail], normalAt = (at: THREE.Vector3) => new THREE.Vector3(at.x, 0, at.z).normalize().multiplyScalar(0.75).add(new THREE.Vector3(0, 0.62, 0)).normalize();
  for (let i = 0; i < whorls; i++) {
    const t = bareTo + (0.965 - bareTo) * (i / (whorls - 1)) ** 0.92, count = Math.round(lerp([7, 6, 4][detail], [4, 4, 3][detail], t));
    // Fuller in the middle, with a ragged skirt.
    const reach = R * full * Math.min(1.12, (1 - t) ** 0.82 * 1.18 + 0.05) * (t < 0.2 ? lerp(0.72, 1, (t - bareTo) / (0.2 - bareTo + 0.01)) : 1);
    const spin = i * 2.4 + random();
    for (let k = 0; k < count; k++) {
      const angle = spin + (k + (random() - 0.5) * 0.55) / count * TAU, length = Math.max(0.35, reach * (0.74 + random() * 0.44)), out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      // Old branches hang from the trunk and turn up at their ends, young ones reach for the light.
      const pitch = lerp(-0.30, 0.62, t) + (random() - 0.5) * 0.24, flat = new THREE.Vector3(-out.z, 0, out.x), base = trunkAt(t + (random() - 0.5) * 0.02).addScaledVector(out, 0.03);
      const at = (s: number) => base.clone().addScaledVector(out, length * Math.cos(pitch) * s).addScaledVector(UP, length * (Math.sin(pitch) * s + 0.16 * s ** 3 - 0.10 * Math.sin(Math.PI * s)));
      const wayAt = (s: number) => at(Math.min(1, s + 0.05)).sub(at(Math.max(0, s - 0.05))).normalize(), shadeAt = (s: number) => lerp(0.36, 1.05, s ** 0.8) * lerp(0.80, 1.06, t);
      wood.hinge = leaves.hinge = { at: trunkAt(t), beat: random() };
      const spray = (s: number, turn: number, size: number, cell: number, fold: number, roll = 0) => {
        const along = wayAt(s), over = flat.clone().cross(along).normalize(), way = along.multiplyScalar(Math.cos(turn)).addScaledVector(flat, Math.sin(turn)), warm = random();
        way.y -= Math.abs(turn) * 0.16;
        way.normalize();
        const face = over.addScaledVector(flat, roll).add(new THREE.Vector3((random() - 0.5) * 0.4, 0, (random() - 0.5) * 0.4));
        face.addScaledVector(way, -face.dot(way)).normalize();
        frond(leaves, at(s), way, face, size, cell, random() > 0.5, normalAt, shadeAt(Math.min(1, s + 0.35)) * lerp(0.88, 1.08, random()), [0.94 + warm * 0.12, 1, 1.02 - warm * 0.12], (place) => (place.y / H) ** 2, fold);
      };
      if (detail === 2) { spray(0, 0, length * 1.12, BOUGH + k % 2, 0, (k % 2 - 0.5) * 1.5); continue; }
      if (detail === 1) { spray(0, 0, length * 1.08, BOUGH + k % 2, -0.5, (random() - 0.5) * 0.9); continue; }
      // The wood ends inside its last spray.
      const last = Math.max(0.1, 1 - 0.7 / length);
      limb(wood, [0, 0.3, 0.55, 0.8, 1].map((s) => at(s * (last + 0.03))), (s) => lerp(0.012 + length * 0.011, 0.006, s), 3, (y) => (y / H) ** 2);
      const sides = Math.max(1, Math.round(length / 0.30));
      for (let j = 0; j < sides; j++) {
        const s = 0.10 + (j + random() * 0.5) / sides * 0.78, side = j % 2 ? 1 : -1;
        spray(s, side * (0.92 - s * 0.35 + random() * 0.15), Math.max(0.42, Math.min(1.15, length * 0.62) * (1.05 - s * 0.55)) * (0.86 + random() * 0.3), SPRIG + j % 2, -0.5, side * -0.25);
      }
      spray(last, 0, Math.min(0.95, length * 0.8 + 0.2), SPRIG + k % 2, -0.4);
    }
  }
  // The leader at the top.
  leaves.hinge = null;
  for (const roll of [0, Math.PI / 2]) frond(leaves, trunkAt(0.91), UP.clone(), new THREE.Vector3(Math.cos(roll), 0, Math.sin(roll)), H * 0.095, detail ? BOUGH : SPRIG, false, () => new THREE.Vector3(0, 1, 0), 1.0, [1, 1, 1], () => 1, 0);
  return { wood: wood.finish(NATURAL_SIZE.pine), leaves: leaves.finish(NATURAL_SIZE.pine), sprigs: sprigsOf(leaves, NATURAL_SIZE.pine) };
}

function curveOf(from: THREE.Vector3, to: THREE.Vector3, lift: number, wobble: () => number) {
  const middle = from.clone().lerp(to, 0.5);
  middle.y += lift;
  middle.x += wobble(); middle.z += wobble();
  return new THREE.QuadraticBezierCurve3(from, middle, to);
}
const curve = (from: THREE.Vector3, to: THREE.Vector3, lift: number, steps: number, wobble: () => number) => curveOf(from, to, lift, wobble).getPoints(steps);

/**
 * A leafy card, folded along its stem so that it shows leaves from the side too: its edges stand up by `fold`, hang when that is below 0, and 0 makes a flat card of half the triangles. The
 * picture's stem starts at `base` and runs along `way`; `face` is the side the leaves turn to the light.
 */
function frond(sheet: Sheet, base: THREE.Vector3, way: THREE.Vector3, face: THREE.Vector3, size: number, cell: number, mirrored: boolean, normalAt: (at: THREE.Vector3) => THREE.Vector3, shade: number, tone: [number, number, number], swayAt: (at: THREE.Vector3) => number, fold = 0.34, slim = 1) {
  const across = way.clone().cross(face).normalize(), up = across.clone().cross(way).normalize(), rows: number[][] = [];
  sheet.heart = base.clone().addScaledVector(way, size / 2);
  if (cell < BOUGH) {
    const { at: pivot, beat } = sheet.hinge ?? { at: sheet.heart, beat: 0 };
    sheet.sprigs.push({
      base: base.clone(), across: across.clone().multiplyScalar(mirrored ? -size : size), way: way.clone().multiplyScalar(size), up: up.clone().multiplyScalar(size),
      crown: normalAt(sheet.heart), shade, tone, cell, fold, hinge: new THREE.Vector4(pivot.x, pivot.y, pivot.z, beat),
    });
  }
  for (const v of [0, 1]) rows.push((fold ? [-0.5, 0, 0.5] : [-0.5, 0.5]).map((x) => {
    const at = base.clone().addScaledVector(way, size * v).addScaledVector(across, x * size * slim).addScaledVector(up, size * (Math.abs(x) * fold - (fold && v * 0.10)));
    at.y = Math.max(0.05, at.y);
    return sheet.point(at, normalAt(at), ...cellAt(cell, (mirrored ? -x : x) + 0.5, v), shade, swayAt(at), tone, v);
  }));
  for (let k = 0; k < rows[0].length - 1; k++) sheet.face(rows[0][k], rows[0][k + 1], rows[1][k + 1], rows[0][k], rows[1][k + 1], rows[1][k]);
}

/** Where a sprig of leaves grows, which way it points and which way its leaves face. */
interface Sprig { at: THREE.Vector3; way: THREE.Vector3; face: THREE.Vector3; size: number; hinge: Hinge | null; /** One of a row along a shoot that hangs. */ slim?: boolean }

function broadleaf(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.broadleaf, R = width / 2, wood = new Sheet(), leaves = new Sheet();
  const fork = H * (0.24 + random() * 0.08), crown = new THREE.Vector3((random() - 0.5) * 0.5, H * 0.63, (random() - 0.5) * 0.5);
  const tall = H * (0.33 + random() * 0.05), swayAt = (y: number) => (y / H) ** 2;
  const wobble = () => (random() - 0.5) * 0.7;
  const top = new THREE.Vector3(wobble() * 0.6, fork, wobble() * 0.6);
  const stem = curveOf(new THREE.Vector3(0, -0.15, 0), top, 0, () => (random() - 0.5) * 0.3), thick = (t: number) => lerp(0.27, 0.19, t);
  // The limbs start inside its last stretch, and its own end lies inside them.
  const joint = 1 - 0.09 / fork, feet = apart(random);
  if (detail < 2) trunk(wood, (t) => stem.getPoint(t), (t) => thick(t) + 0.001 - 0.04 * Math.max(0, t - joint) / (1 - joint), rootsOf(feet, 6, 0.27), detail ? [14, 6] : [26, 16], swayAt, 4, feet, joint, detail === 0);
  else limb(wood, stem.getPoints(2), (t) => thick(t) + 0.16 * Math.exp(-t * 9), 4, swayAt, 4);
  // The crown is a handful of leafy masses, the way real crowns break up.
  const masses: Mass[] = Array.from({ length: 10 }, (_, i) => {
    const angle = i * 2.4 + random() * 0.8, level = i < 2 ? 0.66 : lerp(-0.60, 0.55, (i - 2) / 7 + (random() - 0.5) * 0.12);
    const out = i < 2 ? 0.20 : Math.sqrt(Math.max(0, 1 - level * level)) * (0.58 + random() * 0.18);
    return { at: new THREE.Vector3(crown.x + Math.cos(angle) * out * R, crown.y + level * tall, crown.z + Math.sin(angle) * out * R), size: R * (0.32 + random() * 0.15) * (level < -0.35 ? 0.84 : 1) };
  });
  // Two to four main limbs rise out of the trunk and lean apart.
  const root = top.clone().addScaledVector(UP, -0.12), main = [0, 5, 7, 9].slice(0, 2 + Math.floor(random() * 2.99)).map((i) => masses[i]);
  const leaders = main.map(({ at }) => {
    const long = root.distanceTo(at) * 0.92, end = root.clone().lerp(at, 0.92), rise = root.clone().addScaledVector(UP, long * 0.42).add(new THREE.Vector3(wobble(), 0, wobble()).multiplyScalar(0.6));
    return new THREE.QuadraticBezierCurve3(root, rise, end).getPoints(Math.round(long / 0.34)).slice(1);
  });
  const joints = growCrown(root, leaders, masses, random, { buds: 380, step: 0.34, reach: 2.2, close: 0.44, stem: [0.185, 0.008] });
  // Limbs swing where they leave the thick wood, and carry all that grows on them.
  const hinges: (Hinge | null)[] = [];
  for (const { parent, thick } of joints) hinges.push(parent < 0 ? null : hinges[parent] ?? (thick < 0.085 ? { at: joints[parent].at, beat: random() } : null));
  branchesOf(joints).forEach((branch, first) => {
    const thick = joints[branch[1]].thick;
    if (first && thick < [0, 0.035, 0.11][detail]) return;
    const path = detail ? branch.filter((_, i) => i % (detail * 3) === 0 || i === branch.length - 1) : branch;
    // The first one goes on from the trunk. Others start no thicker than themselves where they leave their parent.
    const wide = (i: number) => Math.min(thick, joints[path[i]].thick) + (first ? 0 : Math.max(0, 0.19 - thick) * Math.max(0, 1 - i * (detail ? 0.7 : 0.2)));
    limb(wood, path.map((i) => joints[i].at), (t) => wide(Math.round(t * (path.length - 1))), [!first ? 9 : thick > 0.07 ? 7 : thick > 0.03 ? 5 : 3, first ? 3 : 4, 3][detail], swayAt, first ? barkRound(thick) : 4, (i) => { wood.hinge = hinges[path[i]]; });
  });
  dress({ leaves, joints, hinges, masses, crown, R, tall, swayAt, random, detail, size: [0.62, 0.30], open: 0.7, hang: 0.12, most: 6, boughs: [1, 4, 22], bough: [0, 1.6, 2.9] });
  return { wood: wood.finish(NATURAL_SIZE.broadleaf), leaves: leaves.finish(NATURAL_SIZE.broadleaf), sprigs: sprigsOf(leaves, NATURAL_SIZE.broadleaf) };
}

interface Dress {
  leaves: Sheet; joints: Joint[]; hinges: (Hinge | null)[]; masses: Mass[]; crown: THREE.Vector3; R: number; tall: number;
  swayAt: (y: number) => number; random: () => number; detail: TreeDetail;
  /** How large a sprig is, how far it opens from its twig, how much it hangs, and how thick a twig still has some, in twig ends. */
  size: [number, number]; open: number; hang: number; most: number;
  /** How many sprigs one bough stands for at each detail, and how large it is. */
  boughs: [number, number, number]; bough: [number, number, number];
  more?: Sprig[];
}

/** At each detail, how many sprigs of a hanging shoot one card stands for, how long it is next to a bough, and how wide next to its length. */
const SLIM = [{ bunch: 1, long: 1, wide: 1 }, { bunch: 4, long: 1.15, wide: 0.36 }, { bunch: 11, long: 1.1, wide: 0.5 }];

/** Hangs a grown crown with leaves. */
function dress({ leaves, joints, hinges, masses, crown, R, tall, swayAt, random, detail, size, open, hang, most, boughs, bough, more = [] }: Dress) {
  // Sprigs sit on the young wood, turned round it one after the other.
  const sprigs: Sprig[] = [...more], order: number[] = [0];
  while (order.length) {
    const index = order.pop()!, joint = joints[index];
    order.push(...joint.children);
    if (joint.tips > most || joint.parent < 0) continue;
    const along = joint.at.clone().sub(joints[joint.parent].at).normalize(), side = along.clone().cross(Math.abs(along.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), other = along.clone().cross(side);
    const grow = (turn: number, open: number) => {
      const out = side.clone().multiplyScalar(Math.cos(turn)).addScaledVector(other, Math.sin(turn)), way = along.clone().multiplyScalar(Math.cos(open)).addScaledVector(out, Math.sin(open));
      way.y -= hang;
      way.normalize();
      const away = joint.at.clone().sub(crown).divide(new THREE.Vector3(R, tall, R)).normalize();
      const face = away.multiplyScalar(0.75).add(new THREE.Vector3((random() - 0.5) * 1.3, 0.50 + (random() - 0.5) * 0.7, (random() - 0.5) * 1.3));
      face.addScaledVector(way, -face.dot(way));
      if (face.lengthSq() < 0.05) face.copy(out);
      sprigs.push({ at: joint.at.clone().addScaledVector(along, (random() - 0.5) * 0.3), way, face: face.normalize(), size: size[0] + random() * size[1], hinge: hinges[index] });
    };
    const count = joint.tips > 3 ? 2 : 3, first = index * 2.4 + random();
    for (let i = 0; i < count; i++) grow(first + i * Math.PI * 2 / count + (random() - 0.5) * 0.9, open + random() * 0.5);
    if (!joint.children.length) grow(first, random() * 0.3);
  }
  const look = (at: THREE.Vector3) => {
    const whole = at.clone().sub(crown).divide(new THREE.Vector3(R, tall, R)), deep = clamp(Math.max(whole.length(), 1 - Math.max(0, 1.05 - depthIn(masses, at)) * 1.4), 0, 1);
    return lerp(0.40, 1.04, deep ** 1.7) * lerp(0.74, 1.06, clamp(whole.y * 0.5 + 0.55, 0, 1));
  };
  const normalAt = (at: THREE.Vector3) => {
    // A crown is lit mass by mass: each spot faces away from the middle of the mass it belongs to.
    const near = masses.reduce((best, mass) => (at.distanceTo(mass.at) / mass.size < at.distanceTo(best.at) / best.size ? mass : best));
    return at.clone().sub(near.at).normalize().multiplyScalar(0.6).add(at.clone().sub(crown).divide(new THREE.Vector3(R, tall, R)).normalize().multiplyScalar(0.6)).add(new THREE.Vector3(0, 0.25, 0)).normalize();
  };
  // Further away one bough stands for many sprigs that grow beside each other.
  for (let next = 0; next < sprigs.length;) {
    // Shoots that hang stay narrow, or the tree would stop weeping a few steps away.
    const i = next, slim = detail > 0 && Boolean(sprigs[i].slim), bunch = slim ? SLIM[detail].bunch : boughs[detail];
    next += bunch;
    const group = sprigs.slice(i, i + bunch), mean = (pick: (sprig: Sprig) => THREE.Vector3) => group.reduce((sum, sprig) => sum.add(pick(sprig)), new THREE.Vector3());
    const middle = mean(({ at, way, size }) => at.clone().addScaledVector(way, size / 2)).divideScalar(group.length), way = mean((sprig) => sprig.way), face = mean((sprig) => sprig.face);
    if (way.lengthSq() < 0.01) way.copy(group[0].way);
    way.normalize();
    face.addScaledVector(way, -face.dot(way));
    if (face.lengthSq() < 0.01) face.copy(group[0].face).addScaledVector(way, -group[0].face.dot(way));
    // So few boughs are left far away that each has to turn its flat side outwards, or the crown is empty seen from the side.
    if (detail === 2 && !slim) {
      const out = normalAt(middle);
      out.y *= 0.4;
      out.addScaledVector(way, -out.dot(way));
      if (out.lengthSq() > 0.04) face.normalize().multiplyScalar(0.25).add(out.normalize());
    }
    face.normalize();
    const long = (slim ? SLIM[detail].long : 1) * (detail ? bough[detail] * (0.85 + random() * 0.3) * (0.7 + 0.3 * group.length / bunch) : group[0].size), base = middle.clone().addScaledVector(way, -long / 2);
    const warm = random(), light = look(middle) * lerp(0.88, 1.08, random());
    leaves.hinge = group[0].hinge;
    frond(leaves, base, way, face, long, (detail ? BOUGH : SPRIG) + Math.floor(i / bunch) % 2, random() > 0.5, normalAt, light, [0.94 + warm * 0.14, 1, 1.02 - warm * 0.14], (at) => swayAt(at.y), detail === 2 ? 0 : 0.34, slim ? SLIM[detail].wide : 1);
  }
}

/** A tree that grows the way its kind does at its age. */
function named(habit: Habit, random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width, trunk: [foot, neck], masses: plan, grow, sprig, strands, bare = 0, gap = 0 } = habit, R = width / 2, wood = new Sheet(), leaves = new Sheet();
  const of = ([from, more]: [number, number]) => from + random() * more, either = () => random() - 0.5, swayAt = (y: number) => (Math.max(0, y) / H) ** 2;
  const fork = H * of(habit.fork), tall = H * habit.crown[1], crown = new THREE.Vector3(either() * R * 0.14, H * habit.crown[0], either() * R * 0.14);
  // An old trunk leans and bends before it parts, and its crown comes back over its foot.
  const lean = random() * TAU, top = new THREE.Vector3(Math.cos(lean) * habit.bend * 0.5, fork, Math.sin(lean) * habit.bend * 0.5);
  const stem = curveOf(new THREE.Vector3(0, -0.15, 0), top, 0, () => either() * habit.bend), thick = (t: number) => lerp(foot, neck, t ** 0.7);
  const joint = 1 - Math.min(0.3, neck * 0.5 / fork), feet = apart(random), around = Math.max(2, barkRound(foot));
  if (detail < 2) trunk(wood, (t) => stem.getPoint(t), (t) => thick(t) + 0.001 - neck * 0.2 * Math.max(0, t - joint) / (1 - joint), rootsOf(feet, habit.roots, foot), detail ? [14, 6] : [26, 16], swayAt, around, feet, joint, detail === 0);
  else limb(wood, stem.getPoints(2), (t) => thick(t) + foot * 0.6 * Math.exp(-t * 9), 5, swayAt, around);
  // One side of an old crown broke off some winter.
  const lost = random() * TAU, masses: Mass[] = [];
  for (let i = 0; i < plan.count; i++) {
    const level = lerp(...plan.level, (i + 0.5) / plan.count + either() * 0.06), angle = i * 2.4 + random() * 0.7, slim = 1 - plan.slim * Math.max(0, (level + 1) / 2) ** 1.2;
    if (gap && level < 0.2 && Math.abs(Math.atan2(Math.sin(angle - lost), Math.cos(angle - lost))) < gap) continue;
    const out = Math.sqrt(Math.max(0, 1 - Math.abs(level) ** 2.4)) * of(plan.out) * slim;
    masses.push({ at: new THREE.Vector3(crown.x + Math.cos(angle) * out * R, crown.y + level * tall, crown.z + Math.sin(angle) * out * R), size: R * of(plan.size) * lerp(1, slim, 0.7) });
  }
  const root = top.clone().addScaledVector(UP, -neck * 0.4), crooked = () => either() * grow.step * grow.wander * 0.5;
  const lead = (path: THREE.Curve<THREE.Vector3>) => path.getPoints(Math.max(2, Math.round(path.getLength() / grow.step))).slice(1).map((at, i, all) => i === all.length - 1 ? at : at.add(new THREE.Vector3(crooked(), crooked() * 0.5, crooked())));
  const towards = (from: THREE.Vector3, at: THREE.Vector3, up: number) => {
    const rise = from.clone().addScaledVector(UP, from.distanceTo(at) * up).lerp(at, 0.18);
    return lead(new THREE.QuadraticBezierCurve3(from, rise, from.clone().lerp(at, 0.94)));
  };
  let leaders: THREE.Vector3[][], leave: number[] = [];
  if (habit.through !== null) leaders = [lead(curveOf(root, new THREE.Vector3(crown.x, H * habit.through, crown.z), 0, () => either() * habit.bend))];
  else {
    // The trunk goes on to the top and gets thinner, and the main limbs leave it one above the other for masses on all sides.
    const outer = masses.slice(0, -2), every = Math.max(1, Math.floor(outer.length / Math.max(1, habit.limbs - 1))), through = towards(root, masses[masses.length - 1].at, 0.38);
    leave = Array.from({ length: habit.limbs - 1 }, (_, i) => Math.min(through.length - 1, 1 + Math.floor(i * 0.7)));
    leaders = [through, ...leave.map((after, i) => towards(through[after - 1], outer[Math.min(outer.length - 1, i * every + Math.floor(random() * every * 0.6))].at, 0.30))];
  }
  // Limbs that share a trunk are together as thick as it is, or it would be a bottle with twigs in it.
  const fine = habit.through === null ? Math.max(grow.stem[0], neck) : grow.stem[0];
  const joints = growCrown(root, leaders, masses, random, { buds: grow.buds, step: grow.step, reach: grow.step * 6.5, close: grow.step * 1.3, stem: [fine, grow.stem[1]] }, [0, ...leave]);
  const loose = fine * 0.45, hinges: (Hinge | null)[] = [];
  for (const { parent, thick: wide } of joints) hinges.push(parent < 0 ? null : hinges[parent] ?? (wide < loose ? { at: joints[parent].at, beat: random() } : null));
  branchesOf(joints).forEach((branch, first) => {
    const own = joints[branch[1]].thick;
    if (first && own < [0, fine * 0.19, fine * 0.55][detail]) return;
    const path = detail ? branch.filter((_, i) => i % (detail * 3) === 0 || i === branch.length - 1) : branch;
    // The first one goes on from the trunk. A strong limb swells where it leaves its parent, as all of them do that carry much.
    const along = (i: number) => (i === path.length - 1 ? branch.length - 1 : i * (detail ? detail * 3 : 1)), collar = own > fine * 0.3 ? own * 0.4 : 0;
    const wide = (i: number) => Math.min(own, joints[path[i]].thick) + (first ? collar * Math.max(0, 1 - along(i) * 0.6) : Math.max(0, neck * 0.96 - own) * Math.max(0, 1 - along(i) * 0.22));
    limb(wood, path.map((i) => joints[i].at), (t) => wide(Math.round(t * (path.length - 1))), [!first ? 10 : own > fine * 0.4 ? 7 : own > fine * 0.16 ? 5 : 3, first ? 3 : 5, 3][detail], swayAt, first ? barkRound(own) : around, (i) => { wood.hinge = hinges[path[i]]; });
  });
  wood.hinge = null;
  // Dead limbs: bare, broken off at their end, and lower than the leaves around them.
  for (let i = 0; i < bare && detail < 2; i++) {
    const near = joints.filter(({ thick: wide, at }) => wide > fine * 0.3 && at.y > fork * 1.15), from = near[Math.floor(random() * near.length)] ?? joints[0];
    const turn = (gap ? lost : random() * TAU) + either() * 1.6 + i * 1.3, long = R * (0.55 + random() * 0.4), grows = (start: THREE.Vector3, heading: number, rise: number, length: number, wide: number, level: number) => {
      const points = [start.clone()], steps = [6, 3][detail] - level;
      for (let k = 0; k < steps; k++) points.push(points[k].clone().add(new THREE.Vector3(Math.cos(heading) + either() * 0.9, rise + either() * 0.7, Math.sin(heading) + either() * 0.9).normalize().multiplyScalar(length / steps)));
      limb(wood, points, (t) => wide * lerp(1, 0.42, t), Math.max(3, [6, 4][detail] - level), swayAt, 1);
      if (level < 2) for (let k = 2; k < points.length - 1; k += 2) grows(points[k], heading + (k % 4 ? 1 : -1) * (0.6 + random() * 0.5), rise + 0.2, length * 0.45, wide * 0.5, level + 1);
    };
    grows(from.at, turn, 0.25, long, Math.min(from.thick, fine * 0.42), 0);
  }
  // Shoots that hang from the ends of the branches, each a whip with leaves all along it.
  const more: Sprig[] = [];
  if (strands) {
    const ends = joints.map((_, i) => i).filter((i) => joints[i].tips <= 2 && joints[i].parent > 0), rim = ends.filter((i) => Math.hypot(joints[i].at.x - crown.x, joints[i].at.z - crown.z) > R * 0.34);
    for (let i = 0; i < strands.count; i++) {
      const index = (i % 4 ? rim : ends)[Math.floor(random() * (i % 4 ? rim : ends).length)], start = joints[index].at, away = Math.atan2(start.z - crown.z, start.x - crown.x) + either() * 1.1;
      const low = Math.max(Math.min(start.y - 0.3, H * of(strands.low)), start.y - of(strands.long)), out = (0.25 + random() * 0.55) * Math.min(1, R / 4), fall = start.y - low, steps = Math.max(2, Math.round(fall / (sprig.size[0] * 0.62)));
      const at = (t: number) => new THREE.Vector3(start.x + Math.cos(away) * out * (1 - (1 - t) ** 3), start.y + 0.12 * Math.sin(Math.min(1, t * 5) * Math.PI) - fall * t ** 1.15, start.z + Math.sin(away) * out * (1 - (1 - t) ** 3));
      const hinge = { at: start, beat: random() };
      if (detail === 0) { wood.hinge = hinge; limb(wood, Array.from({ length: 5 }, (_, k) => at(k / 4)), (t) => lerp(0.0075, 0.003, t), 3, swayAt); }
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.2) / steps, here = at(t), way = at(Math.min(1, t + 0.06)).sub(here).normalize(), turn = away + either() * 2.6, face = new THREE.Vector3(Math.cos(turn), 0.25, Math.sin(turn));
        face.addScaledVector(way, -face.dot(way)).normalize();
        more.push({ at: here, way, face, size: of(sprig.size), hinge, slim: true });
      }
    }
    wood.hinge = null;
  }
  const scale = (sprig.size[0] + sprig.size[1] / 2) / 0.77;
  dress({ leaves, joints, hinges, masses, crown, R, tall, swayAt, random, detail, size: sprig.size, open: sprig.open, hang: sprig.hang, most: sprig.most, boughs: [1, 4, 22], bough: [0, 1.6 * scale, 2.9 * scale * Math.min(1, R / 2.4)], more });
  return { wood: wood.finish(habit), leaves: leaves.finish(habit), sprigs: sprigsOf(leaves, habit), ...(habit.fruit && detail < 2 ? { fruit: apples(habit, joints, hinges, crown, random, detail) } : {}) };
}

/** Apples that hang under the outer twigs, red where the sun got to them. */
function apples(habit: Habit, joints: Joint[], hinges: (Hinge | null)[], crown: THREE.Vector3, random: () => number, detail: TreeDetail): THREE.BufferGeometry {
  const sheet = new Sheet(), ends = joints.map((_, i) => i).filter((i) => joints[i].tips <= 3 && joints[i].parent > 0), swayAt = (y: number) => (y / habit.height) ** 2, [around, rows] = detail ? [5, 3] : [9, 6];
  for (let i = 0; i < habit.fruit! && ends.length; i++) {
    const index = ends.splice(Math.floor(random() * ends.length), 1)[0], size = 0.036 + random() * 0.012, at = joints[index].at.clone().add(new THREE.Vector3((random() - 0.5) * 0.14, -0.05 - size, (random() - 0.5) * 0.14));
    const sunny = new THREE.Vector3(at.x - crown.x, 0.6, at.z - crown.z).normalize(), ripe = 0.35 + random() * 0.65, lines: number[][] = [];
    sheet.hinge = hinges[index];
    for (let r = 0; r <= rows; r++) {
      const up = Math.cos(r / rows * Math.PI), flat = Math.sin(r / rows * Math.PI);
      lines.push(Array.from({ length: around + 1 }, (_, k) => {
        const turn = k / around * TAU, out = new THREE.Vector3(Math.cos(turn) * flat, up, Math.sin(turn) * flat), dent = 1 - 0.22 * Math.max(0, up) ** 8 - 0.12 * Math.max(0, -up) ** 8;
        const red = clamp(ripe * (0.55 + 0.6 * out.dot(sunny)) + Math.sin(turn * 7) * 0.05, 0, 1);
        return sheet.point(at.clone().add(out.clone().multiply(new THREE.Vector3(1.04, dent, 1.04)).multiplyScalar(size)), out, k / around, r / rows, 1, swayAt(at.y), [lerp(0.42, 0.52, red), lerp(0.40, 0.022, red), lerp(0.05, 0.018, red)]);
      }));
    }
    for (let r = 0; r < rows; r++) for (let k = 0; k < around; k++) sheet.face(lines[r][k], lines[r][k + 1], lines[r + 1][k + 1], lines[r][k], lines[r + 1][k + 1], lines[r + 1][k]);
  }
  return sheet.finish(habit);
}

function palm(random: () => number, detail: TreeDetail, variant: number): TreeShape {
  const { height: H, width } = NATURAL_SIZE.palm, wood = new Sheet(), leaves = new Sheet();
  // Fan palms are the low, stout ones: a thick straight trunk under wide leaves.
  const fan = variant % 5 === 3, lean = (0.5 + random() * 1.5) * (fan ? 0.35 : 1), turn = random() * TAU, head = H * 0.82, swayAt = (y: number) => (y / H) ** 2;
  const trunkAt = (t: number) => new THREE.Vector3(Math.cos(turn) * lean * t ** 1.8, -0.2 + (head + 0.2) * t, Math.sin(turn) * lean * t ** 1.8);
  const steps = [9, 5, 3][detail];
  // As measured on coconut palms (Little and Skolmen, Common Forest Trees of Hawaii): 0.4 to 0.5 m across at the foot, 0.2 to 0.3 m over it, leaves of 3.7 to 6 m.
  const thick = (t: number) => (lerp(0.15, 0.115, t) + 0.09 * Math.exp(-t * 14) + 0.05 * ease(t, 0.93, 1)) * (fan ? 1.7 : 1);
  if (detail === 0) trunk(wood, trunkAt, thick, [], [16, 24], swayAt, 1, random);
  else limb(wood, Array.from({ length: steps + 1 }, (_, i) => trunkAt(i / steps)), (t) => thick(t) + 0.07 * Math.exp(-t * 14), [9, 6, 4][detail], swayAt);
  const top = trunkAt(1), sway = swayAt(top.y);
  /** A narrow strip of the pictured stem, for the stems of fronds. */
  const stem = (points: THREE.Vector3[], side: THREE.Vector3, wide: number, tone: [number, number, number], shade: number) => {
    let before: number[] | null = null;
    points.forEach((point, i) => {
      const t = i / (points.length - 1), way = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize(), up = side.clone().cross(way).normalize();
      if (up.y < 0) up.negate();
      const row = [-1, 0, 1].map((x) => leaves.point(point.clone().addScaledVector(side, x * wide * (1 - t * 0.7)).addScaledVector(up, x ? 0 : wide * 0.8 * (1 - t * 0.7)), up.clone().addScaledVector(side, x * 0.6).normalize(), ...cellAt(BOUGH, 0.5 + x * 0.008, 0.04 + t * 0.05), shade, sway, tone, t * 0.3));
      if (before) for (const k of [0, 1]) leaves.face(before[k], before[k + 1], row[k + 1], before[k], row[k + 1], row[k]);
      before = row;
    });
  };
  const fronds = fan ? [30, 22, 16][detail] : [28, 20, 12][detail], joints = [9, 5, 2][detail];
  for (let i = 0; i < fronds; i++) {
    const age = i / (fronds - 1), angle = i * 2.4 + random() * 0.35, out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), side = new THREE.Vector3(-out.z, 0, out.x);
    // Young fronds stand up, old ones hang and turn brown.
    const dry = age > (fan ? 0.70 : 0.86), tone: [number, number, number] = dry ? [1.85, 0.56, 1.10] : [1, 1, 1];
    let pitch = lerp(1.30, fan ? -1.15 : -0.50, age ** 0.85) + (random() - 0.5) * 0.18;
    leaves.hinge = { at: top, beat: random() };
    const at = top.clone().addScaledVector(out, 0.06), length = fan ? lerp(1.15, 1.75, random()) * (detail === 2 ? 0.55 : 1) : width * (0.80 + random() * 0.17) * lerp(0.78, 1, Math.min(1, age * 2.2));
    const line = [at.clone()], ways: THREE.Vector3[] = [], bend = (fan ? 0.5 : lerp(1.25, 1.70, age)) / joints;
    for (let j = 0; j <= joints; j++) {
      const way = out.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
      ways.push(way);
      if (j < joints) line.push(at.addScaledVector(way, length / joints).clone());
      pitch -= bend * (0.45 + j / joints);
    }
    const overAt = (j: number) => { const over = side.clone().cross(ways[j]); return over.y < 0 && ways[j].y > -0.98 ? over.negate() : over; };
    const lit = (t: number) => lerp(0.55, 1.04, Math.min(1, t * 2.4)) * lerp(1.05, 0.72, age);
    if (fan) {
      if (detail < 2) stem(line, side, 0.024, tone, lit(0.6));
      // A round leaf that is folded along its middle and hangs at its edges.
      const way = ways[joints], over = overAt(joints), size = 2.15 * (0.85 + random() * 0.3), start = line[joints].clone().addScaledVector(way, -size * 0.24), columns = [6, 4, 2][detail], rows = [3, 2, 1][detail], hang = dry ? 0.5 : 0.24;
      let before: number[] | null = null;
      for (let r = 0; r <= rows; r++) {
        const v = r / rows, row = Array.from({ length: columns + 1 }, (_, c) => {
          const x = c / columns * 2 - 1, far = Math.hypot(x, Math.max(0, v - 0.26) * 1.3), place = start.clone().addScaledVector(way, size * v).addScaledVector(side, x * size / 2).addScaledVector(over, Math.abs(x) * size * 0.16);
          place.y -= far * far * size * hang;
          return leaves.point(place, over.clone().addScaledVector(side, x * 0.5).add(new THREE.Vector3(0, 0.3, 0)).normalize(), ...cellAt((detail ? BOUGH : SPRIG) + 1, x / 2 + 0.5, v), lit(1), sway, tone, far * 0.7);
        });
        if (before) for (let c = 0; c < columns; c++) leaves.face(before[c], before[c + 1], row[c + 1], before[c], row[c + 1], row[c]);
        before = row;
      }
      continue;
    }
    if (detail === 0) {
      // Every leaflet is a leaf of its own: folded, hanging at its tip, and moved by the wind on its own.
      stem(line, side, 0.030, tone, lit(0.5));
      for (const leaflet of leaflets(84)) {
        const j = Math.min(joints - 0.001, leaflet.at * joints), k = Math.floor(j), foot = line[k].clone().lerp(line[k + 1], j - k), along = ways[k], over = overAt(k), open = leaflet.open + (random() - 0.5) * 0.16;
        const way = along.clone().multiplyScalar(Math.cos(open)).addScaledVector(side, leaflet.side * Math.sin(open)).addScaledVector(over, 0.22 + random() * 0.16).normalize(), across = along.clone().multiplyScalar(-Math.sin(open)).addScaledVector(side, leaflet.side * Math.cos(open)).normalize();
        const long = leaflet.long * length * (0.88 + random() * 0.24), wide = 0.026, shade = lit(leaflet.at) * lerp(0.86, 1.10, random()), normal = over.clone().addScaledVector(side, leaflet.side * 0.25).add(new THREE.Vector3(0, 0.3, 0)).normalize();
        const corner = (t: number, x: number) => {
          const place = foot.clone().addScaledVector(way, long * t).addScaledVector(across, x * wide * (t > 0.9 ? 0 : t > 0.2 ? 1 : 0.6)).addScaledVector(over, Math.abs(x) * wide * 0.6);
          place.y -= long * t * t * (dry ? 0.75 : 0.42);
          return leaves.point(place, normal.clone().addScaledVector(across, x * 0.4).normalize(), ...cellAt(SPRIG, 0.5 + x * 0.24, 0.12 + t * 0.60), shade * lerp(0.86, 1.06, t), sway, tone, t);
        };
        const rows = [0, 0.5].map((t) => [-1, 0, 1].map((x) => corner(t, x))), tip = corner(1, 0);
        for (const c of [0, 1]) { leaves.face(rows[0][c], rows[0][c + 1], rows[1][c + 1], rows[0][c], rows[1][c + 1], rows[1][c]); leaves.face(rows[1][c], rows[1][c + 1], tip); }
      }
      continue;
    }
    let before: number[] | null = null;
    line.forEach((point, j) => {
      const t = j / joints, over = overAt(j), breadth = [0, 0.62, 0.80][detail];
      const row = [-1, 0, 1].map((x) => leaves.point(point.clone().addScaledVector(side, x * breadth).addScaledVector(over, -Math.abs(x) * breadth * lerp(0.15, 0.70, t)),
        over.clone().multiplyScalar(0.8).addScaledVector(side, x * 0.35).add(new THREE.Vector3(0, 0.3, 0)).normalize(), ...cellAt(BOUGH, x / 2 + 0.5, t), lit(t), sway, tone, t * 0.5));
      if (before) for (const k of [0, 1]) leaves.face(before[k], before[k + 1], row[k + 1], before[k], row[k + 1], row[k]);
      before = row;
    });
  }
  // Stubs of old fronds under the crown.
  if (detail === 0) for (let i = 0; i < 16; i++) {
    const angle = i * 2.4, t = 0.915 + i / 16 * 0.075, out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)), foot = trunkAt(t).addScaledVector(out, 0.10);
    limb(wood, [foot, foot.clone().addScaledVector(out, 0.13).add(new THREE.Vector3(0, 0.20, 0))], (s) => lerp(0.055, 0.022, s), 4, swayAt);
  }
  if (detail === 0 && !fan) for (let i = 0; i < 5; i++) {
    const angle = i / 5 * TAU + random(), centre = top.clone().add(new THREE.Vector3(Math.cos(angle) * 0.22, -0.2 - random() * 0.12, Math.sin(angle) * 0.22));
    limb(wood, [0.13, 0.08, 0, -0.08, -0.13].map((y) => centre.clone().add(new THREE.Vector3(0, y, 0))), (t) => 0.125 * Math.sqrt(Math.max(0.02, 1 - (t * 2 - 1) ** 2)), 7, swayAt);
  }
  return { wood: wood.finish(NATURAL_SIZE.palm), leaves: leaves.finish(NATURAL_SIZE.palm) };
}

const ease = (value: number, from: number, to: number) => THREE.MathUtils.smoothstep(value, from, to);

function dead(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.dead, wood = new Sheet(), deepest = [4, 3, 2][detail], swayAt = (y: number) => clamp(y / H, 0, 1) ** 2 * 0.5;
  // Every branch has its own chance, or a branch that is left out far away would change all the others.
  const grow = (from: THREE.Vector3, way: THREE.Vector3, length: number, thick: number, level: number, random: () => number, hinge: Hinge | null = null) => {
    wood.hinge = hinge;
    const finest = Math.max(1, 5 - level), steps = Math.max(1, [5, 3, 2][detail] - level), heading = way.clone(), path = [from.clone()];
    for (let i = 0; i < finest; i++) {
      heading.add(new THREE.Vector3(random() - 0.5, (random() - 0.4) * 0.5, random() - 0.5).multiplyScalar(0.42)).normalize();
      path.push(path[i].clone().addScaledVector(heading, length / finest));
    }
    const points = Array.from({ length: steps + 1 }, (_, i) => path[Math.round(i / steps * finest)]);
    const end = level === deepest ? 0.12 : 0.55;
    limb(wood, points, (t) => thick * lerp(1, end, t) + (level ? 0 : 0.14 * Math.exp(-t * 11)), Math.max(3, [8, 5, 4][detail] - level), swayAt);
    if (level === deepest) return;
    const forks = level === 0 ? 5 : 3;
    for (let k = 0; k < forks; k++) {
      const t = level === 0 ? 0.45 + 0.55 * (k + 1) / forks : 0.4 + 0.6 * (k + 1) / forks, start = path[Math.min(finest, Math.max(1, Math.round(t * finest)))];
      const angle = k * 2.4 + random() * 1.4, away = new THREE.Vector3(Math.cos(angle), lerp(0.25, 0.75, random()), Math.sin(angle));
      grow(start, heading.clone().multiplyScalar(0.5).add(away).normalize(), length * lerp(0.42, 0.66, random()), thick * lerp(0.4, 0.55, random()), level + 1, apart(random), hinge ?? { at: start, beat: random() });
    }
  };
  const feet = apart(random);
  if (detail === 0) creep(wood, rootsOf(feet, 6, 0.21), 0.26, feet);
  grow(new THREE.Vector3(0, -0.15, 0), new THREE.Vector3((random() - 0.5) * 0.25, 1, (random() - 0.5) * 0.25), H * 0.56, 0.24, 0, random);
  // Fit it to its size, however its limbs fell out.
  const geometry = wood.finish(NATURAL_SIZE.dead);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3, across = Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z);
  resize(geometry, 0.5 / across, 1 / box.max.y, 0.5 / across);
  void width;
  return { wood: geometry, leaves: null };
}

/** Many thin stems from one root with leaves from the ground up. `airy` ones show their stems. */
function shrub(size: { height: number; width: number }, airy: boolean) {
  return (random: () => number, detail: TreeDetail): TreeShape => {
    const { height: H, width } = size, R = width / 2, wood = new Sheet(), leaves = new Sheet(), swayAt = (y: number) => clamp(y / H, 0, 1) * 0.5;
    const stems = airy ? 11 : 9, each = airy ? [7, 3, 1][detail] : [15, 6, 2][detail], big = (airy ? 0.34 : 0.56) * [1, 1.5, 2.5][detail];
    for (let i = 0; i < stems; i++) {
      const angle = i * 2.4 + random() * 0.7, wide = Math.sqrt((i + 0.4) / stems) * (0.72 + random() * 0.5), tall = H * lerp(1, 0.5, wide ** 2) * (0.62 + random() * 0.46);
      const tip = new THREE.Vector3(Math.cos(angle) * wide * R * 0.8, tall * 0.86, Math.sin(angle) * wide * R * 0.8);
      const path = curve(new THREE.Vector3(Math.cos(angle) * 0.05, -0.06, Math.sin(angle) * 0.05), tip, tall * 0.16, [4, 2, 1][detail], () => (random() - 0.5) * 0.12);
      wood.hinge = leaves.hinge = { at: path[0], beat: random() };
      if (detail < 2 || airy) limb(wood, path, (t) => lerp(airy ? 0.014 : 0.02, 0.005, t), [5, 3, 3][detail], swayAt);
      for (let k = 0; k < each; k++) {
        const t = lerp(airy ? 0.45 : 0.22, 1, (k + random()) / each), at = path[Math.min(path.length - 1, Math.floor(t * (path.length - 1)))].clone()
          .lerp(path[Math.min(path.length - 1, Math.floor(t * (path.length - 1)) + 1)], (t * (path.length - 1)) % 1);
        at.add(new THREE.Vector3(random() - 0.5, (random() - 0.4) * 0.6, random() - 0.5).multiplyScalar(R * 0.42));
        at.y = Math.max(0.1, at.y);
        const out = at.clone().sub(new THREE.Vector3(0, H * 0.3, 0)).divide(new THREE.Vector3(R, H * 0.7, R)), deep = clamp(out.length(), 0, 1);
        const normal = out.clone().normalize().multiplyScalar(0.8).add(new THREE.Vector3(0, 0.4, 0)).normalize();
        const facing = out.clone().normalize().add(new THREE.Vector3(random() - 0.5, random() * 0.9, random() - 0.5).multiplyScalar(1.3)).normalize();
        const side = facing.clone().cross(Math.abs(facing.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), roll = random() * TAU;
        const across = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(facing.clone().cross(side), Math.sin(roll)), way = facing.clone().cross(across).normalize();
        const wide2 = big * (0.75 + random() * 0.5), lit = lerp(0.5, 1.05, deep ** 1.2) * lerp(0.66, 1.1, clamp(at.y / H, 0, 1)) * lerp(0.86, 1.1, random());
        frond(leaves, at.clone().addScaledVector(way, -wide2 / 2), way, facing, wide2, (detail ? BOUGH : SPRIG) + k % 2, random() > 0.5, () => normal, lit, [1, 1, 1], () => swayAt(at.y));
      }
    }
    return { wood: wood.finish(size), leaves: leaves.finish(size), sprigs: sprigsOf(leaves, size) };
  };
}
const bush = shrub(NATURAL_SIZE.bush, false), scrub = shrub(NATURAL_SIZE.scrub, true);

/** One of the kind's shapes, one metre tall and wide. The same number always gives the same tree. */
export function treeShape(kind: TreeKind, variant: number, detail: TreeDetail): TreeShape {
  const random = dice(variant * 7919 + kind.length * 104729 + 17);
  return isNamed(kind) ? named(habitOf(kind, variant), random, detail) : { pine, broadleaf, palm, dead, bush, scrub }[kind](random, detail, variant);
}

/** The places of a tree's sprigs, for a shape of one by one. */
function sprigsOf(sheet: Sheet, { height, width }: { height: number; width: number }): SprigPlace[] {
  const small = (place: THREE.Vector3) => place.set(place.x / width, place.y / height, place.z / width);
  for (const sprig of sheet.sprigs) {
    for (const place of [sprig.base, sprig.across, sprig.way, sprig.up]) small(place);
    sprig.hinge.set(sprig.hinge.x / width, sprig.hinge.y / height, sprig.hinge.z / width, sprig.hinge.w);
  }
  return sheet.sprigs;
}
