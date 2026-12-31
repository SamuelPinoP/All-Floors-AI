import type { Preview, SceneObject } from "../types";
import { walksAbout } from "../lib/people";
import { BUILDING_DOOR } from "./buildings/doors";
import { blocksAt, hollowOf, insideOf, openUp, type Block } from "./buildings/rooms";
import { gridHeight, shapeOf } from "./ground/shape";
import { hitsRock, rockTop } from "./scenery/rockPlaces";
import { hitsClutter } from "./streets/clutter";
import { inRiver, WADE, waterLevelAt } from "./water";

type Terrain = Preview["terrain"];
type Point = { x: number; z: number };

export function groundHeight(terrain: Terrain, x: number, z: number): number {
  const shape = shapeOf(terrain), half = terrain.size_m / 2;
  // The land goes on past the edge of the world (surroundings.ts).
  if (shape?.beyond && (Math.abs(x) > half || Math.abs(z) > half)) return shape.beyond.height(x, z);
  return shape ? gridHeight(shape.heights, shape.side, terrain.size_m, x, z) : gridHeight(terrain.heights, terrain.resolution, terrain.size_m, x, z);
}

/** What feet stand on where nothing else is: the land, or the street that lies over it. */
export const landAt = (preview: Preview, x: number, z: number) => Math.max(groundHeight(preview.terrain, x, z), preview.street?.(x, z) ?? -Infinity);

/** How high a foot steps up without a jump, and how much room a body needs above it, in metres. */
export const STEP = 0.45;
export const TALL = 1.75;
/** Bins, barrels and barriers are lower than this, so somebody on a bridge passes above them. */
const LOW = 1.2;

/** How near a body comes to the walls and the furniture of a building. Less than elsewhere, so that a door is easy to walk through. */
const SLIM = 0.27;

const topOf = (object: SceneObject) => object.position[1] + object.size[1];

/** Where a spot is in an object's own metres, from the middle of its foot. */
function within(point: Point, { position, rotation_y }: SceneObject): Point {
  const dx = point.x - position[0], dz = point.z - position[2], cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  return { x: cos * dx - sin * dz, z: sin * dx + cos * dz };
}
/** Whether a spot is so far from an object that no part of it can be there. */
const away = (point: Point, { position, size }: SceneObject) => Math.hypot(point.x - position[0], point.z - position[2]) > Math.hypot(size[0], size[2]) / 2 + 4;
const gapTo = ({ x, z }: Point, { x0, x1, z0, z1 }: Block) => Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1));
/** Whether feet at `foot` over the building's own foot walk into a part of it: not over it, and not under it. */
const stops = ({ y0, y1 }: Block, foot: number) => y1 > foot + STEP && y0 < foot + TALL;

/** Whether an object stands in the way. With `feet`, one that is low enough to step on or high enough to pass under doesn't. */
export function hitsObject(point: Point, object: SceneObject, radius = 0.38, feet?: number): boolean {
  if (feet !== undefined && (topOf(object) <= feet + STEP && object.kind !== "person" || object.position[1] >= feet + TALL)) return false;
  // Whoever walks about is somewhere else by now. The crowd knows where.
  if (walksAbout(object)) return false;
  // Somebody who walks can go in: only its walls and furniture stop them.
  if (away(point, object)) return false;
  const inside = feet === undefined ? null : hollowOf(object);
  if (inside) {
    const at = within(point, object), foot = feet! - object.position[1], slim = Math.min(radius, SLIM);
    if (Math.abs(at.x) > object.size[0] / 2 + 2 || Math.abs(at.z) > object.size[2] / 2 + 2) return false;
    return blocksAt(inside.blocks, at.x, at.z).some((block) => stops(block, foot) && gapTo(at, block) < slim);
  }
  const dx = point.x - object.position[0], dz = point.z - object.position[2];
  if (object.kind === "tree") {
    if (object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species)) return false;
    const trunk = Math.min(1.1, Math.max(0.25, object.size[0] * 0.1));
    return Math.hypot(dx, dz) < trunk + radius;
  }
  if (object.category === BUILDING_DOOR) radius = Math.min(radius, SLIM);
  const { x, z } = within(point, object);
  const nearestX = Math.max(-object.size[0] / 2, Math.min(object.size[0] / 2, x));
  const nearestZ = Math.max(-object.size[2] / 2, Math.min(object.size[2] / 2, z));
  return Math.hypot(x - nearestX, z - nearestZ) < radius;
}

/** People and trees can't be stood on. */
const standsOn = (object: SceneObject) => object.kind !== "tree" && object.kind !== "person";

export interface Floor {
  height: number;
  /** The object that is stood on, or null for the ground. */
  object: SceneObject | null;
}

/** What feet at a height come down on: the ground, a rock or a trunk that lies there, or the top of an object under them. */
export function floorAt(preview: Preview, x: number, z: number, feet: number, blocked?: Blocked): Floor {
  const land = landAt(preview, x, z);
  let floor: Floor = { height: land, object: null };
  for (const top of [rockTop({ x, z }, preview), land + (blocked?.top?.({ x, z }) ?? 0)]) if (top > floor.height && top <= feet + STEP) floor = { height: top, object: null };
  for (const object of preview.objects) {
    // Nobody asks for the rooms of a building far away.
    if (away({ x, z }, object)) continue;
    const top = topOf(object), inside = hollowOf(object);
    if (inside) {
      const at = within({ x, z }, object), foot = feet - object.position[1];
      if (Math.abs(at.x) > object.size[0] / 2 + 2 || Math.abs(at.z) > object.size[2] / 2 + 2) continue;
      for (const part of [...inside.floors, ...blocksAt(inside.blocks, at.x, at.z)]) {
        const height = object.position[1] + part.y1;
        if (height > floor.height && part.y1 <= foot + STEP && gapTo(at, part) < 0.16) floor = { height, object };
      }
    } else if (top > floor.height && top <= feet + STEP && standsOn(object) && hitsObject({ x, z }, object, 0.16)) floor = { height: top, object };
  }
  return floor;
}

/** How high somebody's head can go at a spot: under the ceiling of the room they are in, or anywhere. */
export function lidOver(preview: Preview, x: number, z: number, feet: number): number {
  let lid = Infinity;
  for (const object of preview.objects) {
    const inside = away({ x, z }, object) ? null : hollowOf(object);
    if (!inside) continue;
    const at = within({ x, z }, object), foot = feet - object.position[1];
    if (Math.abs(at.x) > object.size[0] / 2 || Math.abs(at.z) > object.size[2] / 2) continue;
    for (const part of blocksAt(inside.blocks, at.x, at.z)) if (part.y0 >= foot + TALL - 0.3 && gapTo(at, part) === 0) lid = Math.min(lid, object.position[1] + part.y0);
  }
  return lid;
}

/** The objects around somebody without what already touches them, such as a door that closed on them, so nothing holds them. Of a building only that part goes. */
export function letGo(objects: SceneObject[], point: Point, feet: number): SceneObject[] {
  return objects.flatMap((object) => {
    if (!hitsObject(point, object, undefined, feet)) return [object];
    if (!insideOf(object)) return [];
    const at = within(point, object), foot = feet - object.position[1];
    return [openUp(object, (block) => !stops(block, foot) || gapTo(at, block) >= SLIM)];
  });
}

/** Whether something of the wild, such as a trunk, stands at a spot, in the way of feet that are `over` metres above the ground. */
export interface Blocked {
  (point: Point, over?: number): boolean;
  /** How high it is there, in metres above the ground. */
  top?: (point: Point) => number;
}

/** Whether somebody can be at a spot. Feet at a height walk over what is lower. Deep water stops whoever doesn't swim. */
export function canWalk(point: Point, preview: Preview, blocked?: Blocked, feet?: number, swims = false): boolean {
  // Somebody on their feet walks on where the land does. Nobody starts out there.
  const reach = feet === undefined ? undefined : shapeOf(preview.terrain)?.beyond?.reach, limit = Math.max(0, preview.terrain.size_m / 2 + (reach ?? -1));
  if (Math.abs(point.x) > limit || Math.abs(point.z) > limit) return false;
  const water = waterLevelAt(preview, point.x, point.z), land = landAt(preview, point.x, point.z);
  // Somebody on their feet wades in as far as they can stand. A place to start from is dry.
  if (!swims && water !== null && land < water + (feet === undefined ? 0.15 : -WADE)
    // Over deep water, a bridge or anything else that feet can stand on carries them.
    && (feet === undefined || floorAt(preview, point.x, point.z, feet, blocked).height < water - WADE)) return false;
  return !blocked?.(point, feet === undefined ? undefined : feet + STEP - land) && !preview.objects.some((object) => hitsObject(point, object, undefined, feet)) && !hitsRock(point, preview, undefined, feet === undefined ? undefined : feet + STEP)
    && !(hitsClutter(point, preview) && (feet === undefined || feet < land + LOW));
}

export function findSpawn(preview: Preview, blocked?: Blocked): Point | null {
  const canStart = (point: Point) => canWalk(point, preview, blocked) && !inRiver(preview, point.x, point.z);
  const size = preview.terrain.size_m;
  const anchors = preview.objects.filter((object) => object.kind === "building").slice(0, 12)
    .map((object) => {
      const distance = object.size[2] / 2 + Math.max(10, Math.min(24, object.size[0] * 0.7));
      return {
        x: object.position[0] + Math.sin(object.rotation_y) * distance,
        z: object.position[2] + Math.cos(object.rotation_y) * distance,
      };
    });
  anchors.push({ x: 0, z: 0 });
  for (const anchor of anchors) if (canStart(anchor)) return anchor;
  for (const anchor of anchors) {
    for (let i = 1; i <= 160; i++) {
      const angle = i * 2.399963, distance = Math.sqrt(i) * Math.max(1, size / 250);
      const point = { x: anchor.x + Math.cos(angle) * distance, z: anchor.z + Math.sin(angle) * distance };
      if (canStart(point)) return point;
    }
  }
  // Nothing dry close by, such as an island with a lake in its middle: look over
  // the whole world, from the centre outwards.
  for (let i = 1; i <= 2400; i++) {
    const angle = i * 2.399963, distance = Math.sqrt(i / 2400) * size * 0.7;
    const point = { x: Math.cos(angle) * distance, z: Math.sin(angle) * distance };
    if (canStart(point)) return point;
  }
  return null;
}
