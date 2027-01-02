import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { anyModel } from "./anyModel";
import { readModel } from "./files";

/** A model that was sculpted ahead of time (see `art/`), with a lighter copy for each distance. */
export interface Model {
  name: string;
  /** From the finest to the lightest. All of them share one material and its pictures. */
  levels: THREE.BufferGeometry[];
  material: THREE.MeshStandardMaterial;
  /** What moves it, for a model that can: each joint, the one it hangs from, and where it is in the pose it was made in. */
  joints?: { name: string; parent: string | null; at: THREE.Vector3 }[] | null;
  /** The rest of a model that is made of several materials, such as a car's trim and glass. A level it isn't in is empty. */
  also?: Model[];
  /** How often each copy is drawn over itself, for hair that is made of layers. */
  layers?: number;
  /** For a model that somebody brought: how large it is in its own file, and where the middle of its underside is there. */
  made?: { size: THREE.Vector3; foot: THREE.Vector3 };
}

const waiting = new Map<string, Promise<Model>>();

/** Opens a model once and keeps it: every world shares the same copy. */
export function openModel(group: string, name: string): Promise<Model> {
  const file = `${group}/${name}.glb`, existing = waiting.get(file);
  if (existing) return existing;
  const opened = readModel(file).then((data) => new GLTFLoader().parseAsync(data, "")).then(({ scene }) => group === "cars" ? inOnePiece(scene, name) : group === "own" ? anyModel(scene, name) : oneMaterial(scene, name));
  waiting.set(file, opened);
  // A file that didn't arrive may arrive next time.
  opened.catch(() => waiting.delete(file));
  return opened;
}

function oneMaterial(scene: THREE.Object3D, name: string): Model {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((item) => { if (item instanceof THREE.Mesh && !item.name.startsWith("UCX")) meshes.push(item); });
  meshes.sort((a, b) => a.name.localeCompare(b.name));
  scene.updateMatrixWorld(true);
  const bones = meshes[0] instanceof THREE.SkinnedMesh ? meshes[0].skeleton.bones : null;
  const joints = bones && bones.map((bone) => ({ name: bone.name, parent: bones.includes(bone.parent as THREE.Bone) ? bone.parent!.name : null, at: bone.getWorldPosition(new THREE.Vector3()) }));
  return { name, levels: meshes.map((mesh) => mesh.geometry as THREE.BufferGeometry), material: meshes[0].material as THREE.MeshStandardMaterial, joints };
}

/** A model whose pieces can move in a game, joined into one shape for each material, because here it stands still. */
export function inOnePiece(scene: THREE.Object3D, name: string): Model {
  scene.updateMatrixWorld(true);
  const kinds = new Map<THREE.MeshStandardMaterial, Map<number, THREE.BufferGeometry[]>>();
  let last = 0;
  scene.traverse((item) => {
    if (!(item instanceof THREE.Mesh) || item.name.startsWith("UCX")) return;
    let level = item as THREE.Object3D | null;
    while (level && !level.name.startsWith(`SM_${name}_LOD`)) level = level.parent;
    if (!level) return;
    const material = item.material as THREE.MeshStandardMaterial, number = Number(level.name.slice(`SM_${name}_LOD`.length)), kind = kinds.get(material) ?? new Map<number, THREE.BufferGeometry[]>();
    kinds.set(material, kind);
    kind.set(number, [...kind.get(number) ?? [], (item.geometry as THREE.BufferGeometry).clone().applyMatrix4(item.matrixWorld)]);
    last = Math.max(last, number);
  });
  const [first, ...also] = [...kinds].map(([material, levels]): Model => ({
    name, material, levels: Array.from({ length: last + 1 }, (_, i) => levels.has(i) ? mergeGeometries(levels.get(i)!) : nothing()),
  }));
  return { ...first, also };
}

/** A shape with nothing in it. */
const nothing = () => new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3)).setIndex([]);
