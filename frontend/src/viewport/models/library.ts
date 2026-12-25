import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { readModel } from "./files";

/** A model that was sculpted ahead of time (see `art/`), with a lighter copy for each distance. */
export interface Model {
  name: string;
  /** From the finest to the lightest. All of them share one material and its pictures. */
  levels: THREE.BufferGeometry[];
  material: THREE.MeshStandardMaterial;
}

const waiting = new Map<string, Promise<Model>>();

/** Opens a model once and keeps it: every world shares the same copy. */
export function openModel(group: string, name: string): Promise<Model> {
  const key = `${group}/${name}`, existing = waiting.get(key);
  if (existing) return existing;
  const opened = readModel(group, name).then((file) => new GLTFLoader().parseAsync(file, "")).then(({ scene }): Model => {
    const meshes: THREE.Mesh[] = [];
    scene.traverse((item) => { if (item instanceof THREE.Mesh && !item.name.startsWith("UCX")) meshes.push(item); });
    meshes.sort((a, b) => a.name.localeCompare(b.name));
    return { name, levels: meshes.map((mesh) => mesh.geometry as THREE.BufferGeometry), material: meshes[0].material as THREE.MeshStandardMaterial };
  });
  waiting.set(key, opened);
  // A file that didn't arrive may arrive next time.
  opened.catch(() => waiting.delete(key));
  return opened;
}
