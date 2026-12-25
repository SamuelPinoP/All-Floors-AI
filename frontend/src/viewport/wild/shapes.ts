import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { dice, type TreeDetail } from "../treeShapes";

const TAU = Math.PI * 2, lerp = THREE.MathUtils.lerp, ease = THREE.MathUtils.smoothstep;
type Random = () => number;

/** How thick the trunk is that bark is drawn for, in metres. */
const GRAIN = 0.23;

/** Points for things made of wood, bark or cactus skin. `cut` is 1 on fresh wood and 0 on the outside. */
class Skin {
  private position: number[] = [];
  private uv: number[] = [];
  private cut: number[] = [];
  private index: number[] = [];
  private seams: [number, number][] = [];

  /** `ribbed` skin keeps how far round a point is, from 0 to 1, in `cut`. */
  constructor(private ribbed = false) {}

  point(at: THREE.Vector3, u: number, v: number, cut = 0) {
    this.position.push(at.x, at.y, at.z);
    this.uv.push(u, v);
    this.cut.push(cut);
    return this.cut.length - 1;
  }

  /**
   * A round body along some points. `radius` may differ all the way round, for ribs and roots.
   * `ends` closes an end: "cut" shows the rings of the wood, "round" carries the skin over it.
   * `size` is how many metres one unit will be, so bark has the same grain on thick and thin wood.
   */
  tube(path: THREE.Vector3[], radius: (t: number, turn: number) => number, sides: number, ends: { from?: "cut" | "round"; to?: "cut" | "round" }, jag: (turn: number, end: 0 | 1) => number = () => 0, size = 1) {
    const rings: number[][] = [], last = path.length - 1, around = radius(0.4, 1) * size / GRAIN;
    let along = 0, across = new THREE.Vector3(0.3, 0.2, 1).normalize();
    path.forEach((point, i) => {
      const way = path[Math.min(last, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize();
      if (Math.abs(way.dot(across)) > 0.95) across = new THREE.Vector3(1, 0, 0);
      const side = across.clone().addScaledVector(way, -way.dot(across)).normalize(), other = way.clone().cross(side);
      across = side;
      if (i) along += point.distanceTo(path[i - 1]);
      const row = Array.from({ length: sides + 1 }, (_, k) => {
        const turn = (k % sides) / sides * TAU, out = radius(i / last, turn);
        const at = point.clone().addScaledVector(side, Math.cos(turn) * out).addScaledVector(other, Math.sin(turn) * out);
        if (i === 0) at.addScaledVector(way, -jag(turn, 0));
        if (i === last) at.addScaledVector(way, jag(turn, 1));
        return this.point(at, (k / sides * 2 - 1) * around, along * size, this.ribbed ? k / sides : 0);
      });
      this.seams.push([row[0], row[sides]]);
      rings.push(row);
    });
    for (let i = 0; i < last; i++) for (let k = 0; k < sides; k++) {
      const [a, b, c, d] = [rings[i][k], rings[i][k + 1], rings[i + 1][k + 1], rings[i + 1][k]];
      this.index.push(a, b, c, a, c, d);
    }
    for (const [end, style] of [[0, ends.from], [last, ends.to]] as const) {
      if (!style) continue;
      const ring = rings[end], middle = path[end], out = (end ? 1 : -1), way = middle.clone().sub(path[end ? last - 1 : 1]).normalize();
      if (style === "round") {
        const tip = this.point(middle.clone().addScaledVector(way, radius(end / last, 0) * 0.55), 0, along * size);
        for (let k = 0; k < sides; k++) this.index.push(...(out > 0 ? [ring[k], ring[k + 1], tip] : [ring[k + 1], ring[k], tip]));
        continue;
      }
      // The cut has points of its own, so its edge stays sharp. Its picture is drawn from how far out a point is.
      const heart = this.point(middle.clone().addScaledVector(way, -0.02), 0, 0, 1);
      const edge = ring.slice(0, sides).map((from, k) => this.point(new THREE.Vector3().fromArray(this.position, from * 3), Math.cos(k / sides * TAU), Math.sin(k / sides * TAU), 1));
      for (let k = 0; k < sides; k++) this.index.push(...(out > 0 ? [edge[k], edge[(k + 1) % sides], heart] : [edge[(k + 1) % sides], edge[k], heart]));
    }
  }

  finish(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute("cut", new THREE.Float32BufferAttribute(this.cut, 1));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    // Both sides of the seam share one normal, so no line shows where the skin closes.
    const normal = geometry.attributes.normal, one = new THREE.Vector3(), two = new THREE.Vector3();
    for (const [a, b] of this.seams) {
      one.fromBufferAttribute(normal, a).add(two.fromBufferAttribute(normal, b)).normalize();
      normal.setXYZ(a, one.x, one.y, one.z);
      normal.setXYZ(b, one.x, one.y, one.z);
    }
    return geometry;
  }
}

/** Rounded steps between the smallest of two values, so broken faces meet in a worn edge. */
const soften = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

/** A boulder about one metre wide, standing on the ground at 0: a block that broke along flat faces and then wore down. */
export function boulder(random: Random, detail: TreeDetail): THREE.BufferGeometry {
  const planes = Array.from({ length: 17 }, (_, i) => {
    const y = 1 - 2 * (i + 0.5) / 17, turn = i * 2.4 + random() * 1.3, flat = Math.sqrt(1 - y * y);
    return { way: new THREE.Vector3(Math.cos(turn) * flat, y + (random() - 0.5) * 0.35, Math.sin(turn) * flat).normalize(), far: 0.52 + random() * 0.40 };
  });
  const waves = Array.from({ length: 9 }, (_, i) => ({ way: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize().multiplyScalar(i < 4 ? 3.2 : 11 + i * 2), shift: random() * TAU, much: i < 4 ? 0.022 : 0.009 }));
  const shape = new THREE.Vector3(0.62 + random() * 0.10, 0.44 + random() * 0.16, 0.48 + random() * 0.14);
  const round = new THREE.IcosahedronGeometry(1, [17, 6, 2][detail]);
  round.deleteAttribute("uv");
  round.deleteAttribute("normal");
  const geometry = mergeVertices(round, 1e-4), at = geometry.attributes.position, way = new THREE.Vector3(), hollow = new Float32Array(at.count);
  round.dispose();
  for (let i = 0; i < at.count; i++) {
    way.fromBufferAttribute(at, i).normalize();
    let reach = 1.02, next = 2;
    for (const plane of planes) {
      const facing = way.dot(plane.way);
      if (facing < 0.08) continue;
      const far = plane.far / facing;
      if (far < reach) { next = reach; reach = soften(reach, far, 0.035); } else next = Math.min(next, far);
    }
    let wave = 0;
    for (const { way: along, shift, much } of waves) wave += Math.sin(way.dot(along) + shift) * much;
    reach += wave;
    hollow[i] = ease(wave, -0.06, 0.035);
    way.multiplyScalar(reach).multiply(shape);
    // The underside is flat and sits in the ground.
    at.setXYZ(i, way.x, Math.max(way.y, -shape.y * 0.42) + shape.y * 0.26, way.z);
  }
  geometry.setAttribute("cut", new THREE.BufferAttribute(hollow, 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** How long and thick the drawn log is, in metres. */
export const LOG = { length: 5, radius: 0.24 };

/** A fallen trunk along x, broken at both ends. A `bare` one, like a palm's, has no stubs of branches. */
export function log(random: Random, detail: TreeDetail, bare = false): THREE.BufferGeometry {
  const skin = new Skin(), { length, radius } = LOG, sides = [16, 9, 5][detail], steps = [12, 5, 2][detail], bend = (random() - 0.5) * 0.34, dip = random() * 0.1;
  const at = (t: number) => new THREE.Vector3((t - 0.5) * length, radius * 0.74 - Math.sin(t * Math.PI) * dip, Math.sin(t * Math.PI) * bend);
  const thick = (t: number) => radius * lerp(1.12, 0.70, t), knots = Array.from({ length: 5 }, () => ({ t: random(), turn: random() * TAU, much: random() * 0.12 }));
  const teeth = Array.from({ length: 4 }, (_, i) => [random() * TAU, 1 + i * 2 + Math.floor(random() * 2)]);
  skin.tube(Array.from({ length: steps + 1 }, (_, i) => at(i / steps)), (t, turn) => {
    let bump = 1 + Math.sin(turn * 3 + t * 5) * 0.03;
    if (detail === 0) for (const knot of knots) bump += knot.much * Math.exp(-(((t - knot.t) * length / 0.22) ** 2) - (1 - Math.cos(turn - knot.turn)) * 5);
    return thick(t) * bump;
  }, sides, { from: "cut", to: "cut" }, (turn, end) => detail === 2 ? 0 : teeth.reduce((sum, [shift, often]) => sum + Math.sin(turn * often + shift + end * 2), 0) * 0.030);
  const stubs = detail === 2 || bare ? 0 : 5;
  for (let i = 0; i < stubs; i++) {
    const t = 0.22 + 0.7 * (i + random() * 0.6) / stubs, turn = -0.5 + random() * (Math.PI + 1), out = new THREE.Vector3(0.35 + random() * 0.3, Math.sin(turn), Math.cos(turn)).normalize();
    const from = at(t), long = 0.32 + random() * (i % 2 ? 0.25 : 0.75), wide = 0.034 + random() * 0.026;
    skin.tube([0, 0.5, 1].map((s) => from.clone().addScaledVector(out, thick(t) * 0.7 + long * s).add(new THREE.Vector3(0, s * s * 0.06, 0))), (s) => wide * lerp(1.5, 0.75, s ** 0.5), [7, 4, 3][detail], { to: "cut" });
  }
  return skin.finish();
}

/** A stump one metre tall with roots that spread into the ground. */
export function stump(random: Random, detail: TreeDetail): THREE.BufferGeometry {
  const skin = new Skin(), roots = 5 + Math.floor(random() * 2), shift = random() * TAU, sides = [30, 14, 7][detail], steps = [9, 4, 2][detail], tilt = (random() - 0.5) * 0.12;
  const teeth = Array.from({ length: 3 }, () => [random() * TAU, 1 + Math.floor(random() * 5)]), sawn = random() < 0.4;
  skin.tube(Array.from({ length: steps + 1 }, (_, i) => { const t = (i / steps) ** 1.4; return new THREE.Vector3(tilt * t, t * 1.12 - 0.12, 0); }), (t, turn) => {
    const height = t ** 1.4, flare = Math.exp(-height * 5.5);
    return 0.40 * (1 + 0.06 * Math.sin(turn * 3 + shift)) + flare * (0.16 + 0.42 * Math.max(0, Math.cos(turn * roots / 1 + shift)) ** 1.6);
  }, sides, { to: "cut" }, (turn, end) => end && !sawn ? teeth.reduce((sum, [phase, often]) => sum + Math.sin(turn * often + phase), 0) * 0.07 : 0);
  return skin.finish();
}

/** Bleached wood one metre long along x: bent, tapering, with worn arms that fork like the branch it was. */
export function driftwood(random: Random, detail: TreeDetail): THREE.BufferGeometry {
  const skin = new Skin(), steps = [18, 7, 2][detail], sides = [14, 7, 4][detail], twist = random() * TAU, sway = 0.06 + random() * 0.07, kink = 0.35 + random() * 0.3;
  const at = (t: number) => new THREE.Vector3(t - 0.5, 0.028 + Math.sin(t * 5 + twist) * 0.02 + 0.05 * ease(t, 0.7, 1), Math.sin(t * 3.4 + twist) * sway + Math.max(0, t - kink) * sway * 1.8);
  skin.tube(Array.from({ length: steps + 1 }, (_, i) => at(i / steps)), (t, turn) => lerp(0.05, 0.010, t ** 0.8) * (1 + Math.sin(turn * 3 + t * 9) * 0.12 + Math.exp(-t * 11) * (0.5 + 0.5 * Math.sin(turn * 3 + twist))), sides, { from: "round", to: "round" }, undefined, 2.6);
  const arm = (from: THREE.Vector3, way: THREE.Vector3, long: number, thick: number, level: number) => {
    const bend = new THREE.Vector3(random() - 0.3, random() - 0.5, random() - 0.5).multiplyScalar(long * 0.5), along = (s: number) => from.clone().addScaledVector(way, long * s).addScaledVector(bend, s * s);
    skin.tube((detail ? [0, 0.5, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1]).map(along), (s) => thick * lerp(1, 0.28, s), Math.max(3, sides - 5 - level), { to: "round" }, undefined, 2.6);
    if (!level && detail < 2 && long > 0.16) arm(along(0.55), way.clone().add(new THREE.Vector3(random() * 0.6, random() - 0.4, random() - 0.5)).normalize(), long * 0.5, thick * 0.55, 1);
  };
  for (let i = 0; i < [4, 3, 1][detail]; i++) {
    const t = 0.2 + i * 0.19 + random() * 0.12, turn = i * 2.2 + random() * 1.1, up = Math.max(-0.15, Math.sin(turn));
    arm(at(t), new THREE.Vector3(0.5 + random() * 0.5, up * 0.8, Math.cos(turn)).normalize(), random() < 0.35 ? 0.05 : 0.12 + random() * 0.2, lerp(0.024, 0.013, t), 0);
  }
  return skin.finish();
}

/** Ribs all the way round a cactus. */
export const RIBS = 14;

/** A cactus one metre tall: a column with arms, or a low barrel. */
export function cactus(random: Random, detail: TreeDetail, barrel: boolean): THREE.BufferGeometry {
  const skin = new Skin(true), sides = [RIBS * 4, RIBS * 2, 8][detail], ribs = (turn: number) => detail === 2 ? 1 : 1 + 0.13 * Math.cos(turn * RIBS);
  if (barrel) {
    const steps = [12, 7, 4][detail];
    skin.tube(Array.from({ length: steps + 1 }, (_, i) => new THREE.Vector3(0, -0.05 + 1.02 * (0.5 - Math.cos(i / steps * Math.PI) / 2), 0)),
      (t, turn) => 0.44 * Math.sqrt(Math.max(0.004, 1 - (Math.cos(t * Math.PI)) ** 2 * 0.985)) * ribs(turn), sides, { to: "round" });
    return skin.finish();
  }
  const wide = 0.052 + random() * 0.012, end = (t: number) => Math.sqrt(Math.max(0.03, 1 - Math.max(0, (t - 0.945) / 0.055) ** 2)), steps = [16, 8, 3][detail], lean = (random() - 0.5) * 0.05;
  skin.tube(Array.from({ length: steps + 1 }, (_, i) => { const t = 1 - (1 - i / steps) ** 1.5; return new THREE.Vector3(lean * t * t, t * 1.04 - 0.04, 0); }),
    (s, turn) => { const t = 1 - (1 - s) ** 1.5; return  wide * lerp(0.86, 1.06, ease(t, 0, 0.35)) * end(t) * ribs(turn); }, sides, { to: "round" });
  const arms = 1 + Math.floor(random() * 3.4);
  for (let i = 0; i < arms; i++) {
    const turn = i * 2.6 + random() * 1.2, from = 0.32 + random() * 0.24, out = new THREE.Vector3(Math.cos(turn), 0, Math.sin(turn)), tall = 0.16 + random() * (0.86 - from) * 0.8, far = 0.13 + random() * 0.035;
    const joints = [12, 7, 3][detail], path = Array.from({ length: joints + 1 }, (_, k) => {
      const t = 1 - (1 - k / joints) ** 1.3, bend = Math.min(1, t / 0.45), up = Math.max(0, (t - 0.45) / 0.55);
      return new THREE.Vector3(lean * from * from, from, 0).addScaledVector(out, far * Math.sin(bend * Math.PI / 2)).add(new THREE.Vector3(0, 0.055 * (1 - Math.cos(bend * Math.PI / 2)) + tall * up, 0));
    });
    skin.tube(path, (s, side) => wide * 0.72 * end(1 - (1 - s) ** 1.3) * ribs(side), sides, { to: "round" });
  }
  return skin.finish();
}

/** One of a kind's shapes. The same number always gives the same shape. */
export function wildShape(kind: "boulder" | "log" | "palm" | "stump" | "driftwood" | "cactus" | "barrel", variant: number, detail: TreeDetail): THREE.BufferGeometry {
  const random = dice(variant * 7919 + kind.length * 6151 + 101);
  if (kind === "cactus" || kind === "barrel") return cactus(random, detail, kind === "barrel");
  if (kind === "palm") return log(random, detail, true);
  return { boulder, log, stump, driftwood }[kind](random, detail);
}
