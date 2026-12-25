import * as THREE from "three";
import type { Preview, SceneObject } from "../../types";
import { planOf } from "../buildings/plan";
import { crownOf } from "../forest";
import { groundHeight } from "../playWorld";
import { waterLevelAt } from "../water";

/** The shapes light bounces off: a box, a roof with its ridge along the box's length, or a crown of leaves. */
export const BOX = 0, ROOF = 1, CROWN = 2;

/** Something that stands in the way of light, as plain as the light needs it. */
export interface Body {
  at: [number, number, number];
  half: [number, number, number];
  turn: number;
  form: typeof BOX | typeof ROOF | typeof CROWN;
  colour: THREE.Color;
}

const CLAY = new THREE.Color("#a65b41"), SLATE = new THREE.Color("#5d6066"), LEAVES = new THREE.Color("#7f9c4c"), NEEDLES = new THREE.Color("#5f7a50"), DECK = new THREE.Color("#8b8a86");

function bodiesOf(object: SceneObject): Body[] {
  const { position: [x, y, z], size: [w, h, d], rotation_y: turn } = object;
  if (object.kind === "tree") {
    const crown = crownOf(object);
    if (!crown) return [];
    const [middle, wide, tall] = crown, needles = object.foliage?.species === "pine" || object.species === "pine";
    return [{ at: [x, y + h * middle, z], half: [w * wide, h * tall, w * wide], turn: 0, form: CROWN, colour: needles ? NEEDLES : LEAVES }];
  }
  if (object.kind === "building") {
    const plan = planOf(object), pitched = plan.roof === "gable" || plan.roof === "hip";
    const rise = pitched ? Math.min(Math.min(w, d) * 0.45, h * 0.5) : 0, eave = h - rise;
    // A roof's ridge runs along the longer side.
    const along = w >= d, roof = plan.look === "house" ? CLAY.clone().lerp(plan.trim, 0.35) : SLATE;
    const walls: Body = { at: [x, y + eave / 2 - 0.75, z], half: [w / 2, eave / 2 + 0.75, d / 2], turn, form: BOX, colour: plan.body };
    if (!rise) return [walls];
    return [walls, { at: [x, y + eave + rise / 2, z], half: along ? [w / 2, rise / 2, d / 2] : [d / 2, rise / 2, w / 2], turn: along ? turn : turn + Math.PI / 2, form: ROOF, colour: roof }];
  }
  // Benches and lamp posts are too thin to matter.
  if (object.kind === "person" || object.kind === "streetlight" || Math.min(w, h, d) < 0.9) return [];
  return [{ at: [x, y + h / 2, z], half: [w / 2, h / 2, d / 2], turn, form: BOX, colour: new THREE.Color(object.color) }];
}

/** Everything in a world that stops light and sends it on, the ground aside. */
export function bodiesIn(preview: Pick<Preview, "objects" | "roads" | "terrain">): Body[] {
  const bodies = preview.objects.flatMap(bodiesOf);
  // Bridges: wherever a road runs well above the land.
  for (const road of preview.roads) for (let i = 1; i < road.points.length; i++) {
    const [ax, ay, az] = road.points[i - 1], [bx, by, bz] = road.points[i], x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2;
    if (y - groundHeight(preview.terrain, x, z) < 2) continue;
    bodies.push({ at: [x, y - 0.5, z], half: [Math.hypot(bx - ax, bz - az) / 2 + 0.3, 0.5, road.width_m / 2 + 0.5], turn: -Math.atan2(bz - az, bx - ax), form: BOX, colour: DECK });
  }
  return bodies;
}

const paint = (hex: string) => new THREE.Color(hex);
/** What the ground looks like from a distance: grass, soil, rock, sand, snow, litter and paving, as in terrainSurface.ts. */
const GROUND = [paint("#5b7038"), paint("#6f5a47"), paint("#87827b"), paint("#c2aa84"), paint("#eef0f2"), paint("#6b543c"), paint("#8f8c87")];
const WATER = paint("#28454c"), ROAD = paint("#585858");

/**
 * The land as a small picture: how high its surface is, and its colour. Heights are split into
 * steps of 16 metres and what is left, because half floats are too coarse for whole mountains.
 */
export function landPicture(preview: Preview, cover: Uint8Array, use: Uint8Array, tints: readonly string[], base: number): { land: THREE.DataTexture; paint: THREE.DataTexture } {
  const { resolution: n, size_m: size, heights } = preview.terrain, high = new Uint16Array(n * n * 4), colour = new Uint8Array(n * n * 4);
  const half = THREE.DataUtils.toHalfFloat, side = Math.sqrt(use.length / 4), shown = new THREE.Color();
  const shades = GROUND.map((shade, i) => shade.clone().multiply(new THREE.Color().setStyle(tints[i] ?? "#ffffff", THREE.LinearSRGBColorSpace)));
  for (let row = 0; row < n; row++) for (let column = 0; column < n; column++) {
    const i = row * n + column, x = (column / (n - 1) - 0.5) * size, z = (row / (n - 1) - 0.5) * size;
    const level = waterLevelAt(preview, x, z), under = level !== null && level > heights[i], top = under ? level : heights[i];
    const step = Math.floor(top / 16) * 16;
    high[i * 4] = half(step);
    high[i * 4 + 1] = half(top - step);
    const mark = (Math.round(row / (n - 1) * (side - 1)) * side + Math.round(column / (n - 1) * (side - 1))) * 4;
    const [grass, sand, rock, snow] = [0, 1, 2, 3].map((c) => cover[i * 4 + c] / 255);
    shown.copy(shades[1]).lerp(shades[base], base === 0 ? grass : 1).lerp(shades[5], use[mark] / 255 * 0.6).lerp(shades[1], use[mark + 1] / 255 * 0.35)
      .lerp(shades[3], sand).lerp(shades[2], rock).lerp(shades[4], snow);
    if (base !== 0 || use[mark + 2] > 200) shown.lerp(ROAD, use[mark + 2] / 255);
    if (under) shown.copy(WATER);
    // Colours are kept as square roots, so dark ones stay smooth in eight bits.
    [shown.r, shown.g, shown.b].forEach((value, c) => { colour[i * 4 + c] = Math.round(Math.sqrt(Math.min(1, value)) * 255); });
    colour[i * 4 + 3] = under ? 0 : 255;
  }
  const picture = (data: Uint16Array | Uint8Array, type: THREE.TextureDataType) => {
    const texture = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, type);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  return { land: picture(high, THREE.HalfFloatType), paint: picture(colour, THREE.UnsignedByteType) };
}
