import * as THREE from "three";

const SIDE = 256;

/**
 * One square of wind waves that repeats without a seam. Red and green hold the slopes, blue the
 * height and alpha a net of bubbles for foam. The water lays it several times over itself, at
 * different sizes and directions, so no repeat shows.
 */
export function wavePicture(anisotropy: number): THREE.DataTexture {
  let state = 77;
  const roll = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const sine = Float32Array.from({ length: SIDE }, (_, i) => Math.sin(i / SIDE * Math.PI * 2)), wrap = SIDE - 1;
  const height = new Float32Array(SIDE * SIDE), east = new Float32Array(SIDE * SIDE), south = new Float32Array(SIDE * SIDE);
  for (let i = 0; i < 56; i++) {
    // Whole waves per side keep the seam closed. Most run roughly one way, as wind makes them.
    const size = 2 + 34 * roll() ** 1.7, angle = (roll() + roll() - 1) * 1.7;
    const kx = Math.round(Math.cos(angle) * size), ky = Math.round(Math.sin(angle) * size), k = Math.hypot(kx, ky);
    if (!k) continue;
    const strength = k ** -1.25, phase = Math.floor(roll() * SIDE);
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const at = kx * x + ky * y + phase, j = y * SIDE + x, up = sine[at & wrap], side = sine[(at + SIDE / 4) & wrap] * strength;
      height[j] += up * strength;
      east[j] += side * kx;
      south[j] += side * ky;
    }
  }
  const spots = Array.from({ length: 220 }, () => [roll() * SIDE, roll() * SIDE]), data = new Uint8Array(SIDE * SIDE * 4);
  const most = (list: Float32Array) => list.reduce((best, value) => Math.max(best, Math.abs(value)), 0);
  const steep = Math.max(most(east), most(south)), tall = most(height), grid = 16, cell = SIDE / grid;
  const buckets: number[][][] = Array.from({ length: grid * grid }, () => []);
  for (const spot of spots) buckets[Math.floor(spot[1] / cell) * grid + Math.floor(spot[0] / cell)].push(spot);
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let first = 1e9, second = 1e9;
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
      for (const [sx, sy] of buckets[((cy + v + grid) % grid) * grid + (cx + u + grid) % grid]) {
        let dx = Math.abs(sx - x), dy = Math.abs(sy - y);
        dx = Math.min(dx, SIDE - dx); dy = Math.min(dy, SIDE - dy);
        const away = dx * dx + dy * dy;
        if (away < first) { second = first; first = away; } else if (away < second) second = away;
      }
    }
    const j = y * SIDE + x, i = j * 4;
    data[i] = 127.5 + east[j] / steep * 127;
    data[i + 1] = 127.5 + south[j] / steep * 127;
    data[i + 2] = 127.5 + height[j] / tall * 127;
    // Thin walls between bubbles.
    data[i + 3] = 255 * Math.max(0, 1 - (Math.sqrt(second) - Math.sqrt(first)) / 7);
  }
  const picture = new THREE.DataTexture(data, SIDE, SIDE, THREE.RGBAFormat);
  picture.wrapS = picture.wrapT = THREE.RepeatWrapping;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = anisotropy;
  picture.needsUpdate = true;
  return picture;
}
