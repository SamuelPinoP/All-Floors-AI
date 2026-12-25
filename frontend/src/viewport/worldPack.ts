import * as THREE from "three";
import type { SceneObject } from "../types";
import type { Buildings } from "./buildings/buildings";
import { PlainWalls } from "./buildings/models";
import { exportTrees, treeKind, treeModel } from "./forest";
import { packScene, packZip, PackNames, placementOf, sameModel, trianglesOf, type PackFile, type Placement } from "./gamePack";
import catalog from "./models/catalog.json";
import { modelUrl } from "./models/library";
import { ObjectModels, toGlb } from "./worldExport";

export interface PackSource {
  objects: SceneObject[];
  buildings: Buildings;
  /** Surfaces that people made for single objects, by object id. */
  surfaces: Map<string, THREE.Material>;
  /** Rocks that nature left there, one mesh each, named after their model. */
  rocks: THREE.Mesh[];
  /** The road under a spot, or null beside the roads. */
  height: (x: number, z: number) => number | null;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A tree's parts at their real size: its shape is made one metre tall and wide. */
function treeParts(object: SceneObject, detail: 0 | 1 | 2): THREE.Mesh[] {
  const [tree] = exportTrees([object], detail);
  return (tree.children as THREE.Mesh[]).map((part) => { part.scale.copy(tree.scale); return part; });
}

/** Every model that a world uses, once, as a file for game engines, and a list of where each copy stands. */
export async function worldPack(world: string, { objects, buildings, surfaces, rocks, height }: PackSource): Promise<Blob> {
  const { props, old } = buildings, walls = new PlainWalls(buildings.pictures), names = new PackNames();
  const makers = [2, 1, 0].map((fine, level) => new ObjectModels(walls, undefined, fine, old, (object) => props.alone(object, old, level)));
  const known = new Map<string, { name: string; size: [number, number, number] }>(), files: PackFile[] = [], lines: string[] = [], placements: Placement[] = [];
  const add = async (key: string, label: string, size: SceneObject["size"], levels: THREE.Mesh[][]) => {
    const model = { name: names.take(label), size }, group = packScene({ name: model.name, levels });
    files.push({ name: model.name, bytes: new Uint8Array(await (await toGlb(group)).arrayBuffer()) });
    lines.push(`  ${model.name}: ${trianglesOf(group).join(" / ")} triangles`);
    known.set(key, model);
    return model;
  };
  for (const object of objects) {
    if (object.kind === "person") continue; // A person moves with a skeleton, which this pack doesn't hold.
    const tree = treeKind(object), stands = buildings.draws(object), key = tree ? treeModel(object, tree) : props.lookOf(object, old) ?? sameModel(object);
    let model = known.get(key);
    if (!model) {
      const alone = { ...object, position: [0, 0, 0] as SceneObject["position"], rotation_y: 0 }, own = surfaces.get(object.id);
      model = await add(key, tree ? `${tree} tree` : object.label.replace(/[ _-]*\d+$/, ""), object.size,
        tree ? ([0, 1, 2] as const).map((detail) => treeParts(alone, detail)) : (stands ? makers : makers.slice(0, 1)).map((maker) => maker.parts(alone, own)));
    }
    const [x, y, z] = object.position, wide = tree ? Math.max(object.size[0], object.size[2]) / Math.max(model.size[0], model.size[2]) : 1;
    placements.push(placementOf(model.name, object.label, new THREE.Matrix4().compose(
      new THREE.Vector3(x, (stands && object.kind !== "building" ? height(x, z) : null) ?? y, z), new THREE.Quaternion().setFromAxisAngle(UP, object.rotation_y),
      new THREE.Vector3(wide, tree ? object.size[1] / model.size[1] : 1, wide))));
  }
  const small = [0, 1, 2].map((level) => props.scattered(level));
  for (const [i, thing] of small[0].entries()) {
    const key = thing.geometry.uuid, model = known.get(key)
      ?? await add(key, thing.name.replace(/_\d+$/, ""), [1, 1, 1], small.map((level) => [new THREE.Mesh(level[i].geometry, level[i].material)]));
    placements.push(placementOf(model.name, thing.name, thing.matrixWorld));
  }
  for (const rock of rocks) {
    const key = rock.name.replace(/_\d+$/, ""), name = `SM_${key}`;
    if (!known.has(key)) {
      const reply = await fetch(modelUrl("rocks", key));
      if (!reply.ok) throw new Error("A rock's model could not be read. Try again.");
      files.push({ name, bytes: new Uint8Array(await reply.arrayBuffer()) });
      lines.push(`  ${name}: ${catalog.rocks[key as keyof typeof catalog.rocks].triangles.join(" / ")} triangles`);
      known.set(key, { name, size: [1, 1, 1] });
    }
    placements.push(placementOf(name, rock.name, rock.matrixWorld));
  }
  if (!files.length) throw new Error("This world has no models to save. Add a building or a tree first.");
  return packZip(world, files, lines, placements);
}
