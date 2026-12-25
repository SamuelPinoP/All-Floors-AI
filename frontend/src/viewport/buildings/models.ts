import * as THREE from "three";
import type { SceneObject } from "../../types";
import { drawPictures, pictureMaps, type SurfacePictures } from "../surfacePictures";
import { dress, raise, type Own } from "./buildings";
import { leavesOf, raiseLeaf, type Leaf } from "./doors";
import { planOf } from "./plan";
import { insideOf } from "./rooms";
import { wheelsOf } from "../streets/furniture";
import { Shape, type LeafLook } from "./shape";
import { createWallTextures, WALL_METAL, WALL_METRES, WALLS, type Wall } from "./wallSurfaces";

const LOOKS = {
  // Shaded in its joints as the studio shows it.
  BaseColor: "pow(clamp(texture(colour, vec3(at, 0.0)).rgb * mix(1.0, seen().a, 0.7), 0.0, 1.0), vec3(1.0 / 2.2))",
  Normal: "vec3(seen().xy, 0.5 + 0.5 * sqrt(max(0.05, 1.0 - dot(seen().xy * 2.0 - 1.0, seen().xy * 2.0 - 1.0))))",
  ORM: "vec3(mix(1.0, seen().a, 0.5), seen().b, metal)",
};

/** One tile of a wall in pictures of `side` pixels, drawn for it with all the detail that many pixels can hold. */
export function wallPictures(renderer: THREE.WebGLRenderer, wall: Wall, side: number): SurfacePictures {
  const { colour, shape, dispose } = createWallTextures(renderer, side, wall);
  const pictures = drawPictures(renderer, side, `
    precision highp sampler2DArray;
    uniform sampler2DArray colour, shape;
    uniform float metal;
    vec4 seen() { return texture(shape, vec3(at, 0.0)); }`, LOOKS, { colour: { value: colour }, shape: { value: shape }, metal: { value: WALL_METAL[wall] ?? 0 } });
  dispose();
  return pictures;
}

const NAMES: Record<Wall, string> = {
  plain: "Paint", plaster: "Plaster", brick: "Brick", siding: "Siding", stone: "Stone", concrete: "Concrete",
  tiles: "Roof tiles", slate: "Slate", seam: "Metal sheets", planks: "Planks", gravel: "Gravel",
  enamel: "Enamel", asphalt: "Asphalt", slabs: "Paving slabs", parquet: "Parquet", cloth: "Cloth", tile: "Tiles", wood: "Wood",
};
const ROUGH: Partial<Record<Wall, number>> = { plain: 0.6, tiles: 0.8, slate: 0.65, seam: 0.45, enamel: 0.3, parquet: 0.4, tile: 0.25, wood: 0.5 };

/** Splits walls by what they are made of, with a colour at each corner and places on that wall's picture. */
function byWall(walls: THREE.BufferGeometry): [Wall, THREE.BufferGeometry][] {
  const { position, normal, uv, paint } = walls.attributes, index = walls.index!, corners = new Map<number, number[]>();
  for (let i = 0; i < index.count; i++) {
    const corner = index.getX(i), layer = paint.getW(corner);
    if (!corners.has(layer)) corners.set(layer, []);
    corners.get(layer)!.push(corner);
  }
  return [...corners].map(([layer, list]) => {
    // Only the corners this wall uses, so no program loads the whole building with each of its walls.
    const places = new Map<number, number>(), order: number[] = [], triangles = list.map((corner) => {
      if (!places.has(corner)) { places.set(corner, order.length); order.push(corner); }
      return places.get(corner)!;
    });
    const part = new THREE.BufferGeometry();
    const copy = (name: string, size: number, value: (corner: number, i: number) => number) =>
      part.setAttribute(name, new THREE.Float32BufferAttribute(order.flatMap((corner) => Array.from({ length: size }, (_, i) => value(corner, i))), size));
    copy("position", 3, (corner, i) => position.getComponent(corner, i));
    copy("normal", 3, (corner, i) => normal.getComponent(corner, i));
    copy("uv", 2, (corner, i) => uv.getComponent(corner, i) / WALL_METRES[layer]);
    copy("color", 3, (corner, i) => paint.getComponent(corner, i));
    part.setIndex(triangles);
    return [WALLS[layer], part];
  });
}

/** Walls, roofs and roads as plain surfaces that any 3D program reads, each made once. */
export class PlainWalls {
  private made = new Map<Wall, THREE.MeshStandardMaterial>();

  constructor(private pictures: ((wall: Wall) => SurfacePictures) | null) {}

  get(wall: Wall): THREE.MeshStandardMaterial {
    let material = this.made.get(wall);
    if (!material) {
      this.made.set(wall, material = new THREE.MeshStandardMaterial({
        name: NAMES[wall], vertexColors: true, ...(this.pictures ? pictureMaps(wall, this.pictures(wall)) : { roughness: ROUGH[wall] ?? 0.9, metalness: WALL_METAL[wall] ?? 0 }),
      }));
    }
    return material;
  }
}

/** Buildings and street things as plain meshes, with the rooms behind their doors. The painted rooms behind other windows stay in the studio. */
export class BuildingModels {
  private glass = new THREE.MeshStandardMaterial({ name: "Window", color: "#26313a", roughness: 0.05, metalness: 0.2 });
  private clear = new THREE.MeshStandardMaterial({ name: "Glass", color: "#cfe0dd", roughness: 0.05, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
  private light = new THREE.MeshBasicMaterial({ name: "Glow", vertexColors: true, side: THREE.DoubleSide });

  /** `body` gives the finished model of a street thing that has one. `shut` leaves out the rooms of buildings, for a copy that is seen from far away. */
  constructor(private surfaces: PlainWalls, private fine = 2, private old = false, private body?: (object: SceneObject) => THREE.Mesh[] | null, private shut = false) {}

  /** The parts of one object, standing at the middle of the world. `own` goes on its outer walls and roof. `apart` keeps wheels and doors as parts of their own, around their hubs and hinges. */
  parts(object: SceneObject, own: Own = {}, apart = false): THREE.Mesh[] {
    const shape = new Shape(), body = this.body?.(object), wheels = apart && !body ? wheelsOf(object, this.fine) : [];
    raise(shape, { ...object, position: [0, 0, 0], rotation_y: 0 }, this.fine, this.old, undefined, { modelled: body ? true : wheels.length ? "wheels" : false, shut: this.shut });
    const turning = wheels.flatMap(({ name, hub, build }) => {
      const wheel = new Shape();
      build(wheel);
      return this.meshes(wheel, object).map((mesh) => { mesh.userData.apart = name; mesh.position.set(...hub); return mesh; });
    });
    const inside = this.shut ? null : insideOf(object), doors = apart && inside ? leavesOf(inside, planOf(object).look).flatMap((leaf, i) => this.door(leaf, i, shape.hung[leaf.door], object)) : [];
    return [...(body ?? []), ...this.meshes(shape, object, own, doors.length > 0), ...turning, ...doors];
  }

  /** A leaf that turns around its hinge, or slides from where it stands. */
  private door(leaf: Leaf, i: number, look: LeafLook, object: SceneObject): THREE.Mesh[] {
    const shape = new Shape(), edge = leaf.hinge ? (leaf.hinge === "left" ? -1 : 1) * leaf.w / 2 : 0;
    shape.within(-edge, 0, 0, 0, () => raiseLeaf(shape, leaf, look));
    return this.meshes(shape, object).map((mesh) => { mesh.userData.apart = `Door_${i + 1}`; mesh.position.set(leaf.x + edge, leaf.y, leaf.z); return mesh; });
  }

  /** `hung` says that the doors are parts of their own. */
  private meshes(shape: Shape, object: SceneObject, own: Own = {}, hung = false): THREE.Mesh[] {
    const { walls, panes, lights, clear, glazing, inside, stuff, leaves, backs, sheets } = shape.build(), parts: THREE.Mesh[] = [];
    const add = (name: string, geometry: THREE.BufferGeometry | null, material: THREE.Material) => {
      if (!geometry?.index?.count) return;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = name;
      parts.push(mesh);
    };
    if (walls) {
      let rest = walls;
      if (own.walls || own.roof) {
        const parted = dress(walls, object, own);
        for (const { side, geometry, material } of parted.dressed) {
          geometry.deleteAttribute("paint");
          add(side === "roof" ? "Roof" : "Walls", geometry, material);
        }
        rest = parted.rest;
      }
      for (const [wall, geometry] of byWall(rest)) add(NAMES[wall], geometry, this.surfaces.get(wall));
    }
    for (const name of ["pane", "room", "coat"]) panes?.deleteAttribute(name);
    // What is in the rooms is lit by the program that shows it, like everything else.
    for (const [name, geometry] of [["Rooms", inside], ["Furniture", stuff], ...(hung ? [] : [["Door", leaves], ["Door", backs]] as const)] as const) {
      if (geometry) for (const [wall, part] of byWall(geometry)) add(`${name} ${NAMES[wall].toLowerCase()}`, part, this.surfaces.get(wall));
    }
    add("Windows", panes, this.glass);
    for (const glass of [clear, glazing, hung ? null : sheets]) add("Glass", glass, this.clear);
    add("Glow", lights, this.light);
    return parts;
  }
}
