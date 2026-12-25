import * as THREE from "three";
import type { Preview } from "../../types";
import { shapeOf } from "../ground/shape";

/** Points along each side of the coarse map of the land around the terrain, and how far it reaches in terrain sizes. */
const FAR_SIDE = 160;
const FAR_REACH = 4;

/** The height of the ground, for the graphics card: water needs it to know how deep it is. */
export function createBed(terrain: Preview["terrain"], outside: ((x: number, z: number) => number) | null) {
  const picture = (heights: ArrayLike<number>, side: number) => {
    const map = new THREE.DataTexture(Float32Array.from({ length: side * side }, (_, i) => heights[i] ?? 0), side, side, THREE.RedFormat, THREE.FloatType);
    map.needsUpdate = true;
    return map;
  };
  const shape = shapeOf(terrain), near = picture(shape?.heights ?? terrain.heights, shape?.side ?? terrain.resolution), size = terrain.size_m, reach = size * FAR_REACH;
  const far = picture(Array.from({ length: FAR_SIDE * FAR_SIDE }, (_, i) => {
    const x = (i % FAR_SIDE / (FAR_SIDE - 1) - 0.5) * reach, z = (Math.floor(i / FAR_SIDE) / (FAR_SIDE - 1) - 0.5) * reach;
    return Math.max(Math.abs(x), Math.abs(z)) < size / 2 ? 0 : outside?.(x, z) ?? -50;
  }), FAR_SIDE);
  /** The ground moved: read it again. */
  const refresh = () => { const heights = shapeOf(terrain)?.heights; if (heights) { (near.image.data as Float32Array).set(heights); near.needsUpdate = true; } };
  return { near, far, size, reach, refresh, dispose() { near.dispose(); far.dispose(); } };
}
export type Bed = ReturnType<typeof createBed>;

/** Reads the maps like the ground's own triangles, so the shoreline is exactly where the ground comes out. */
export const BED_GLSL = `
  uniform highp sampler2D bedNear, bedFar;
  uniform vec2 bedSize;
  float bedRead(highp sampler2D map, vec2 at) {
    ivec2 side = textureSize(map, 0);
    vec2 p = clamp(at, 0.0, 1.0) * vec2(side - 1), cell = min(floor(p), vec2(side - 2)), f = p - cell;
    ivec2 i = ivec2(cell);
    float a = texelFetch(map, i, 0).r, d = texelFetch(map, i + ivec2(1, 0), 0).r, b = texelFetch(map, i + ivec2(0, 1), 0).r, c = texelFetch(map, i + ivec2(1, 1), 0).r;
    return f.x + f.y <= 1.0 ? a + (d - a) * f.x + (b - a) * f.y : c + (b - c) * (1.0 - f.x) + (d - c) * (1.0 - f.y);
  }
  float bedAt(vec2 at) {
    vec2 near = at / bedSize.x + 0.5;
    if (all(lessThan(abs(near - 0.5), vec2(0.5)))) return bedRead(bedNear, near);
    vec2 far = at / bedSize.y + 0.5;
    return bedRead(bedFar, far) - 30.0 * smoothstep(0.35, 0.5, max(abs(far.x - 0.5), abs(far.y - 0.5)));
  }`;
