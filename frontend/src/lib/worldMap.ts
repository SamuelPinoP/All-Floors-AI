import type { Preview, SceneObject } from "../types";
import { insideFloor, SEAM_M } from "../viewport/lands";
import { inBody } from "../viewport/water";

/** What a map of the world from above is drawn from. */
export type MapWorld = Pick<Preview, "theme" | "terrain" | "water" | "rivers" | "roads" | "objects"> &
  Partial<Pick<Preview, "paths" | "floors" | "water_features" | "hidden_water_ids">>;

type Rgb = [number, number, number];
interface Land { grass: Rgb; soil: Rgb; rock: Rgb; sand: Rgb; snow: Rgb; bare: number; roof: Rgb; tree: Rgb }

const GREEN: Land = {
  grass: [112, 146, 76], soil: [150, 128, 92], rock: [140, 133, 124], sand: [217, 197, 150], snow: [240, 243, 247], bare: 0.1,
  roof: [178, 92, 66], tree: [58, 92, 50],
};

/** The colors of the land, as the 3D view has them for this theme and landform. */
export function landColors(theme: string, preset: string): Land {
  if (theme === "cyberpunk" || theme === "industrial") {
    return { ...GREEN, grass: [104, 108, 112], soil: [96, 96, 98], rock: [110, 110, 114], sand: [150, 146, 138], bare: 0.2,
      roof: [70, 78, 94], tree: [52, 80, 60] };
  }
  if (preset === "canyon" || preset === "plateau") {
    return { ...GREEN, grass: [176, 158, 104], soil: [190, 134, 92], rock: [178, 112, 78], sand: [214, 164, 116], bare: 0.6,
      tree: [96, 104, 58] };
  }
  if (theme === "post_apocalyptic") {
    return { ...GREEN, grass: [138, 128, 88], soil: [140, 126, 106], rock: [128, 122, 114], sand: [176, 164, 142], bare: 0.6,
      roof: [120, 104, 92], tree: [92, 90, 58] };
  }
  if (theme === "fantasy") {
    return { ...GREEN, grass: [104, 150, 118], soil: [146, 128, 142], rock: [138, 132, 156], sand: [216, 200, 204], roof: [120, 86, 140],
      tree: [66, 112, 100] };
  }
  if (theme === "coastal") return { ...GREEN, grass: [116, 156, 84] };
  return GREEN;
}

const SHALLOW: Rgb = [104, 168, 176], DEEP: Rgb = [30, 74, 104];
const clamp = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const ease = (value: number, from: number, to: number) => { const t = clamp((value - from) / (to - from)); return t * t * (3 - 2 * t); };
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function bytes(mask: string | undefined): Uint8Array | null {
  return mask ? Uint8Array.from(atob(mask), (letter) => letter.charCodeAt(0)) : null;
}

/** The land from above, `px` pixels along a side, lit from the north west. North is up. */
export function reliefOf(world: MapWorld, px: number): Uint8ClampedArray<ArrayBuffer> {
  const { terrain, water } = world, { resolution: n, heights, size_m: size } = terrain;
  const out = new Uint8ClampedArray(px * px * 4);
  const masks = (["sand", "grass", "rock", "snow"] as const).map((name) => bytes(terrain.masks?.[name]));
  // Every pixel's height first, through a smooth curve, so that slopes have no facets.
  const step = (n - 1) / (px - 1), tall = new Float32Array(px * px), rows = new Float32Array(n * px);
  const curve = (at: number) => {
    const i = Math.min(n - 2, Math.floor(at)), t = at - i;
    return { i: [Math.max(0, i - 1), i, i + 1, Math.min(n - 1, i + 2)],
      w: [-0.5 * t + t * t - 0.5 * t ** 3, 1 - 2.5 * t * t + 1.5 * t ** 3, 0.5 * t + 2 * t * t - 1.5 * t ** 3, -0.5 * t * t + 0.5 * t ** 3] };
  };
  const curves = Array.from({ length: px }, (_, p) => curve(p * step));
  for (let z = 0; z < n; z++) for (let p = 0; p < px; p++) {
    const { i, w } = curves[p], row = z * n;
    rows[z * px + p] = heights[row + i[0]] * w[0] + heights[row + i[1]] * w[1] + heights[row + i[2]] * w[2] + heights[row + i[3]] * w[3];
  }
  for (let q = 0; q < px; q++) for (let p = 0; p < px; p++) {
    const { i, w } = curves[q];
    tall[q * px + p] = rows[i[0] * px + p] * w[0] + rows[i[1] * px + p] * w[1] + rows[i[2] * px + p] * w[2] + rows[i[3] * px + p] * w[3];
  }
  let low = Infinity, high = -Infinity;
  for (const height of heights) { low = Math.min(low, height); high = Math.max(high, height); }
  const metre = size / (px - 1), relief = Math.max(8, high - low);
  // Gentle land is shown a little steeper than it is, or a map of it is one flat color.
  const steep = clamp(70 / relief, 1, 2.6) / (2 * metre);
  const sea = water.visible && water.kind.startsWith("sea") ? water.level_m : -Infinity;
  const lakes = water.visible ? water.bodies ?? [] : [];
  const looks = [landColors(world.theme, terrain.preset), ...(world.floors ?? []).map((floor) => landColors(floor.theme, floor.preset))];
  const floors = world.floors ?? [];

  for (let q = 0; q < px; q++) for (let p = 0; p < px; p++) {
    const at = q * px + p, height = tall[at], x = p * metre - size / 2, z = q * metre - size / 2;
    const west = tall[at - (p > 0 ? 1 : 0)], east = tall[at + (p < px - 1 ? 1 : 0)];
    const north = tall[at - (q > 0 ? px : 0)], south = tall[at + (q < px - 1 ? px : 0)];
    const nx = (west - east) * steep, nz = (north - south) * steep, length = Math.hypot(nx, nz, 1);
    const main = Math.max(0, (nx * -0.5 + nz * -0.5 + 0.71) / length), side = Math.max(0, (nx * -0.7 + nz * 0.2 + 0.68) / length);
    const slope = Math.hypot(east - west, south - north) / (2 * metre);

    let level = height < sea ? sea : -Infinity;
    for (const lake of lakes) {
      if (height >= lake.level_m || !inBody(lake, x, z)) continue;
      level = Math.max(level, lake.level_m);
    }
    let color: Rgb;
    if (level > height) {
      const deep = level - height;
      color = mix(SHALLOW, DEEP, ease(deep, 0.2, 14));
      // A bright line where the water meets the land.
      if (deep < 0.5) color = mix(color, [206, 222, 214], 0.45);
      const light = 0.94 + (main - 0.71) * 0.25;
      out.set([color[0] * light, color[1] * light, color[2] * light, 255], at * 4);
      continue;
    }
    const u = Math.min(n - 2, Math.floor(p * step)), v = Math.min(n - 2, Math.floor(q * step)), fu = p * step - u, fv = q * step - v, cell = v * n + u;
    const [sand, grass, rock, snow] = masks.map((mask) => (mask
      ? ((mask[cell] * (1 - fu) + mask[cell + 1] * fu) * (1 - fv) + (mask[cell + n] * (1 - fu) + mask[cell + n + 1] * fu) * fv) / 255 : 0));
    const ground = (look: Land) => {
      let made = mix(look.soil, look.grass, clamp(grass * (1 - look.bare) + (1 - look.bare) * 0.35));
      made = mix(made, look.rock, clamp(Math.max(rock, ease(slope, 0.55, 1.1)) * 0.95));
      made = mix(made, look.sand, clamp(sand));
      return mix(made, look.snow, clamp(snow * 1.05));
    };
    color = ground(looks[0]);
    // The ground of a floor has the colors of that floor, and they run into the master's across the seam.
    for (let k = 0; k < floors.length; k++) {
      const wander = Math.sin(x / 31 + z / 57) * Math.sin(z / 37 - x / 83) * 18 + Math.sin(x / 13.7 - z / 11.3) * 5;
      const share = ease(insideFloor(floors[k], x, z) - SEAM_M + wander, -16, 16);
      if (share > 0) color = mix(color, ground(looks[k + 1]), share);
    }
    // Heights are a little paler, hollows a little deeper.
    const light = (0.4 + 0.62 * main + 0.24 * side) * (0.93 + 0.16 * ((height - low) / relief));
    out.set([color[0] * light, color[1] * light, color[2] * light * (0.985 + 0.03 * (1 - main)), 255], at * 4);
  }
  return out;
}

/** The corners of a building's plot on the ground. */
export function cornersOf({ position: [x, , z], size: [width, , depth], rotation_y: turn }: Pick<SceneObject, "position" | "size" | "rotation_y">): Array<[number, number]> {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const u = (a * width) / 2, v = (b * depth) / 2;
    return [x + u * cos + v * sin, z - u * sin + v * cos];
  });
}

/** Draws the whole world from above: its land, water, roads, houses and trees. */
export function drawWorldMap(canvas: HTMLCanvasElement, world: MapWorld, px: number): void {
  canvas.width = canvas.height = px;
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const land = pen.createImageData(px, px);
  land.data.set(reliefOf(world, px));
  pen.putImageData(land, 0, 0);
  const size = world.terrain.size_m, scale = px / size, at = (metres: number) => (metres + size / 2) * scale;
  pen.lineCap = pen.lineJoin = "round";
  const line = (points: ReadonlyArray<readonly number[]>, width: number, color: string) => {
    if (points.length < 2) return;
    pen.beginPath();
    points.forEach(([x, , z], i) => (i ? pen.lineTo(at(x), at(z)) : pen.moveTo(at(x), at(z))));
    pen.lineWidth = width;
    pen.strokeStyle = color;
    pen.stroke();
  };
  const gone = new Set(world.hidden_water_ids), changed = new Set(world.water_features?.map(({ id }) => id));
  const rivers = [...world.rivers.filter(({ id }) => !gone.has(id) && !changed.has(id)),
    ...(world.water_features ?? []).filter(({ kind }) => kind === "river").map((river) => ({ ...river, width_m: river.width, widths_m: undefined }))];
  for (const [extra, color] of [[1.4, "rgba(206, 222, 214, 0.4)"], [0, "rgb(74, 138, 156)"]] as const) {
    for (const { points, width_m, widths_m } of rivers) {
      for (let i = 1; i < points.length; i++) {
        line([points[i - 1], points[i]], Math.max(1.4, (widths_m?.[i] ?? width_m) * scale) + extra, color);
      }
    }
  }
  for (const path of world.paths ?? []) if (path.kind === "path") line(path.points, Math.max(0.7, path.width_m * scale), "rgba(196, 176, 138, 0.8)");
  for (const [extra, color] of [[1.2, "rgba(40, 38, 34, 0.35)"], [0, "rgb(214, 205, 188)"]] as const) {
    for (const road of world.roads) line(road.points, Math.max(1.2, road.width_m * scale) + extra, color);
  }
  // Shadows fall to the south east, as the light on the land has it.
  const colorOf = (object: SceneObject) => {
    const own = /^f(\d+)_/.exec(object.id)?.[1], floor = own && world.floors?.find(({ number }) => number === Number(own));
    return floor ? landColors(floor.theme, floor.preset) : landColors(world.theme, world.terrain.preset);
  };
  const looks = new Map(world.objects.filter(({ kind }) => kind === "tree" || kind === "building").map((object) => [object, colorOf(object)]));
  for (const [object, { tree }] of looks) {
    if (object.kind !== "tree") continue;
    const [x, , z] = object.position, wide = Math.max(1, (object.size[0] * scale) / 2.2), tall = object.size[1] * scale * 0.22;
    pen.fillStyle = "rgba(18, 26, 16, 0.32)";
    pen.beginPath(); pen.arc(at(x) + tall, at(z) + tall, wide, 0, Math.PI * 2); pen.fill();
    pen.fillStyle = `rgb(${tree.join(",")})`;
    pen.beginPath(); pen.arc(at(x), at(z), wide, 0, Math.PI * 2); pen.fill();
    pen.fillStyle = "rgba(220, 236, 170, 0.22)";
    pen.beginPath(); pen.arc(at(x) - wide * 0.3, at(z) - wide * 0.3, wide * 0.5, 0, Math.PI * 2); pen.fill();
  }
  const shape = (corners: Array<[number, number]>, by: number) => {
    pen.beginPath();
    corners.forEach(([x, z], i) => (i ? pen.lineTo(at(x) + by, at(z) + by) : pen.moveTo(at(x) + by, at(z) + by)));
    pen.closePath();
  };
  for (const [object, { roof }] of looks) {
    if (object.kind !== "building") continue;
    const corners = cornersOf(object), tall = Math.min(7, Math.max(1, object.size[1] * scale * 0.3));
    pen.fillStyle = "rgba(16, 16, 20, 0.4)";
    shape(corners, tall); pen.fill();
    pen.fillStyle = `rgb(${roof.join(",")})`;
    shape(corners, 0); pen.fill();
    pen.strokeStyle = "rgba(255, 246, 230, 0.35)";
    pen.lineWidth = 0.7;
    pen.stroke();
  }
}
