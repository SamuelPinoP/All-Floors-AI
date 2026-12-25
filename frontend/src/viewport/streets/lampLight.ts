import * as THREE from "three";
import type { Glow } from "../buildings/shape";

/**
 * The light of every lamp in a world, for the price of one.
 *
 * A map seen from above holds how much light reaches each spot on the ground, and from where. It
 * travels to every material as the picture of a spotlight, and worldShading.ts reads it. Lamps
 * so light the road, the grass, walls and people, however many there are.
 */
export class LampLight {
  readonly light = new THREE.SpotLight(0xffffff, 0, 0, 0.1, 0, 0);

  /** With `thrifty`, daylight costs nothing extra, and the shaders for lamps are made when they first come on. */
  constructor(private thrifty = false) {
    // The matrix below places the map; three would aim it like a projector.
    this.light.shadow.updateMatrices = () => undefined;
  }

  /** Draw the map for a world `size` metres wide, with `cells` spots along each side. */
  set(glows: Glow[], size: number, groundAt: (x: number, z: number) => number, cells: number) {
    this.light.map?.dispose();
    this.light.map = null;
    this.show();
    if (!glows.length) return;
    const near = new Float32Array(cells * cells * 8), step = size / cells;
    for (const { at: [x, y, z], colour, power, reach } of glows) {
      const cell = (value: number) => Math.min(cells - 1, Math.max(0, Math.floor((value / size + 0.5) * cells)));
      for (let row = cell(z - reach); row <= cell(z + reach); row++) {
        for (let column = cell(x - reach); column <= cell(x + reach); column++) {
          const px = ((column + 0.5) / cells - 0.5) * size, pz = ((row + 0.5) / cells - 0.5) * size;
          const dx = x - px, dz = z - pz, flat = Math.hypot(dx, dz);
          if (flat >= reach) continue;
          // A lamp smaller than a cell must not outshine the whole cell.
          const up = Math.max(0.6, y - groundAt(px, pz)), fade = 1 - (flat / reach) ** 2;
          const amount = power * fade * fade / (flat * flat + up * up + step * step * 0.25), i = (row * cells + column) * 8;
          near[i] += colour.r * amount; near[i + 1] += colour.g * amount; near[i + 2] += colour.b * amount; near[i + 3] += amount;
          near[i + 4] += dx * amount; near[i + 5] += y * amount; near[i + 6] += dz * amount;
        }
      }
    }
    this.light.map = lampMap(near, cells);
    this.show();
    // World metres to the map: across, down, and the height as it is.
    this.light.shadow.matrix.set(1 / size, 0, 0, 0.5, 0, 0, 1 / size, 0.5, 0, 1, 0, 0, 0, 0, 0, 1);
  }

  /** `amount` is 0 by day and 1 when the lamps are on. */
  shine(amount: number) {
    this.light.intensity = amount;
    this.show();
  }

  private show() { this.light.visible = Boolean(this.light.map) && (!this.thrifty || this.light.intensity > 0.02); }

  dispose() {
    this.light.map?.dispose();
    this.light.map = null;
    this.light.dispose();
  }
}

function lampMap(near: Float32Array, cells: number): THREE.DataTexture {
  const data = new Uint16Array(cells * 2 * cells * 4), half = THREE.DataUtils.toHalfFloat;
  // Spots without light still need a height and a direction, or the edge of a pool would read as black.
  const filled = new Float32Array(near);
  for (let row = 0; row < cells; row++) for (let column = 0; column < cells; column++) {
    const i = (row * cells + column) * 8;
    if (near[i + 3] > 0) continue;
    for (const [r, c] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const other = ((row + r) * cells + column + c) * 8;
      if (row + r < 0 || row + r >= cells || column + c < 0 || column + c >= cells || !(near[other + 3] > 0)) continue;
      for (let k = 4; k < 7; k++) filled[i + k] = near[other + k] / near[other + 3];
      break;
    }
  }
  for (let row = 0; row < cells; row++) for (let column = 0; column < cells; column++) {
    const i = (row * cells + column) * 8, left = (row * cells * 2 + column) * 4, right = left + cells * 4, share = near[i + 3] || 1;
    for (let k = 0; k < 4; k++) data[left + k] = half(Math.min(60000, near[i + k]));
    for (let k = 0; k < 3; k++) data[right + k] = half(filled[i + 4 + k] / share);
  }
  const map = new THREE.DataTexture(data, cells * 2, cells, THREE.RGBAFormat, THREE.HalfFloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
