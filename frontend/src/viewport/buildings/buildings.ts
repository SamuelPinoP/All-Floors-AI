import * as THREE from "three";
import type { SceneObject } from "../../types";
import type { PickRange } from "../mover";
import { projectGeometry } from "../pbr";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { raiseApartments, raiseVilla } from "./blocks";
import { raiseHouse } from "./house";
import { createBuildingMaterials, type BuildingMaterials } from "./materials";
import { planOf, type Plan } from "./plan";
import { wallPicture } from "./models";
import { Shape } from "./shape";
import { raiseHall, raiseOffice, raiseTower } from "./towers";
import { createWallTextures, WALLS, type Wall } from "./wallSurfaces";

const RAISE: Record<Plan["look"], (shape: Shape, plan: Plan, fine: number) => void> = {
  house: raiseHouse, villa: raiseVilla, apartments: raiseApartments, office: raiseOffice, tower: raiseTower, hall: raiseHall,
};

type Part = "walls" | "panes" | "lights" | "clear";
const SKIN = new Set<Wall>(["plaster", "brick", "siding", "stone", "concrete", "seam"]);

/** The outer walls, which take a material someone chose, and everything else: roofs, frames and doors. */
export function splitWalls(walls: THREE.BufferGeometry): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const paint = walls.getAttribute("paint"), index = walls.index!, skin: number[] = [], others: number[] = [];
  for (let i = 0; i < index.count; i++) (SKIN.has(WALLS[paint.getW(index.getX(i))]) ? skin : others).push(index.getX(i));
  return [skin, others].map((corners) => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(walls.attributes)) part.setAttribute(name, attribute);
    part.setIndex(corners);
    return part;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

/** One building's parts, standing at `position`. `fine` goes from 0, for slow computers, to 2. */
export function raise(shape: Shape, object: SceneObject, fine: number) {
  const plan = planOf(object);
  shape.place(object.position, object.rotation_y);
  RAISE[plan.look](shape, plan, fine);
}

/** Every building of a world, drawn in four calls. */
export class Buildings extends THREE.Group {
  /** Which triangles of a mesh belong to which building. */
  readonly ranges = new Map<THREE.Mesh, PickRange[]>();
  private materials: BuildingMaterials | null = null;
  private textures: ReturnType<typeof createWallTextures> | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality) { super(); }

  /**
   * Draw the buildings among `objects`. One with a material of its own is drawn apart, with that
   * material on its walls; `own` makes it.
   */
  build(objects: SceneObject[], own: (object: SceneObject) => THREE.Material): Set<string> {
    this.clearMeshes();
    const ours = objects.filter((object) => this.draws(object));
    if (!ours.length) return new Set();
    this.textures ??= createWallTextures(this.renderer, Math.min(512, this.quality.surfaceSize));
    this.materials ??= createBuildingMaterials(this.textures);
    // Many buildings are seen from further away, so they need fewer small parts each.
    const fine = Math.max(0, this.quality.buildingDetail - (ours.length > 40 ? 1 : 0));
    const shape = new Shape(), ranges: Record<string, PickRange[]> = { walls: [], panes: [], lights: [], clear: [] };
    for (const object of ours) {
      if (object.material) {
        for (const mesh of this.alone(object, own(object), fine)) {
          this.ranges.set(mesh, [{ start: 0, count: mesh.geometry.index!.count / 3, id: object.id }]);
          this.add(mesh);
        }
        continue;
      }
      const before = shape.counts;
      raise(shape, object, fine);
      const after = shape.counts;
      for (const [name, start] of Object.entries(before)) {
        const count = after[name as keyof typeof after] - start;
        if (count) ranges[name].push({ start, count, id: object.id });
      }
    }
    for (const [name, geometry] of Object.entries(shape.build())) {
      if (geometry) this.show(name as Part, geometry, this.materials[name as Part], ranges[name]);
    }
    return new Set(ours.map((object) => object.id));
  }

  private show(part: Part, geometry: THREE.BufferGeometry, material: THREE.Material, ranges: PickRange[]) {
    const mesh = this.mesh(part, geometry, material);
    this.ranges.set(mesh, ranges);
    this.add(mesh);
  }

  private mesh(part: Part, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = part === "walls" || part === "panes";
    mesh.receiveShadow = part !== "lights";
    return mesh;
  }

  /** Whether an object is drawn here, or by assets.ts. */
  draws(object: SceneObject) { return object.kind === "building"; }

  /** One building by itself. A `material` goes on its outer walls, which are then the first mesh. */
  alone(object: SceneObject, material: THREE.Material | null, fine: number = this.quality.buildingDetail): THREE.Mesh[] {
    this.textures ??= createWallTextures(this.renderer, Math.min(512, this.quality.surfaceSize));
    this.materials ??= createBuildingMaterials(this.textures);
    const shape = new Shape(), matrix = new THREE.Matrix4().makeRotationY(object.rotation_y).setPosition(...object.position);
    raise(shape, { ...object, position: [0, 0, 0], rotation_y: 0 }, fine);
    const { walls, ...rest } = shape.build(), parts: [Part, THREE.BufferGeometry | null, THREE.Material][] = [];
    if (walls && material && object.material) {
      const [skin, others] = splitWalls(walls);
      projectGeometry(skin, object.size, object.material);
      parts.push(["walls", skin, material], ["walls", others, this.materials.walls]);
      walls.dispose();
    } else parts.push(["walls", walls, this.materials.walls]);
    for (const [name, geometry] of Object.entries(rest)) parts.push([name as Part, geometry, this.materials[name as Part]]);
    return parts.flatMap(([part, geometry, look]) => {
      if (!geometry?.index?.count) return [];
      const mesh = this.mesh(part, geometry, look);
      mesh.applyMatrix4(matrix);
      return [mesh];
    });
  }

  /** A picture of one kind of wall, for programs that can't draw it themselves. */
  readonly pictures = (wall: Wall) => wallPicture(this.renderer, this.textures ??= createWallTextures(this.renderer, Math.min(512, this.quality.surfaceSize)), WALLS.indexOf(wall));

  light(state: SkyState, neon: boolean) { this.materials?.light(state, neon); }

  private clearMeshes() {
    for (const mesh of this.ranges.keys()) mesh.geometry.dispose();
    this.ranges.clear();
    this.clear();
  }

  dispose() {
    this.clearMeshes();
    this.materials?.dispose();
    this.textures?.dispose();
    this.materials = this.textures = null;
  }
}
