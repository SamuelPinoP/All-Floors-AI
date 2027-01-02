import * as THREE from "three";
import type { Model } from "./library";

/** One copy of a model: where it stands and how large it is, which says how far away its details can be seen. */
export interface Copy {
  matrix: THREE.Matrix4;
  size: number;
  /** The object it draws, when people can pick it. */
  id?: string;
  /** The colour of its painted parts. */
  tint?: THREE.Color;
}

const at = new THREE.Vector3();

/** One model drawn many times in a few calls, each copy lighter the further away it is. */
export class Copies {
  readonly meshes: THREE.InstancedMesh[];

  /** `reach` says how many times its own size away a copy changes to the next level, and where it is too small to see. */
  constructor(readonly model: Model, readonly material: THREE.Material, private reach: number[], private coarser = 0) {
    const hair = Boolean(model.layers);
    this.meshes = model.levels.map((geometry) => {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.count = 0;
      mesh.name = model.name;
      mesh.frustumCulled = false;
      mesh.castShadow = !hair;
      mesh.receiveShadow = true;
      return mesh;
    });
  }

  /** Sorts the copies by how far they are from the eye. */
  fill(copies: Copy[], eye: THREE.Vector3) {
    const shown: Copy[][] = this.meshes.map(() => []);
    for (const copy of copies) {
      const away = at.setFromMatrixPosition(copy.matrix).distanceTo(eye) / copy.size, level = this.reach.findIndex((reach) => away < reach);
      if (level < 0) continue;
      // Nobody sees single hairs from far away, so hair has fewer levels than what it grows on.
      if (!this.model.layers) shown[Math.min(this.meshes.length - 1, level + this.coarser)].push(copy);
      else for (let i = 0; i < this.model.layers; i++) shown[level + this.coarser]?.push(copy);
    }
    this.meshes.forEach((mesh, level) => {
      const list = shown[level], tinted = list.some(({ tint }) => tint);
      if (mesh.instanceMatrix.count < list.length) {
        mesh.dispose();
        const room = Math.ceil(list.length * 1.4 + 4);
        mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(room * 16), 16);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = null;
      }
      list.forEach(({ matrix, tint }, i) => {
        mesh.setMatrixAt(i, matrix);
        if (tinted) mesh.setColorAt(i, tint ?? WHITE);
      });
      mesh.count = list.length;
      mesh.visible = list.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.userData.ids = list.map(({ id }) => id);
      mesh.boundingSphere = mesh.boundingBox = null;
    });
  }

  /** The model stays open for the next world. */
  dispose() {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
  }
}

const WHITE = new THREE.Color(1, 1, 1);
