import * as THREE from "three";

function tileNoise(x: number, y: number, cells: number): number {
  const hash = (a: number, b: number) => {
    const n = Math.sin(((a % cells + cells) % cells) * 127.1 + ((b % cells + cells) % cells) * 311.7) * 43758.5453;
    return n - Math.floor(n);
  };
  const px = x * cells, py = y * cells;
  const ix = Math.floor(px), iy = Math.floor(py);
  const sx = px - ix, sy = py - iy;
  const u = sx * sx * (3 - 2 * sx), v = sy * sy * (3 - 2 * sy);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(ix, iy), hash(ix + 1, iy), u),
    THREE.MathUtils.lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v,
  );
}

export function terrainDetailTexture(sizeMetres: number): THREE.DataTexture {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const n = tileNoise(u, v, 4) * 0.42 + tileNoise(u, v, 12) * 0.28
      + tileNoise(u, v, 36) * 0.18 + tileNoise(u, v, 96) * 0.12;
    const value = Math.round(166 + n * 89);
    const index = (y * size + x) * 4;
    pixels.set([value, value, value, 255], index);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(sizeMetres / 24, sizeMetres / 24);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function pavingTexture(): THREE.DataTexture {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const row = Math.floor(y / 16), shiftedX = (x + (row % 2) * 8) % size;
    const column = Math.floor(shiftedX / 16);
    const variation = ((row * 37 + column * 17) % 11) / 11;
    const joint = y % 16 < 2 || shiftedX % 16 < 2;
    const value = joint ? 140 : Math.round(207 + variation * 22 + tileNoise(x / size, y / size, 32) * 12);
    const i = (y * size + x) * 4;
    pixels.set([value, value, value, 255], i);
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
