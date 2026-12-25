import type * as THREE from "three";

/** The one wind of a world. Everything that bends in it reads the same time, strength and direction. */
export interface Wind {
  time: THREE.IUniform<number>;
  strength: THREE.IUniform<number>;
  direction: THREE.IUniform<THREE.Vector2>;
}

/**
 * `windGust(place, time, way)`: how hard it blows at a place, from 0 to about 1.2.
 *
 * Gusts are wide fronts that travel with the wind, with ripples running along behind them. Whoever
 * asks for the same place gets the same gust, so grass, bushes and trees bend one after the other.
 * Needs `groundNoise` (terrainSurface.ts).
 */
export const WIND_GLSL = /* glsl */ `
  float windGust(vec2 at, float time, vec2 way) {
    vec2 along = vec2(dot(at, way), dot(at, vec2(-way.y, way.x)));
    // Fronts are bent, or they would cross a field as straight lines.
    along.x += (groundNoise(at * 0.035 + 13.0) - 0.5) * 16.0;
    float front = groundNoise(vec2(along.x * 0.052 - time * 0.34, along.y * 0.021 + time * 0.015));
    float ripple = groundNoise(vec2(along.x * 0.24 - time * 1.30, along.y * 0.10 + 40.0));
    return smoothstep(0.30, 0.82, front) * (0.72 + ripple * 0.5) + ripple * 0.22;
  }
`;
