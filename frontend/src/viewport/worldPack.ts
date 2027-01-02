import * as THREE from "three";
import { trunkOf } from "../lib/trees";
import type { SceneObject } from "../types";
import type { Buildings, Own } from "./buildings/buildings";
import { insideOf } from "./buildings/rooms";
import { resolveAsset } from "./assets";
import { isBeast, type Leaver } from "./creatures/leave";
import { creatureKey } from "./creatures/recipe";
import { PlainWalls } from "./buildings/models";
import { exportTrees, treeKind, treeModel, type TreeLooks } from "./forest";
import { packScene, packZip, PackNames, placementOf, sameModel, trianglesOf, type PackFile, type PackKind, type Placement } from "./gamePack";
import catalog from "./models/catalog.json";
import { dressed } from "./models/dress";
import { readModel } from "./models/files";
import type { TreeKind } from "./treeShapes";
import { stemOf, type WildModel } from "./wild/wildModels";
import { ObjectModels, toGlb } from "./worldExport";

export interface PackSource {
  objects: SceneObject[];
  /** An animal or a monster with its bones and movements. */
  creature?: (object: SceneObject) => Promise<Leaver>;
  buildings: Buildings;
  /** Pixels along one side of the pictures on walls. */
  side: number;
  /** Pictures of what trees wear. */
  bark: TreeLooks;
  /** Surfaces that people made for single objects, by object id. */
  surfaces: Map<string, Own>;
  /** Bins, barrels and the like around its streets, from the finest level to the lightest. */
  small: THREE.Mesh[][];
  /** Sculpted rocks and fallen wood that nature left there, one mesh each. */
  rocks: THREE.Mesh[];
  /** Cacti, bushes and other wild things. */
  wild: WildModel[];
  /** Grass and flowers to scatter. They grow in the millions, so no list says where each stands. */
  meadow: { name: string; levels: THREE.Mesh[][] }[];
  /** The road under a spot, or null beside the roads. */
  height: (x: number, z: number) => number | null;
  /** A small PNG of a model, to find it by. */
  picture: (model: THREE.Object3D) => Promise<Uint8Array>;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A tree's parts at their real size: its shape is made one metre tall and wide. */
function treeParts(object: SceneObject, looks: TreeLooks, detail: 0 | 1 | 2): THREE.Mesh[] {
  const [tree] = exportTrees([object], looks, detail);
  return (tree.children as THREE.Mesh[]).map((part) => { part.scale.copy(tree.scale); return part; });
}

/** A tree from the finest level to two cards with pictures of it. */
function treeLevels(object: SceneObject, kind: TreeKind, looks: TreeLooks): THREE.Mesh[][] {
  const levels = ([0, 1, 2] as const).map((detail) => treeParts(object, looks, detail)), far = looks.far(treeModel(object, kind), levels[1]);
  return far ? [...levels, [far]] : levels;
}

/** The walls, floors and furniture of a building that can be walked into, as boxes, and of a tree its trunk, so people can walk under its crown. */
export function solidsOf(object: SceneObject): THREE.BufferGeometry[] | undefined {
  if (treeKind(object)) {
    const thick = trunkOf(object), tall = Math.min(object.size[1], Math.max(1, object.size[1] * 0.4));
    return [new THREE.CylinderGeometry(thick * 0.8, thick, tall, 8).translate(0, tall / 2, 0)];
  }
  const inside = insideOf(object);
  return inside ? [...inside.blocks, ...inside.floors].map(({ x0, y0, z0, x1, y1, z1 }) =>
    new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)) : undefined;
}

/** What a model looks like up close, by itself. */
const finest = (model: THREE.Group) => model.children[0].clone();

/** Makes what a game engine gets of one object: its parts at each level of detail, from the finest to the lightest. */
export class PackMaker {
  private makers: ObjectModels[];

  constructor(private buildings: Buildings, side: number, private bark: TreeLooks) {
    const { props, old } = buildings, walls = new PlainWalls(buildings.pictures(side));
    this.makers = [2, 1, 0].map((fine, level) => new ObjectModels(walls, undefined, fine, old, (object) => props.alone(object, old, level), level > 0));
  }

  levels(object: SceneObject, own?: Own): THREE.Mesh[][] {
    const alone = { ...object, position: [0, 0, 0] as SceneObject["position"], rotation_y: 0 };
    const kind = treeKind(object);
    if (kind) return treeLevels(alone, kind, this.bark);
    return (this.buildings.draws(object) ? this.makers : this.makers.slice(0, 1)).map((maker) => maker.parts(alone, own, true));
  }
}

/** Every model that a world uses, once, as a file, a line on each, and where every copy stands. */
export async function collectPack({ objects, creature, buildings, side, bark, surfaces, small, rocks, wild, meadow, height, picture }: PackSource): Promise<{ files: PackFile[]; lines: string[]; placements: Placement[] }> {
  const { props, old } = buildings, maker = new PackMaker(buildings, side, bark), names = new PackNames();
  const known = new Map<string, { name: string; size: [number, number, number] }>(), files: PackFile[] = [], lines: string[] = [], placements: Placement[] = [];
  const add = async (kind: PackKind, key: string, label: string, size: SceneObject["size"], levels: THREE.Mesh[][], solids?: THREE.BufferGeometry[]) => {
    const model = { name: names.take(label), size }, group = packScene({ name: model.name, levels, solids });
    files.push({ name: model.name, bytes: new Uint8Array(await (await toGlb(group)).arrayBuffer()), picture: await picture(finest(group)), kind, airy: solids?.length === 0 });
    lines.push(`  ${model.name}: ${trianglesOf(group).join(" / ")} triangles`);
    known.set(key, model);
    return model;
  };
  for (const object of objects) {
    if (object.kind === "person") continue; // A person moves with a skeleton, which this pack doesn't hold.
    if (creature && isBeast(object)) {
      const key = `beast ${creatureKey(resolveAsset(object))} ${object.size[1]} ${JSON.stringify(object.parts?.foe?.attacks?.map(({ how }) => how) ?? [])}`;
      let model = known.get(key);
      if (!model) {
        const { group, clips } = await creature({ ...object, position: [0, 0, 0], rotation_y: 0 });
        model = { name: names.take(object.label.replace(/[ _-]*\d+$/, ""), "SK"), size: object.size };
        group.name = model.name;
        group.animations = clips;
        files.push({ name: model.name, bytes: new Uint8Array(await (await toGlb(group)).arrayBuffer()), picture: await picture(group), kind: "Creatures" });
        lines.push(`  ${model.name}: ${group.children.reduce((sum, part) => sum + (part instanceof THREE.SkinnedMesh ? part.geometry.index!.count / 3 : 0), 0)} triangles, ${clips.length} clips (${clips.map(({ name }) => name).join(", ")})`);
        known.set(key, model);
      }
      const [x, y, z] = object.position;
      placements.push(placementOf(model.name, object.label, new THREE.Matrix4().makeRotationY(object.rotation_y).setPosition(x, y, z)));
      continue;
    }
    const car = props.carOf(object, old);
    if (car) {
      const file = `SM_${car.name}`, key = `${file} ${car.paint.getHexString()}`, [x, y, z] = object.position;
      let model = known.get(key);
      if (!model) {
        model = { name: names.take(object.label.replace(/[ _-]*\d+$/, "")), size: object.size };
        const look = new THREE.Group().add(...props.alone(object, old) ?? []);
        files.push({ name: model.name, bytes: dressed(await readModel(`cars/${car.name}.glb`), file, model.name, car.paint), picture: await picture(look), kind: "Cars" });
        lines.push(`  ${model.name}: ${catalog.cars[car.name as keyof typeof catalog.cars].triangles.join(" / ")} triangles`);
        known.set(key, model);
      }
      placements.push(placementOf(model.name, object.label, new THREE.Matrix4().compose(new THREE.Vector3(x, height(x, z) ?? y, z), new THREE.Quaternion().setFromAxisAngle(UP, object.rotation_y), car.scale)));
      continue;
    }
    const tree = treeKind(object), stands = buildings.draws(object), key = tree ? treeModel(object, tree) : props.lookOf(object, old) ?? sameModel(object);
    let model = known.get(key);
    if (!model) {
      model = await add(tree ? "Plants" : object.kind === "building" ? "Buildings" : "Things", key, tree ? `Tree ${tree}` : object.label.replace(/[ _-]*\d+$/, ""), object.size, maker.levels(object, surfaces.get(object.id)), solidsOf(object));
    }
    const [x, y, z] = object.position, wide = tree ? Math.max(object.size[0], object.size[2]) / Math.max(model.size[0], model.size[2]) : 1;
    placements.push(placementOf(model.name, object.label, new THREE.Matrix4().compose(
      new THREE.Vector3(x, (stands && object.kind !== "building" ? height(x, z) : null) ?? y, z), new THREE.Quaternion().setFromAxisAngle(UP, object.rotation_y),
      new THREE.Vector3(wide, tree ? object.size[1] / model.size[1] : 1, wide))));
  }
  for (const [i, thing] of (small[0] ?? []).entries()) {
    const key = thing.geometry.uuid, model = known.get(key)
      ?? await add("Things", key, thing.name.replace(/_\d+$/, ""), [1, 1, 1], small.map((level) => [new THREE.Mesh(level[i].geometry, level[i].material)]));
    placements.push(placementOf(model.name, thing.name, thing.matrixWorld));
  }
  for (const rock of rocks) {
    const [folder, key] = rock.userData.model as ["rocks" | "wood", string], name = `SM_${key}`;
    if (!known.has(key)) {
      files.push({ name, bytes: new Uint8Array(await readModel(`${folder}/${key}.glb`)), picture: await picture(new THREE.Mesh(rock.geometry, rock.material)), kind: folder === "rocks" ? "Rocks" : "Plants" });
      lines.push(`  ${name}: ${(catalog[folder] as Record<string, { triangles: number[] }>)[key].triangles.join(" / ")} triangles`);
      known.set(key, { name, size: [1, 1, 1] });
    }
    placements.push(placementOf(name, rock.name, rock.matrixWorld));
  }
  for (const [i, { key, name, at, turn, scale, parts, solid }] of wild.entries()) {
    const sized = (mesh: THREE.Mesh) => { mesh.scale.copy(scale); return mesh; };
    const model = known.get(key) ?? await add("Plants", key, name, scale.toArray(), ([0, 1, 2] as const).map((detail) => parts(detail).map(sized)), solid === "stem" ? [stemOf(scale.y)] : solid ? undefined : []);
    placements.push(placementOf(model.name, `${name} ${i + 1}`, new THREE.Matrix4().compose(at, turn, scale.clone().divide(new THREE.Vector3(...model.size)))));
  }
  if (files.length) for (const { name, levels } of meadow) await add("Meadow", name, name, [1, 1, 1], levels, []);
  if (!files.length) throw new Error("This world has no models to save. Add a building or a tree first.");
  return { files, lines, placements };
}

/** The same as a ZIP for game engines. */
export async function worldPack(world: string, source: PackSource): Promise<Blob> {
  const { files, lines, placements } = await collectPack(source);
  return packZip(world, files, lines, placements);
}
