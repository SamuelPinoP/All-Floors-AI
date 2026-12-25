import * as THREE from "three";
import type { SceneObject } from "../types";
import type { Pose } from "./poses";

/** The faces of a merged mesh that belong to one object. */
export interface PickRange {
  start: number;
  count: number;
  id: string;
}

interface Part {
  mesh: THREE.Mesh;
  first: number;
  positions: Float32Array;
  normals: Float32Array;
}

const UP = new THREE.Vector3(0, 1, 0);

function placed({ position, rotation_y }: Pose | SceneObject, scale = new THREE.Vector3(1, 1, 1)): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromAxisAngle(UP, rotation_y), scale);
}

/** Which numbers of a position list belong to a range of faces. */
function span({ index }: THREE.BufferGeometry, { start, count }: PickRange): [number, number] {
  if (!index) return [start * 9, (start + count) * 9];
  let low = Infinity, high = -1;
  for (let i = start * 3; i < (start + count) * 3; i++) {
    low = Math.min(low, index.getX(i));
    high = Math.max(high, index.getX(i));
  }
  return [low * 3, (high + 1) * 3];
}

/**
 * Shows objects somewhere else before the change is saved.
 *
 * Objects share merged meshes, so this moves the vertices that belong to each one.
 */
export class Mover {
  private parts = new Map<string, Part[]>();

  constructor(private ranges: Map<THREE.Mesh, PickRange[]>, private objects: Map<string, SceneObject>) {}

  show(poses: Pose[]) {
    for (const pose of poses) {
      const object = this.objects.get(pose.id);
      if (!object) continue;
      const scale = new THREE.Vector3(...pose.size.map((value, axis) => value / Math.max(1e-6, object.size[axis])));
      const change = placed(pose, scale).multiply(placed(object).invert());
      for (const part of this.partsOf(pose.id)) {
        // A mesh with its own place needs the change in its own space.
        const local = part.mesh.matrix.clone().invert().multiply(change).multiply(part.mesh.matrix);
        this.write(part, local);
      }
    }
  }

  /** Takes an object out of sight, while something else stands in for it. */
  hide(id: string) {
    for (const part of this.partsOf(id)) this.write(part, new THREE.Matrix4().makeScale(0, 0, 0));
  }

  /** Puts one object back where it is saved. */
  bring(id: string) {
    for (const part of this.parts.get(id) ?? []) this.write(part, null);
    this.parts.delete(id);
  }

  /** Puts everything back where it is saved. */
  reset() {
    for (const parts of this.parts.values()) for (const part of parts) this.write(part, null);
    this.parts.clear();
  }

  /** Forgets the meshes, because they are being rebuilt. */
  clear() {
    this.parts.clear();
  }

  private partsOf(id: string): Part[] {
    const known = this.parts.get(id);
    if (known) return known;
    const parts: Part[] = [];
    for (const [mesh, ranges] of this.ranges) for (const range of ranges) {
      if (range.id !== id) continue;
      const [first, last] = span(mesh.geometry, range);
      const copy = (name: string) => (mesh.geometry.getAttribute(name)?.array as Float32Array | undefined ?? new Float32Array()).slice(first, last);
      parts.push({ mesh, first, positions: copy("position"), normals: copy("normal") });
    }
    this.parts.set(id, parts);
    return parts;
  }

  private write({ mesh, first, positions, normals }: Part, change: THREE.Matrix4 | null) {
    const turn = change && new THREE.Matrix3().getNormalMatrix(change), point = new THREE.Vector3();
    for (const [name, saved] of [["position", positions], ["normal", normals]] as const) {
      if (!saved.length) continue;
      const attribute = mesh.geometry.getAttribute(name) as THREE.BufferAttribute, array = attribute.array as Float32Array;
      for (let i = 0; i < saved.length; i += 3) {
        point.set(saved[i], saved[i + 1], saved[i + 2]);
        if (change && turn) {
          if (name === "position") point.applyMatrix4(change);
          else if (change.determinant()) point.applyMatrix3(turn).normalize();
        }
        point.toArray(array, first + i);
      }
      attribute.addUpdateRange(first, saved.length);
      attribute.needsUpdate = true;
    }
    // Found again when it is next needed, so the object doesn't vanish at the edge of the view.
    mesh.geometry.boundingSphere = null;
    mesh.geometry.boundingBox = null;
  }
}
