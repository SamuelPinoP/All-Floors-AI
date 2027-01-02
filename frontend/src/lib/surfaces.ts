import type { MaterialSettings } from "../types";

export function defaultMaterial(base_color = "#ffffff"): MaterialSettings {
  return { base_color, roughness: 0.5, metalness: 0, opacity: 1,
    uv_scale: [1, 1], uv_offset: [0, 0], uv_rotation: 0, maps: {} };
}

/** Pixels along one side of a drawn texture. */
const SIDE = 256;

type Colour = [number, number, number];
/** One pixel: its colour, how high it stands (0 to 1) and how rough it is. */
type Pixel = { colour: Colour; height: number; rough: number };

const fract = (value: number) => value - Math.floor(value);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
const random = (x: number, y: number, seed = 0) => fract(Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453);
const tint = (from: Colour, to: Colour, t: number): Colour => [lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(from[2], to[2], t)];
const shade = (colour: Colour, by: number): Colour => [colour[0] * by, colour[1] * by, colour[2] * by];

/** Soft noise that repeats after `cells` cells, and after `tall` cells upwards, so the texture's edges meet. */
function noise(u: number, v: number, cells: number, seed = 0, tall = cells): number {
  const x = u * cells, y = v * tall, ix = Math.floor(x), iy = Math.floor(y);
  const at = (i: number, j: number) => random((ix + i + cells) % cells, (iy + j + tall) % tall, seed);
  const sx = smooth(0, 1, x - ix), sy = smooth(0, 1, y - iy);
  return lerp(lerp(at(0, 0), at(1, 0), sx), lerp(at(0, 1), at(1, 1), sx), sy);
}

/** Noise on noise, coarse to fine. */
function rough(u: number, v: number, cells: number, seed = 0): number {
  return noise(u, v, cells, seed) * 0.5 + noise(u, v, cells * 2, seed + 1) * 0.27 + noise(u, v, cells * 4, seed + 2) * 0.15 + noise(u, v, cells * 8, seed + 3) * 0.08;
}

/** Distances to the nearest and second nearest of scattered points: the cells of stones. */
function cells(u: number, v: number, count: number, seed = 0): [near: number, next: number, id: number] {
  const x = u * count, y = v * count, ix = Math.floor(x), iy = Math.floor(y);
  let near = 9, next = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (ix + i + count) % count, cy = (iy + j + count) % count;
    const far = Math.hypot(ix + i + 0.15 + random(cx, cy, seed) * 0.7 - x, iy + j + 0.15 + random(cx, cy, seed + 9) * 0.7 - y);
    if (far < near) { next = near; near = far; id = random(cx, cy, seed + 5); }
    else if (far < next) next = far;
  }
  return [near, next, id];
}

/** Rows of blocks: where the pixel is in its block, how far it is from the gap, and a number for the block. */
function blocks(u: number, v: number, across: number, rows: number, gap: number, shift = 0.5) {
  const row = Math.floor(v * rows), x = u * across + (row % 2) * shift, column = Math.floor(x);
  const fx = x - column, fy = v * rows - row, wide = 1 / across, tall = 1 / rows;
  const edge = Math.min(Math.min(fx, 1 - fx) * wide, Math.min(fy, 1 - fy) * tall);
  return { fx, fy, id: random(column % across, row, 3), solid: smooth(gap * 0.4, gap, edge) };
}

type Draw = (u: number, v: number) => Pixel;

const DRAW: Record<string, Draw> = {
  plaster: (u, v) => {
    const grain = rough(u, v, 6, 1), fine = noise(u, v, 96, 4);
    return { colour: shade([232, 226, 214], 0.93 + grain * 0.1), height: grain * 0.5 + fine * 0.25, rough: 0.86 };
  },
  brick: (u, v) => {
    const { id, solid } = blocks(u, v, 4, 12, 0.008), grain = rough(u, v, 16, 2);
    const brick = shade(tint([150, 70, 52], [178, 98, 70], id), 0.82 + grain * 0.36);
    return { colour: tint(shade([186, 178, 166], 0.85 + grain * 0.25), brick, solid), height: solid * 0.7 + grain * 0.3, rough: 0.9 };
  },
  stone: (u, v) => {
    const [near, next, id] = cells(u, v, 6, 4), solid = smooth(0.03, 0.12, next - near), grain = rough(u, v, 12, 6);
    const stone = shade(tint([128, 124, 116], [168, 160, 146], id), 0.76 + grain * 0.46);
    return { colour: tint([92, 88, 80], stone, solid), height: solid * (0.75 - near * 0.3) + grain * 0.25, rough: 0.92 };
  },
  concrete: (u, v) => {
    const grain = rough(u, v, 5, 8), pore = smooth(0.80, 0.9, noise(u, v, 64, 12));
    const slab = blocks(u, v, 1, 2, 0.006, 0);
    return { colour: shade([168, 167, 163], (0.84 + grain * 0.28) * (1 - pore * 0.2) * lerp(0.72, 1, slab.solid)),
      height: 0.6 + grain * 0.15 - pore * 0.25 - (1 - slab.solid) * 0.5, rough: 0.84 };
  },
  planks: (u, v) => {
    const { fy, id, solid } = blocks(u, v, 1, 6, 0.006, 0.37);
    const wave = noise(u, v, 4, 20) * 0.25, ring = fract((fy + wave + id * 7) * 5 + noise(u, v, 12, 21) * 0.7);
    const grain = Math.abs(ring - 0.5) * 2, streak = noise(u, v, 32, 22, 128);
    return { colour: shade(tint([126, 84, 50], [176, 128, 82], id * 0.6 + grain * 0.4), (0.84 + streak * 0.26) * lerp(0.35, 1, solid)),
      height: solid * 0.75 + grain * 0.12, rough: 0.66 };
  },
  metal: (u, v) => {
    const brushed = noise(u, v, 8, 30, 256) * 0.6 + noise(u, v, 8, 31, 128) * 0.4, stain = rough(u, v, 4, 33);
    const seam = blocks(u, v, 2, 2, 0.005, 0);
    return { colour: shade([176, 182, 188], (0.86 + brushed * 0.18) * (0.93 + stain * 0.1) * lerp(0.5, 1, seam.solid)),
      height: seam.solid * 0.8 + brushed * 0.05, rough: 0.26 + brushed * 0.16 + stain * 0.08 };
  },
  tiles: (u, v) => {
    const { id, solid } = blocks(u, v, 6, 6, 0.007, 0), cloud = rough(u, v, 6, 40);
    return { colour: tint([196, 192, 184], shade(tint([54, 104, 116], [84, 142, 150], id), 0.88 + cloud * 0.24), solid),
      height: solid * 0.9, rough: lerp(0.85, 0.16, solid) };
  },
  roof: (u, v) => {
    const { fx, fy, id } = blocks(u, v, 6, 8, 0.004), curve = Math.sin(fx * Math.PI), grain = rough(u, v, 16, 50);
    return { colour: shade(tint([150, 66, 42], [192, 96, 62], id), (0.5 + curve * 0.5) * (0.62 + fy * 0.42) * (0.86 + grain * 0.28)),
      height: curve * 0.55 + fy * 0.45, rough: 0.82 };
  },
  marble: (u, v) => {
    const cloud = rough(u, v, 4, 60), vein = Math.abs(Math.sin((u + v) * Math.PI * 4 + cloud * 9));
    return { colour: tint([146, 148, 154], [240, 238, 234], smooth(0, 0.42, vein) * 0.8 + cloud * 0.2), height: 0.5, rough: 0.14 };
  },
  grass: (u, v) => {
    const blades = noise(u, v, 128, 70, 64) * 0.5 + noise(u, v, 64, 71, 128) * 0.5, patch = rough(u, v, 5, 72);
    return { colour: shade(tint([58, 92, 34], [118, 146, 62], blades * 0.7 + patch * 0.3), 0.74 + blades * 0.5), height: blades, rough: 0.95 };
  },
  sand: (u, v) => {
    const wave = Math.sin((v * 14 + noise(u, v, 4, 80) * 1.3) * Math.PI * 2) * 0.5 + 0.5, grain = noise(u, v, 128, 81);
    return { colour: shade([214, 190, 148], 0.86 + wave * 0.1 + grain * 0.1), height: wave * 0.6 + grain * 0.2, rough: 0.94 };
  },
  gravel: (u, v) => {
    const [near, next, id] = cells(u, v, 18, 90), solid = smooth(0.0, 0.22, next - near);
    return { colour: shade(tint([112, 106, 98], [176, 168, 156], id), 0.4 + solid * 0.66), height: solid * (1 - near * 0.7), rough: 0.93 };
  },
  dirt: (u, v) => {
    const clod = rough(u, v, 9, 100), stone = smooth(0.78, 0.86, noise(u, v, 24, 104));
    return { colour: tint(shade([112, 82, 56], 0.66 + clod * 0.68), [150, 138, 122], stone * 0.7), height: clod * 0.7 + stone * 0.3, rough: 0.96 };
  },
  snow: (u, v) => {
    const drift = rough(u, v, 4, 110), sparkle = noise(u, v, 128, 113);
    return { colour: tint([206, 220, 236], [250, 251, 253], drift * 0.8 + sparkle * 0.2), height: drift * 0.7 + sparkle * 0.12, rough: 0.72 };
  },
};

export interface Surface {
  id: string;
  label: string;
  /** Metres that one repeat of the texture covers. */
  metres: number;
  metalness?: number;
  bumps?: number;
}

/** Surfaces for buildings and things. */
export const WALLS: Surface[] = [
  { id: "plaster", label: "Plaster", metres: 3, bumps: 1.2 },
  { id: "brick", label: "Brick", metres: 1.2, bumps: 3 },
  { id: "stone", label: "Stone", metres: 2.4, bumps: 4 },
  { id: "concrete", label: "Concrete", metres: 3, bumps: 1.6 },
  { id: "planks", label: "Wood", metres: 1.6, bumps: 2.4 },
  { id: "metal", label: "Metal", metres: 2.4, metalness: 1, bumps: 1 },
  { id: "tiles", label: "Tiles", metres: 1.5, bumps: 2 },
  { id: "roof", label: "Clay roof", metres: 2, bumps: 4 },
  { id: "marble", label: "Marble", metres: 3, bumps: 0 },
];

/** Surfaces for the ground. */
export const GROUNDS: Surface[] = [
  { id: "grass", label: "Grass", metres: 4, bumps: 2 },
  { id: "sand", label: "Sand", metres: 5, bumps: 1.6 },
  { id: "dirt", label: "Dirt", metres: 5, bumps: 2.4 },
  { id: "gravel", label: "Gravel", metres: 3, bumps: 3 },
  { id: "stone", label: "Stone", metres: 6, bumps: 4 },
  { id: "snow", label: "Snow", metres: 8, bumps: 1.6 },
];

/** Surfaces for roofs. */
export const ROOFS: Surface[] = ["roof", "planks", "metal", "stone", "concrete", "gravel", "grass"].map((id) => [...WALLS, ...GROUNDS].find((surface) => surface.id === id)!);

interface Drawn { colour: ImageData; normal: ImageData; rough: ImageData; heights: Float32Array }

/** Draws a surface's colour, bumps and roughness. */
export function drawSurface(surface: Surface, side = SIDE): Drawn {
  const draw = DRAW[surface.id], image = () => new ImageData(side, side);
  const drawn = { colour: image(), normal: image(), rough: image() }, heights = new Float32Array(side * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const i = y * side + x, pixel = draw(x / side, y / side);
    heights[i] = pixel.height;
    drawn.colour.data.set([...pixel.colour, 255], i * 4);
    const value = pixel.rough * 255;
    drawn.rough.data.set([value, value, value, 255], i * 4);
  }
  const bumps = (surface.bumps ?? 1) * (side / SIDE);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const at = (i: number, j: number) => heights[((y + j + side) % side) * side + ((x + i + side) % side)];
    const nx = (at(-1, 0) - at(1, 0)) * bumps, ny = (at(0, 1) - at(0, -1)) * bumps, length = Math.hypot(nx, ny, 1);
    drawn.normal.data.set([(nx / length * 0.5 + 0.5) * 255, (ny / length * 0.5 + 0.5) * 255, (1 / length * 0.5 + 0.5) * 255, 255], (y * side + x) * 4);
  }
  return { ...drawn, heights };
}

/** How much light reaches the low places of a surface, as paint programs and engines take it: white is open, dark is a gap. */
export function shadeOf(heights: Float32Array, side: number): ImageData {
  const reach = Math.max(1, Math.round(side / 48)), width = reach * 2 + 1, across = new Float32Array(side * side), shade = new ImageData(side, side);
  const round = (i: number) => (i + side) % side;
  // How high it is around each dot, first along the rows and then along the columns.
  for (let y = 0; y < side; y++) {
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += heights[y * side + round(i)];
    for (let x = 0; x < side; x++) { across[y * side + x] = sum / width; sum += heights[y * side + round(x + reach + 1)] - heights[y * side + round(x - reach)]; }
  }
  for (let x = 0; x < side; x++) {
    let sum = 0;
    for (let i = -reach; i <= reach; i++) sum += across[round(i) * side + x];
    for (let y = 0; y < side; y++) {
      const i = y * side + x, light = 255 * Math.max(0.35, 1 - Math.max(0, sum / width - heights[i]) * 0.9);
      shade.data.set([light, light, light, 255], i * 4);
      sum += across[round(y + reach + 1) * side + x] - across[round(y - reach) * side + x];
    }
  }
  return shade;
}

export function toCanvas(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d")?.putImageData(image, 0, 0);
  return canvas;
}

const maps = new Map<string, MaterialSettings["maps"]>();

/** Settings that cover something `wide` by `tall` metres with a surface, at its real size. */
export function surfaceMaterial(surface: Surface, wide: number, tall: number): MaterialSettings {
  let made = maps.get(surface.id);
  if (!made) {
    const { colour, normal, rough: roughness } = drawSurface(surface);
    made = { base_color: toCanvas(colour).toDataURL("image/png"), roughness: toCanvas(roughness).toDataURL("image/png") };
    if (surface.bumps) made.normal = toCanvas(normal).toDataURL("image/png");
    maps.set(surface.id, made);
  }
  const repeats = (metres: number) => Math.min(100, Math.max(0.05, Number((metres / surface.metres).toFixed(2))));
  return { ...defaultMaterial(), roughness: 1, metalness: surface.metalness ?? 0, uv_scale: [repeats(wide), repeats(tall)], maps: made };
}

/** A surface with light falling across it from the top left. What has no bumps is flat, and what has no roughness is dull. */
export function litPicture(colour: ImageData, normal?: ImageData, rough?: ImageData): HTMLCanvasElement {
  const { width, height } = colour, lit = new ImageData(width, height);
  // The pictures of one surface need not be equally large.
  const at = (from: ImageData, x: number, y: number) => (Math.floor(y / height * from.height) * from.width + Math.floor(x / width * from.width)) * 4;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, k = normal ? at(normal, x, y) : 0, across = x / width, down = y / height;
    const [nx, ny, nz] = normal ? [0, 1, 2].map((axis) => normal.data[k + axis] / 127.5 - 1) : [0, 0, 1];
    const light = Math.max(0, nx * -0.5 + ny * 0.55 + nz * 0.67) * 1.05 + 0.28 - (across + down) * 0.12;
    const shine = (1 - (rough ? rough.data[at(rough, x, y)] / 255 : 0.9)) ** 2 * Math.max(0, 1 - Math.hypot(across - 0.3, down - 0.28) * 2.4) * 110;
    for (let channel = 0; channel < 3; channel++) lit.data[i + channel] = Math.min(255, colour.data[i + channel] * light + shine);
    lit.data[i + 3] = 255;
  }
  return toCanvas(lit);
}

const pictures = new Map<string, string>();

/** A small picture of a surface with light falling across it from the top left. */
export function surfacePicture(surface: Surface): string {
  const known = pictures.get(surface.id);
  if (known) return known;
  const { colour, normal, rough } = drawSurface(surface, 128), picture = litPicture(colour, normal, rough).toDataURL("image/jpeg", 0.86);
  pictures.set(surface.id, picture);
  return picture;
}
