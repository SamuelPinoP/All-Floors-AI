import type { Preview } from "../types";
import { legs } from "../lib/people";
import { shapeOf } from "./ground/shape";
import type { Rock } from "./scenery/rockPlaces";

/**
 * What people and plants do to the ground, as an RGBA image over the whole terrain:
 * R fallen leaves under trees, G bare soil beside roads and buildings, B covered ground
 * where nothing may grow (roads, floors, boulders and river beds), A how far the edge of a river is.
 */
/** Metres on both sides of a river's edge that the ground use map tells apart. */
export const BANK_REACH = 8;

export function groundUse(preview: Pick<Preview, "objects" | "roads" | "terrain"> & Partial<Pick<Preview, "rivers" | "paths" | "water_features">>, size = 512, rocks: Rock[] = []): Uint8Array {
  const metres = preview.terrain.size_m, cell = metres / (size - 1);
  const data = new Uint8Array(size * size * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  /** Visits each spot of the map within `reach` metres. */
  const around = (x: number, z: number, reach: number, visit: (wx: number, wz: number, index: number) => void) => {
    const column = (v: number) => (v / metres + 0.5) * (size - 1);
    const x0 = Math.max(0, Math.floor(column(x - reach))), x1 = Math.min(size - 1, Math.ceil(column(x + reach)));
    const z0 = Math.max(0, Math.floor(column(z - reach))), z1 = Math.min(size - 1, Math.ceil(column(z + reach)));
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) visit(ix * cell - metres / 2, iz * cell - metres / 2, (iz * size + ix) * 4);
  };
  const paint = (x: number, z: number, reach: number, value: (wx: number, wz: number) => [number, number, number]) => around(x, z, reach, (wx, wz, index) => {
    const mark = value(wx, wz);
    for (let c = 0; c < 3; c++) data[index + c] = Math.max(data[index + c], Math.round(Math.min(1, Math.max(0, mark[c])) * 255));
  });
  const fade = (distance: number, full: number, none: number) => {
    const t = Math.min(1, Math.max(0, (none - distance) / Math.max(0.001, none - full)));
    return t * t * (3 - 2 * t);
  };
  for (const object of preview.objects) {
    // Who walks the same way every day wears it into the ground: a narrow line of soil with thin grass on it.
    if (object.person?.doing === "walk") for (const [[ax, az], [bx, bz]] of legs(object)) {
      const dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz || 1, half = Math.max(0.28, cell * 0.6);
      paint((ax + bx) / 2, (az + bz) / 2, Math.sqrt(length) / 2 + half + 0.9, (wx, wz) => {
        const t = Math.min(1, Math.max(0, ((wx - ax) * dx + (wz - az) * dz) / length)), distance = Math.hypot(wx - ax - dx * t, wz - az - dz * t);
        return [0, fade(distance, half * 0.5, half + 0.8) * 0.62, fade(distance, half * 0.6, half + 0.45) * 0.34];
      });
    }
    // Whoever gets up and goes leaves no bare spot behind.
    if (object.kind === "person" || object.parts?.foe) continue;
    const [x, , z] = object.position;
    if (object.kind === "tree") {
      const small = object.foliage && ["grass", "moss", "shrub"].includes(object.foliage.species);
      if (small) continue;
      const radius = Math.max(1.4, object.size[0] * 0.62);
      paint(x, z, radius * 1.5, (wx, wz) => [fade(Math.hypot(wx - x, wz - z), radius * 0.45, radius * 1.5), 0, 0]);
    } else {
      const building = object.kind === "building", margin = building ? 5 : 1.2;
      const cos = Math.cos(object.rotation_y), sin = Math.sin(object.rotation_y);
      const halfX = object.size[0] / 2, halfZ = object.size[2] / 2;
      paint(x, z, Math.hypot(halfX, halfZ) + margin, (wx, wz) => {
        const dx = wx - x, dz = wz - z;
        const outside = Math.hypot(Math.max(0, Math.abs(cos * dx - sin * dz) - halfX), Math.max(0, Math.abs(sin * dx + cos * dz) - halfZ));
        return [0, fade(outside, 0.3, margin) * (building ? 0.9 : 0.5), fade(outside, building ? 1 : 0.1, building ? 1.8 : 0.5)];
      });
    }
  }
  // Soil washes up around a boulder, and no grass grows under it.
  for (const { x, z, size: scale } of rocks) {
    if (scale < 0.45) continue;
    const reach = scale * 0.85;
    paint(x, z, reach + 1.6, (wx, wz) => {
      const away = Math.hypot(wx - x, wz - z);
      return [0, fade(away, reach * 0.8, reach + 1.6) * 0.62, fade(away, reach * 0.5, reach + 0.2)];
    });
  }
  /** Bare soil beside a strip and nothing growing on it. `half` is half its width, `soil` how far the soil reaches. */
  const strip = (points: [number, number, number][], half: number, soil: number, verge = 0.8) => {
    for (let i = 1; i < points.length; i++) {
      const [ax, , az] = points[i - 1], [bx, , bz] = points[i];
      const dx = bx - ax, dz = bz - az, length = dx * dx + dz * dz || 1;
      paint((ax + bx) / 2, (az + bz) / 2, Math.sqrt(length) / 2 + half + soil + 0.5, (wx, wz) => {
        const t = Math.min(1, Math.max(0, ((wx - ax) * dx + (wz - az) * dz) / length));
        const distance = Math.hypot(wx - ax - dx * t, wz - az - dz * t);
        return [0, fade(distance, half + 0.2, half + soil), fade(distance, half, half + verge)];
      });
    }
  };
  for (const road of preview.roads) strip(road.points, road.width_m / 2 + 1.8, 3.5);
  for (const path of preview.paths ?? []) strip(path.points, path.width_m / 2 - 0.2, 0.55, 0.45);
  // Rivers write how far their edge is, so the ground itself can draw the bank and the bed.
  const drawn = preview.water_features?.length ? shapeOf(preview.terrain) : undefined;
  const edge = (index: number, off: number) => {
    data[index + 2] = Math.max(data[index + 2], Math.round(fade(off, 0, 0.6) * 255));
    data[index + 3] = Math.min(data[index + 3], Math.round(Math.min(1, Math.max(0, 0.5 + off / BANK_REACH / 2)) * 255));
  };
  for (const river of preview.rivers ?? []) river.points.forEach((to, i) => {
    if (!i) return;
    const from = river.points[i - 1], halves = [i - 1, i].map((k) => (river.widths_m?.[k] ?? river.width_m) / 2);
    const dx = to[0] - from[0], dz = to[2] - from[2], length = dx * dx + dz * dz || 1;
    around((from[0] + to[0]) / 2, (from[2] + to[2]) / 2, Math.sqrt(length) / 2 + Math.max(...halves) + BANK_REACH, (wx, wz, index) => {
      const t = Math.min(1, Math.max(0, ((wx - from[0]) * dx + (wz - from[2]) * dz) / length));
      edge(index, Math.hypot(wx - from[0] - dx * t, wz - from[2] - dz * t) - halves[0] - (halves[1] - halves[0]) * t);
    });
  });
  // So does all water that people drew.
  if (drawn?.drawn) {
    const { side, drawn: { cells } } = drawn, step = (side - 1) / (size - 1);
    for (let iz = 0; iz < size; iz++) for (let ix = 0; ix < size; ix++) {
      const known = cells.get(Math.round(iz * step) * side + Math.round(ix * step));
      if (known) edge((iz * size + ix) * 4, known[1]);
    }
  }
  return data;
}
