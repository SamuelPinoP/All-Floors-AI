import * as THREE from "three";
import type { River, WaterBody } from "../../types";
import { HIDDEN, type DrawnWater, type Stream } from "../ground/waterbeds";
import { inBody } from "./standing";
import { depthOf } from "./beyond";

/** A water mesh: `course` is metres across and along the flow, then the way it flows; `rush` is 0 where it is calm and 1 in rapids. */
export function waterMesh(positions: number[], course: number[], rush: number[], index: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("course", new THREE.Float32BufferAttribute(course, 4));
  geometry.setAttribute("rush", new THREE.Float32BufferAttribute(rush, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** Still water needs no course of its own: it takes the world's east and south. */
export function still(geometry: THREE.BufferGeometry, x = 0, z = 0): THREE.BufferGeometry {
  const position = geometry.getAttribute("position"), course = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) course.set([position.getX(i) + x, position.getZ(i) + z, 0, 1], i * 4);
  geometry.setAttribute("course", new THREE.BufferAttribute(course, 4));
  geometry.setAttribute("rush", new THREE.BufferAttribute(new Float32Array(position.count), 1));
  return geometry;
}

type Ground = (x: number, z: number) => number;

/** A lake as wide as its basin: it spreads from the middle until the ground is higher than the water. */
export function lakeMesh(body: WaterBody, ground: Ground, cell: number): THREE.BufferGeometry {
  const [cx, cz] = body.center, reach = Math.ceil(body.radius_m * 1.6 / cell), side = reach * 2 + 1;
  const deep = (i: number, j: number) => inBody(body, cx + i * cell, cz + j * cell, 1.6) && ground(cx + i * cell, cz + j * cell) < body.level_m;
  const wet = new Uint8Array(side * side), at = (i: number, j: number) => (j + reach) * side + i + reach, queue: [number, number][] = [];
  // A sea that became a lake may have its water anywhere on its floor.
  const near = body.area ? reach : Math.max(1, Math.round(body.radius_m * 0.25 / cell));
  for (let j = -near; j <= near; j++) for (let i = -near; i <= near; i++) if (deep(i, j)) { wet[at(i, j)] = 1; queue.push([i, j]); }
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (Math.abs(u) > reach || Math.abs(v) > reach || wet[at(u, v)] || !deep(u, v)) continue;
      // Past the lake's own rim lies other low ground, which isn't this lake.
      if (Math.hypot(u, v) * cell > body.radius_m * 1.5) continue;
      wet[at(u, v)] = 1;
      queue.push([u, v]);
    }
  }
  const positions: number[] = [], index: number[] = [], corner = new Map<number, number>();
  const point = (i: number, j: number) => {
    const key = j * 8192 + i;
    let found = corner.get(key);
    if (found === undefined) { found = positions.length / 3; positions.push(cx + i * cell, body.level_m, cz + j * cell); corner.set(key, found); }
    return found;
  };
  for (let j = -reach; j < reach; j++) for (let i = -reach; i < reach; i++) {
    if (!(wet[at(i, j)] || wet[at(i + 1, j)] || wet[at(i, j + 1)] || wet[at(i + 1, j + 1)])) continue;
    const a = point(i, j), b = point(i, j + 1), c = point(i + 1, j + 1), d = point(i + 1, j);
    index.push(a, b, c, a, c, d);
  }
  return waterMesh(positions, positions.flatMap((_, k) => k % 3 ? [] : [positions[k], positions[k + 2], 0, 1]), Array.from({ length: positions.length / 3 }, () => 0), index);
}

/** One unbroken river. It reaches past its banks, and the ground hides what lies under it. One that is `led` on past the edge of the world says how deep it is. */
export function riverMesh(river: Pick<River, "points" | "width_m" | "widths_m">, ground: Ground | null, spread = 1.3, led = false): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(river.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal");
  const long = curve.getLength(), count = Math.max(river.points.length, Math.round(long / 3)), rows: { p: THREE.Vector3; way: THREE.Vector3; half: number; along: number }[] = [];
  let along = 0;
  for (let i = 0; i <= count; i++) {
    const t = i / count, p = curve.getPoint(t), way = curve.getTangent(t).setY(0).normalize(), k = t * (river.points.length - 1), low = Math.min(river.points.length - 2, Math.floor(k));
    const width = river.widths_m ? THREE.MathUtils.lerp(river.widths_m[low], river.widths_m[low + 1] ?? river.widths_m[low], k - low) : river.width_m;
    if (i) along += Math.hypot(p.x - rows[i - 1].p.x, p.z - rows[i - 1].p.z);
    // The bed may stick up between two of the backend's points; water always covers its middle.
    if (ground) for (const side of [-0.35, 0, 0.35]) p.y = Math.max(p.y, ground(p.x - way.z * side * width, p.z + way.x * side * width) + 0.18);
    rows.push({ p, way, half: width / 2 * spread, along });
  }
  // Water never runs uphill, so a rise lifts everything above it.
  for (let i = rows.length - 2; i >= 0; i--) rows[i].p.y = Math.max(rows[i].p.y, rows[i + 1].p.y);
  const deep: number[] = [], positions: number[] = [], course: number[] = [], rush: number[] = [], index: number[] = [], across = [-1, -0.5, 0, 0.5, 1];
  rows.forEach(({ p, way, half, along: at }, i) => {
    const before = rows[Math.max(0, i - 2)], after = rows[Math.min(rows.length - 1, i + 2)], fall = (before.p.y - after.p.y) / (after.along - before.along || 1);
    for (const s of across) {
      positions.push(p.x + way.z * half * s, p.y, p.z - way.x * half * s);
      course.push(half * s, at, way.x, way.z);
      rush.push(THREE.MathUtils.smoothstep(fall, 0.03, 0.42));
      // 2 more than it is, because a mesh without this reads as 0 or 1.
      deep.push(2 + depthOf(half * 2 / spread, Math.abs(s) * spread));
    }
    if (i) for (let k = 1; k < across.length; k++) {
      const a = (i - 1) * across.length + k - 1, b = i * across.length + k - 1;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  });
  const mesh = waterMesh(positions, course, rush, index);
  if (led) mesh.setAttribute("deep", new THREE.Float32BufferAttribute(deep, 1));
  return mesh;
}

/** The water of a river that somebody drew. Its banks lie over its edge all along, and it has round ends on dry land. */
export function streamMesh({ points, widths_m, ends }: Stream): THREE.BufferGeometry {
  const rows = points.map(([x, y, z], i) => ({ x, y, z, half: widths_m[i] / 2 + HIDDEN })), round = (at: number, next: number) => {
    const end = rows[at], from = rows[next], long = Math.hypot(end.x - from.x, end.z - from.z) || 1;
    return [0.45, 0.8, 0.96, 1].map((out) => ({ x: end.x + (end.x - from.x) / long * end.half * out, y: end.y, z: end.z + (end.z - from.z) / long * end.half * out, half: end.half * Math.sqrt(Math.max(0.0004, 1 - out * out)) }));
  };
  const before = ends?.[0] ? round(0, 1).reverse() : [], after = ends?.[1] ? round(rows.length - 1, rows.length - 2) : [], all = [...before, ...rows, ...after];
  const positions: number[] = [], course: number[] = [], rush: number[] = [], index: number[] = [], across = [-1, -0.5, 0, 0.5, 1], alongs: number[] = [];
  all.forEach((row, i) => alongs.push(i ? alongs[i - 1] + Math.hypot(row.x - all[i - 1].x, row.z - all[i - 1].z) : 0));
  const wayAt = (i: number) => { const a = all[Math.max(0, i - 1)], b = all[Math.min(all.length - 1, i + 1)], long = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / long, (b.z - a.z) / long]; };
  all.forEach((row, i) => {
    const [wx, wz] = wayAt(i), [ax, az] = wayAt(Math.max(0, i - 1)), [bx, bz] = wayAt(Math.min(all.length - 1, i + 1)), low = Math.max(0, i - 2), high = Math.min(all.length - 1, i + 2);
    // Inside a bend the rows never cross: there the water is no wider than the bend is round.
    const turn = Math.atan2(ax * bz - az * bx, ax * bx + az * bz) / (alongs[Math.min(all.length - 1, i + 1)] - alongs[Math.max(0, i - 1)] || 1), round = 0.92 / Math.max(1e-6, Math.abs(turn));
    const fall = (all[low].y - all[high].y) / (alongs[high] - alongs[low] || 1);
    for (const s of across) {
      const off = s * (Math.sign(s) === Math.sign(-turn) ? Math.min(row.half, round) : row.half);
      positions.push(row.x + wz * off, row.y, row.z - wx * off);
      course.push(off, alongs[i], wx, wz);
      rush.push(THREE.MathUtils.smoothstep(fall, 0.03, 0.42));
    }
    if (i) for (let k = 1; k < across.length; k++) {
      const a = (i - 1) * across.length + k - 1, b = i * across.length + k - 1;
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  });
  return waterMesh(positions, course, rush, index);
}

/** A lake or a pool that somebody drew: flat, and a little wider than its shore. */
export function poolMesh({ center: [cx, cz], level, shore }: NonNullable<DrawnWater["lake"]>): THREE.BufferGeometry {
  const positions = [cx, level, cz], index: number[] = [], n = shore.length;
  for (const [x, z] of shore) for (const share of [0.5, 1]) {
    const dx = x - cx, dz = z - cz, out = share * (1 + (share === 1 ? HIDDEN / (Math.hypot(dx, dz) || 1) : 0));
    positions.push(cx + dx * out, level, cz + dz * out);
  }
  for (let i = 0; i < n; i++) {
    const a = 1 + i * 2, b = 1 + (i + 1) % n * 2;
    index.push(0, b, a, a, b, b + 1, a, b + 1, a + 1);
  }
  return waterMesh(positions, positions.flatMap((_, k) => k % 3 ? [] : [positions[k], positions[k + 2], 0, 1]), Array.from({ length: positions.length / 3 }, () => 0), index);
}
