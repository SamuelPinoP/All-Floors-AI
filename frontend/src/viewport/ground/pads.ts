import type { Preview, SceneObject } from "../../types";
import { planOf } from "../buildings/plan";
import { KERB, lanesOf, WALK } from "../streets/roads";
import { stretchesOf } from "../streets/furniture";
import { waterLevelAt } from "../water";
import { layRoads } from "./roadbeds";
import { gridHeight, seated, shapeGround, shapeOf, type GroundShape } from "./shape";

/** The level ground that one building stands on. */
export interface Pad {
  id: string;
  x: number;
  z: number;
  cos: number;
  sin: number;
  /** Half its width and depth. */
  w: number;
  d: number;
  /** How far around the building the ground is level too, in metres. */
  room: number;
  /** The height of the building's floor. */
  level: number;
}

/** The ground ends this far under a floor, so what paves it doesn't cover a doorstep. */
export const UNDER = 0.06;
/** Level ground in front of a door, where people step out. */
const FORECOURT = 2.4;
/** A building higher than this over the highest ground under it was lifted there on purpose. */
const LIFTED = 1.5;
/** How far from a door a road still says how high it is. */
const NEAR = 12;
/** How high a floor stays over the water beside it. */
const DRY = 0.6;
/** Metres of slope for each metre between level ground and the land around it. */
const SLOPE = 1.5;

const ease = (value: number, from: number, to: number) => { const t = Math.min(1, Math.max(0, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** The paved strip around a building that has no garden. */
export const pavedMargin = (width: number, depth: number) => Math.max(1.8, Math.min(4, Math.min(width, depth) * 0.18));

/** A piece of a road or a river, from a to b, `half` as wide as it is. */
interface Stretch { ax: number; ay: number; az: number; bx: number; by: number; bz: number; half: number }

const stretches = (points: readonly (readonly number[])[], half: (i: number) => number): Stretch[] => points.slice(1).map(([bx, by, bz], i) => {
  const [ax, ay, az] = points[i];
  return { ax, ay, az, bx, by, bz, half: half(i + 1) };
});

/** Metres from a spot to the nearest edge, negative inside, and the height there. */
function nearestEdge(ways: Stretch[], x: number, z: number, most: number): { away: number; y: number } {
  let away = most, y = 0;
  for (const { ax, ay, az, bx, by, bz, half } of ways) {
    const reach = half + away;
    if (Math.min(ax, bx) - reach > x || Math.max(ax, bx) + reach < x || Math.min(az, bz) - reach > z || Math.max(az, bz) + reach < z) continue;
    const dx = bx - ax, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const off = Math.hypot(ax + dx * t - x, az + dz * t - z) - half;
    if (off < away) { away = off; y = ay + (by - ay) * t; }
  }
  return { away, y };
}

const drawnRoads = new WeakMap<GroundShape, { of: string; ways: Stretch[] }>();

/** The roads with their pavements, as high as they are drawn. */
function streets({ roads, terrain }: Preview, shape: GroundShape): Stretch[] {
  if (!roads?.length) return [];
  const of = JSON.stringify(roads), known = drawnRoads.get(shape);
  if (known?.of === of) return known.ways;
  // Over the land itself, and not over what was levelled for buildings that may be gone.
  const laid = shape.heights;
  shape.heights = shape.natural ?? laid;
  const ways = lanesOf(roads, terrain).flatMap(({ sections, half, town }) =>
    stretches(sections.map((s) => [s.x, s.y + (town ? KERB : 0), s.z]), () => half + (town ? WALK + 0.1 : 0.4)));
  shape.heights = laid;
  drawnRoads.set(shape, { of, ways });
  return ways;
}

const flowing = ({ rivers, hidden_water_ids: hidden }: Preview): Stretch[] => (rivers ?? []).filter(({ id }) => !hidden?.includes(id))
  .flatMap(({ points, width_m, widths_m }) => stretches(points, (i) => (widths_m?.[i] ?? width_m) / 2));

/** The land as it was made, without the level ground under buildings. */
const landOf = (shape: GroundShape) => (x: number, z: number) => gridHeight(shape.natural ?? shape.heights, shape.side, shape.size, x, z);

/**
 * Where a building's floor belongs, or null for one that hangs in the air on purpose. A height that
 * someone chose is kept, as long as the land doesn't come through the floor.
 */
export function floorOf(object: SceneObject, land: (x: number, z: number) => number, preview: Preview, ways: Stretch[], rivers: Stretch[]): number | null {
  const { position: [x, y, z], size: [w, , d], rotation_y } = object, cos = Math.cos(rotation_y), sin = Math.sin(rotation_y);
  const at = (u: number, v: number): [number, number] => [x + u * cos + v * sin, z - u * sin + v * cos];
  let low = Infinity, high = -Infinity, sum = 0, count = 0, water = -Infinity;
  const across = Math.max(2, Math.ceil(w / 2)), deep = Math.max(2, Math.ceil(d / 2));
  for (let i = 0; i <= across; i++) for (let k = 0; k <= deep; k++) {
    const spot = at((i / across - 0.5) * w, (k / deep - 0.5) * d), height = land(...spot), level = waterLevelAt(preview, ...spot);
    low = Math.min(low, height); high = Math.max(high, height); sum += height; count++;
    if (level !== null && level > height - 0.3) water = Math.max(water, level);
    const river = nearestEdge(rivers, ...spot, 0.5);
    if (river.away < 0.5) water = Math.max(water, river.y);
  }
  const wet = water + DRY;
  // A road stays where it is, so a door beside one opens near its height. Further away there is room for a slope.
  const street = nearestEdge(ways, ...at(0, d / 2), NEAR), beside = street.away < NEAR, rise = Math.max(0, street.away - 1.5) * 0.3, least = street.y - rise, most = street.y + 0.4 + rise;
  if (y > Math.max(high, wet, beside ? least : -Infinity) + LIFTED) return null;
  const byStreet = (floor: number) => beside ? Math.max(wet, Math.min(most, Math.max(least, floor))) : floor;
  // What is given here is kept when it's asked about again, so a building stays put however often its world is shown.
  if (y >= Math.min(Math.max(low + 0.15, wet), beside ? Math.max(wet, most) : Infinity)) return byStreet(y);
  // Between the middle of its own ground and the ground in front of its door.
  const front = [-1.5, 0, 1.5].reduce((all, u) => all + land(...at(u, d / 2 + FORECOURT)) / 3, 0);
  return byStreet(Math.max(wet, Math.min(high, Math.max(low, (sum / count + front) / 2)) + UNDER));
}

/** The level ground of every building that stands on the land. */
export function padsOf(preview: Preview, shape: GroundShape): Pad[] {
  const land = landOf(shape), ways = streets(preview, shape), rivers = flowing(preview);
  return preview.objects.flatMap((object) => {
    if (object.kind !== "building") return [];
    const level = floorOf(object, land, preview, ways, rivers), [w, , d] = object.size;
    if (level === null) return [];
    return [{
      id: object.id, x: object.position[0], z: object.position[2], cos: Math.cos(object.rotation_y), sin: Math.sin(object.rotation_y),
      w: w / 2, d: d / 2, level, room: planOf(object).look === "house" ? 1.4 : pavedMargin(w, d) + 0.4,
    }];
  });
}

/**
 * Level the ground under buildings, in front of their doors and a little around them, and let it run
 * out into the land as it was. Roads and rivers keep their own shape.
 */
export function layPads(shape: GroundShape, preview: Preview, pads: Pad[]) {
  const key = JSON.stringify([pads, pads.length ? [preview.roads, preview.rivers, preview.hidden_water_ids] : 0]);
  if ((shape.laid ?? "") === key || (!pads.length && !shape.natural)) return;
  shape.laid = key;
  const { side, size, heights } = shape, natural = shape.natural ??= heights.slice(), cell = size / (side - 1), half = size / 2;
  // For each point: the most any pad asks for, and the mean of their levels, the nearest counting most.
  const asked = new Map<number, [share: number, level: number, weight: number]>(), exact = cell;
  const roads = streets(preview, shape), rivers = flowing(preview);
  for (const { x, z, cos, sin, w, d, room, level } of pads) {
    const far = Math.max(room, FORECOURT) + 14, reach = Math.hypot(w, d) + far, foot = level - UNDER;
    const near = (all: Stretch[]) => all.filter((one) => nearestEdge([one], x, z, reach + 5).away < reach + 5);
    const ways = near(roads), beds = near(rivers), cells = (at: number) => [Math.max(1, Math.ceil((at - reach + half) / cell)), Math.min(side - 2, Math.floor((at + reach + half) / cell))];
    const [x0, x1] = cells(x), [z0, z1] = cells(z);
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const px = ix * cell - half, pz = iz * cell - half, dx = px - x, dz = pz - z, u = cos * dx - sin * dz, v = sin * dx + cos * dz;
      // Further out in front, where people step out of the door.
      const away = Math.hypot(Math.max(0, Math.abs(u) - w), Math.max(0, v > 0 ? v - d : -v - d)), front = v > d && Math.abs(u) < w + 0.5, flat = front ? Math.max(room, FORECOURT) : room;
      const index = iz * side + ix, step = Math.abs(natural[index] - foot), run = Math.min(12, Math.max(2, step * SLOPE));
      let share = 1 - ease(away, Math.max(exact, flat), Math.max(exact, flat) + run), to = foot;
      if (share <= 0) continue;
      if (away > exact) {
        if (ways.length) {
          // Up to the road and under its edge, at its height. One that runs much higher or lower keeps its own slope.
          const road = nearestEdge(ways, px, pz, 5), step = road.y - UNDER - foot, near = Math.abs(step) < 0.8;
          share *= near ? ease(road.away, -1.7, -0.7) : ease(road.away, 0, front && away < 1.6 ? 0.5 : 2);
          if (near) to += step * (1 - ease(road.away, 0, 2.5)) - UNDER * ease(-road.away, 0, 0.3);
        }
        if (beds.length) share *= ease(nearestEdge(beds, px, pz, 5).away, 0.5, 4);
        share *= ease(half - Math.max(Math.abs(px), Math.abs(pz)), cell, cell * 5);
        if (share <= 0) continue;
      }
      const weight = share / (0.08 + away) ** 4, known = asked.get(index);
      if (!known) asked.set(index, [share, to * weight, weight]);
      else { known[0] = Math.max(known[0], share); known[1] += to * weight; known[2] += weight; }
    }
  }
  const put = (index: number, height: number) => { if (Math.abs(heights[index] - height) > 1e-4) shape.moved.push(index); heights[index] = height; };
  for (const index of shape.levelled ?? []) if (!asked.has(index)) put(index, natural[index]);
  for (const [index, [share, sum, weight]] of asked) put(index, natural[index] + (sum / weight - natural[index]) * share);
  shape.levelled = [...asked.keys()];
}

/**
 * The world with everything on the ground that is drawn: buildings on their level ground, and what
 * stands around them moved along with the land. A world that already stands comes back as it is.
 */
export function onSolidGround(preview: Preview): Preview {
  const shape = shapeGround(preview);
  layRoads(shape, preview);
  const pads = padsOf(preview, shape);
  layPads(shape, preview, pads);
  const objects = seats(preview, pads);
  return objects.every((object, i) => object === preview.objects[i]) ? preview : { ...preview, objects };
}

/** What a thing on the ground was before it was put there, so that putting it there again starts from the height that was saved. */
const BEFORE = new WeakMap<SceneObject, SceneObject>();

function onGround(object: SceneObject, terrain: Preview["terrain"]): SceneObject {
  const saved = BEFORE.get(object) ?? object, placed = saved.prop_kind === "fence" ? alongTheLand(saved, terrain) : seated(saved, terrain);
  if (placed === saved) return saved;
  if (placed.position[1] === object.position[1] && placed.feet?.join() === object.feet?.join()) return object;
  BEFORE.set(placed, saved);
  return placed;
}

function seats({ objects, terrain }: Preview, pads: Pad[]): SceneObject[] {
  const lifts = new Map(pads.map((pad) => [pad.id, { pad, by: 0 }]));
  for (const { id, position } of objects) { const lift = lifts.get(id); if (lift) lift.by = lift.pad.level - position[1]; }
  const raised = [...lifts.values()].filter(({ by }) => Math.abs(by) > 1e-4);
  return objects.map((object) => {
    const [x, y, z] = object.position;
    if (object.kind === "building") return lifts.get(object.id)?.by ? { ...object, position: [x, y + lifts.get(object.id)!.by, z] } : object;
    const placed = onGround(object, terrain);
    if (placed !== object) return placed;
    // A sign on a wall or an antenna on a roof goes where its building goes.
    const on = raised.find(({ pad }) => {
      const dx = x - pad.x, dz = z - pad.z;
      return y > pad.level + 1 && Math.abs(pad.cos * dx - pad.sin * dz) < pad.w + 1 && Math.abs(pad.sin * dx + pad.cos * dz) < pad.d + 1;
    });
    return on ? { ...object, position: [x, y + on.by, z] } : object;
  });
}

/** How tall a garden's fence is, in metres. It was saved as tall as its highest end stands over its lowest. */
const PICKETS = 1.15;

/** A fence whose posts all stand on the ground, wherever it goes up or down. One that was put into the air stays there. */
function alongTheLand(object: SceneObject, terrain: Preview["terrain"]): SceneObject {
  const shape = shapeOf(terrain), { position: [x, y, z], size: [w, h, d], rotation_y, feet: known } = object;
  if (!shape) return object;
  const cos = Math.cos(rotation_y), sin = Math.sin(rotation_y), spans = stretchesOf(w);
  const under = (heights: ArrayLike<number>, side: number, count: number) => Array.from({ length: count + 1 }, (_, i) => gridHeight(heights, side, terrain.size_m, x + (i / count - 0.5) * w * cos, z - (i / count - 0.5) * w * sin));
  const now = under(shape.heights, shape.side, spans), saved = under(terrain.heights, terrain.resolution, 2), low = Math.min(...now), was = Math.min(...saved);
  if (Math.min(Math.abs(y - low), Math.abs(y - was)) > 0.7) return object;
  const own = h - (known ? Math.max(...known) : Math.max(...saved) - was), tall = Math.abs(own - PICKETS) < 0.35 ? PICKETS : Math.max(0.4, own);
  const feet = now.map((height) => Math.round((height - low) * 1000) / 1000), next = { position: [x, Math.round(low * 1000) / 1000, z], size: [w, tall + Math.max(...feet), d], feet };
  return JSON.stringify(next) === JSON.stringify({ position: object.position, size: object.size, feet: known }) ? object : { ...object, ...next } as SceneObject;
}
