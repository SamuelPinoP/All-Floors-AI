import * as THREE from "three";

/** What things made of iron are made of, next to each other: forged metal, its wood, and the leather around a grip. */
export type Stuff = "iron" | "wood" | "leather";

/** Metres that one picture covers. */
export const COVERS: Record<Stuff, number> = { iron: 0.42, wood: 0.36, leather: 0.16 };
const SIDE = 512;

const hash = (x: number, y: number, seed: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const turn = (value: number, round: number) => ((value % round) + round) % round;
const soft = (t: number) => t * t * (3 - 2 * t), ease = (low: number, high: number, value: number) => soft(Math.min(1, Math.max(0, (value - low) / (high - low))));

/** Smooth noise from 0 to 1 that goes on over the edges of its picture: `across` and `up` say how many waves fit in it. */
function waves(u: number, v: number, across: number, up: number, seed: number): number {
  const x = u * across, y = v * up, i = Math.floor(x), j = Math.floor(y), s = soft(x - i), t = soft(y - j), at = (a: number, b: number) => hash(turn(i + a, across), turn(j + b, up), seed);
  return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
}
const rough = (u: number, v: number, across: number, up: number, seed: number) => waves(u, v, across, up, seed) * 0.5 + waves(u, v, across * 2, up * 2, seed + 1) * 0.28 + waves(u, v, across * 4, up * 4, seed + 2) * 0.22;
/** How far the nearest of scattered points is, and how much further the next one. */
function spots(u: number, v: number, many: number, seed: number): [number, number] {
  const x = u * many, y = v * many, i = Math.floor(x), j = Math.floor(y);
  let one = 9, two = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const c = turn(i + a, many), d = turn(j + b, many), far = Math.hypot(i + a + hash(c, d, seed) - x, j + b + hash(c, d, seed + 9) - y);
    if (far < one) { two = one; one = far; } else if (far < two) two = far;
  }
  return [one, two - one];
}

/** What a stuff is like at a place: how light it is, how rough, how much of it is metal, and how high in millimetres. */
type Look = (u: number, v: number) => { light: number; rough: number; metal: number; high: number; tone?: number };
const LOOKS: Record<Stuff, Look> = {
  iron: (u, v) => {
    // A hammer left it uneven, the fire left scale on it, and years of use rubbed the high places bright.
    const [dent] = spots(u, v, 9, 4), broad = rough(u, v, 4, 4, 11), fine = rough(u, v, 40, 40, 23), [pit] = spots(u, v, 46, 31), pits = ease(0.20, 0.05, pit) * ease(0.50, 0.66, broad), lines = waves(u, v, 5, 190, 41) * ease(0.5, 0.75, waves(u, v, 9, 9, 47));
    const scale = ease(0.34, 0.74, rough(u, v, 7, 7, 53) * 0.8 + rough(u, v, 23, 23, 57) * 0.2 + (dent - 0.4) * 0.15);
    return { light: (0.94 - 0.24 * scale) * (0.84 + 0.28 * fine) * (1 - 0.55 * pits) + 0.07 * lines, rough: 0.30 + 0.24 * scale + 0.22 * fine + 0.25 * pits - 0.08 * lines, metal: 1 - 0.10 * scale - 0.5 * pits, high: 0.55 * (1 - Math.min(1, dent * dent * 1.9)) + 0.10 * fine - 0.35 * pits - 0.10 * scale };
  },
  wood: (u, v) => {
    const drift = (waves(u, v, 3, 2, 5) - 0.5) * 0.05, grain = rough(u + drift, v, 42, 2, 61), line = ease(0.56, 0.72, rough(u + drift, v, 90, 3, 67)), pore = ease(0.66, 0.80, waves(u, v, 150, 12, 71)), worn = rough(u, v, 4, 3, 73);
    return { light: (0.62 + 0.55 * grain) * (1 - 0.35 * line) * (1 - 0.45 * pore) * (0.80 + 0.35 * worn), rough: 0.58 + 0.22 * grain - 0.16 * worn + 0.15 * pore, metal: 0, high: 0.16 * grain - 0.16 * line - 0.14 * pore };
  },
  leather: (u, v) => {
    const [near, edge] = spots(u, v, 26, 81), crease = 1 - ease(0, 0.16, edge), worn = rough(u, v, 4, 4, 83), fine = rough(u, v, 60, 60, 89);
    return { light: (0.72 + 0.34 * worn) * (1 - 0.34 * crease) * (0.9 + 0.2 * fine), rough: 0.50 + 0.22 * fine + 0.12 * crease - 0.14 * worn, metal: 0, high: 0.20 * (1 - near) - 0.22 * crease + 0.03 * fine };
  },
};

interface Pictures { map: THREE.DataTexture; surface: THREE.DataTexture; bumps: THREE.DataTexture }
const made = new Map<Stuff, Pictures>();

/** The pictures of a stuff, worked out the first time that somebody needs them. */
function picturesOf(stuff: Stuff, side = SIDE): Pictures {
  const known = made.get(stuff);
  if (known) return known;
  const look = LOOKS[stuff], [map, surface, bumps] = [0, 1, 2].map(() => new Uint8Array(side * side * 4)), high = new Float32Array(side * side), byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const at = y * side + x, here = look((x + 0.5) / side, (y + 0.5) / side), light = byte(Math.min(1, Math.max(0, here.light)) ** (1 / 2.2));
    map.set([light, light, light, 255], at * 4);
    surface.set([255, byte(here.rough), byte(here.metal), 255], at * 4);
    high[at] = here.high;
  }
  // Millimetres of height over millimetres of way.
  const wide = COVERS[stuff] * 1000 / side;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const of = (a: number, b: number) => high[turn(y + b, side) * side + turn(x + a, side)], across = (of(1, 0) - of(-1, 0)) / (2 * wide), up = (of(0, 1) - of(0, -1)) / (2 * wide), long = Math.hypot(across, up, 1);
    bumps.set([byte(0.5 - across / long / 2), byte(0.5 - up / long / 2), byte(0.5 + 0.5 / long), 255], (y * side + x) * 4);
  }
  const picture = (data: Uint8Array<ArrayBuffer>, name: string) => {
    const texture = new THREE.DataTexture(data, side, side);
    texture.name = `T_${stuff}_${name}`;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
  };
  const all = { map: picture(map as Uint8Array<ArrayBuffer>, "color"), surface: picture(surface as Uint8Array<ArrayBuffer>, "rough_metal"), bumps: picture(bumps as Uint8Array<ArrayBuffer>, "normal") };
  all.map.colorSpace = THREE.SRGBColorSpace;
  made.set(stuff, all);
  return all;
}

/** A stuff in a colour. */
export function stuffMaterial(stuff: Stuff, colour: THREE.Color): THREE.MeshStandardMaterial {
  const { map, surface, bumps } = picturesOf(stuff);
  return new THREE.MeshStandardMaterial({ name: `M_${stuff[0].toUpperCase()}${stuff.slice(1)}`, color: colour, map, roughnessMap: surface, metalnessMap: surface, normalMap: bumps, roughness: 1, metalness: 1, vertexColors: true });
}
