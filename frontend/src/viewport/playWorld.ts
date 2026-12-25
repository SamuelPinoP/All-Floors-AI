import type { Preview, SceneObject } from "../types";
import { walksAbout } from "../lib/people";
import { hitsRock } from "./scenery/rockPlaces";
import { hitsClutter } from "./streets/clutter";
import { inRiver, waterLevelAt } from "./water";

type Terrain = Preview["terrain"];
type Point = { x: number; z: number };

// Match the two triangles in each cell of the rendered terrain plane.
export function groundHeight(terrain: Terrain, x: number, z: number): number {
  const n = terrain.resolution;
  if (n < 2 || terrain.heights.length !== n * n || terrain.size_m <= 0) return 0;
  const grid = (value: number) => Math.max(0, Math.min(n - 1, (value / terrain.size_m + 0.5) * (n - 1)));
  const gx = grid(x), gz = grid(z);
  const ix = Math.min(n - 2, Math.floor(gx)), iz = Math.min(n - 2, Math.floor(gz));
  const fx = gx - ix, fz = gz - iz;
  const a = terrain.heights[iz * n + ix], d = terrain.heights[iz * n + ix + 1];
  const b = terrain.heights[(iz + 1) * n + ix], c = terrain.heights[(iz + 1) * n + ix + 1];
  return fx + fz <= 1
    ? a + (d - a) * fx + (b - a) * fz
    : c + (b - c) * (1 - fx) + (d - c) * (1 - fz);
}

/** How high a foot steps up without a jump, and how much room a body needs above it, in metres. */
export const STEP = 0.45;
const TALL = 1.75;
/** Bins, barrels and barriers are lower than this, so somebody on a bridge passes above them. */
const LOW = 1.2;

const topOf = (object: SceneObject) => object.position[1] + object.size[1];

/** Whether an object stands in the way. With `feet`, one that is low enough to step on or high enough to pass under doesn't. */
export function hitsObject(point: Point, object: SceneObject, radius = 0.38, feet?: number): boolean {
  if (feet !== undefined && (topOf(object) <= feet + STEP && standsOn(object) || object.position[1] >= feet + TALL)) return false;
  // Whoever walks about is somewhere else by now. The crowd knows where.
  if (walksAbout(object)) return false;
  const dx = point.x - object.position[0], dz = point.z - object.position[2];
  if (object.kind === "tree") {
    if (object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species)) return false;
    const trunk = Math.min(1.1, Math.max(0.25, object.size[0] * 0.1));
    return Math.hypot(dx, dz) < trunk + radius;
  }
  const cos = Math.cos(object.rotation_y), sin = Math.sin(object.rotation_y);
  const x = cos * dx - sin * dz, z = sin * dx + cos * dz;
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

/** What feet at a height come down on: the ground, or the top of an object under them. */
export function floorAt(preview: Preview, x: number, z: number, feet: number): Floor {
  let floor: Floor = { height: groundHeight(preview.terrain, x, z), object: null };
  for (const object of preview.objects) {
    const top = topOf(object);
    if (top > floor.height && top <= feet + STEP && standsOn(object) && hitsObject({ x, z }, object, 0.16)) floor = { height: top, object };
  }
  return floor;
}

/** Whether something of the wild, such as a boulder, stands at a spot. */
export type Blocked = (point: Point) => boolean;

/** Whether somebody can be at a spot. Feet at a height walk over what is lower. */
export function canWalk(point: Point, preview: Preview, blocked?: Blocked, feet?: number): boolean {
  const limit = Math.max(0, preview.terrain.size_m / 2 - 1);
  if (Math.abs(point.x) > limit || Math.abs(point.z) > limit) return false;
  const water = waterLevelAt(preview, point.x, point.z);
  if (water !== null && groundHeight(preview.terrain, point.x, point.z) < water + 0.15) return false;
  return !blocked?.(point) && !preview.objects.some((object) => hitsObject(point, object, undefined, feet)) && !hitsRock(point, preview)
    && !(hitsClutter(point, preview) && (feet === undefined || feet < groundHeight(preview.terrain, point.x, point.z) + LOW));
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
