import type { AssetRecipe, SceneObject } from "../types";
import { KINDS, planWall, wallLook, type WallKind, type WallLook } from "../viewport/pieces/walls";
import type { EditCommand } from "./edits";

/** What somebody can choose about a wall, with its size: how long, how high and how thick. */
export interface WallShape extends WallLook { size: SceneObject["size"]; color: string }

export const wallShapeOf = (object: SceneObject): WallShape => ({ ...wallLook(object.asset?.params ?? {}), size: object.size, color: object.color });

/** Made of something else, in the colour and with the top that go with it. Battlements stay. */
export const madeOf = (shape: WallShape, material: WallKind): WallShape => ({
  ...shape, material, color: KINDS[material].color, top: shape.top === "battlements" ? shape.top : KINDS[material].top,
});

/** With an opening, and as large as that needs. */
export function withOpening(shape: WallShape, opening: WallShape["opening"]): WallShape {
  const [w, h, d] = shape.size, least = { none: [0, 0], door: [1.8, 2.4], window: [1.8, 2.2], gate: [4.2, 3] }[opening];
  return { ...shape, opening, size: [Math.max(w, least[0]), Math.max(h, least[1]), d] };
}

/** The wall as it will be, to show it before it is saved. */
export function wallAs(object: SceneObject, { size, color, material, top, opening, at }: WallShape): SceneObject {
  const asset = object.asset!;
  return { ...object, size, color, asset: { ...asset, materials: { ...asset.materials, body: color }, params: { ...asset.params, material, top, opening, at } } as AssetRecipe };
}

export const wallEdit = (object: SceneObject, { size, color, material, top, opening, at }: WallShape): EditCommand =>
  ({ type: "update_object", object_id: object.id, size, color, wall: { material, top, opening, at } });

type Spot = [number, number];
/** The longest single wall, and how far the ground may rise under one before the next begins. */
const LONGEST = 24, STEP = 0.4;
const round = (value: number) => Number(value.toFixed(3));
/** Whether a click is meant for the point where a line began. */
export const closes = (from: Spot, to: Spot, near = 0.01) => Math.hypot(from[0] - to[0], from[1] - to[1]) <= near;

/**
 * Walls along a line of points, in the look of one that stands there. They close at the corners, and go up and down
 * a hill in steps.
 */
export function wallsAlong(points: Spot[], { size: [, h, d], color, material, top }: WallShape, ground: (x: number, z: number) => number, label: string): EditCommand[] {
  const path = points.filter(([x, z], i) => !i || Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) > 0.3), way = path.slice(1).map(([x, z], i) => Math.atan2(z - path[i][1], x - path[i][0]));
  // One that comes back to where it began is closed there too.
  const around = path.length > 3 && closes(path[0], path[path.length - 1]);
  /** How far a wall goes on past a corner, so that both outer sides meet there. */
  const past = (i: number) => {
    if (!around && (i <= 0 || i >= way.length)) return 0;
    const by = way[i % way.length] - way[(i + way.length - 1) % way.length], turn = Math.abs(Math.atan2(Math.sin(by), Math.cos(by)));
    return Math.min(d, d / 2 * Math.tan(turn / 2));
  };
  const made: EditCommand[] = [];
  way.forEach((angle, i) => {
    const cos = Math.cos(angle), sin = Math.sin(angle), from = -past(i), long = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]) + past(i + 1);
    const at = (far: number): Spot => [path[i][0] + cos * far, path[i][1] + sin * far];
    let rise = 0;
    for (let far = 0, low = Infinity, high = -Infinity; far <= long; far += 1) { const y = ground(...at(far)); low = Math.min(low, y); high = Math.max(high, y); rise = high - low; }
    const count = Math.max(1, Math.ceil((long - from) / LONGEST), Math.min(Math.floor((long - from) / 1.5), Math.ceil(rise / STEP))), step = (long - from) / count;
    for (let k = 0; k < count; k++) {
      const [x, z] = at(from + step * (k + 0.5));
      // Two that cross at a corner end at heights that differ by a hair, or both tops would flicker.
      made.push({
        type: "add_object", kind: "wall", label, position: [round(x), round(ground(x, z) + (i % 2) * 0.012), round(z)], rotation_y: round(Math.atan2(-sin, cos)),
        size: [round(step), h, d], color, wall: { material, top },
      });
    }
  });
  return made;
}

/** The end of a wall that is nearest to a spot, where a new one goes on. */
export function nearestEnd({ position: [x, , z], size: [w], rotation_y }: SceneObject, [px, pz]: Spot): Spot {
  const ends = [-1, 1].map((side): Spot => [x + Math.cos(rotation_y) * side * w / 2, z - Math.sin(rotation_y) * side * w / 2]);
  return Math.hypot(ends[0][0] - px, ends[0][1] - pz) < Math.hypot(ends[1][0] - px, ends[1][1] - pz) ? ends[0] : ends[1];
}

/** Whether the opening fits, or has to be left out because the wall is too small for it. */
export const openingFits = (shape: WallShape) => shape.opening === "none" || planWall(shape.size, { ...shape }).hole !== null;
