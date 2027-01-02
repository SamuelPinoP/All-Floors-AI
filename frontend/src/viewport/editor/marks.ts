import * as THREE from "three";
import type { Skin } from "./draft";

/** Where a mark stops spreading. */
export interface Fence {
  /** At an edge where the shape turns by more than this many degrees. */
  crease: number;
  /** Where another surface begins, such as the glass of a car. */
  border: boolean;
}
export const FENCE: Fence = { crease: 70, border: true };

/** Which corner every triangle has where, with corners in one place counted as one, across all surfaces of a part. */
const known = new WeakMap<THREE.BufferGeometry, { shapes: THREE.BufferGeometry[]; corners: Int32Array[] }>();

function cornersOf(shapes: THREE.BufferGeometry[]): Int32Array[] {
  const kept = known.get(shapes[0]);
  if (kept && kept.shapes.length === shapes.length && kept.shapes.every((shape, i) => shape === shapes[i])) return kept.corners;
  const numbers = new Map<string, number>(), box = new THREE.Box3();
  for (const shape of shapes) { shape.computeBoundingBox(); box.union(shape.boundingBox!); }
  const grain = 2e4 / (box.getSize(new THREE.Vector3()).length() || 1);
  const corners = shapes.map((shape) => {
    const at = shape.getAttribute("position"), index = shape.index, own = Int32Array.from({ length: at.count }, (_, i) => {
      const key = `${Math.round(at.getX(i) * grain)},${Math.round(at.getY(i) * grain)},${Math.round(at.getZ(i) * grain)}`;
      if (!numbers.has(key)) numbers.set(key, numbers.size);
      return numbers.get(key)!;
    });
    return index ? Int32Array.from(index.array, (i) => own[i]) : own;
  });
  known.set(shapes[0], { shapes, corners });
  return corners;
}

/**
 * The triangles under a brush at `centre`, `wide` across in the part's own measures. The mark starts at the
 * triangle that was touched and spreads from one to the next until an edge or a border stops it, so a brush
 * that reaches over the edge of a roof leaves the windows alone.
 */
export function underBrush(skins: readonly Pick<Skin, "geometry">[], touched: { skin: number; face: number }, centre: THREE.Vector3, wide: number, { crease, border }: Fence): Set<number>[] {
  const shapes = skins.map(({ geometry }) => geometry), corners = cornersOf(shapes), found = shapes.map(() => new Set<number>());
  const near = new Map<string, { skin: number; face: number; way: THREE.Vector3 }>(), edges = new Map<string, string[]>(), [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], middle = new THREE.Vector3();
  const sides = (skin: number, face: number) => [0, 1, 2].map((k) => { const p = corners[skin][face * 3 + k], q = corners[skin][face * 3 + (k + 1) % 3]; return p < q ? `${p},${q}` : `${q},${p}`; });
  shapes.forEach((shape, skin) => {
    if (border && skin !== touched.skin) return;
    const at = shape.getAttribute("position"), index = shape.index, count = (index?.count ?? at.count) / 3;
    for (let face = 0; face < count; face++) {
      [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(at, index ? index.getX(face * 3 + k) : face * 3 + k));
      const own = skin === touched.skin && face === touched.face;
      if (!own && Math.min(a.distanceTo(centre), b.distanceTo(centre), c.distanceTo(centre), middle.copy(a).add(b).add(c).divideScalar(3).distanceTo(centre)) > wide) continue;
      const key = `${skin}:${face}`, way = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      near.set(key, { skin, face, way });
      for (const side of sides(skin, face)) { const list = edges.get(side); if (list) list.push(key); else edges.set(side, [key]); }
    }
  });
  const first = `${touched.skin}:${touched.face}`, start = near.get(first)!, limit = Math.cos(THREE.MathUtils.degToRad(crease)), waiting = [first];
  found[touched.skin].add(touched.face);
  while (waiting.length) {
    const from = near.get(waiting.pop()!)!;
    for (const side of sides(from.skin, from.face)) for (const key of edges.get(side)!) {
      const next = near.get(key)!;
      // Triangles without a size face nowhere, and never stop a mark. What looks away from the brush is another side of the part.
      if (found[next.skin].has(next.face) || (next.way.lengthSq() > 0 && (next.way.dot(start.way) < 0.3 || (from.way.lengthSq() > 0 && next.way.dot(from.way) < limit)))) continue;
      found[next.skin].add(next.face);
      waiting.push(key);
    }
  }
  return found;
}
