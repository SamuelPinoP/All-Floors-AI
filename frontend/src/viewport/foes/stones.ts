import * as THREE from "three";
import type { Stone } from "../../engine/fight";
import { chance } from "../../engine/spells";
import type { Thud } from "../magic/earth";

const MOST = 24;

/** A rough lump with flat sides, about one metre across. */
function lump(): THREE.BufferGeometry {
  const shape = new THREE.IcosahedronGeometry(0.5, 1), at = shape.getAttribute("position"), colours = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    // The same corner belongs to several sides, so what happens to it only depends on where it is.
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), rough = 0.74 + 0.42 * chance(Math.round(x * 50), Math.round(y * 50) + Math.round(z * 50) * 7), grey = 0.78 + 0.3 * chance(Math.floor(i / 3), 5);
    at.setXYZ(i, x * rough, y * rough * 0.86, z * rough);
    colours.fill(grey, i * 3, i * 3 + 3);
  }
  shape.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  shape.computeVertexNormals();
  return shape;
}

/** The stones that enemies throw, in one draw call. */
export class Stones extends THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  constructor() {
    super(lump(), new THREE.MeshStandardMaterial({ color: 0x77716a, roughness: 0.95, vertexColors: true, flatShading: true }), MOST);
    this.count = 0;
    this.visible = false;
    this.castShadow = this.receiveShadow = true;
    this.frustumCulled = false;
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Shows them where they are now. Gives those that just came down. */
  show(stones: readonly Stone[]): Thud[] {
    const flying = stones.filter(({ landed }) => !landed).slice(0, MOST), place = new THREE.Matrix4(), turn = new THREE.Quaternion(), axis = new THREE.Vector3();
    flying.forEach(({ at, age, size, seed }, i) => {
      turn.setFromAxisAngle(axis.set(seed - 0.5, 0.3, 0.7 - seed).normalize(), age * (5 + seed * 5));
      this.setMatrixAt(i, place.compose(new THREE.Vector3(...at), turn, new THREE.Vector3().setScalar(size * 2)));
    });
    if (flying.length) this.instanceMatrix.needsUpdate = true;
    this.count = flying.length;
    this.visible = flying.length > 0;
    return stones.filter(({ landed }) => landed).map(({ at, size }) => ({ at: new THREE.Vector3(...at), hard: Math.min(0.6, 0.15 + size) }));
  }

  dispose(): this {
    this.geometry.dispose();
    this.material.dispose();
    return super.dispose();
  }
}
