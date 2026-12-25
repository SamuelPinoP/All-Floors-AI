import type * as THREE from "three";
import { drawSurfaces, type SurfaceTextures } from "./surfaceTextures";

export type GroundTextures = SurfaceTextures;

/** The ground's surfaces, in the order they are stored in the texture arrays. */
export const SURFACES = ["grass", "soil", "rock", "sand", "snow", "litter", "paving"] as const;
/** Metres one tile of each surface covers. */
export const SURFACE_METRES = [2.6, 3.4, 9, 5, 7, 2.8, 6] as const;

const LAYERS = /* glsl */ `
  // rgb: colour as the eye sees it, a: height from 0 to 1.
  vec4 grass(vec2 uv) {
    vec2 a = strokes(uv, 30, 0.95, 0.12, 0.7, 11);
    vec2 b = strokes(uv + 0.37, 38, 0.95, 0.11, 0.8, 23);
    vec2 c = strokes(uv + 0.71, 46, 0.95, 0.12, 0.6, 37);
    vec2 top = a.x > b.x ? a : b;
    if (c.x * 0.85 > top.x) top = vec2(c.x * 0.85, c.y);
    float clump = fbm(uv, 5, 3, 51);
    float h = clamp(top.x * (0.72 + clump * 0.45), 0.0, 1.0);
    vec3 deep = vec3(0.27, 0.33, 0.14), blade = mix(vec3(0.42, 0.54, 0.21), vec3(0.56, 0.64, 0.29), top.y);
    vec3 col = mix(deep, blade, smoothstep(0.05, 0.8, h));
    col = mix(col, vec3(0.70, 0.65, 0.38), step(0.92, top.y) * smoothstep(0.3, 0.7, h) * 0.75);
    return vec4(col * (0.86 + clump * 0.28), h);
  }
  vec4 soil(vec2 uv) {
    float base = fbm(uv, 8, 5, 61), fine = fbm(uv, 64, 3, 67);
    vec3 stone = cells(uv + (fbm(uv, 12, 2, 71) - 0.5) * 0.03, 22, 73), small = cells(uv, 58, 79);
    float big = smoothstep(0.42, 0.18, stone.x) * step(0.68, stone.z);
    float grit = smoothstep(0.40, 0.15, small.x) * step(0.60, small.z);
    float h = base * 0.42 + fine * 0.12 + big * 0.42 + grit * 0.16;
    vec3 col = mix(vec3(0.30, 0.225, 0.15), vec3(0.47, 0.375, 0.265), base * 0.75 + fine * 0.3);
    col = mix(col, mix(vec3(0.40, 0.375, 0.34), vec3(0.58, 0.55, 0.50), stone.z * 2.0 - 1.0), big * 0.9);
    col = mix(col, mix(vec3(0.36, 0.31, 0.25), vec3(0.58, 0.53, 0.46), small.z), grit * 0.65);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 rock(vec2 uv) {
    vec2 warp = vec2(fbm(uv, 4, 5, 83), fbm(uv, 4, 5, 89)) - 0.5;
    vec2 p = uv + warp * 0.20;
    // Broken faces, wider than they are tall, with a few open joints between them.
    vec3 slab = cells(p, 5, 97), chip = cells(p + warp * 0.10, 13, 101);
    float open = smoothstep(0.48, 0.66, fbm(uv, 6, 3, 119));
    float crack = (1.0 - smoothstep(0.0, 0.05, slab.y - slab.x)) * open;
    float seam = (1.0 - smoothstep(0.0, 0.07, chip.y - chip.x)) * (0.35 + open * 0.4);
    float grain = fbm(uv, 28, 5, 103), broad = fbm(p, 3, 5, 107);
    float ridge = 1.0 - abs(fbm(p, 7, 5, 109) * 2.0 - 1.0), rough = 1.0 - abs(fbm(p + 0.3, 19, 4, 117) * 2.0 - 1.0);
    float h = broad * 0.30 + slab.z * 0.13 + chip.z * 0.07 + ridge * 0.30 + rough * 0.16 + grain * 0.16 - crack * 0.24 - seam * 0.07 - 0.06;
    vec3 col = mix(vec3(0.36, 0.345, 0.325), vec3(0.62, 0.595, 0.555), clamp(broad * 0.7 + grain * 0.4 + (ridge - 0.7) * 0.5, 0.0, 1.0));
    col *= (0.94 + slab.z * 0.10) * (1.0 - crack * 0.34 - seam * 0.10);
    col = mix(col, vec3(0.44, 0.44, 0.30), smoothstep(0.58, 0.80, fbm(uv, 9, 5, 113)) * 0.30);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 sand(vec2 uv) {
    float drift = fbm(uv, 4, 3, 127);
    float ripple = sin((uv.y * 14.0 + (fbm(uv, 3, 3, 131) - 0.5) * 3.2) * 6.2831) * 0.5 + 0.5;
    float grain = noise(uv, 420, 137) * 0.6 + noise(uv, 210, 139) * 0.4;
    float shell = smoothstep(0.30, 0.10, cells(uv, 26, 149).x) * step(0.93, cells(uv, 26, 149).z);
    float h = drift * 0.35 + pow(ripple, 1.4) * 0.34 + grain * 0.14 + shell * 0.25;
    vec3 col = mix(vec3(0.68, 0.575, 0.415), vec3(0.85, 0.755, 0.585), drift * 0.45 + ripple * 0.25 + grain * 0.35);
    return vec4(mix(col, vec3(0.88, 0.84, 0.78), shell), clamp(h, 0.0, 1.0));
  }
  vec4 snow(vec2 uv) {
    float drift = fbm(uv, 3, 4, 151), crust = fbm(uv, 26, 4, 157);
    float h = drift * 0.7 + crust * 0.2;
    return vec4(mix(vec3(0.80, 0.85, 0.92), vec3(0.96, 0.97, 0.99), drift * 0.6 + crust * 0.45), h);
  }
  vec4 litter(vec2 uv) {
    vec4 ground = soil(uv + 0.21);
    vec2 leaf = strokes(uv, 17, 0.52, 0.23, 0.5, 163), twig = strokes(uv + 0.43, 12, 1.0, 0.045, 0.9, 173);
    vec2 needle = strokes(uv + 0.17, 44, 0.95, 0.06, 0.3, 181);
    vec3 col = ground.rgb * vec3(0.72, 0.70, 0.66);
    col = mix(col, mix(vec3(0.35, 0.25, 0.13), vec3(0.52, 0.41, 0.22), needle.y), smoothstep(0.05, 0.5, needle.x) * 0.8);
    col = mix(col, mix(vec3(0.33, 0.21, 0.11), vec3(0.59, 0.42, 0.20), leaf.y), smoothstep(0.1, 0.4, leaf.x));
    col = mix(col, vec3(0.27, 0.21, 0.16), smoothstep(0.2, 0.5, twig.x));
    float h = max(ground.a * 0.35 + needle.x * 0.2, max(leaf.x * 0.65, twig.x * 0.9));
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  vec4 paving(vec2 uv) {
    vec2 p = uv * vec2(8.0, 12.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec2 f = fract(p), id = hash2(ivec2(floor(p)) % ivec2(8, 12), 64, 191);
    vec2 edge = min(f, 1.0 - f) * vec2(0.75, 0.5);
    float slab = smoothstep(0.008, 0.026, min(edge.x, edge.y));
    float wear = fbm(uv, 10, 5, 193), pit = fbm(uv, 90, 3, 197), stain = smoothstep(0.50, 0.78, fbm(uv, 4, 4, 199));
    vec3 col = mix(vec3(0.40, 0.405, 0.41), vec3(0.55, 0.55, 0.545), id.x * 0.6 + wear * 0.4) * (0.90 + pit * 0.2);
    col = mix(col * 0.62, col, slab) * (1.0 - stain * 0.22);
    return vec4(col, slab * (0.62 + id.y * 0.12) + pit * 0.10 + wear * 0.05);
  }
  vec4 surface(int layer, vec2 uv) {
    if (layer == 0) return grass(uv);
    if (layer == 1) return soil(uv);
    if (layer == 2) return rock(uv);
    if (layer == 3) return sand(uv);
    if (layer == 4) return snow(uv);
    if (layer == 5) return litter(uv);
    return paving(uv);
  }
`;

// How deep each surface looks, and how rough it is before its height is taken into account.
const RELIEF = [0.10, 0.075, 0.24, 0.055, 0.12, 0.09, 0.035];
const ROUGHNESS = [0.96, 0.99, 0.90, 0.97, 0.62, 0.99, 0.84];

/** Draw every ground surface once on the graphics card. */
export function createGroundTextures(renderer: THREE.WebGLRenderer, size: number): GroundTextures {
  return drawSurfaces(renderer, size, { layers: LAYERS, relief: RELIEF, roughness: ROUGHNESS });
}
