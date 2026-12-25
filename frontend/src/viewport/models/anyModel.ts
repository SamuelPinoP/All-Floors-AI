import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Model } from "./library";

const LEVEL = /_LOD(\d+)/, SOLID = /^(UCX|UBX|USP|UCP)_/;

/** Which level of detail something belongs to, or null for a shape that is only there to collide with. */
function levelOf(item: THREE.Object3D): number | null {
  let level = 0, node: THREE.Object3D | null = item;
  for (; node; node = node.parent) {
    if (SOLID.test(node.name)) return null;
    const found = LEVEL.exec(node.name);
    if (found && !level) level = Number(found[1]);
  }
  return level;
}

/** A part of a file where it stands, with the few things every part has. A figure stands in the pose it was saved in. */
function plainPart(mesh: THREE.Mesh, coloured: boolean): THREE.BufferGeometry {
  const source = mesh.geometry as THREE.BufferGeometry, place = source.getAttribute("position"), count = place.count, geometry = new THREE.BufferGeometry();
  const spots = new Float32Array(count * 3), at = new THREE.Vector3();
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, at).toArray(spots, i * 3);
  geometry.setAttribute("position", new THREE.BufferAttribute(spots, 3));
  const copied = (name: string, size: number, missing: number) => {
    const from = source.getAttribute(name), values = new Float32Array(count * size).fill(missing);
    if (from) for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(size, from.itemSize); k++) values[i * size + k] = from.getComponent(i, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  };
  copied("uv", 2, 0);
  if (coloured) copied("color", 4, 1);
  const corners = source.index ? Array.from(source.index.array) : Array.from({ length: count - count % 3 }, (_, i) => i);
  // A part that was mirrored has its corners the other way round.
  if (mesh.matrixWorld.determinant() < 0) for (let i = 0; i + 2 < corners.length; i += 3) [corners[i + 1], corners[i + 2]] = [corners[i + 2], corners[i + 1]];
  geometry.setIndex(corners);
  if (source.hasAttribute("normal")) copied("normal", 3, 0); else geometry.computeVertexNormals();
  return geometry.applyMatrix4(mesh.matrixWorld);
}

/**
 * A model from any program: one shape for each of its materials, standing in a box of one metre with its
 * foot in the middle. Lighter copies named `_LOD1` and on are used for further away, and shapes to collide
 * with are left out.
 */
export function anyModel(scene: THREE.Object3D, name: string): Model {
  scene.updateMatrixWorld(true);
  const kinds = new Map<THREE.Material, Map<number, THREE.Mesh[]>>(), numbers = new Set<number>();
  scene.traverse((item) => {
    if (!(item instanceof THREE.Mesh) || !item.geometry.getAttribute("position")?.count) return;
    const level = levelOf(item), material = item.material as THREE.Material;
    if (level === null) return;
    numbers.add(level);
    const kind = kinds.get(material) ?? new Map<number, THREE.Mesh[]>();
    kinds.set(material, kind.set(level, [...kind.get(level) ?? [], item]));
  });
  const steps = [...numbers].sort((a, b) => a - b), box = new THREE.Box3();
  if (!steps.length) throw new Error("There is no model in this file.");
  const parts = [...kinds].map(([material, levels]): Model => ({
    name, material: material as THREE.MeshStandardMaterial,
    levels: steps.map((step) => levels.has(step) ? mergeGeometries(levels.get(step)!.map((mesh) => plainPart(mesh, (material as THREE.MeshStandardMaterial).vertexColors)))
      : new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3)).setIndex([])),
  }));
  for (const { levels: [finest] } of parts) if (finest.index!.count) { finest.computeBoundingBox(); box.union(finest.boundingBox!); }
  const size = box.getSize(new THREE.Vector3()).clampScalar(1e-6, Infinity), foot = box.getCenter(new THREE.Vector3()).setY(box.min.y);
  const fit = new THREE.Matrix4().makeScale(1 / size.x, 1 / size.y, 1 / size.z).multiply(new THREE.Matrix4().makeTranslation(-foot.x, -foot.y, -foot.z));
  for (const { levels } of parts) for (const level of levels) if (level.index!.count) { level.applyMatrix4(fit); level.boundingBox = null; }
  // What light passes through is drawn after what stands behind it.
  const [first, ...also] = parts.sort((a, b) => Number(a.material.transparent) - Number(b.material.transparent));
  return { ...first, ...(also.length ? { also } : {}), made: { size, foot } };
}
