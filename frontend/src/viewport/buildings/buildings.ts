import * as THREE from "three";
import type { MaterialSettings, Preview, SceneObject } from "../../types";
import type { PickRange } from "../mover";
import { projectGeometry, projectRoof } from "../pbr";
import type { Quality } from "../quality";
import type { SkyState } from "../skyModel";
import { raiseApartments, raiseVilla } from "./blocks";
import { raiseHouse } from "./house";
import { createBuildingMaterials, type BuildingMaterials } from "./materials";
import { isStreetThing, raiseStreetThing } from "../streets/furniture";
import type { Clutter } from "../streets/clutter";
import { Props } from "../streets/props";
import { planOf, type Plan } from "./plan";
import { wallPictures } from "./models";
import { Shape, type Glow, type Point } from "./shape";
import { raiseHall, raiseOffice, raiseTower } from "./towers";
import { createWallTextures, WALLS, type Wall } from "./wallSurfaces";

const RAISE: Record<Plan["look"], (shape: Shape, plan: Plan, fine: number) => void> = {
  house: raiseHouse, villa: raiseVilla, apartments: raiseApartments, office: raiseOffice, tower: raiseTower, hall: raiseHall,
};

type Part = "walls" | "panes" | "lights" | "clear";
const SKIN = new Set<Wall>(["plaster", "brick", "siding", "stone", "concrete", "seam", "enamel", "planks"]);

const COVER = new Set<Wall>(["tiles", "slate", "gravel"]);

/** The parts of a thing that can have a surface of its own. Only buildings have a roof. */
export type Clad = "walls" | "roof";
export type Own<T = THREE.Material> = Partial<Record<Clad, T>>;

/** The surfaces someone chose for a thing. */
export const chosen = ({ kind, material, roof_material }: SceneObject): Own<MaterialSettings> => ({
  ...(material && { walls: material }), ...(kind === "building" && roof_material && { roof: roof_material }),
});

/** Which side a painted face belongs to, or neither: frames, doors and what stands on the roof. */
function sideOf(wall: Wall, up: number): Clad | null {
  if (COVER.has(wall)) return "roof";
  if (wall === "seam" && up > 0.15) return up < 0.99 ? "roof" : null; // Metal walls stand, and metal roofs slope.
  return SKIN.has(wall) ? "walls" : null;
}

/** Lays the chosen surfaces on a building's walls and roof, and gives back everything else as `rest`. */
export function dress(painted: THREE.BufferGeometry, object: SceneObject, own: Own) {
  const paint = painted.getAttribute("paint"), normal = painted.getAttribute("normal"), index = painted.index!, settings = chosen(object);
  const corners: Record<Clad | "rest", number[]> = { walls: [], roof: [], rest: [] };
  for (let i = 0; i < index.count; i += 3) {
    const at = index.getX(i), side = sideOf(WALLS[paint.getW(at)], normal.getY(at));
    corners[side && own[side] && settings[side] ? side : "rest"].push(at, index.getX(i + 1), index.getX(i + 2));
  }
  const cut = (from: number[]) => {
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(painted.attributes)) part.setAttribute(name, attribute);
    return part.setIndex(from);
  };
  const dressed = (["walls", "roof"] as const).filter((side) => corners[side].length).map((side) => {
    const geometry = cut(corners[side]);
    lay(geometry, object, side, settings[side]!);
    return { side, geometry, material: own[side]! };
  });
  return { dressed, rest: cut(corners.rest) };
}

/** Puts a surface's pictures in their places on the walls or the roof. */
export function lay(geometry: THREE.BufferGeometry, object: SceneObject, side: Clad, settings: MaterialSettings) {
  if (side === "roof") projectRoof(geometry, Math.max(object.size[0], object.size[2]), settings);
  else projectGeometry(geometry, object.size, settings);
}

/** Where something stands on a road, and the way up there. */
export type Surface = (x: number, z: number) => { y: number; up: Point } | null;

/** The road under a street thing, a little above the ground it was laid on. Only cars lean with it. What was put higher, such as a crate on a crate, stays there. */
export function standOn({ kind, position: [x, y, z] }: SceneObject, surface?: Surface): { y: number; up?: Point } | null {
  const road = kind === "building" ? null : surface?.(x, z);
  return road && road.y - y < 0.9 && y - road.y < (kind === "vehicle" ? 0.9 : 0.25) ? { y: road.y, up: kind === "vehicle" ? road.up : undefined } : null;
}

/** One building's or street thing's parts, standing at its place. `fine` goes from 0, for slow computers, to 2. */
export function raise(shape: Shape, object: SceneObject, fine: number, old = false, surface?: Surface, modelled: boolean | "wheels" = false) {
  const { position: [x, y, z], rotation_y } = object;
  if (object.kind === "building") {
    const plan = planOf(object);
    shape.place(object.position, rotation_y);
    RAISE[plan.look](shape, plan, fine);
    return;
  }
  const on = standOn(object, surface);
  shape.place([x, on?.y ?? y, z], rotation_y, on?.up);
  raiseStreetThing(shape, object, fine, old, modelled);
}

/** Whether a world has iron lamps with warm light, or slim modern ones. */
export const ironLamps = ({ lighting, theme }: Pick<Preview, "lighting" | "theme">) => !lighting.neon && !["cyberpunk", "industrial"].includes(theme);

/** Every building, car and street thing of a world, drawn in a few calls. */
export class Buildings extends THREE.Group {
  /** Which triangles of a mesh belong to which building. */
  readonly ranges = new Map<THREE.Mesh, PickRange[]>();
  /** The lamps that light the ground and the walls around them. */
  glows: Glow[] = [];
  /** Iron lamps instead of modern ones. */
  old = false;
  /** The roads that street things stand on. */
  surface?: Surface;
  private materials: BuildingMaterials | null = null;
  private textures: ReturnType<typeof createWallTextures> | null = null;

  /** The street things that finished models draw. */
  readonly props: Props;

  /** `changed` runs when models for street things arrive, and is told when one couldn't. */
  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality, changed: (missing: boolean) => void = () => {}) {
    super();
    this.props = new Props(quality, changed);
  }

  /** The pictures walls and roads are painted with, drawn when first asked for. */
  get surfaces() { return this.textures ??= createWallTextures(this.renderer, Math.min(512, this.quality.surfaceSize)); }

  /**
   * Draw the buildings and street things among `objects`. One with a surface of its own is drawn
   * apart, with that surface on its walls or roof; `own` makes it. `old` picks iron lamps over modern ones.
   */
  build(objects: SceneObject[], own: (object: SceneObject) => Own, old = false, surface?: Surface, clutter: (Clutter & { y: number })[] = []): Set<string> {
    this.clearMeshes();
    this.old = old;
    this.surface = surface;
    const ours = objects.filter((object) => this.draws(object));
    this.props.place(ours.flatMap((object) => {
      const name = this.props.modelOf(object, old);
      const on = name && standOn(object, surface);
      return name ? [{ object, name, y: on?.y ?? object.position[1], up: on?.up }] : [];
    }), clutter);
    if (!ours.length) return new Set();
    this.add(this.props);
    this.materials ??= createBuildingMaterials(this.surfaces);
    // Many buildings are seen from further away, so they need fewer small parts each.
    const homes = ours.filter((object) => object.kind === "building").length, things = ours.filter((object) => object.kind !== "building" && object.prop_kind !== "fence").length;
    const fine = Math.max(0, this.quality.buildingDetail - (homes > 40 ? 1 : 0)), small = Math.max(0, this.quality.buildingDetail - (things > 60 ? 1 : 0));
    const shape = new Shape(), ranges: Record<string, PickRange[]> = { walls: [], panes: [], lights: [], clear: [] };
    for (const object of ours) {
      const detail = object.kind === "building" ? fine : small;
      // A model that somebody brought keeps its own pictures.
      if (Object.keys(chosen(object)).length && object.asset?.archetype !== "own_model") {
        for (const mesh of this.alone(object, own(object), detail)) {
          this.ranges.set(mesh, [{ start: 0, count: mesh.geometry.index!.count / 3, id: object.id }]);
          this.add(mesh);
        }
        continue;
      }
      const before = shape.counts, lamps = shape.glows.length;
      raise(shape, object, detail, old, surface, Boolean(this.props.modelOf(object, old)));
      for (const glow of shape.glows.slice(lamps)) glow.id = object.id;
      const after = shape.counts;
      for (const [name, start] of Object.entries(before)) {
        const count = after[name as keyof typeof after] - start;
        if (count) ranges[name].push({ start, count, id: object.id });
      }
    }
    for (const [name, geometry] of Object.entries(shape.build())) {
      if (geometry) this.show(name as Part, geometry, this.materials[name as Part], ranges[name]);
    }
    this.glows.push(...shape.glows);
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
    mesh.userData.part = part;
    return mesh;
  }

  /** Whether an object is drawn here, or by assets.ts. */
  draws(object: SceneObject) { return object.kind === "building" || isStreetThing(object); }

  /** One object by itself. The meshes that `own` dresses say which side they are. */
  alone(object: SceneObject, own: Own = {}, fine: number = this.quality.buildingDetail): THREE.Mesh[] {
    this.materials ??= createBuildingMaterials(this.surfaces);
    const { position: [x, y, z] } = object, shape = new Shape();
    const matrix = new THREE.Matrix4().makeRotationY(object.rotation_y).setPosition(x, standOn(object, this.surface)?.y ?? y, z);
    // A model that hasn't arrived yet can't be shown, so until then simple shapes stand in for it.
    const body = this.props.alone(object, this.old);
    raise(shape, { ...object, position: [0, 0, 0], rotation_y: 0 }, fine, this.old, undefined, Boolean(body));
    this.glows.push(...shape.glows.map((glow) => ({ ...glow, id: object.id, at: new THREE.Vector3(...glow.at).applyMatrix4(matrix).toArray() })));
    const { walls, ...rest } = shape.build(), parts: [Part, THREE.BufferGeometry | null, THREE.Material, Clad?][] = [];
    if (walls && (own.walls || own.roof)) {
      const { dressed, rest: others } = dress(walls, object, own);
      parts.push(...dressed.map(({ side, geometry, material }): (typeof parts)[number] => ["walls", geometry, material, side]), ["walls", others, this.materials.walls]);
      walls.dispose();
    } else parts.push(["walls", walls, this.materials.walls]);
    for (const [name, geometry] of Object.entries(rest)) parts.push([name as Part, geometry, this.materials[name as Part]]);
    for (const mesh of body ?? []) {
      // Whoever asked may throw the shape away afterwards.
      mesh.geometry = mesh.geometry.clone();
      mesh.applyMatrix4(matrix);
    }
    return (body ?? []).concat(parts.flatMap(([part, geometry, look, side]) => {
      if (!geometry?.index?.count) return [];
      const mesh = this.mesh(part, geometry, look);
      if (side) mesh.userData.own = side;
      mesh.applyMatrix4(matrix);
      return [mesh];
    }));
  }

  /** Pictures of one kind of wall, for programs that can't draw it themselves. */
  pictures(side: number) { return (wall: Wall) => wallPictures(this.renderer, wall, side); }

  light(state: SkyState, neon: boolean) { this.materials?.light(state, neon); this.props.light(state.night); }

  private clearMeshes() {
    for (const mesh of this.ranges.keys()) mesh.geometry.dispose();
    this.ranges.clear();
    this.glows = [];
    this.clear();
  }

  dispose() {
    this.clearMeshes();
    this.props.dispose();
    this.materials?.dispose();
    this.textures?.dispose();
    this.materials = this.textures = null;
  }
}
