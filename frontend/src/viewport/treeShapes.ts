import * as THREE from "three";

export type TreeKind = "pine" | "broadleaf" | "palm" | "dead" | "bush" | "scrub";
/** Kinds with leaves and bark of their own. Bushes borrow them. */
export type LeafKind = "pine" | "broadleaf" | "palm";
export type BarkKind = LeafKind | "dead";
/** 0 close by, 1 across a field, 2 far away. */
export type TreeDetail = 0 | 1 | 2;

export interface TreeShape { wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null }

/** Height and crown width in metres that each kind is drawn for. Shapes are then scaled to 1 by 1. */
export const NATURAL_SIZE: Record<TreeKind, { height: number; width: number }> = {
  pine: { height: 17, width: 5.4 }, broadleaf: { height: 11, width: 7.8 }, palm: { height: 13, width: 4.9 }, dead: { height: 10, width: 6 },
  bush: { height: 1.5, width: 1.9 }, scrub: { height: 0.8, width: 1.1 },
};

const TAU = Math.PI * 2, UP = new THREE.Vector3(0, 1, 0);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;

export function dice(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collects points; `sway` is how far wind moves each one, `shade` how much light reaches it. */
export class Sheet {
  private position: number[] = [];
  private normal: number[] = [];
  private uv: number[] = [];
  private color: number[] = [];
  private sway: number[] = [];
  private index: number[] = [];

  get count() { return this.position.length / 3; }

  point(at: THREE.Vector3, normal: THREE.Vector3, u: number, v: number, shade: number, sway: number, tone: [number, number, number] = [1, 1, 1]) {
    this.position.push(at.x, at.y, at.z);
    this.normal.push(normal.x, normal.y, normal.z);
    this.uv.push(u, v);
    this.color.push(shade * tone[0], shade * tone[1], shade * tone[2]);
    this.sway.push(sway);
    return this.count - 1;
  }

  face(...corners: number[]) { this.index.push(...corners); }

  finish({ height, width } = { height: 1, width: 1 }) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.color, 3));
    geometry.setAttribute("sway", new THREE.Float32BufferAttribute(this.sway, 1));
    geometry.setIndex(this.index);
    // Normals are scaled back by the same factors when an instance is drawn.
    geometry.scale(1 / width, 1 / height, 1 / width);
    return geometry;
  }
}

/** How far a picture of bark has come after a stretch of limb: it covers the way round once for each time in `around`. */
const barkStep = (stretch: number, radius: number, around: number) => stretch * around / (TAU * Math.max(0.03, radius));

/** A round limb along some points, thinner towards its end, with `around` pictures of bark side by side round it. */
export function limb(sheet: Sheet, points: THREE.Vector3[], thick: (t: number) => number, sides: number, swayAt: (y: number) => number, around = 1) {
  const rings: number[][] = [], last = points.length - 1;
  let along = 0, across = new THREE.Vector3(1, 0, 0);
  points.forEach((point, i) => {
    const way = points[Math.min(last, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
    if (Math.abs(way.dot(across)) > 0.95) across = new THREE.Vector3(0, 0, 1);
    const side = across.clone().sub(way.clone().multiplyScalar(way.dot(across))).normalize(), other = way.clone().cross(side);
    across = side;
    const radius = thick(i / last);
    if (i) along += barkStep(point.distanceTo(points[i - 1]), radius, around);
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

/** Roots around a trunk of this thickness, no two alike and none on top of another. */
function rootsOf(random: () => number, count: number, thick: number): Root[] {
  const start = random() * TAU;
  return Array.from({ length: count }, (_, i) => ({
    angle: start + (i + (random() - 0.5) * 0.55) / count * TAU, size: thick * (0.42 + random() * 0.34), reach: thick * (3.4 + random() * 3.8),
  }));
}

/**
 * A trunk to stand next to: never quite round, and wide at its foot where its roots leave it.
 * They run over the ground for a while, then sink into it.
 */
function trunk(
  sheet: Sheet, at: (t: number) => THREE.Vector3, thick: (t: number) => number, roots: Root[], [sides, rings]: [number, number],
  swayAt: (y: number) => number, around: number, random: () => number,
) {
  const [first, second, third] = [random(), random(), random()].map((value) => value * TAU), foot = at(0).y, spread = 0.34 + thick(0) * 0.9;
  // Rings lie close together at the foot, where the shape changes most.
  const places = Array.from({ length: rings + 1 }, (_, i) => (i / rings) ** 1.7);
  const surface = (t: number, angle: number) => {
    const middle = at(t), up = middle.y - foot, wide = thick(t);
    let out = wide * (1 + 0.045 * Math.sin(3 * angle + first + up * 0.6) + 0.03 * Math.sin(5 * angle + second - up * 0.9) + 0.02 * Math.sin(2 * angle + third + up * 1.7));
    for (const root of roots) {
      const away = Math.atan2(Math.sin(angle - root.angle), Math.cos(angle - root.angle));
      out += root.size * (1.5 * Math.exp(-((away / 0.34) ** 2)) + 0.22) * Math.exp(-((up / spread) ** 0.95) * 1.5);
    }
    return middle.add(new THREE.Vector3(Math.cos(angle) * out, 0, Math.sin(angle) * out));
  };
  let along = 0;
  const lines = places.map((t, i) => {
    if (i) along += barkStep(at(t).distanceTo(at(places[i - 1])), thick(t), around);
    return Array.from({ length: sides + 1 }, (_, k) => {
      const angle = k / sides * TAU, point = surface(t, angle), step = 0.004;
      const round = surface(t, angle + 0.02).sub(surface(t, angle - 0.02)), up = surface(Math.min(1, t + step), angle).sub(surface(Math.max(0, t - step), angle));
      return sheet.point(point, up.cross(round).normalize(), k / sides * around, along, 1, swayAt(point.y));
    });
  });
  for (let i = 0; i < rings; i++) for (let k = 0; k < sides; k++) {
    const [a, b, c, d] = [lines[i][k], lines[i][k + 1], lines[i + 1][k + 1], lines[i + 1][k]];
    sheet.face(a, c, b, a, d, c);
  }
  creep(sheet, roots, thick(0), random);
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

/** A leafy strip from its stem outwards. The picture's stem is at v = 0. */
function spray(
  sheet: Sheet, base: THREE.Vector3, way: THREE.Vector3, across: THREE.Vector3, length: number, width: number, joints: number,
  droop: number, normalAt: (at: THREE.Vector3) => THREE.Vector3, shadeAt: (t: number) => number, sway: (t: number) => number,
) {
  let previous: [number, number] | null = null;
  for (let i = 0; i <= joints; i++) {
    const t = i / joints, middle = base.clone().addScaledVector(way, length * t);
    middle.y -= droop * length * t * t;
    const pair = [-0.5, 0.5].map((side) => {
      const at = middle.clone().addScaledVector(across, side * width);
      at.y = Math.max(0.05, at.y);
      return sheet.point(at, normalAt(at), side + 0.5, t, shadeAt(t), sway(t));
    }) as [number, number];
    if (previous) sheet.face(previous[0], previous[1], pair[1], previous[0], pair[1], pair[0]);
    previous = pair;
  }
}

function pine(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.pine, R = width / 2, wood = new Sheet(), leaves = new Sheet();
  const lean = (random() - 0.5) * 0.5, turn = random() * TAU, full = 0.92 + random() * 0.32, bareTo = 0.05 + random() * 0.09;
  const trunkAt = (t: number) => new THREE.Vector3(Math.cos(turn) * lean * t * t, H * t, Math.sin(turn) * lean * t * t);
  const steps = [7, 4, 2][detail];
  const thick = (t: number) => lerp(0.23, 0.02, t ** 0.8), swaying = (y: number) => Math.max(0, y / H) ** 2;
  if (detail === 0) trunk(wood, (t) => trunkAt(t * 0.98 - 0.01), thick, rootsOf(random, 5, 0.23), [16, 18], swaying, 2, random);
  else limb(wood, Array.from({ length: steps + 1 }, (_, i) => trunkAt(i / steps * 0.97)), (t) => thick(t) + 0.09 * Math.exp(-t * 26), [8, 5, 3][detail], swaying, 2);
  const whorls = [31, 20, 13][detail], wide = [1, 1.4, 2.3][detail];
  for (let i = 0; i < whorls; i++) {
    const t = bareTo + (0.97 - bareTo) * (i / (whorls - 1)) ** 0.92, count = Math.round(lerp([7, 5, 4][detail], 3, t));
    // Fuller in the middle, with a ragged skirt.
    const reach = R * full * Math.min(1.12, (1 - t) ** 0.82 * 1.18 + 0.05) * (t < 0.2 ? lerp(0.72, 1, (t - bareTo) / (0.2 - bareTo + 0.01)) : 1);
    const spin = i * 2.4 + random();
    for (let k = 0; k < count; k++) {
      const angle = spin + (k + (random() - 0.5) * 0.55) / count * TAU, length = Math.max(0.35, reach * (0.80 + random() * 0.38));
      const pitch = lerp(-0.30, 0.62, t) + (random() - 0.5) * 0.2, out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const way = out.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch));
      const flat = new THREE.Vector3(-out.z, 0, out.x), over = way.clone().cross(flat).normalize();
      const base = trunkAt(t).addScaledVector(out, 0.03), breadth = (length * 0.72 + 0.32) * wide;
      const normalAt = (at: THREE.Vector3) => new THREE.Vector3(at.x, 0, at.z).normalize().multiplyScalar(0.75).add(new THREE.Vector3(0, 0.62, 0)).normalize();
      const shadeAt = (s: number) => lerp(0.34, 1.05, s ** 0.8) * lerp(0.78, 1.06, t), swayAt = (s: number) => t * t + s * 0.16;
      const cards = detail === 2 ? [0.55 - (k % 2) * 1.1] : detail === 1 ? [0.35, -0.5] : [0.22, -0.62];
      cards.forEach((roll, card) => {
        const across = flat.clone().multiplyScalar(Math.cos(roll)).addScaledVector(over, Math.sin(roll));
        spray(leaves, base, way, across, length * (card ? 0.86 : 1), breadth * (card ? 0.85 : 1), detail === 0 ? 2 : 1, detail === 2 ? 0 : 0.14, normalAt, shadeAt, swayAt);
      });
    }
  }
  for (const roll of [0, Math.PI / 2]) {
    spray(leaves, trunkAt(0.92), UP.clone(), new THREE.Vector3(Math.cos(roll), 0, Math.sin(roll)), H * 0.085, 0.7 * wide, 1, 0,
      () => new THREE.Vector3(0, 1, 0), () => 1.05, () => 1);
  }
  return { wood: wood.finish(NATURAL_SIZE.pine), leaves: leaves.finish(NATURAL_SIZE.pine) };
}

function curveOf(from: THREE.Vector3, to: THREE.Vector3, lift: number, wobble: () => number) {
  const middle = from.clone().lerp(to, 0.5);
  middle.y += lift;
  middle.x += wobble(); middle.z += wobble();
  return new THREE.QuadraticBezierCurve3(from, middle, to);
}
const curve = (from: THREE.Vector3, to: THREE.Vector3, lift: number, steps: number, wobble: () => number) => curveOf(from, to, lift, wobble).getPoints(steps);

function broadleaf(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.broadleaf, R = width / 2, wood = new Sheet(), leaves = new Sheet();
  const fork = H * (0.26 + random() * 0.1), crown = new THREE.Vector3((random() - 0.5) * 0.5, H * 0.65, (random() - 0.5) * 0.5);
  const tall = H * (0.31 + random() * 0.05), swayAt = (y: number) => (y / H) ** 2;
  const wobble = () => (random() - 0.5) * 0.7;
  const top = new THREE.Vector3(wobble() * 0.6, fork, wobble() * 0.6);
  const stem = curveOf(new THREE.Vector3(0, -0.15, 0), top, 0, () => (random() - 0.5) * 0.3), thick = (t: number) => lerp(0.27, 0.19, t);
  if (detail === 0) trunk(wood, (t) => stem.getPoint(t), thick, rootsOf(random, 6, 0.27), [26, 16], swayAt, 2, random);
  else limb(wood, stem.getPoints([5, 3, 2][detail]), (t) => thick(t) + 0.16 * Math.exp(-t * 9), [9, 6, 4][detail], swayAt, 2);
  // The crown is a handful of leafy masses, the way real crowns break up.
  const masses = Array.from({ length: 11 }, (_, i) => {
    const angle = i * 2.4 + random() * 0.8, level = i < 2 ? 0.72 : lerp(-0.62, 0.6, (i - 2) / 8 + (random() - 0.5) * 0.12);
    const out = i < 2 ? 0.18 : Math.sqrt(Math.max(0, 1 - level * level)) * (0.62 + random() * 0.14);
    return {
      at: new THREE.Vector3(crown.x + Math.cos(angle) * out * R, crown.y + level * tall, crown.z + Math.sin(angle) * out * R),
      size: R * (0.36 + random() * 0.14) * (level < -0.35 ? 0.82 : 1),
    };
  });
  masses.forEach((mass, i) => {
    if (detail === 2 && i % 3) return;
    limb(wood, curve(top.clone().addScaledVector(UP, -0.05 - (i % 4) * 0.22), mass.at, 0.35, [5, 3, 1][detail], wobble),
      (t) => lerp(0.12, 0.025, t ** 0.7), [6, 4, 3][detail], swayAt);
  });
  const cards = [52, 17, 5][detail], big = [1.15, 1.85, 3.1][detail];
  for (const mass of masses) for (let k = 0; k < cards; k++) {
    const y = 1 - 2 * (k + random()) / cards, angle = k * 2.4 + random() * 0.9, flat = Math.sqrt(Math.max(0, 1 - y * y));
    const out = new THREE.Vector3(Math.cos(angle) * flat, y, Math.sin(angle) * flat);
    const at = mass.at.clone().addScaledVector(out, mass.size * (detail === 2 ? 0.45 : 0.62 + random() * 0.36) * 1.02);
    at.y -= mass.size * 0.1;
    const facing = out.clone().add(new THREE.Vector3(random() - 0.5, random() * 0.8 - 0.1, random() - 0.5).multiplyScalar(1.1)).normalize();
    const side = facing.clone().cross(Math.abs(facing.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), roll = random() * TAU;
    const across = side.clone().multiplyScalar(Math.cos(roll)).addScaledVector(facing.clone().cross(side), Math.sin(roll));
    const way = facing.clone().cross(across).normalize(), size = big * (0.8 + random() * 0.45);
    const whole = at.clone().sub(crown).divide(new THREE.Vector3(R, tall, R));
    const deep = clamp(whole.length(), 0, 1), lit = lerp(0.42, 1, deep ** 1.6) * lerp(0.66, 1.08, clamp(whole.y * 0.5 + 0.55, 0, 1)) * lerp(0.86, 1.08, random());
    const normal = out.clone().multiplyScalar(0.55).add(whole.normalize().multiplyScalar(0.75)).add(new THREE.Vector3(0, 0.22, 0)).normalize();
    spray(leaves, at.clone().addScaledVector(way, -size / 2), way, across, size, size, 1, 0, () => normal, () => lit, () => swayAt(at.y) + 0.14);
  }
  return { wood: wood.finish(NATURAL_SIZE.broadleaf), leaves: leaves.finish(NATURAL_SIZE.broadleaf) };
}

function palm(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.palm, wood = new Sheet(), leaves = new Sheet();
  const lean = 0.5 + random() * 1.5, turn = random() * TAU, head = H * 0.82, swayAt = (y: number) => (y / H) ** 2;
  const trunkAt = (t: number) => new THREE.Vector3(Math.cos(turn) * lean * t ** 1.8, -0.2 + (head + 0.2) * t, Math.sin(turn) * lean * t ** 1.8);
  const steps = [9, 5, 3][detail];
  const thick = (t: number) => lerp(0.19, 0.125, t) + 0.10 * Math.exp(-t * 14) + 0.05 * ease(t, 0.93, 1);
  if (detail === 0) trunk(wood, trunkAt, thick, [], [16, 24], swayAt, 1, random);
  else limb(wood, Array.from({ length: steps + 1 }, (_, i) => trunkAt(i / steps)), (t) => thick(t) + 0.07 * Math.exp(-t * 14), [9, 6, 4][detail], swayAt);
  const top = trunkAt(1), fronds = [21, 15, 9][detail], joints = [8, 4, 2][detail];
  for (let i = 0; i < fronds; i++) {
    const age = i / (fronds - 1), angle = i * 2.4 + random() * 0.35, out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const length = width * (0.66 + random() * 0.14) * lerp(0.78, 1, Math.min(1, age * 2.2)), side = new THREE.Vector3(-out.z, 0, out.x);
    // Young fronds stand up, old ones hang and turn brown.
    let pitch = lerp(1.28, -0.42, age ** 0.85) + (random() - 0.5) * 0.18;
    const bend = lerp(1.15, 1.45, age) / joints, breadth = [0.50, 0.58, 0.8][detail], dry = age > 0.88 && random() < 0.75;
    const tone: [number, number, number] = dry ? [1.75, 1.05, 0.55] : [1, 1, 1], at = top.clone().addScaledVector(out, 0.06);
    let previous: number[] | null = null;
    for (let j = 0; j <= joints; j++) {
      const t = j / joints, way = out.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(UP, Math.sin(pitch)), over = way.clone().cross(side).multiplyScalar(-1);
      if (over.y < 0 && pitch > -1.4) over.multiplyScalar(-1);
      const shade = lerp(0.55, 1.04, Math.min(1, t * 2.4)) * lerp(1.05, 0.78, age), sway = swayAt(top.y) + t * t * 0.55;
      const normal = over.clone().multiplyScalar(0.8).addScaledVector(out, 0.25).add(new THREE.Vector3(0, 0.25, 0)).normalize();
      const row = [-1, 0, 1].map((edge) => sheetPoint(leaves, at.clone().addScaledVector(side, edge * breadth).addScaledVector(over, -Math.abs(edge) * breadth * lerp(0.25, 0.75, t)),
        normal.clone().addScaledVector(side, edge * 0.35).normalize(), edge * 0.5 + 0.5, t, shade, sway, tone));
      if (previous) for (const k of [0, 1]) leaves.face(previous[k], previous[k + 1], row[k + 1], previous[k], row[k + 1], row[k]);
      previous = row;
      at.addScaledVector(way, length / joints);
      pitch -= bend * (0.45 + t);
    }
  }
  if (detail === 0) for (let i = 0; i < 5; i++) {
    const angle = i / 5 * TAU + random(), centre = top.clone().add(new THREE.Vector3(Math.cos(angle) * 0.22, -0.2 - random() * 0.12, Math.sin(angle) * 0.22));
    limb(wood, [0.13, 0.08, 0, -0.08, -0.13].map((y) => centre.clone().add(new THREE.Vector3(0, y, 0))), (t) => 0.125 * Math.sqrt(Math.max(0.02, 1 - (t * 2 - 1) ** 2)), 7, swayAt);
  }
  return { wood: wood.finish(NATURAL_SIZE.palm), leaves: leaves.finish(NATURAL_SIZE.palm) };
}

const ease = (value: number, from: number, to: number) => THREE.MathUtils.smoothstep(value, from, to);
const sheetPoint = (sheet: Sheet, ...rest: Parameters<Sheet["point"]>) => sheet.point(...rest);

function dead(random: () => number, detail: TreeDetail): TreeShape {
  const { height: H, width } = NATURAL_SIZE.dead, wood = new Sheet(), deepest = [4, 3, 2][detail], swayAt = (y: number) => clamp(y / H, 0, 1) ** 2 * 0.5;
  const grow = (from: THREE.Vector3, way: THREE.Vector3, length: number, thick: number, level: number) => {
    const points = [from.clone()], steps = Math.max(1, [5, 3, 2][detail] - level), heading = way.clone();
    for (let i = 0; i < steps; i++) {
      heading.add(new THREE.Vector3(random() - 0.5, (random() - 0.4) * 0.5, random() - 0.5).multiplyScalar(0.42)).normalize();
      points.push(points[i].clone().addScaledVector(heading, length / steps));
    }
    const end = level === deepest ? 0.12 : 0.55;
    limb(wood, points, (t) => thick * lerp(1, end, t) + (level ? 0 : 0.14 * Math.exp(-t * 11)), Math.max(3, [8, 5, 4][detail] - level), swayAt);
    if (level === deepest) return;
    const forks = level === 0 ? 5 : 3;
    for (let k = 0; k < forks; k++) {
      const t = level === 0 ? 0.45 + 0.55 * (k + 1) / forks : 0.4 + 0.6 * (k + 1) / forks, start = points[Math.min(steps, Math.max(1, Math.round(t * steps)))];
      const angle = k * 2.4 + random() * 1.4, away = new THREE.Vector3(Math.cos(angle), lerp(0.25, 0.75, random()), Math.sin(angle));
      grow(start, heading.clone().multiplyScalar(0.5).add(away).normalize(), length * lerp(0.42, 0.66, random()), thick * lerp(0.4, 0.55, random()), level + 1);
    }
  };
  if (detail === 0) creep(wood, rootsOf(random, 6, 0.21), 0.26, random);
  grow(new THREE.Vector3(0, -0.15, 0), new THREE.Vector3((random() - 0.5) * 0.25, 1, (random() - 0.5) * 0.25), H * 0.56, 0.24, 0);
  // Fit it to its size, however its limbs fell out.
  const geometry = wood.finish(NATURAL_SIZE.dead);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3, across = Math.max(box.max.x, -box.min.x, box.max.z, -box.min.z);
  geometry.scale(0.5 / across, 1 / box.max.y, 0.5 / across);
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
        spray(leaves, at.clone().addScaledVector(way, -wide2 / 2), way, across, wide2, wide2, 1, 0, () => normal, () => lit, () => swayAt(at.y) + 0.2);
      }
    }
    return { wood: wood.finish(size), leaves: leaves.finish(size) };
  };
}
const bush = shrub(NATURAL_SIZE.bush, false), scrub = shrub(NATURAL_SIZE.scrub, true);

/** One of the kind's shapes, one metre tall and wide. The same number always gives the same tree. */
export function treeShape(kind: TreeKind, variant: number, detail: TreeDetail): TreeShape {
  const random = dice(variant * 7919 + kind.length * 104729 + 17);
  return { pine, broadleaf, palm, dead, bush, scrub }[kind](random, detail);
}
