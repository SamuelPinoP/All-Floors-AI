import * as THREE from "three";
import { skyColour, type Direction, type SkyState } from "./skyModel";

/** What open ground sends back up, next to the sky's own brightness. */
export function groundColour(state: SkyState): [number, number, number] {
  const bounce = Math.max(0.05, state.lightDirection[1]) * state.lightIntensity * 0.055;
  return [0, 1, 2].map((i) => state.haze[i] * 0.13 * [1, 1.05, 0.8][i] + state.light[i] * bounce * [1, 1.02, 0.66][i]) as [number, number, number];
}

/** The sky and the ground under it as one picture, for reflections and soft light from all sides. */
export function createReflectionSky(state: SkyState, width = 128): THREE.DataTexture {
  const height = width / 2;
  const pixels = new Uint16Array(width * height * 4);
  const ground = groundColour(state);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const dy = Math.sin(latitude), ring = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const ray: Direction = [Math.cos(longitude) * ring, dy, Math.sin(longitude) * ring];
      const sky = skyColour(state, ray), index = (y * width + x) * 4;
      const below = THREE.MathUtils.smoothstep(-dy, -0.02, 0.12);
      for (let c = 0; c < 3; c++) pixels[index + c] = half(THREE.MathUtils.lerp(sky[c], ground[c], below));
      pixels[index + 3] = half(1);
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
