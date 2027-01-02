import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { MaterialSettings, PersonLook, SceneObject } from "../types";
import { animated, CLIPS, type ClipName } from "./character/clips";
import { buildAssetGeometry, resolveAsset } from "./assets";
import { chosen, standOn, type Clad, type Own, type Surface } from "./buildings/buildings";
import { BuildingModels, PlainWalls } from "./buildings/models";
import type { Wall } from "./buildings/wallSurfaces";
import type { Leaver } from "./creatures/leave";
import { exportTrees, treeKind, type TreeLooks } from "./forest";
import type { Outfit } from "./people/tailor";
import type { SurfacePictures } from "./surfacePictures";
import { pbrMaterial, projectGeometry } from "./pbr";
import type { SkyState } from "./skyModel";
import { closeGlb, openGlb, under, withNamedPictures, type Glb } from "./models/glbFile";
import { isStreetThing } from "./streets/furniture";
import { roadModels } from "./streets/roadModels";
import { RoadHeights, type Lane } from "./streets/roads";

export interface WorldParts {
  /** The ground you can edit, with a picture of its surface when that is drawn by the graphics card. */
  terrain: THREE.Mesh | null;
  ground: HTMLCanvasElement | null;
  /** The hills or sea bed around it, and their picture. */
  around: THREE.Mesh | null;
  aroundGround: HTMLCanvasElement | null;
  roads: Lane[];
  water: THREE.Object3D;
  /** Paving, kerbs and shrubs that the studio adds around buildings. */
  dressing: THREE.Object3D[];
  /** Rocks, trunks, cacti and bushes that nature left there and the small things of its streets, one node each. */
  scattered?: THREE.Object3D[];
  objects: SceneObject[];
  /** The bodies and clothes of everybody. */
  people?: Map<string, Outfit>;
  /** Animals and monsters with their bones and movements, by object id. */
  creatures?: Map<string, Leaver>;
  /** Surfaces that people made for single objects, by object id, with their pictures loaded. */
  surfaces: Map<string, Own>;
  /** Pictures of what walls and roofs are made of. */
  walls: ((wall: Wall) => SurfacePictures) | null;
  /** Pictures of what trees wear. */
  bark: TreeLooks;
  /** Iron street lamps instead of modern ones. */
  old?: boolean;
  /** The finished model of a street thing that has one. */
  body?: (object: SceneObject) => THREE.Mesh[] | null;
  sky: Pick<SkyState, "light" | "lightDirection" | "lightIntensity"> | null;
}

/** One copy of a mesh under a name of its own, sharing its shape and surface with the others. */
function named(name: string, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

function pictured(canvas: HTMLCanvasElement): THREE.Texture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.mimeType = "image/jpeg";
  return texture;
}

/** glTF keeps how clear a surface is in its colour picture, so the two pictures become one. */
function withClearness(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const mask = material.alphaMap?.image as CanvasImageSource & { width: number; height: number } | undefined;
  if (!mask) return material;
  const colour = material.map?.image as typeof mask | undefined, { width, height } = colour ?? mask;
  const draw = (picture?: CanvasImageSource) => {
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    if (picture) context.drawImage(picture, 0, 0, width, height);
    return { canvas, context, picture: context.getImageData(0, 0, width, height) };
  };
  const { canvas, context, picture } = draw(colour), clear = draw(mask).picture.data;
  for (let i = 0; i < clear.length; i += 4) picture.data[i + 3] = clear[i + 1];
  context.putImageData(picture, 0, 0);
  const copy = material.clone(), from = material.map ?? material.alphaMap!;
  copy.map = new THREE.CanvasTexture(canvas);
  copy.map.colorSpace = THREE.SRGBColorSpace;
  copy.map.wrapS = from.wrapS; copy.map.wrapT = from.wrapT;
  copy.alphaMap = null;
  return copy;
}

const turned = new WeakMap<THREE.Texture, THREE.Texture>();

/** The same bumps for a file whose pictures start at the top: up is the other way there, and green says up. */
function turnedBumps(bumps: THREE.Texture): THREE.Texture {
  const known = turned.get(bumps);
  if (known) return known;
  const { width, height } = bumps.image as HTMLCanvasElement, canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.drawImage(bumps.image as CanvasImageSource, 0, 0);
  // The difference with pure green turns only green around.
  context.globalCompositeOperation = "difference";
  context.fillStyle = "#0f0";
  context.fillRect(0, 0, width, height);
  const copy = bumps.clone();
  copy.source = new THREE.Source(canvas);
  turned.set(bumps, copy);
  return copy;
}

/** Turns the bumps of a model around for its file. The exporter turns the pictures over but not what they say. */
function turnBumps(root: THREE.Object3D): () => void {
  const before = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>(), copies = new Map<string, THREE.Material>();
  const copyOf = (material: THREE.Material, tangents: boolean) => {
    const { normalMap, normalScale } = material as THREE.MeshStandardMaterial;
    if (!normalMap?.image || !normalScale) return material;
    const key = `${material.uuid} ${tangents}`;
    if (!copies.has(key)) {
      const copy = material.clone() as THREE.MeshStandardMaterial;
      if (normalMap.flipY) copy.normalMap = turnedBumps(normalMap);
      copy.normalScale = fileBumpScale(normalScale, tangents);
      copies.set(key, copy);
    }
    return copies.get(key)!;
  };
  root.traverse((part) => {
    if (!(part instanceof THREE.Mesh)) return;
    const tangents = part.geometry.hasAttribute("tangent");
    before.set(part, part.material);
    part.material = Array.isArray(part.material) ? part.material.map((one) => copyOf(one, tangents)) : copyOf(part.material, tangents);
  });
  return () => { for (const [mesh, material] of before) mesh.material = material; };
}

/**
 * The bumps' strength as three.js 0.188's exporter reads it. That exporter turns green around by itself,
 * for a mesh without tangents unless `y` is below 0, and with tangents when it is: the bumps above are
 * already what the file needs, so the sign says that they are, and the exporter keeps them as they are.
 */
export function fileBumpScale(scale: THREE.Vector2, tangents: boolean): THREE.Vector2 {
  const x = Math.abs(scale.x), y = Math.abs(scale.y);
  return new THREE.Vector2(x, tangents ? y : -y);
}

/** The same surface without what only the studio's own shaders can draw. */
function plain(material: THREE.Material): THREE.Material {
  if (material instanceof THREE.MeshStandardMaterial) {
    const copy = new THREE.MeshStandardMaterial({
      color: material.color, map: material.map, roughness: material.roughness, metalness: material.metalness,
      transparent: material.transparent, opacity: material.opacity, side: material.side, vertexColors: material.vertexColors,
    });
    copy.name = material.name;
    return copy;
  }
  return material;
}

/** The same shape without the corners' extra numbers that only the studio's shaders use. */
function readable(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const plain = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv", "color"]) if (geometry.hasAttribute(name)) plain.setAttribute(name, geometry.getAttribute(name));
  plain.setIndex(geometry.index);
  return plain;
}

/** Copies of one shape as a single mesh, because few programs read glTF's instancing extension. */
function spread(mesh: THREE.InstancedMesh): THREE.Mesh {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const { position, normal } = source.attributes, size = position.count;
  const positions = new Float32Array(size * mesh.count * 3), normals = new Float32Array(size * mesh.count * 3), colors = new Float32Array(size * mesh.count * 3);
  const matrix = new THREE.Matrix4(), turn = new THREE.Matrix3(), point = new THREE.Vector3(), tint = new THREE.Color(1, 1, 1);
  for (let copy = 0; copy < mesh.count; copy++) {
    mesh.getMatrixAt(copy, matrix);
    turn.getNormalMatrix(matrix);
    if (mesh.instanceColor) mesh.getColorAt(copy, tint);
    for (let i = 0; i < size; i++) {
      const at = (copy * size + i) * 3;
      point.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(positions, at);
      point.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(normals, at);
      tint.toArray(colors, at);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = plain(mesh.material as THREE.Material) as THREE.MeshStandardMaterial;
  material.vertexColors = true;
  return new THREE.Mesh(geometry, material);
}

/** Builds objects as the viewport does, one node each, so that they can be picked and moved elsewhere. */
export class ObjectModels {
  private shapes = new Map<string, THREE.Mesh[]>();
  private buildings: BuildingModels;
  private surfaces: Record<string, THREE.Material> = {
    structure: new THREE.MeshStandardMaterial({ name: "Structure", vertexColors: true, roughness: 0.48, metalness: 0.2 }),
    metal: new THREE.MeshStandardMaterial({ name: "Metal", vertexColors: true, roughness: 0.32, metalness: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ name: "Wood", vertexColors: true, roughness: 0.82, metalness: 0.04 }),
    foliage: new THREE.MeshStandardMaterial({ name: "Leaves", vertexColors: true, roughness: 0.96, side: THREE.DoubleSide }),
  };
  private light = new THREE.MeshBasicMaterial({ name: "Glow", vertexColors: true, side: THREE.DoubleSide });

  constructor(walls: PlainWalls, private surface?: Surface, fine?: number, old?: boolean, body?: WorldParts["body"], shut?: boolean) { this.buildings = new BuildingModels(walls, fine, old, body, shut); }

  model(object: SceneObject, own: Own = {}): THREE.Group {
    const asset = resolveAsset(object);
    const key = JSON.stringify([asset.archetype, asset.params, asset.materials, asset.custom_mesh, object.size, object.material, object.roof_material, (object.kind === "building" || isStreetThing(object)) && [object.color, object.accent, object.emissive]]);
    let shape = this.shapes.get(key);
    if (!shape) this.shapes.set(key, shape = this.parts(object, own));
    const group = new THREE.Group();
    group.name = object.label;
    group.add(...shape.map((part) => part.clone()));
    const on = standOn(object, this.surface);
    group.position.set(...object.position);
    group.rotation.y = object.rotation_y;
    if (on) group.position.y = on.y;
    if (on?.up) group.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...on.up).normalize()));
    return group;
  }

  /** The parts of one object, standing at the middle of the world. `apart` keeps a car's wheels and a building's doors as parts of their own. */
  parts(object: SceneObject, own: Own = {}, apart = false): THREE.Mesh[] {
    const custom: Own = {};
    for (const [side, settings] of Object.entries(chosen(object)) as [Clad, MaterialSettings][]) {
      custom[side] = withClearness((own[side] ?? pbrMaterial(settings, (item) => item)) as THREE.MeshStandardMaterial);
    }
    if (object.kind === "building" || isStreetThing(object)) return this.buildings.parts(object, custom, apart);
    const built = buildAssetGeometry(object), parts: THREE.Mesh[] = [];
    if (built.solid) {
      if (object.material) projectGeometry(built.solid, object.size, object.material);
      parts.push(named(object.label, built.solid, custom.walls ?? this.surfaces[built.bucket] ?? this.surfaces.structure));
    }
    if (built.glow) parts.push(named("Glow", built.glow, this.light));
    return parts;
  }
}

/** One person with a skeleton, and what they can do as clips to play on it. */
export function personModel(object: SceneObject, body: Outfit, names: readonly ClipName[] = Object.keys(CLIPS) as ClipName[], title?: (name: ClipName) => string): { group: THREE.Group; clips: THREE.AnimationClip[] } {
  const { group, clips } = animated(body, body.worn, names, title);
  group.name = object.label;
  group.position.set(...object.position);
  group.rotation.y = object.rotation_y;
  group.traverse((part) => { if (part instanceof THREE.SkinnedMesh) part.name = (part.material as THREE.Material).name; });
  return { group, clips };
}

const DOES: Record<NonNullable<PersonLook["doing"]>, ClipName[]> = { stand: ["Stand"], talk: ["Talk"], wave: ["Wave"], sit: ["Sit"], stroll: ["Stand", "Walk"], walk: ["Stand", "Walk"] };

/** The whole world as plain meshes and surfaces that any 3D program reads. */
export function worldScene(parts: WorldParts): THREE.Scene {
  const scene = new THREE.Scene();
  scene.name = "World";
  const ground = (name: string, mesh: THREE.Mesh | null, picture: HTMLCanvasElement | null) => {
    if (!mesh) return;
    const material = picture ? new THREE.MeshStandardMaterial({ name, map: pictured(picture), roughness: 0.95, metalness: 0 })
      : withClearness(mesh.material as THREE.MeshStandardMaterial);
    scene.add(named(name, mesh.geometry, material));
  };
  ground("Terrain", parts.terrain, parts.ground);
  ground("Land around", parts.around, parts.aroundGround);

  const surfaces = new Map<THREE.Material, THREE.Material>();
  const copied = (group: THREE.Object3D[], fallback: string) => {
    for (const child of group) {
      if (!(child instanceof THREE.Mesh)) continue; // spray, lights and other points
      let mesh: THREE.Mesh;
      if (child instanceof THREE.InstancedMesh) mesh = spread(child);
      else {
        const material = child.material as THREE.Material;
        if (!surfaces.has(material)) surfaces.set(material, plain(material));
        mesh = new THREE.Mesh(readable(child.geometry), surfaces.get(material)!);
        mesh.applyMatrix4(child.matrixWorld);
      }
      mesh.name = child.name || fallback;
      scene.add(mesh);
    }
  };
  const walls = new PlainWalls(parts.walls), heights = new RoadHeights(parts.roads);
  if (parts.roads.length) scene.add(...roadModels(parts.roads, walls));
  copied(parts.water.children, "Water");
  copied(parts.dressing, "Paving");
  if (parts.scattered?.length) scene.add(...parts.scattered);

  // Many buildings are looked at from further away, so they need fewer small parts each.
  // Rooms and furniture for a whole city would make a file that few programs open.
  const homes = parts.objects.filter(({ kind }) => kind === "building").length;
  const models = new ObjectModels(walls, (x, z) => heights.at(x, z), homes > 40 ? 1 : 2, parts.old, parts.body, homes > 16);
  const trees = parts.objects.filter((object) => treeKind(object));
  for (const object of parts.objects) {
    const body = object.kind === "person" && parts.people?.get(object.id);
    if (body) {
      const { group, clips } = personModel(object, body, DOES[object.person?.doing ?? "stand"], (name) => `${object.label} ${name}`);
      scene.add(group);
      scene.animations.push(...clips);
    }
  }
  for (const { group, clips } of parts.creatures?.values() ?? []) {
    scene.add(group);
    scene.animations.push(...clips);
  }
  for (const object of parts.objects) if (!treeKind(object) && object.kind !== "person" && !parts.creatures?.has(object.id)) scene.add(models.model(object, parts.surfaces.get(object.id)));
  if (trees.length) scene.add(...exportTrees(trees, parts.bark));

  if (parts.sky) {
    const sun = new THREE.DirectionalLight(new THREE.Color(...parts.sky.light), parts.sky.lightIntensity);
    sun.name = "Sun";
    const way = new THREE.Vector3(...parts.sky.lightDirection).normalize();
    sun.position.copy(way).multiplyScalar(100);
    // glTF lights shine along their own -Z.
    sun.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), way);
    sun.target.position.set(0, 0, -1);
    sun.add(sun.target);
    scene.add(sun);
  }
  scene.updateMatrixWorld(true);
  return scene;
}

/** A binary glTF file of anything three.js can hold. */
export async function toGlb(root: THREE.Object3D): Promise<Blob> {
  const restore = turnBumps(root);
  const data = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: false, animations: root.animations }).finally(restore);
  return new Blob([closeGlb(withNamedPictures(openGlb(data as ArrayBuffer)))], { type: "model/gltf-binary" });
}

/** A finished model's own file, as large as it is in the world and with its foot at the origin. */
export function inWorldSize(file: Glb, name: string, scale: THREE.Vector3, foot: THREE.Vector3): Blob {
  const same = scale.distanceTo(new THREE.Vector3(1, 1, 1)) < 1e-3 && foot.length() < 1e-4;
  return new Blob([closeGlb(same ? file : under(file, name, scale.toArray(), foot.toArray().map((value) => -value)))], { type: "model/gltf-binary" });
}
