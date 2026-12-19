import * as THREE from "three";
import type { Preview } from "../types";

export function createReflectionSky(lighting: Preview["lighting"]): THREE.DataTexture {
  const width = 256, height = 128;
  const pixels = new Uint16Array(width * height * 4);
  const top = new THREE.Color(lighting.sky_top);
  const horizon = new THREE.Color(lighting.sky_horizon);
  const ground = new THREE.Color(lighting.ambient).multiplyScalar(0.26);
  const sun = new THREE.Color(lighting.sun);
  const direction = new THREE.Vector3(...lighting.direction).normalize();
  const shade = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    const dy = Math.sin(latitude), ring = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * Math.PI * 2;
      const dx = Math.cos(longitude) * ring, dz = Math.sin(longitude) * ring;
      const blend = THREE.MathUtils.smoothstep(Math.abs(dy), 0, 0.85);
      shade.copy(horizon).lerp(dy >= 0 ? top : ground, blend);
      const sunDot = Math.max(0, dx * direction.x + dy * direction.y + dz * direction.z);
      const radiance = Math.pow(sunDot, 160) * (lighting.time_of_day === "night" ? 0.2 : 3);
      const index = (y * width + x) * 4;
      pixels[index] = THREE.DataUtils.toHalfFloat(shade.r + sun.r * radiance);
      pixels[index + 1] = THREE.DataUtils.toHalfFloat(shade.g + sun.g * radiance);
      pixels[index + 2] = THREE.DataUtils.toHalfFloat(shade.b + sun.b * radiance);
      pixels[index + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
