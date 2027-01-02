import * as THREE from "three";
import { Clay, type Hide, type V3 } from "./clay";
import type { SkinKind } from "./coat";
import type { Blade, Body, Eye, Hard, Ridge, Sail } from "./beast";

const PARTS = ["position", "normal", "way", "coatColor", "coat", "coatGlow", "eyeAt", "skinIndex", "skinWeight"] as const;
const WIDE: Record<(typeof PARTS)[number], number> = { position: 3, normal: 3, way: 3, coatColor: 4, coat: 4, coatGlow: 1, eyeAt: 3, skinIndex: 4, skinWeight: 4 };

/** What one piece of a body adds to the mesh. */
class Pile {
  readonly lists: Record<(typeof PARTS)[number], number[]> = { position: [], normal: [], way: [], coatColor: [], coat: [], coatGlow: [], eyeAt: [], skinIndex: [], skinWeight: [] };
  readonly index: number[] = [];
  get many() { return this.lists.position.length / 3; }

  hide(hide: Hide) {
    const from = this.many, { lists } = this;
    const put = (to: number[], values: ArrayLike<number>) => { for (let i = 0; i < values.length; i++) to.push(values[i]); };
    put(lists.position, hide.position); put(lists.normal, hide.normal); put(lists.way, hide.way); put(lists.coatColor, hide.color); put(lists.coat, hide.coat); put(lists.coatGlow, hide.glow);
    put(lists.skinIndex, hide.skinIndex); put(lists.skinWeight, hide.skinWeight);
    for (let i = 0; i < hide.position.length; i++) lists.eyeAt.push(0);
    for (const at of hide.index) this.index.push(from + at);
  }

  corner(at: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3, color: V3, shade: number, rough: number, joint: number, eye: V3 = [0, 0, 0]) {
    const { lists } = this;
    lists.position.push(at.x, at.y, at.z); lists.normal.push(normal.x, normal.y, normal.z); lists.way.push(way.x, way.y, way.z);
    lists.coatColor.push(...color, shade); lists.coat.push(0, rough, 0, 1); lists.coatGlow.push(0); lists.eyeAt.push(...eye);
    lists.skinIndex.push(joint, 0, 0, 0); lists.skinWeight.push(1, 0, 0, 0);
  }

  get shape(): Raw {
    const { lists } = this;
    return { index: new Uint32Array(this.index), ...Object.fromEntries(PARTS.map((name) => [name, name === "skinIndex" ? new Uint16Array(lists[name]) : new Float32Array(lists[name])])) } as Raw;
  }
}

/** A mesh as plain numbers, so that another thread can make it. */
export type Raw = Record<Exclude<(typeof PARTS)[number], "skinIndex">, Float32Array<ArrayBuffer>> & { skinIndex: Uint16Array<ArrayBuffer>; index: Uint32Array<ArrayBuffer> };

export function opened(raw: Raw): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const name of PARTS) geometry.setAttribute(name, new THREE.BufferAttribute(raw[name], WIDE[name]));
  return geometry.setIndex(new THREE.BufferAttribute(raw.index, 1));
}

const UP = new THREE.Vector3(0, 1, 0);

/** A claw, a tooth or a horn: round, along its line, thinner towards its tip. */
function grow(pile: Pile, { line, ra, rb, color, tip, rough, rings, bone, both, flat = 1, lies = false, few = false }: Hard, joint: (name: string, x: number) => number, sides: number, steps: number) {
  // A winding horn needs more rings than a straight claw.
  steps = Math.max(steps, Math.ceil((line.length - 1) * steps / 3));
  if (few) { sides = Math.min(sides, 4); steps = Math.min(steps, 3); }
  const curve = new THREE.CatmullRomCurve3(line.map((at) => new THREE.Vector3(...at))), at = new THREE.Vector3(), along = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), normal = new THREE.Vector3(), { normals } = curve.computeFrenetFrames(steps), flatwise = flat !== 1;
  for (const flip of both ? [1, -1] : [1]) {
    const from = pile.many, held = joint(bone, line[0][0] * flip);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      curve.getPointAt(t, at); curve.getTangentAt(t, along);
      if (lies) side.crossVectors(along, UP).normalize().cross(along).normalize(); else if (flatwise) side.set(1, 0, 0); else side.copy(normals[i]);
      up.crossVectors(along, side).normalize();
      const ring = lies ? 0.30 + 0.70 * Math.sin(Math.PI * Math.min(1, 0.10 + t * 0.90)) ** 0.5 : rings ? 1 + 0.07 * Math.sin(t * rings * Math.PI * 2) * (1 - t) : 1, r = (ra + (rb - ra) * t ** 0.85) * ring, shown = color.map((c, k) => c + (tip[k] - c) * t ** 1.5) as V3;
      for (let j = 0; j < sides; j++) {
        const turn = j / sides * Math.PI * 2;
        normal.copy(side).multiplyScalar(Math.cos(turn) * flat).addScaledVector(up, Math.sin(turn));
        const spot = at.clone().addScaledVector(normal, r);
        if (flat !== 1) normal.copy(side).multiplyScalar(Math.cos(turn)).addScaledVector(up, Math.sin(turn) * flat).normalize();
        normal.addScaledVector(along, (ra - rb) / Math.max(0.001, curve.getLength())).normalize();
        pile.corner(new THREE.Vector3(spot.x * flip, spot.y, spot.z), new THREE.Vector3(normal.x * flip, normal.y, normal.z), new THREE.Vector3(along.x * flip, along.y, along.z), shown, rings ? 0.75 + 0.25 * Math.sin(t * rings * Math.PI * 2) : 0.55 + 0.45 * t, rough, held);
      }
    }
    for (let i = 0; i < steps; i++) for (let j = 0; j < sides; j++) {
      const a = from + i * sides + j, b = from + i * sides + (j + 1) % sides, c = a + sides, d = b + sides;
      if (flip > 0) pile.index.push(a, b, c, b, d, c); else pile.index.push(a, c, b, b, c, d);
    }
  }
}

function look(pile: Pile, { bone, at, r, look: [lx, ly, lz], both }: Eye, joint: (name: string, x: number) => number, fine: number) {
  const ball = new THREE.SphereGeometry(r, fine, Math.ceil(fine * 0.7)), spot = ball.getAttribute("position"), order = ball.getIndex()!.array;
  for (const flip of both ? [1, -1] : [1]) {
    const from = pile.many, turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(lx * flip, ly, lz).normalize()), held = joint(bone, at[0] * flip), middle = new THREE.Vector3(at[0] * flip, at[1], at[2]);
    for (let i = 0; i < spot.count; i++) {
      const local = new THREE.Vector3().fromBufferAttribute(spot, i).normalize(), out = local.clone().applyQuaternion(turn);
      pile.corner(out.clone().multiplyScalar(r).add(middle), out, new THREE.Vector3(0, 1, 0), [0, 0, 0], 1, 0.06, held, [local.x, local.y, local.z]);
    }
    for (const i of order) pile.index.push(from + i);
  }
  ball.dispose();
}

/** A skin between two lines, seen from both sides. */
function stretch(pile: Pile, { a, b, color, edge, hollow, sag }: Sail, joint: (name: string, x: number) => number, across: number) {
  const many = a.length, at = (k: number, v: number): THREE.Vector3 => {
    const u = k / (many - 1), from = new THREE.Vector3(...a[k].at), spot = from.clone().lerp(new THREE.Vector3(...b[k].at), v), middle = Math.sin(Math.PI * v);
    // Its free edge is cut in, and it hangs through a little.
    const root = new THREE.Vector3(...a[0].at).lerp(new THREE.Vector3(...b[0].at), v);
    return spot.lerp(root, hollow * middle * u ** 3).add(new THREE.Vector3(0, -sag * middle * Math.sin(Math.PI * Math.min(1, u * 0.9)), 0));
  };
  for (const flip of [1, -1]) for (const face of [1, -1]) {
    const from = pile.many;
    for (let k = 0; k < many; k++) for (let j = 0; j <= across; j++) {
      const v = j / across, spot = at(k, v), normal = new THREE.Vector3().subVectors(at(Math.min(many - 1, k + 1), v), at(Math.max(0, k - 1), v)).cross(new THREE.Vector3().subVectors(at(k, Math.min(1, v + 0.1)), at(k, Math.max(0, v - 0.1)))).normalize();
      if (normal.y < 0) normal.negate();
      normal.multiplyScalar(face);
      const u = k / (many - 1), rim = Math.max(0, (u - 0.72) / 0.28) ** 2, shown = color.map((c, n) => c + (edge[n] - c) * rim) as V3, way = new THREE.Vector3().subVectors(new THREE.Vector3(...a[many - 1].at), new THREE.Vector3(...a[0].at)).normalize();
      spot.addScaledVector(normal, 0.0015);
      pile.corner(new THREE.Vector3(spot.x * flip, spot.y, spot.z), new THREE.Vector3(normal.x * flip, normal.y, normal.z), new THREE.Vector3(way.x * flip, way.y, way.z), shown, 0.92, 0.62, 0);
      // Held by both lines, and more by the nearer one.
      const last = pile.many - 1, { lists } = pile, one = joint(a[k].bone, flip), other = joint(b[k].bone, flip), share = v * v * (3 - 2 * v);
      lists.skinIndex[last * 4] = one; lists.skinIndex[last * 4 + 1] = other; lists.skinWeight[last * 4] = 1 - share; lists.skinWeight[last * 4 + 1] = share;
      lists.coat[last * 4 + 2] = 0.35;
    }
    for (let k = 0; k < many - 1; k++) for (let j = 0; j < across; j++) {
      const p = from + k * (across + 1) + j, q = p + across + 1, tri = [p, p + 1, q, p + 1, q + 1, q];
      // Which way round is up depends on how the two lines lie.
      const [x, y, z] = tri.slice(0, 3).map((i) => new THREE.Vector3().fromArray(pile.lists.position, i * 3)), turned = y.sub(x).cross(z.sub(x)).dot(new THREE.Vector3().fromArray(pile.lists.normal, p * 3)) < 0;
      if (turned) pile.index.push(tri[0], tri[2], tri[1], tri[3], tri[5], tri[4]); else pile.index.push(...tri);
    }
  }
}

/** A forged blade: two flat sides that are ground down to an edge. Its corners are sharp, so each face has corners of its own. */
function forge(pile: Pile, { bone, back, edge, side, thick, ground, flare, color, relief }: Blade, joint: (name: string, x: number) => number, steps: number) {
  const curved = (line: V3[]) => new THREE.CatmullRomCurve3(line.map((at) => new THREE.Vector3(...at))), from = curved(back), to = curved(edge), out = new THREE.Vector3(...side).normalize(), many = Math.max(3, steps * 2), held = joint(bone, back[0][0]);
  const rows = Array.from({ length: many + 1 }, (_, k) => ({ a: from.getPoint(k / many), b: to.getPoint(k / many) })), lies = rows[many].a.clone().sub(rows[0].a).normalize();
  const at = (k: number, v: number): THREE.Vector3 => { const { a, b } = rows[k], way = b.clone().sub(a), along = way.dot(lies); return a.clone().addScaledVector(way.addScaledVector(lies, -along), v).addScaledVector(lies, along * v ** flare); };
  const deep = (v: number) => v <= ground ? thick * (1 - 0.3 * v / Math.max(0.001, ground)) : 0.0006 + (thick * 0.7 - 0.0006) * (1 - v) / (1 - ground);
  const face = (corners: THREE.Vector3[][], normal: (k: number) => THREE.Vector3, shown: V3, rough: number, shade: number) => {
    const first = pile.many, wide = corners[0].length;
    corners.forEach((row, k) => row.forEach((spot) => { pile.corner(spot, normal(k), lies, shown, shade, rough, held); pile.lists.coat[pile.lists.coat.length - 2] = relief; }));
    for (let k = 0; k + 1 < corners.length; k++) for (let j = 0; j + 1 < wide; j++) {
      const p = first + k * wide + j, q = p + wide, turned = corners[k][j + 1].clone().sub(corners[k][j]).cross(corners[k + 1][j].clone().sub(corners[k][j])).dot(normal(k)) < 0;
      if (turned) pile.index.push(p, q, p + 1, p + 1, q, q + 1); else pile.index.push(p, p + 1, q, p + 1, q + 1, q);
    }
  };
  const flat = [0, 0.25, 0.5, 0.75, 1].map((v) => v * ground), cut = [ground, (1 + ground) / 2, 1], bright = color.map((c) => Math.min(1, c * 1.45 + 0.05)) as V3;
  for (const flip of [1, -1]) {
    const put = (k: number, v: number) => at(k, v).addScaledVector(out, flip * deep(v)), slope = (k: number, v: number, w: number) => { const k0 = Math.max(0, k - 1), k1 = Math.min(many, k + 1), n = put(k1, v).sub(put(k0, v)).cross(put(k, w).sub(put(k, v))).normalize(); return n.dot(out) * flip < 0 ? n.negate() : n; };
    face(rows.map((_, k) => flat.map((v) => put(k, v))), (k) => slope(k, ground * 0.5, ground), color, 0.55, 0.78);
    face(rows.map((_, k) => cut.map((v) => put(k, v))), (k) => slope(k, (1 + ground) / 2, 1), bright, 0.36, 1);
  }
  // Its two ends, from one side to the other.
  for (const [k, sign] of [[0, -1], [many, 1]] as const) face([1, -1].map((flip) => [...flat, ...cut.slice(1)].map((v) => at(k, v).addScaledVector(out, flip * deep(v)))), () => lies.clone().multiplyScalar(sign), color, 0.34, 0.8);
}

/** Spikes along its back: each stands on the skin over a bone. */
function spiked(body: Body, { chain, size, kind, color, tip, along }: Ridge, clay: Clay): Hard[] {
  const at = new Map(body.joints.map((joint) => [joint.name, joint.at])), line = chain.map((name) => ({ name, at: new THREE.Vector3(...at.get(name)!) })), out: Hard[] = [];
  const lengths = line.slice(1).map((joint, i) => joint.at.distanceTo(line[i].at)), all = lengths.reduce((sum, one) => sum + one, 0), step = (kind === "plates" ? 0.085 : 0.060) * Math.sqrt(size);
  for (let far = step * 0.6, n = 0; far < all; far += step, n++) {
    let i = 0, before = 0;
    while (i < lengths.length - 1 && before + lengths[i] < far) before += lengths[i++];
    const t = (far - before) / lengths[i], spot = line[i].at.clone().lerp(line[i + 1].at, t), way = line[i + 1].at.clone().sub(line[i].at).normalize(), up = new THREE.Vector3(0, 1, 0).addScaledVector(way, -way.y).normalize();
    // Out to where the skin is.
    let r = 0;
    while (r < 0.6 && clay.at(0, spot.y + up.y * r, spot.z + up.z * r) < 0) r += 0.006;
    const u = far / all, large = size * (u < 0.45 ? along[0] + (along[1] - along[0]) * u / 0.45 : along[1] + (along[2] - along[1]) * (u - 0.45) / 0.55) * (1 - 0.12 * (n % 2)), foot = spot.addScaledVector(up, r - 0.012);
    const tall = (kind === "plates" ? 0.105 : 0.085) * large, end = foot.clone().addScaledVector(up, tall).addScaledVector(way, tall * 0.55), middle = foot.clone().addScaledVector(up, tall * 0.55).addScaledVector(way, tall * 0.16);
    out.push({ bone: line[t < 0.5 ? i : i + 1].name, line: [foot, middle, end].map((v) => v.toArray() as V3), ra: (kind === "plates" ? 0.030 : 0.0165) * large, rb: 0.001, color, tip, rough: 0.5, rings: 0, both: false, ...(kind === "plates" ? { flat: 0.32 } : {}) });
  }
  return out;
}

/** What a body is like, made once for all that are alike: for each material its meshes, from fine to coarse. */
export interface Model { body: Body; parts: { kind: SkinKind; levels: THREE.BufferGeometry[] }[] }
export interface Sculpted { body: Body; parts: { kind: SkinKind; levels: Raw[] }[] }

export const modelled = (body: Body, kind: SkinKind, paint?: Parameters<Clay["mesh"]>[3]): Model => finished(sculpted(body, kind, paint));
export const finished = ({ body, parts }: Sculpted): Model => ({ body, parts: parts.map(({ kind, levels }) => ({ kind, levels: levels.map(opened) })) });

export function sculpted(body: Body, kind: SkinKind, paint?: Parameters<Clay["mesh"]>[3]): Sculpted {
  const plain = (lumps: Body["lumps"], hard: Hard[], sails: Sail[], blades: Blade[]): Body => ({ ...body, lumps, hard, eyes: [], sails, blades, ridge: null });
  return { body, parts: [{ kind, levels: meshes(body, paint, true) }, ...(body.layers ?? []).map(({ kind: other, lumps, hard, sails, blades }) => ({ kind: other, levels: meshes(plain(lumps, hard, sails, blades), undefined, false) }))] };
}

function meshes(body: Body, paint: Parameters<Clay["mesh"]>[3], faced: boolean): Raw[] {
  const names = body.joints.map(({ name }) => name), clay = new Clay(body.lumps, names);
  const joint = (name: string, x: number) => { const one = names.indexOf(name); return one >= 0 ? one : Math.max(0, names.indexOf(`${name}${x < 0 ? "R" : "L"}`)); };
  const low: V3 = [Infinity, Infinity, Infinity], high: V3 = [-Infinity, -Infinity, -Infinity];
  for (const { a, b, ra, rb, cut, wide, single } of body.lumps) if (!cut) for (const [end, r] of [[a, ra], [b, rb]] as const) for (let i = 0; i < 3; i++) {
    const around = r * (i === 0 ? Math.max(1, wide) : 1) + 0.03;
    low[i] = Math.min(low[i], (i === 0 && !single ? -Math.abs(end[0]) : end[i]) - around);
    high[i] = Math.max(high[i], (i === 0 && !single ? Math.abs(end[0]) : end[i]) + around);
  }
  const hard = body.ridge ? [...body.hard, ...spiked(body, body.ridge, clay)] : body.hard;
  // The head is finer than the rest, because that's where people look.
  return [[0.0125, 0.0052, 10, 7, 18], [0.022, 0.011, 7, 5, 10], [0.045, 0.026, 4, 3, 6]].map(([cell, face, sides, steps, round]) => {
    const pile = new Pile(), [from, to] = body.head, reach = cell * 2;
    if (faced) {
      pile.hide(clay.mesh(cell * (body.fine ?? 1), [low, high], [from.map((v) => v + reach) as V3, to.map((v) => v - reach) as V3], paint));
      pile.hide(clay.mesh(face * Math.max(1, body.fine ?? 1), [from, to], null, paint));
    } else if (body.lumps.length) pile.hide(clay.mesh(cell * 0.6, [low, high]));
    for (const each of hard) grow(pile, each, joint, sides, steps);
    for (const each of body.blades ?? []) forge(pile, each, joint, steps);
    for (const each of body.sails) stretch(pile, each, joint, steps + 3);
    for (const each of body.eyes) look(pile, each, joint, round);
    return pile.shape;
  });
}
