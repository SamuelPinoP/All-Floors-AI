import * as THREE from "three";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { strToU8, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SceneObject } from "../types";
import { WIND_FILES } from "./packWind";
import { sharePictures } from "./sharedPictures";

/** One model of a pack, from the finest level to the lightest. Each level is a list of parts with a surface each. */
export interface PackModel {
  name: string;
  levels: THREE.Mesh[][];
  /** Simple shapes to collide with. Without them it's one shape around the whole model, and an empty list is for what people walk through. */
  solids?: THREE.BufferGeometry[];
}
/** Where a copy of a model stands: metres, y up, turned around y in radians. */
export interface Placement { model: string; name: string; position: number[]; rotation: number[]; scale: number[] }
/** A model file that was finished ahead of time and goes in as it is. */
export interface PackFile {
  name: string;
  bytes: Uint8Array;
  picture?: Uint8Array;
  /** What it is, for a program that sorts models into folders. */
  kind?: PackKind;
  /** People walk through it. */
  airy?: boolean;
}
export type PackKind = "Buildings" | "Plants" | "Cars" | "Rocks" | "Creatures" | "Things" | "Meadow";

export const plainName = (label: string) => label.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "Model";

/** Names in plain English letters, each used once, with what Unreal users expect in front: SM_ for a static mesh, SK_ for one with bones. */
export class PackNames {
  private used = new Set<string>();
  take(label: string, kind: "SM" | "SK" = "SM"): string {
    const base = `${kind}_${plainName(label)}`;
    let name = base;
    for (let i = 2; this.used.has(name.toLowerCase()); i++) name = `${base}_${String(i).padStart(2, "0")}`;
    this.used.add(name.toLowerCase());
    return name;
  }
}

/** All parts of one level as one mesh, with a surface for each kind of part. */
function oneMesh(name: string, parts: THREE.Mesh[]): THREE.Mesh {
  const surfaces: THREE.Material[] = [], bySurface = new Map<THREE.Material, THREE.BufferGeometry[]>(), windy = parts.some(({ geometry }) => geometry.hasAttribute("uv1"));
  for (const part of parts) {
    part.updateMatrix();
    const source = part.geometry, count = source.getAttribute("position").count, geometry = new THREE.BufferGeometry(), material = part.material as THREE.Material;
    for (const [attribute, size, empty] of [["position", 3, 0], ["normal", 3, 0], ["uv", 2, 0], ["color", 3, 1], ...windy ? [["uv1", 2, 0], ["uv2", 2, 0]] as const : []] as const) {
      const from = source.getAttribute(attribute), values = new Float32Array(count * size).fill(empty);
      if (from) for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) values[i * size + k] = from.getComponent(i, k);
      geometry.setAttribute(attribute, new THREE.BufferAttribute(values, size));
    }
    geometry.setIndex(source.index ? Array.from(source.index.array) : Array.from({ length: count }, (_, i) => i));
    if (!source.getAttribute("normal")) geometry.computeVertexNormals();
    geometry.applyMatrix4(part.matrix);
    if (!bySurface.has(material)) { bySurface.set(material, []); surfaces.push(material); }
    bySurface.get(material)!.push(geometry);
  }
  const merged = surfaces.map((surface) => mergeGeometries(bySurface.get(surface)!)!), whole = mergeGeometries(merged, true)!;
  for (const used of [...merged, ...[...bySurface.values()].flat()]) used.dispose();
  const mesh = new THREE.Mesh(whole, surfaces.length > 1 ? surfaces : surfaces[0]);
  mesh.name = name;
  return mesh;
}

// Directions spread evenly over a ball. A shape's furthest point along each one is enough for a simple hull.
const WAYS = Array.from({ length: 36 }, (_, i) => {
  const y = 1 - (i + 0.5) / 18, r = Math.sqrt(1 - y * y), a = i * 2.39996;
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
}).concat([[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((way) => new THREE.Vector3(...way)),
  [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x, y, z).normalize()))));

/** A closed shape without dents around a mesh and what hangs on it, simple enough for a game to test against all the time. */
export function hullOf(mesh: THREE.Mesh): THREE.BufferGeometry | null {
  const point = new THREE.Vector3(), best = WAYS.map(() => ({ far: -Infinity, at: new THREE.Vector3() }));
  for (const part of [mesh, ...mesh.children as THREE.Mesh[]]) {
    const at = part.geometry.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      point.fromBufferAttribute(at, i);
      if (part !== mesh) point.add(part.position);
      WAYS.forEach((way, k) => { const far = point.dot(way); if (far > best[k].far) { best[k].far = far; best[k].at.copy(point); } });
    }
  }
  const points = best.map((item) => item.at).filter((one, i, all) => all.findIndex((other) => other.distanceToSquared(one) < 1e-8) === i);
  if (points.length < 4) return null;
  const hull = new ConvexGeometry(points);
  return hull.getAttribute("position").count >= 12 ? hull : null;
}

const SOLID = new THREE.MeshBasicMaterial({ name: "Collision", color: "#5aa9e6", transparent: true, opacity: 0.25 });

/** A model as a game engine wants it: `_LOD0` and on for Unity and Unreal, and a `UCX_` shape to collide with for Unreal. */
export function packScene({ name, levels, solids }: PackModel): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  const meshes = levels.filter((parts) => parts.length).map((parts) => {
    const whole = oneMesh(name, parts.filter((part) => !part.userData.apart));
    for (const part of new Set(parts.map(({ userData }) => userData.apart as string | undefined))) {
      if (!part) continue;
      // It turns around its own middle, so its shape stays there and only the part moves.
      const pieces = parts.filter(({ userData }) => userData.apart === part), hub = pieces[0].position.clone(), piece = oneMesh(part, pieces.map((one) => new THREE.Mesh(one.geometry, one.material)));
      piece.position.copy(hub);
      whole.add(piece);
    }
    return whole;
  });
  // A level that is no lighter than the one before it is only weight.
  const useful = meshes.filter((mesh, i) => !i || mesh.geometry.index!.count < meshes[i - 1].geometry.index!.count * 0.92);
  useful.forEach((mesh, i) => {
    mesh.name = `${name}_LOD${i}`;
    for (const part of mesh.children) part.name = `${name}_${part.name}_LOD${i}`;
  });
  group.add(...useful);
  const hull = !solids && useful.length ? hullOf(useful[useful.length - 1]) : null;
  (solids ?? (hull ? [hull] : [])).forEach((shape, i) => {
    const solid = new THREE.Mesh(shape, SOLID);
    solid.name = `UCX_${name}_${String(i + 1).padStart(2, "0")}`;
    group.add(solid);
  });
  return group;
}

export const trianglesOf = (group: THREE.Group) => group.children.filter((child) => /_LOD\d$/.test(child.name))
  .map((child) => [child, ...child.children].reduce((sum, part) => sum + (part as THREE.Mesh).geometry.index!.count / 3, 0));

const README = (world: string, lines: string[], textures: number, windy: boolean) => `${world}: models for games
Made with All Floors AI. The models are yours to use in any game, sold or free.

What is in this ZIP
  Models/          one GLB file for each model${textures ? `
  Models/Textures/ pictures that several models share. Keep this folder next to the models` : ""}
  Previews/        what each one looks like${windy ? `
  Wind/            what makes trees and grass move, for Unreal, Unity and Godot` : ""}
  placements.json  where every copy stands in the world

Every model
  - 1 unit is 1 metre, y is up, and the origin is on the ground in the middle.
  - <name>_LOD0 is the finest. _LOD1 and _LOD2 are lighter ones for further away.
  - UCX_<name>_01 is a simple shape to collide with. Buildings have many, _01, _02 and on: their walls, floors and furniture, so people can walk in.
  - Buildings have rooms behind their doors. Each door is a part of its own that turns around its hinge, or slides: <name>_Door_1 and on. The lighter copies have no rooms.
  - A car is one node for each level, and in it a node for every part that moves, with its origin where it turns: wheels at their hubs, doors, bonnet and boot at their hinges, and the steering wheel. Its paint, trim and glass are three materials: change the colour of M_Car_Paint to paint it.
  - SK_ models are animals and monsters. Each has its skeleton, its skin and a clip for every movement: Stand, Walk, Run, its attacks, Hit, Sleep, Fall and more. It has one level, and no UCX_ shape: give it a capsule.
  - Hair is eight layers around the body, each with its picture cut off at another height, so every program shows it. For hair of its own, hide them and grow fur in your program from the BaseColor.
${windy ? `  - Trees have a last level for far away: two crossed cards with pictures of the tree from four sides.
  - Trees, bushes, grass and flowers carry weights for the wind in two more UV sets. TEXCOORD_1: how far the whole plant carries this corner, and how loosely it hangs, from 0 to 1. TEXCOORD_2: how far out on its limb it is, where 1 is 5 metres, and the limb's own beat.
  - SM_Grass and SM_Flower models are bunches to scatter with your program's foliage tools. placements.json doesn't list them, because a meadow has millions.
` : ""}  - Its pictures are BaseColor, Normal (OpenGL, green up) and ORM (occlusion, roughness and metalness in red, green and blue).
  - Colours at the corners (vertex colours) paint walls: multiply BaseColor by them if your engine doesn't by itself.

Unreal Engine 5
  Import a GLB with Interchange. It reads UCX_ shapes as collision by itself.
  Lighter copies: open the _LOD0 mesh and bring in _LOD1 and _LOD2 under LOD Import, or turn on Nanite and delete them.
Unity
  Add the glTFast package, then drag a GLB into the project. Put _LOD0, _LOD1 and _LOD2 in one LOD Group.
  Give the UCX_ mesh to a Mesh Collider with Convex on, and hide its renderer.
Godot 4
  Drag a GLB into the project. Rename the UCX_ mesh so it ends in -convcolonly and reimport, and it becomes the collision.
Blender
  File > Import > glTF 2.0. Hide the _LOD1, _LOD2 and UCX_ meshes: they stand in the same place on purpose.

Models
${lines.join("\n")}
`;

/** Everything in one ZIP file. */
export function packZip(world: string, files: PackFile[], lines: string[], placements: Placement[]): Blob {
  const shared = sharePictures(files), windy = files.some(({ name }) => /^SM_(Tree|Grass)_/.test(name));
  const entries: Record<string, [Uint8Array, { level: 0 | 6 }]> = { "README.txt": [strToU8(README(world, lines, shared.textures.size, windy)), { level: 6 }], "placements.json": [strToU8(JSON.stringify({ units: "metres", up: "y", rotation: "quaternion x y z w", placements }, null, 1)), { level: 6 }] };
  // These hold packed pictures already, so packing them again only takes time.
  for (const [name, bytes] of shared.textures) entries[`Models/Textures/${name}`] = [bytes, { level: 0 }];
  if (windy) for (const [name, text] of Object.entries(WIND_FILES)) entries[`Wind/${name}`] = [strToU8(text), { level: 6 }];
  for (const { name, bytes, picture } of shared.files) {
    entries[`Models/${name}.glb`] = [bytes, { level: 0 }];
    if (picture) entries[`Previews/${name}.png`] = [picture, { level: 0 }];
  }
  return new Blob([zipSync(entries) as BlobPart], { type: "application/zip" });
}

/** The parts of an object's pose that a placement needs. */
export function placementOf(model: string, name: string, matrix: THREE.Matrix4): Placement {
  const at = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3(), round = (value: number) => Number(value.toFixed(4));
  matrix.decompose(at, turn, scale);
  return { model, name, position: at.toArray().map(round), rotation: turn.toArray().map(round), scale: scale.toArray().map(round) };
}

/** What makes two objects the same model, wherever they stand. */
export const sameModel = (object: SceneObject) => JSON.stringify([object.kind, object.prop_kind, object.asset?.archetype, object.asset?.params, object.asset?.materials, object.asset?.custom_mesh, object.library_asset_id, object.size, object.color, object.accent, object.material, object.roof_material, object.feet]);
