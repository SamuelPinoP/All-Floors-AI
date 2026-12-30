import * as THREE from "three";
import { OWN_GRASS, type Grass, type GrassLook } from "../lib/grass";

/** Pictures for the ground's shader: how grass is coloured, how it grows, and the colour of its flowers. */
const LAYERS = 3;
/** The most of each measure that fits into a picture's 8 bits. */
const TALLEST = 3, THICKEST = 2, MOST_FLOWERS = 3;

/** One look as the twelve numbers of the three pictures. Colours are multiplied with how much they count, so they blend cleanly. */
function numbers(look: GrassLook | null): number[] {
  const { color, height, thickness, dryness, flowers, flower_color: petals } = look ?? OWN_GRASS;
  const tint = (hex: string | null) => (hex ? [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).concat(255) : [0, 0, 0, 0]);
  return [...tint(color), height / TALLEST * 255, thickness / THICKEST * 255, (dryness + 1) / 2 * 255, flowers / MOST_FLOWERS * 255, ...tint(petals)].map(Math.round);
}

/** How fine the pictures are: about a metre a point, and coarser on a land of kilometres. */
const sideFor = (size: number) => Math.min(1024, Math.max(128, 2 ** Math.ceil(Math.log2(size))));

/** Draws a world's grass into three pictures of `side` squared points: the look everywhere, then every stroke over it. */
export function drawGrass({ look, strokes }: Grass, size: number, side: number): Uint8Array {
  const data = new Uint8Array(side * side * 4 * LAYERS), everywhere = numbers(look), layer = side * side * 4;
  const put = (at: number, value: number[], share: number) => {
    for (let l = 0; l < LAYERS; l++) for (let c = 0; c < 4; c++) {
      const i = l * layer + at * 4 + c;
      data[i] = Math.round(data[i] + (value[l * 4 + c] - data[i]) * share);
    }
  };
  for (let at = 0; at < side * side; at++) put(at, everywhere, 1);
  const cell = size / side;
  for (const { look: own, radius, points } of strokes) {
    // Without a look of its own a stroke is an eraser: the grass is like everywhere again.
    const value = own ? numbers(own) : everywhere, soft = Math.min(4, radius * 0.35), xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
    const from = (values: number[]) => Math.max(1, Math.floor((Math.min(...values) - radius + size / 2) / cell)), to = (values: number[]) => Math.min(side - 2, Math.ceil((Math.max(...values) + radius + size / 2) / cell));
    const [x0, x1, z0, z1] = [from(xs), to(xs), from(zs), to(zs)], wide = x1 - x0 + 1, near = new Float32Array(Math.max(0, wide * (z1 - z0 + 1))).fill(Infinity);
    points.forEach(([bx, bz], index) => {
      const [ax, az] = points[Math.max(0, index - 1)], dx = bx - ax, dz = bz - az, long = dx * dx + dz * dz;
      const first = (a: number, b: number, low: number) => Math.max(low, Math.floor((Math.min(a, b) - radius + size / 2) / cell)), last = (a: number, b: number, high: number) => Math.min(high, Math.ceil((Math.max(a, b) + radius + size / 2) / cell));
      for (let iz = first(az, bz, z0); iz <= last(az, bz, z1); iz++) for (let ix = first(ax, bx, x0); ix <= last(ax, bx, x1); ix++) {
        const x = (ix + 0.5) * cell - size / 2 - ax, z = (iz + 0.5) * cell - size / 2 - az, t = long ? Math.min(1, Math.max(0, (x * dx + z * dz) / long)) : 0;
        const at = (iz - z0) * wide + ix - x0;
        near[at] = Math.min(near[at], Math.hypot(x - dx * t, z - dz * t));
      }
    });
    near.forEach((away, i) => {
      if (away < radius) put((z0 + Math.floor(i / wide)) * side + x0 + i % wide, value, Math.min(1, (radius - away) / Math.max(soft, 0.01)));
    });
  }
  return data;
}

/** The grass that somebody chose, for the ground and for what grows on it (terrainSurface.ts, meadow/places.ts). */
export class GrassPaint {
  readonly groundGrass: THREE.IUniform<THREE.DataArrayTexture>;
  /** 1 while anything about the grass differs from the land's own. */
  readonly groundGrown = { value: 0 };
  private drawn = "";

  constructor(private size: number) { this.groundGrass = { value: this.picture(new Uint8Array(4 * LAYERS), 1) }; }

  private picture(data: Uint8Array, side: number) {
    const picture = new THREE.DataArrayTexture(data as Uint8Array<ArrayBuffer>, side, side, LAYERS);
    picture.format = THREE.RGBAFormat;
    picture.minFilter = picture.magFilter = THREE.LinearFilter;
    picture.needsUpdate = true;
    return picture;
  }

  set(grass: Grass | null | undefined) {
    const wanted = JSON.stringify(grass ?? null);
    if (wanted === this.drawn) return;
    this.drawn = wanted;
    this.groundGrown.value = grass ? 1 : 0;
    if (!grass) return;
    // One look for the whole land fits into a single point.
    const side = grass.strokes.length ? sideFor(this.size) : 1, data = drawGrass(grass, this.size, side), { value: now } = this.groundGrass;
    if (now.image.width === side) {
      (now.image.data as Uint8Array).set(data);
      now.needsUpdate = true;
    } else {
      now.dispose();
      this.groundGrass.value = this.picture(data, side);
    }
  }

  dispose() { this.groundGrass.value.dispose(); }
}
