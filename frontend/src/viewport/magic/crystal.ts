import * as THREE from "three";
import { chance, type V3 } from "../../engine/spells";

/** A flat side of a crystal: which way it faces, and how far from the middle it lies. */
export type Side = [x: number, y: number, z: number, away: number];

const turned = (round: number, up: number, away: number): Side => [Math.cos(round) * Math.cos(up), Math.sin(up), Math.sin(round) * Math.cos(up), away];

/** The sides of a shard of ice about one metre long, its point at +y. No two seeds give the same one. */
export function shardSides(seed: number): Side[] {
  const roll = (k: number) => chance(seed + 1, k * 3.7 + 0.5), sides: Side[] = [], first = roll(1) * 6.28, around = 5 + Math.floor(roll(3) * 2);
  for (let i = 0; i < around; i++) {
    const round = first + (i + (roll(i + 10) - 0.5) * 0.7) / around * Math.PI * 2;
    // It gets thinner towards its point, on some sides more than on others.
    sides.push(turned(round, 0.075 + roll(i + 20) * 0.10, 0.066 + roll(i + 30) * 0.042));
  }
  // A long point in front, off the middle.
  for (let i = 0; i < 4; i++) sides.push(turned(first + 0.4 + (i + (roll(i + 40) - 0.5) * 0.8) / 4 * Math.PI * 2, 0.20 + roll(i + 50) * 0.24, 0.128 + roll(i + 60) * 0.062));
  // Pieces that flaked off its edges.
  for (let i = 0; i < 4; i++) sides.push(turned(first + roll(i + 100) * 6.28, (roll(i + 110) - 0.62) * 0.55, 0.094 + roll(i + 120) * 0.03));
  // The end behind it broke off at a slant.
  for (let i = 0; i < 4; i++) sides.push(turned(first + (i + roll(i + 70)) / 4 * Math.PI * 2, -0.42 - roll(i + 80) * 0.62, 0.20 + roll(i + 90) * 0.075));
  return sides;
}

/** The sides of a small piece that broke off. */
export function chipSides(seed: number): Side[] {
  return Array.from({ length: 9 }, (_, i): Side => {
    const up = Math.asin(1 - 2 * (i + 0.5) / 9), round = i * 2.399963 + chance(seed, i) * 0.9;
    return turned(round, up * 0.9, 0.18 + chance(seed + 3, i) * 0.22);
  });
}

/** Cuts a flat shape at a side and keeps what lies behind it. */
function cut(shape: V3[], [x, y, z, away]: Side): V3[] {
  const out: V3[] = [];
  shape.forEach((a, i) => {
    const b = shape[(i + 1) % shape.length], da = x * a[0] + y * a[1] + z * a[2] - away, db = x * b[0] + y * b[1] + z * b[2] - away;
    if (da <= 0) out.push(a);
    if ((da < 0) !== (db < 0) && da !== db) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  });
  return out;
}

/** The solid that all sides close in, with flat faces. */
export function crystal(sides: Side[]): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [];
  sides.forEach((side, i) => {
    const n = new THREE.Vector3(side[0], side[1], side[2]), u = new THREE.Vector3(0, 1, 0).cross(n), v = new THREE.Vector3();
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
    v.crossVectors(n, u.normalize());
    const corner = (a: number, b: number): V3 => [0, 1, 2].map((k) => n.getComponent(k) * side[3] + (u.getComponent(k) * a + v.getComponent(k) * b) * 9) as V3;
    let face: V3[] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (const [k, other] of sides.entries()) if (k !== i && face.length) face = cut(face, other);
    for (let k = 1; k + 1 < face.length; k++) for (const p of [face[0], face[k], face[k + 1]]) { positions.push(...p); normals.push(side[0], side[1], side[2]); }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}
