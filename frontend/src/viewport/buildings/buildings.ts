import * as THREE from "three";
import type { MaterialSettings, Preview, SceneObject } from "../../types";
import type { PickRange } from "../mover";
import { projectGeometry, projectRoof } from "../pbr";
import type { Quality } from "../quality";
import type { Wind } from "../wind";
import type { SkyState } from "../skyModel";
import { raiseApartments, raiseVilla } from "./blocks";
import { raiseHouse } from "./house";
import { createBuildingMaterials, type BuildingMaterials } from "./materials";
import { isStreetThing, raiseStreetThing } from "../streets/furniture";
import type { Clutter } from "../streets/clutter";
import { Props } from "../streets/props";
import { planOf, type Plan } from "./plan";
import { isWall } from "../pieces/walls";
import { doorId, hungIn, leavesOf, raiseLeaf, raiseLeaves } from "./doors";
import { lightOf, raiseInside } from "./interior";
import { wallPictures } from "./models";
import { raiseShaft, SHAFT } from "./lifts";
import { groundFloor, insideOf, roomAt } from "./rooms";
import { paint, Shape, type Glow, type LeafLook, type Point } from "./shape";
import { raiseHall, raiseOffice, raiseTower } from "./towers";
import { createWallTextures, WALLS, type Wall } from "./wallSurfaces";

const RAISE: Record<Plan["look"], (shape: Shape, plan: Plan, fine: number) => void> = {
  house: raiseHouse, villa: raiseVilla, apartments: raiseApartments, office: raiseOffice, tower: raiseTower, hall: raiseHall,
};

type Part = keyof Shape["counts"];
/** What each part is made of. The doors of a building are the same as its outside, and its rooms have light of their own. */
const MADE: Record<Part, keyof Omit<BuildingMaterials, "light" | "dispose">> = {
  walls: "walls", panes: "panes", lights: "lights", clear: "clear", inside: "inside", stuff: "inside", leaves: "walls", backs: "inside", sheets: "glass", glazing: "glass",
};
/** Metres from the eye within which furniture is drawn. Further out nobody can see it through a window. */
const FURNISHED = 60;
/** Metres from the eye within which the small things on a building's street floor are drawn: single bricks, bells, letter boxes, screws. */
const CLOSE = 26;
/** Rooms upstairs are drawn from here on: windows up there show painted ones from outside, so only somebody inside sees them. */
const UPSTAIRS = 12;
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

/** The parts of a door that move with it. */
const LEAVES = ["leaves", "backs", "sheets"] as const;

/** Which triangles belong to each leaf of a building's doors, so that one can be taken out while it stands open. */
function leafRanges(shape: Shape, building: string) {
  let before = shape.counts;
  const found: Partial<Record<Part, PickRange[]>> = { leaves: [], backs: [], sheets: [] };
  return { found, each: (leaf: number) => {
    const now = shape.counts;
    for (const name of LEAVES) if (now[name] > before[name]) found[name]!.push({ start: before[name], count: now[name] - before[name], id: doorId(building, leaf) });
    before = now;
  } };
}

/** Where something stands on a road, and the way up there. */
export type Surface = (x: number, z: number) => { y: number; up: Point } | null;

/** The road under a street thing, a little above the ground it was laid on. Only cars lean with it. What was put higher, such as a crate on a crate, stays there. */
export function standOn({ kind, position: [x, y, z] }: SceneObject, surface?: Surface): { y: number; up?: Point } | null {
  const road = kind === "building" ? null : surface?.(x, z);
  return road && road.y - y < 0.9 && y - road.y < (kind === "vehicle" ? 0.9 : 0.25) ? { y: road.y, up: kind === "vehicle" ? road.up : undefined } : null;
}

interface Extra {
  /** A finished model draws its body already. */
  modelled?: boolean | "wheels";
  /** Told when a leaf of a building's door is done. */
  leaf?: (leaf: number) => void;
  /** Leave out the furniture, and the small things on the street floor: they follow when somebody is near. */
  empty?: boolean;
  /** Seen only from far away: no rooms, and doors and windows that are painted. */
  shut?: boolean;
}

/** One building's or street thing's parts, standing at its place. `fine` goes from 0, for slow computers, to 2. */
export function raise(shape: Shape, object: SceneObject, fine: number, old = false, surface?: Surface, { modelled = false, leaf, empty, shut }: Extra = {}) {
  const { position: [x, y, z], rotation_y } = object;
  if (object.kind === "building") {
    const plan = planOf(object), { inside } = groundFloor(plan, shut);
    shape.place(object.position, rotation_y);
    shape.hung = [];
    shape.shade = inside && lightOf([inside.storeys[0]]);
    shape.covered = Boolean(object.material);
    shape.details = empty || shut || fine < 2 ? "without" : "with";
    RAISE[plan.look](shape, plan, fine);
    shape.details = "with";
    if (inside) {
      raiseLeaves(shape, leavesOf(inside, plan.look), leaf);
      // The floors above come with their furniture, when somebody is near.
      const all = inside.storeys.map((_, level) => level);
      raiseInside(shape, inside, plan, fine, { shells: empty ? [0] : all, furniture: empty ? [] : all });
      // A lift comes up in a little house on the roof.
      const stop = inside.stops.find(({ roof }) => roof), lit = shape.shade;
      if (stop) {
        shape.box(stop.x - SHAFT.w / 2 - 0.08, stop.floor + stop.high, stop.z - SHAFT.d / 2 - 0.08, stop.x + SHAFT.w / 2 + 0.08, stop.floor + stop.high + 0.16, stop.z + SHAFT.d / 2 + 0.4, paint("plain", "#6d7276"), { bottom: true });
        shape.shade = () => [1.6, 0.5];
        shape.into("inside", () => raiseShaft(shape, stop, plan, fine, paint("plaster", "#cfcac0")));
        shape.shade = lit;
      }
    }
    return;
  }
  const on = standOn(object, surface);
  shape.place([x, on?.y ?? y, z], rotation_y, on?.up);
  shape.hung = [];
  raiseStreetThing(shape, object, fine, old, modelled);
  if (isWall(object)) raiseLeaves(shape, hungIn(object), leaf);
}

/** Only the small things on a building's street floor, around the middle of its foot. */
export function raiseDetails(object: SceneObject, fine: number): Shape {
  const shape = new Shape(), plan = planOf(object);
  shape.covered = Boolean(object.material);
  shape.details = "only";
  RAISE[plan.look](shape, plan, fine);
  return shape;
}

/** Whether a world has iron lamps with warm light, or slim modern ones. */
export const ironLamps = ({ lighting, theme }: Pick<Preview, "lighting" | "theme">) => !lighting.neon && !["cyberpunk", "industrial"].includes(theme);

/** One object, ready to be put among the others. */
interface Made { shape: Shape; leaves: ReturnType<typeof leafRanges>["found"] }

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
  /** What the doors of each building are made of. */
  readonly doors = new Map<string, LeafLook[]>();
  /** Told when a building gets its furniture. */
  furnished: (mesh: THREE.Mesh, ranges: PickRange[]) => void = () => {};
  private rooms: { object: SceneObject; /** Which floor. 0 is the street floor, and null is its walls outside. */ level: number | null; middle: THREE.Vector3; reach: number; fine: number; mesh: THREE.Mesh | null }[] = [];
  private materials: BuildingMaterials | null = null;
  private textures: ReturnType<typeof createWallTextures> | null = null;
  /** What each building and street thing was made of last time. A change in the world mostly leaves all but one of them as they were. */
  private made = new Map<string, Made>();

  /** The street things that finished models draw. */
  readonly props: Props;

  /** `changed` runs when models for street things arrive, and is told when one couldn't. */
  constructor(private renderer: THREE.WebGLRenderer, private quality: Quality, changed: (missing: boolean) => void = () => {}, wind: Wind | null = null) {
    super();
    this.props = new Props(quality, changed, wind);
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
    const kept = this.made, made = this.made = new Map<string, Made>();
    if (!ours.length) return new Set();
    this.add(this.props);
    this.materials ??= createBuildingMaterials(this.surfaces);
    // Many buildings are seen from further away, so they need fewer small parts each.
    const homes = ours.filter((object) => object.kind === "building").length, things = ours.filter((object) => object.kind !== "building" && object.prop_kind !== "fence").length;
    const fine = Math.max(0, this.quality.buildingDetail - (homes > 40 ? 1 : 0)), small = Math.max(0, this.quality.buildingDetail - (things > 60 ? 1 : 0));
    const shape = new Shape(), ranges = Object.fromEntries(Object.keys(MADE).map((name) => [name, [] as PickRange[]])) as Record<Part, PickRange[]>;
    for (const object of ours) {
      const detail = object.kind === "building" ? fine : small;
      // A model that somebody brought keeps its own pictures.
      if (Object.keys(chosen(object)).length && object.asset?.archetype !== "own_model") {
        for (const mesh of this.alone(object, own(object), detail, true)) {
          this.ranges.set(mesh, [{ start: 0, count: mesh.geometry.index!.count / 3, id: object.id }, ...(mesh.userData.leaves as PickRange[] | undefined ?? [])]);
          this.add(mesh);
        }
        this.await(object, detail);
        continue;
      }
      const modelled = Boolean(this.props.modelOf(object, old)), key = JSON.stringify([object, detail, old, modelled, standOn(object, surface)]);
      let part = kept.get(key) ?? made.get(key);
      if (!part) {
        const alone = new Shape(), leaves = leafRanges(alone, object.id);
        raise(alone, object, detail, old, surface, { modelled, leaf: leaves.each, empty: true });
        for (const glow of alone.glows) glow.id = object.id;
        part = { shape: alone.finish(), leaves: leaves.found };
      }
      made.set(key, part);
      const before = shape.counts, { leaves } = part;
      shape.take(part.shape);
      shape.glows.push(...part.shape.glows.map((glow) => ({ ...glow })));
      this.await(object, detail);
      if (part.shape.hung.length) this.doors.set(object.id, part.shape.hung);
      const after = shape.counts;
      for (const [name, start] of Object.entries(before) as [Part, number][]) {
        const count = after[name] - start;
        if (count) ranges[name].push({ start, count, id: object.id }, ...(leaves[name] ?? []).map((leaf) => ({ ...leaf, start: leaf.start + start })));
      }
    }
    for (const [name, geometry] of Object.entries(shape.build()) as [Part, THREE.BufferGeometry | null][]) {
      if (geometry) this.show(name, geometry, this.materials[MADE[name]], ranges[name]);
    }
    this.glows.push(...shape.glows);
    return new Set(ours.map((object) => object.id));
  }

  private show(part: Part, geometry: THREE.BufferGeometry, material: THREE.Material, ranges: PickRange[]) {
    const mesh = this.mesh(part, geometry, material);
    this.ranges.set(mesh, ranges);
    this.add(mesh);
  }

  /** A building gets its furniture when somebody comes near enough to see it. */
  private await(object: SceneObject, fine: number) {
    const { position: [x, y, z], size } = object;
    if (fine > 1 && object.kind === "building") this.rooms.push({ object, level: null, middle: new THREE.Vector3(x, y + 1.6, z), reach: Math.hypot(size[0], size[2]) / 2, fine, mesh: null });
    insideOf(object)?.storeys.forEach(({ floor }, level) => this.rooms.push({ object, level, middle: new THREE.Vector3(x, y + floor + 2, z), reach: Math.hypot(size[0], size[2]) / 2, fine, mesh: null }));
  }

  private furnish({ object, level, middle, reach, fine }: (typeof this.rooms)[number]): THREE.Mesh | null {
    if (!this.materials) return null;
    if (level === null) return this.detailed(object, middle, reach, fine);
    const plan = planOf(object), { inside } = groundFloor(plan), shape = new Shape();
    if (!inside) return null;
    raiseInside(shape, inside, plan, fine, { shells: level ? [level] : [], furniture: [level] });
    const { stuff, inside: walls, lights, clear, glazing } = shape.build();
    if (!stuff) return null;
    const mesh = this.mesh("stuff", stuff, this.materials.inside), ranges = [{ start: 0, count: stuff.index!.count / 3, id: object.id }];
    stuff.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, middle.y - object.position[1], 0), reach + 3);
    // Bulbs, glass over a counter, and the walls and windows of an upper floor.
    for (const [part, geometry] of [["lights", lights], ["clear", clear], ["inside", walls], ["glazing", glazing]] as const) if (geometry) mesh.add(this.mesh(part, geometry, this.materials[MADE[part]]));
    return this.stand(mesh, object, ranges);
  }

  /** The small things on the walls of a street floor. */
  private detailed(object: SceneObject, middle: THREE.Vector3, reach: number, fine: number): THREE.Mesh | null {
    const { walls, lights } = raiseDetails(object, fine).build();
    if (!walls) return null;
    const mesh = this.mesh("walls", walls, this.materials!.walls);
    walls.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, middle.y - object.position[1], 0), reach + 3);
    if (lights) mesh.add(this.mesh("lights", lights, this.materials!.lights));
    return this.stand(mesh, object, [{ start: 0, count: walls.index!.count / 3, id: object.id }]);
  }

  private stand(mesh: THREE.Mesh, object: SceneObject, ranges: PickRange[]) {
    mesh.position.set(...object.position);
    mesh.rotation.y = object.rotation_y;
    mesh.updateMatrix();
    this.ranges.set(mesh, ranges);
    this.furnished(mesh, ranges);
    this.add(mesh);
    return mesh;
  }

  /** Shows the furniture of the buildings near the eye. Says whether any came or went. */
  update(eye: THREE.Vector3): boolean {
    let changed = false, made = false;
    for (const room of this.rooms) {
      const away = room.middle.distanceTo(eye) - room.reach, shown = away < (room.level === null ? CLOSE : room.level ? UPSTAIRS : FURNISHED);
      // One at a time, so the picture never stands still for long, unless somebody is about to walk in.
      if (shown && !room.mesh && (!made || room.level === 0 && away < 14)) { room.mesh = this.furnish(room); made = changed = true; }
      if (!room.mesh || room.mesh.visible === shown) continue;
      room.mesh.visible = shown;
      changed = true;
    }
    return changed;
  }

  /** Whether a spot is in one of the rooms. */
  holds({ x, y, z }: THREE.Vector3): boolean {
    return this.rooms.some(({ object, level, middle, reach }) => level !== null && Math.hypot(x - middle.x, z - middle.z) < reach && roomAt(object, x, y, z) !== null);
  }

  /** One leaf of a door around the middle of its foot, as it hangs in the building with that id. */
  leaf(object: SceneObject, index: number): THREE.Mesh[] {
    this.materials ??= createBuildingMaterials(this.surfaces);
    const leaf = hungIn(object)[index], shape = new Shape();
    if (!leaf) return [];
    raiseLeaf(shape, leaf, this.doors.get(object.id)?.[leaf.door]);
    const parts = shape.build();
    return LEAVES.flatMap((part) => (parts[part] ? [this.mesh(part, parts[part], this.materials![MADE[part]])] : []));
  }

  private mesh(part: Part, geometry: THREE.BufferGeometry, material: THREE.Material) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = !["lights", "clear", "sheets", "glazing"].includes(part);
    mesh.receiveShadow = part !== "lights";
    mesh.userData.part = part;
    return mesh;
  }

  /** Whether an object is drawn here, or by assets.ts. */
  draws(object: SceneObject) { return object.kind === "building" || isStreetThing(object); }

  /** One object by itself. The meshes that `own` dresses say which side they are. */
  alone(object: SceneObject, own: Own = {}, fine: number = this.quality.buildingDetail, empty = false): THREE.Mesh[] {
    this.materials ??= createBuildingMaterials(this.surfaces);
    const { position: [x, y, z] } = object, shape = new Shape();
    const matrix = new THREE.Matrix4().makeRotationY(object.rotation_y).setPosition(x, standOn(object, this.surface)?.y ?? y, z);
    // A model that hasn't arrived yet can't be shown, so until then simple shapes stand in for it.
    const body = this.props.alone(object, this.old);
    const hung = leafRanges(shape, object.id);
    raise(shape, { ...object, position: [0, 0, 0], rotation_y: 0 }, fine, this.old, undefined, { modelled: Boolean(body), leaf: hung.each, empty });
    if (shape.hung.length) this.doors.set(object.id, shape.hung);
    this.glows.push(...shape.glows.map((glow) => ({ ...glow, id: object.id, at: new THREE.Vector3(...glow.at).applyMatrix4(matrix).toArray() })));
    const { walls, ...rest } = shape.build(), parts: [Part, THREE.BufferGeometry | null, THREE.Material, Clad?][] = [];
    if (walls && (own.walls || own.roof)) {
      const { dressed, rest: others } = dress(walls, object, own);
      parts.push(...dressed.map(({ side, geometry, material }): (typeof parts)[number] => ["walls", geometry, material, side]), ["walls", others, this.materials.walls]);
      walls.dispose();
    } else parts.push(["walls", walls, this.materials.walls]);
    for (const [name, geometry] of Object.entries(rest) as [Part, THREE.BufferGeometry | null][]) parts.push([name, geometry, this.materials[MADE[name]]]);
    for (const mesh of body ?? []) {
      // Whoever asked may throw the shape away afterwards.
      mesh.geometry = mesh.geometry.clone();
      mesh.applyMatrix4(matrix);
    }
    return (body ?? []).concat(parts.flatMap(([part, geometry, look, side]) => {
      if (!geometry?.index?.count) return [];
      const mesh = this.mesh(part, geometry, look);
      if (hung.found[part]) mesh.userData.leaves = hung.found[part];
      if (side) mesh.userData.own = side;
      mesh.applyMatrix4(matrix);
      return [mesh];
    }));
  }

  /** Pictures of one kind of wall, for programs that can't draw it themselves. */
  pictures(side: number) { return (wall: Wall) => wallPictures(this.renderer, wall, side); }

  light(state: SkyState, neon: boolean) { this.materials?.light(state, neon); this.props.light(state.night); }

  private clearMeshes() {
    for (const mesh of this.ranges.keys()) {
      mesh.geometry.dispose();
      for (const part of mesh.children) (part as THREE.Mesh).geometry.dispose();
    }
    this.ranges.clear();
    this.doors.clear();
    this.glows = [];
    this.rooms = [];
    this.clear();
  }

  dispose() {
    this.clearMeshes();
    this.made.clear();
    this.props.dispose();
    this.materials?.dispose();
    this.textures?.dispose();
    this.materials = this.textures = null;
  }
}
