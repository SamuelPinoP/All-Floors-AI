import * as THREE from "three";
import { naturalSize, type BarkKind, type TreeKind } from "./treeShapes";

/** How far the ridges of a kind's bark stand over its furrows, in metres. */
const HIGH: Record<BarkKind, number> = { pine: 0.042, broadleaf: 0.032, palm: 0.03, dead: 0.024, oak: 0.046, birch: 0.010 };
/** Metres over the ground up to which bark stands out, and where it starts to lie flat again. */
const TOP = 3.2, FADE = 2.2;
/** The longest side a triangle keeps, in metres: on the trunk, and on roots and low branches. */
const TRUNK = 0.028, REST = 0.09;

/**
 * The wood of a tree for somebody who stands next to it. A picture of bumps can't change an outline, so
 * the triangles of its foot are divided and rounded here, and each corner says how far bark lifts it:
 * `bulge` is that way for the highest ridge, and the shader takes as much of it as the bark is high there.
 */
export function closeBark(wood: THREE.BufferGeometry, kind: TreeKind, bark: BarkKind, variant = 0): THREE.BufferGeometry {
  const { width, height } = naturalSize(kind, variant), scale = [width, height, width], first = wood.getAttribute("position").count;
  const at = Array.from(wood.getAttribute("position").array, (value, i) => value * scale[i % 3]), out: number[] = [], stored = wood.getAttribute("normal");
  const facing = (x: number, y: number, z: number) => { const long = Math.sqrt(x * x + y * y + z * z) || 1; out.push(x / long, y / long, z / long); };
  // The normals of a shape are stretched as it was squeezed, so the same factors take that back.
  for (let i = 0; i < first; i++) facing(stored.getX(i) / width, stored.getY(i) / height, stored.getZ(i) / width);

  // Limbs and roots are pieces of their own. The trunk is the piece that stands in the ground and reaches highest.
  let corners = Array.from(wood.index!.array);
  const piece = Int32Array.from({ length: first }, (_, i) => i), whole = (i: number): number => { while (piece[i] !== i) i = piece[i] = piece[piece[i]]; return i; };
  for (let i = 0; i < corners.length; i += 3) for (const k of [1, 2]) piece[whole(corners[i + k])] = whole(corners[i]);
  const reach = new Map<number, [number, number]>();
  for (let i = 0; i < first; i++) { const [low, high] = reach.get(whole(i)) ?? [Infinity, -Infinity], y = at[i * 3 + 1]; reach.set(whole(i), [Math.min(low, y), Math.max(high, y)]); }
  const stem = [...reach].filter(([, [low]]) => low < 0.1).sort(([, a], [, b]) => b[1] - a[1])[0]?.[0], onTrunk = Array.from({ length: first }, (_, i) => whole(i) === stem);

  // Halve the long sides near the ground, and their halves. Both triangles at a side agree on it, so no gap can open.
  const ends: number[] = [];
  for (let round = 0; round < 8; round++) {
    const halves = new Map<number, number>(), next: number[] = [];
    const half = (a: number, b: number): number => {
      const i = Math.min(a, b) * 3, j = Math.max(a, b) * 3, x = at[j] - at[i], y = at[j + 1] - at[i + 1], z = at[j + 2] - at[i + 2];
      if (Math.min(at[i + 1], at[j + 1]) >= TOP || x * x + y * y + z * z <= (onTrunk[a] ? TRUNK : REST) ** 2) return -1;
      const key = i * 1048576 + j, known = halves.get(key);
      if (known !== undefined) return known;
      // Between its two ends, the surface is round the way their normals say.
      const here = (x * out[i] + y * out[i + 1] + z * out[i + 2]) / 8, there = (x * out[j] + y * out[j + 1] + z * out[j + 2]) / 8;
      for (let c = 0; c < 3; c++) at.push((at[i + c] + at[j + c]) / 2 - out[i + c] * here + out[j + c] * there);
      facing(out[i] + out[j], out[i + 1] + out[j + 1], out[i + 2] + out[j + 2]);
      ends.push(i / 3, j / 3);
      halves.set(key, onTrunk.push(onTrunk[a]) - 1);
      return onTrunk.length - 1;
    };
    for (let i = 0; i < corners.length; i += 3) {
      let a = corners[i], b = corners[i + 1], c = corners[i + 2], ab = half(a, b), bc = half(b, c), ca = half(c, a);
      const cut = Number(ab >= 0) + Number(bc >= 0) + Number(ca >= 0);
      if (!cut) next.push(a, b, c);
      else if (cut === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else {
        // Turn it until its first side is cut, and its third isn't.
        while (ab < 0 || ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        if (cut === 1) next.push(a, ab, c, ab, b, c);
        else next.push(ab, b, bc, a, ab, bc, a, bc, c);
      }
    }
    corners = next;
  }

  const geometry = new THREE.BufferGeometry(), count = onTrunk.length, bulge = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const by = HIGH[bark] * (onTrunk[i] ? 1 : 0.35) * (1 - THREE.MathUtils.smoothstep(at[i * 3 + 1], FADE, TOP));
    for (let c = 0; c < 3; c++) bulge[i * 3 + c] = out[i * 3 + c] * by / scale[c];
  }
  for (const [name, { array, itemSize: size }] of Object.entries(wood.attributes)) {
    const values = new Float32Array(count * size);
    values.set(array);
    if (name === "position") at.forEach((value, i) => { values[i] = value / scale[i % 3]; });
    else for (let i = first; i < count; i++) for (let c = 0; c < size; c++) values[i * size + c] = (values[ends[(i - first) * 2] * size + c] + values[ends[(i - first) * 2 + 1] * size + c]) / 2;
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  }
  geometry.setAttribute("bulge", new THREE.BufferAttribute(bulge, 3));
  geometry.setIndex(corners);
  return geometry;
}
