import type { Preview, Road, SceneObject } from "../types";
import catalog from "./models/catalog.json";
import { canWalk, findSpawn, groundHeight, type Blocked } from "./playWorld";
import { hitsRock, rocksOf } from "./scenery/rockPlaces";
import { inRiver, waterLevelAt } from "./water";

export interface Opening { x: number; z: number; yaw: number }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, value: number) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const TURNS = 16;
/** Directions looked at around the middle of a view, in radians, and distances along them in metres. */
const FAN = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];
const STEPS = [6, 10, 16, 25, 40, 60, 90, 140, 220, 350, 550, 850, 1300];
const EYE = 2.3;

/** Heights in and around the terrain. Outside is read from a coarse map, because it is asked for so often. */
function land(preview: Preview, outside: ((x: number, z: number) => number) | null) {
  const { terrain } = preview, half = terrain.size_m / 2, SIDE = 56, reach = Math.max(terrain.size_m * 1.5, 1700), cell = reach * 2 / (SIDE - 1);
  const map = new Map<number, number>();
  return (x: number, z: number) => {
    if (Math.abs(x) <= half && Math.abs(z) <= half) return groundHeight(terrain, x, z);
    if (!outside) return groundHeight(terrain, x, z);
    const ix = clamp(Math.round((x + reach) / cell), 0, SIDE - 1), iz = clamp(Math.round((z + reach) / cell), 0, SIDE - 1), key = iz * SIDE + ix;
    let height = map.get(key);
    if (height === undefined) map.set(key, height = outside(ix * cell - reach, iz * cell - reach));
    return height;
  };
}

interface Near { x: number; z: number; tall: number; wide: number; tree: boolean; building: boolean; person: boolean }
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Metres from a spot to the edge of the nearest road or river, and which way that one runs. */
function nearestWay(roads: Pick<Road, "points" | "width_m">[], x: number, z: number): { away: number; way: [number, number] } {
  let nearest = { away: Infinity, way: [0, 0] as [number, number] };
  for (const { points, width_m } of roads) for (let i = 1; i < points.length; i++) {
    const [ax, , az] = points[i - 1], dx = points[i][0] - ax, dz = points[i][2] - az, length = Math.hypot(dx, dz) || 1;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / length ** 2, 0, 1), away = Math.hypot(ax + dx * t - x, az + dz * t - z) - width_m / 2;
    if (away < nearest.away) nearest = { away, way: [dx / length, dz / length] };
  }
  return nearest;
}

/** The rocks tall enough to matter in a view, tallest first. */
function boulders(preview: Preview): Near[] {
  return rocksOf(preview).map(({ model, x, z, size }) => {
    const [w, h, d] = catalog.rocks[model].size;
    return { x, z, tall: h * size, wide: Math.max(w, d) * size / 2, tree: false, building: false, person: false };
  }).filter((rock) => rock.tall > 1).sort((a, b) => b.tall - a.tall);
}

/** Spots worth looking at: all over the terrain, in front of buildings, along roads and before the largest rocks. */
function spots(preview: Preview, rocks: Near[]): { x: number; z: number }[] {
  const size = preview.terrain.size_m, list: { x: number; z: number }[] = [];
  for (let i = 0; i < 420; i++) list.push({ x: ((i * 0.7548776662) % 1 - 0.5) * size * 0.86, z: ((i * 0.5698402910) % 1 - 0.5) * size * 0.86 });
  const buildings = preview.objects.filter((object) => object.kind === "building");
  for (const { position, size: [w, , d], rotation_y } of buildings.slice(0, 24)) for (let k = 0; k < 6; k++) {
    const angle = rotation_y + (k - 2.5) * 0.45, away = Math.max(w, d) / 2 + (k % 2 ? 20 : 34);
    list.push({ x: position[0] + Math.sin(angle) * away, z: position[2] + Math.cos(angle) * away });
  }
  const beside = ({ points, width_m }: Pick<Road, "points" | "width_m">, every: number, sides: number[]) => points.forEach(([x, , z], i) => {
    const next = points[i + 1];
    if (i % every !== 1 || !next) return;
    const [dx, dz] = [next[0] - x, next[2] - z], length = Math.hypot(dx, dz) || 1;
    for (const side of sides) for (const way of side ? [-1, 1] : [1]) list.push({ x: x - dz / length * way * (width_m / 2 + side), z: z + dx / length * way * (width_m / 2 + side) });
  });
  for (const road of preview.roads.slice(0, 12)) {
    beside(road, 2, [0.9]);
    beside({ ...road, width_m: 0 }, 2, [0]);
  }
  for (const [i, rock] of rocks.slice(0, 40).entries()) for (let k = 0; k < 3; k++) {
    const angle = i * 2.4 + k * 2.1, away = rock.wide + 9 + k * 5;
    list.push({ x: rock.x + Math.sin(angle) * away, z: rock.z + Math.cos(angle) * away });
  }
  // On both banks of a river, close to the water and further back.
  for (const river of preview.rivers.slice(0, 3)) beside(river, 3, [5, 11]);
  return list;
}

/** Metres between the player and somebody they want to meet, next to how large that is. */
const MEETS = 11;
/** Where Play begins for somebody who wants to meet an enemy: a dry, level spot in front of it, looking at it. Null when there is none around it. */
export function meetingView(preview: Preview, { position: [x, , z], size, rotation_y }: SceneObject, outside: ((x: number, z: number) => number) | null = null, blocked?: Blocked): Opening | null {
  const height = land(preview, outside), large = Math.max(...size);
  for (const near of [1, 1.35, 0.7, 1.8, 0.5]) for (let i = 0; i < 16; i++) {
    // In front of it first, then further and further round to both sides.
    const turn = rotation_y + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 8, away = (MEETS + large * 1.5) * near, spot = { x: x + Math.sin(turn) * away, z: z + Math.cos(turn) * away };
    if (!canWalk(spot, preview, blocked) || inRiver(preview, spot.x, spot.z)) continue;
    // No hill, wall or rock in between.
    const here = height(spot.x, spot.z) + EYE, there = height(x, z) + size[1] * 0.7;
    const clear = Array.from({ length: 9 }, (_, k) => (k + 0.5) / 9 * (1 - (large * 0.75 + 1) / away)).every((t) => {
      const at = { x: spot.x + (x - spot.x) * t, z: spot.z + (z - spot.z) * t };
      return height(at.x, at.z) < here + (there - here) * t - 0.2 && canWalk(at, preview, blocked);
    });
    if (clear) return { ...spot, yaw: Math.atan2(spot.x - x, spot.z - z) };
  }
  return null;
}

/**
 * Where Play begins, and which way it looks: a dry, level, open spot whose view has depth, a
 * skyline, water, rocks or buildings in it, lit from the side. `sun` is the direction of the light.
 */
export function openingView(preview: Preview, outside: ((x: number, z: number) => number) | null = null, sun: readonly number[] = [0.6, 0.5, 0.6], blocked?: Blocked): Opening | null {
  const fallback = findSpawn(preview, blocked);
  const height = land(preview, outside), { terrain } = preview;
  // Enemies walk about, so the start doesn't move when one is added.
  const things: Near[] = preview.objects.filter((object: SceneObject) => !object.parts?.foe && !(object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species)))
    .map(({ position, size, kind }) => ({ x: position[0], z: position[2], tall: size[1], wide: Math.max(size[0], size[2]) / 2, tree: kind === "tree", building: kind === "building", person: kind === "person" }));
  const buildings = preview.objects.filter((object) => object.kind === "building"), town = ease(2, 9, buildings.length);
  const wet = (x: number, z: number) => {
    const level = Math.abs(x) <= terrain.size_m / 2 && Math.abs(z) <= terrain.size_m / 2 ? waterLevelAt(preview, x, z)
      : preview.water.visible && preview.water.kind.startsWith("sea") ? terrain.water_level_m : null;
    return level !== null && height(x, z) < level;
  };
  const rocks = boulders(preview);
  let best: Opening | null = fallback && { ...fallback, yaw: 0 }, most = -Infinity;
  for (const spot of fallback ? [...spots(preview, rocks), fallback] : spots(preview, rocks)) {
    if (!canWalk(spot, preview, blocked) || inRiver(preview, spot.x, spot.z)) continue;
    const here = height(spot.x, spot.z);
    const slope = Math.max(...[[4, 0], [-4, 0], [0, 4], [0, -4]].map(([dx, dz]) => Math.abs(height(spot.x + dx, spot.z + dz) - here))) / 4;
    if (slope > 0.22) continue;
    const stones = rocks.filter((rock) => gap(rock, spot) < 80);
    const near = things.filter((thing) => gap(thing, spot) < 260), closest = Math.min(40, ...near.map((thing) => gap(thing, spot) - (thing.tree ? 1.5 : thing.wide)));
    if (closest < 3.2) continue;
    // A wall right beside the player fills half the view.
    const wall = 1 - ease(3.5, 8, Math.min(40, ...near.map((thing) => thing.building ? gap(thing, spot) - thing.wide : 40)));
    const eye = here + EYE;
    // A town is seen from its streets.
    const road = nearestWay(preview.roads, spot.x, spot.z), street = town * (1 - ease(1, 9, road.away));
    const river = nearestWay(preview.rivers, spot.x, spot.z), bank = (1 - town) * (1 - ease(9, 24, river.away));
    // How much of the view each building fills, if a hill doesn't hide it: 0 to 1.
    const shown = new Map<Near, number>();
    for (const thing of near) if (thing.building) {
      const away = Math.max(1, gap(thing, spot)), foot = height(thing.x, thing.z), looks = thing.tall / away;
      let hidden = 0;
      for (let i = 1; i < 10; i++) {
        const t = i / 10 * Math.max(0, 1 - thing.wide / away), over = height(spot.x + (thing.x - spot.x) * t, spot.z + (thing.z - spot.z) * t);
        hidden = Math.max(hidden, ((over - eye) / t + eye - foot) / thing.tall);
      }
      shown.set(thing, ease(0.01, 0.3, looks) * (1 - 0.5 * ease(0.5, 1.1, looks)) * clamp(1 - hidden, 0, 1));
    }
    const flat = Math.hypot(sun[0], sun[2]) || 1, shaded = [12, 30, 60, 110, 190, 320].some((away) =>
      height(spot.x + sun[0] / flat * away, spot.z + sun[2] / flat * away) > here + 1 + away * sun[1] / flat);
    const edge = ease(0.3, 0.45, Math.max(Math.abs(spot.x), Math.abs(spot.z)) / terrain.size_m);
    for (let turn = 0; turn < TURNS; turn++) {
      const yaw = turn / TURNS * Math.PI * 2, ahead = [-Math.sin(yaw), -Math.cos(yaw)];
      const back = { x: spot.x - ahead[0] * 4.6, z: spot.z - ahead[1] * 4.6 };
      if (height(back.x, back.z) > eye - 0.7 || wet(back.x - ahead[0] * 2, back.z - ahead[1] * 2) || hitsRock(back, preview, 0.8) || near.some((thing) => gap(thing, back) < (thing.tree ? 1.5 : thing.wide) + 0.8)) continue;
      let vista = 0, water = 0, seen = 0, blocked = 0, uneven = 0;
      const skyline = FAN.map((offset) => {
        const dx = -Math.sin(yaw + offset), dz = -Math.cos(yaw + offset);
        let highest = -1, far = 0;
        for (const step of STEPS) {
          const x = spot.x + dx * step, z = spot.z + dz * step, rise = (height(x, z) - eye) / step;
          if (step <= 16) uneven = Math.max(uneven, Math.abs(height(x, z) - here) / step - 0.1);
          if (step <= 25 && rise > 0.06) blocked = Math.max(blocked, rise);
          if (rise < highest) continue;
          highest = rise; far = step; seen += 1;
          if (wet(x, z)) water += 1;
        }
        vista += Math.log(far / 6) / Math.log(STEPS[STEPS.length - 1] / 6) / FAN.length;
        return highest;
      });
      const middle = skyline.reduce((sum, value) => sum + value, 0) / FAN.length, peak = Math.max(...skyline);
      // Walls on both sides and a way out between them, as in a gorge.
      const gorge = ease(0.12, 0.5, Math.min(Math.max(skyline[0], skyline[1]), Math.max(skyline[5], skyline[6])) - Math.min(skyline[2], skyline[3], skyline[4]));
      const relief = ease(0.01, 0.07, peak - Math.min(...skyline)) * (1 - ease(0.35, 0.6, peak) * (1 - gorge));
      let built = 0, trees = 0, crowded = 0, folk = 0;
      for (const thing of near) {
        const away = gap(thing, spot), side = Math.atan2(-(thing.x - spot.x), -(thing.z - spot.z)) - yaw, off = Math.abs(Math.atan2(Math.sin(side), Math.cos(side)));
        if (off > 0.75 + thing.wide / away) continue;
        if (thing.tree) { if (off < Math.min(0.4, 4 / away) && away < 30) crowded += 0.9 - away * 0.02; else if (away < 70) trees += 1; }
        else if (thing.person) folk += off < 0.6 ? ease(45, 9, away) : 0;
        else if (thing.building) {
          built += shown.get(thing)! * (1 - off * 0.6);
          if (away - thing.wide < 9 && off < 0.4) crowded += 0.9;
        }
      }
      // Rocks a short walk away give the ground a scale. One right in front hides everything else.
      let stone = 0;
      for (const rock of stones) {
        const away = Math.max(1, gap(rock, spot)), side = Math.atan2(-(rock.x - spot.x), -(rock.z - spot.z)) - yaw, off = Math.abs(Math.atan2(Math.sin(side), Math.cos(side)));
        if (off > 0.65) continue;
        if (away - rock.wide < 5 && off < 0.35 && rock.tall > 1.2) crowded += 0.7;
        else stone += Math.min(0.4, rock.tall / away * 2);
      }
      const light = Math.atan2(-sun[0], -sun[2]) - yaw, fromSide = Math.abs(Math.atan2(Math.sin(light), Math.cos(light)));
      const score = vista * 1.2 + ease(0.0, 0.10, middle) * (1 - ease(0.28, 0.5, middle)) * 0.5 + gorge * 0.8 + relief * 0.9 + ease(0, 0.25, water / Math.max(1, seen)) * 1.5
        + ease(0, 2.2, built) * (0.6 + 1.2 * town) + ease(0, 9, trees) * 0.35 + ease(0, 2.5, folk) * 0.7 + ease(0, 0.9, stone) * 1.1 * (1 - town) + (1 - Math.abs(fromSide - 1.5) / 1.65) * 0.45
        - blocked * 9 - crowded - slope * 1.5 - (shaded ? 0.8 : 0) - edge * (0.3 + 1.3 * town) - uneven * 3 + street * (0.7 + 0.8 * (ahead[0] * road.way[0] + ahead[1] * road.way[1]) ** 4) - wall * 0.6
        + bank * (0.3 + 0.6 * (ahead[0] * river.way[0] + ahead[1] * river.way[1]) ** 4);
      if (score > most) { most = score; best = { ...spot, yaw }; }
    }
  }
  return best;
}
