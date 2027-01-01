import type * as THREE from "three";
import { drawSurfaces, type SurfaceTextures } from "./surfaceTextures";

export type GroundTextures = SurfaceTextures;

/** The ground's surfaces, in the order they are stored in the texture arrays. */
export const SURFACES = ["grass", "soil", "rock", "sand", "snow", "litter", "paving"] as const;
/** Metres one tile of each surface covers. */
export const SURFACE_METRES = [2.6, 3.4, 6, 5, 7, 2.8, 6] as const;
/** One more layer after those, and the metres it covers: what rock looks like from far away. */
export const MASSIF = SURFACES.length, MASSIF_METRES = 9;

const LAYERS = /* glsl */ `
  // Soft noise without the grid that plain noise shows: slopes at the corners instead of heights.
  float soft(vec2 uv, int period, int salt) {
    vec2 p = uv * float(period);
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec4 side;
    for (int k = 0; k < 4; k++) {
      ivec2 corner = ivec2(k & 1, k >> 1);
      float turn = hash2(i + corner, period, salt).x * 6.2831;
      side[k] = dot(vec2(cos(turn), sin(turn)), f - vec2(corner));
    }
    return clamp(0.5 + mix(mix(side.x, side.y, u.x), mix(side.z, side.w, u.x), u.y) * 0.78, 0.0, 1.0);
  }
  float softer(vec2 uv, int period, int octaves, int salt) {
    float sum = 0.0, amplitude = 0.5, total = 0.0;
    for (int k = 0; k < octaves; k++) { sum += amplitude * soft(uv, period, salt + k); total += amplitude; amplitude *= 0.5; period *= 2; }
    return sum / total;
  }
  // Faces of broken stone. x: how high the face is here, which leans its own way. y: how near its edge, from 0. z: the face's random value.
  vec3 faces(vec2 uv, int period, float lean, int salt) {
    vec2 p = uv * float(period), f = fract(p);
    ivec2 i = ivec2(floor(p));
    vec3 best = vec3(0.0, 9.0, 0.0);
    float second = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 g = ivec2(x, y);
      vec2 h = hash2(i + g, period, salt), tilt = hash2(i + g, period, salt + 1), off = f - vec2(g) - h * 0.9 - 0.05;
      float d = length(off);
      if (d < best.y) { second = best.y; best = vec3(0.5 + dot(off, tilt - 0.5) * lean + (fract(tilt.x * 17.0) - 0.5) * 0.5, d, tilt.y); }
      else if (d < second) second = d;
    }
    return vec3(best.x, second - best.y, best.z);
  }
  // Fallen leaves. x: how high the top one is, y: its random value, z: how near its middle rib.
  vec3 leaves(vec2 uv, int period, float size, int salt) {
    vec2 p = uv * float(period), f = fract(p);
    ivec2 i = ivec2(floor(p));
    vec3 best = vec3(0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      ivec2 g = ivec2(x, y);
      vec2 h = hash2(i + g, period, salt), k = hash2(i + g, period, salt + 1), q = (f - vec2(g) - h) / (size * (0.65 + 0.5 * k.y));
      float turn = k.x * 6.2831;
      q = vec2(q.x * cos(turn) + q.y * sin(turn), q.y * cos(turn) - q.x * sin(turn));
      // Along it from stalk to tip, and across it. It bends a little to one side.
      float t = q.x + 0.5, across = q.y + (t - 0.5) * (t - 0.5) * (k.y - 0.5) * 0.9;
      if (t < 0.0 || t > 1.0) continue;
      float wide = 0.30 * pow(sin(3.1416 * pow(t, 0.78)), 0.8) * (1.0 + 0.07 * sin(t * 46.0)) + 0.012, in1 = abs(across) / wide;
      if (in1 > 1.0) continue;
      float rib = exp(-abs(across) * 46.0), veins = 0.5 + 0.5 * sin((t * 1.0 - abs(across) * 1.3) * 62.0);
      float high = 0.34 + 0.40 * h.y + in1 * in1 * (k.y - 0.25) * 0.28 + (t - 0.5) * (h.x - 0.5) * 0.35 - rib * 0.05 + veins * 0.005;
      if (high > best.x) best = vec3(high, fract(k.x * 31.0 + h.x * 7.0), max(rib, veins * 0.10));
    }
    return best;
  }
  // rgb: colour as the eye sees it, a: height from 0 to 1.
  // Short turf from above: blades over blades, last year's straw between them, and moss and earth where both leave a gap.
  vec4 grass(vec2 uv) {
    float clump = softer(uv, 5, 3, 51), thin = softer(uv, 11, 3, 53), earth = fbm(uv, 90, 3, 57);
    vec2 straw = strokes(uv + 0.13, 52, 1.0, 0.075, 0.5, 19), low = strokes(uv, 54, 0.98, 0.21, 0.9, 11), middle = strokes(uv + 0.37, 46, 0.98, 0.17, 0.9, 23), top = strokes(uv + 0.71, 36, 0.98, 0.115, 0.8, 37);
    float h = 0.05 + earth * 0.16;
    vec3 col = mix(vec3(0.190, 0.220, 0.090), vec3(0.345, 0.375, 0.160), earth * 0.7 + thin * 0.4);
    float lies = 0.16 + straw.x * 0.20;
    col = mix(col, mix(vec3(0.43, 0.37, 0.205), vec3(0.62, 0.55, 0.345), straw.y), smoothstep(0.03, 0.20, straw.x) * 0.85);
    h = max(h, lies * smoothstep(0.02, 0.12, straw.x));
    for (int k = 0; k < 3; k++) {
      vec2 blade = k == 0 ? low : k == 1 ? middle : top;
      float high = (0.22 + float(k) * 0.16 + blade.x * 0.34) * (0.72 + clump * 0.5), on = smoothstep(0.03, 0.16, blade.x);
      // Blades lie lower where the turf is thin, and some have gone dry.
      vec3 green = mix(vec3(0.265, 0.345, 0.120), vec3(0.470, 0.575, 0.225), clamp(blade.x * 0.75 + float(k) * 0.16, 0.0, 1.0)) * mix(0.86, 1.14, fract(blade.y * 13.0));
      green = mix(green, vec3(0.66, 0.61, 0.36), step(0.93, blade.y) * 0.8);
      float over = on * step(h, high);
      col = mix(col, green, over); h = mix(h, high, over);
    }
    return vec4(col * (0.88 + clump * 0.24), clamp(h, 0.0, 1.0));
  }
  // Earth that dried after rain and was walked on: smooth where feet pressed it, broken into clods and crumbs elsewhere, with a few flat stones in it.
  vec4 soil(vec2 uv) {
    float base = fbm(uv, 8, 5, 61), fine = fbm(uv, 64, 4, 67), grain = noise(uv, 620, 63);
    vec2 warp = vec2(fbm(uv, 24, 4, 71), fbm(uv, 24, 4, 72)) - 0.5;
    float loose = smoothstep(0.40, 0.62, fbm(uv, 7, 4, 75));
    // Three sizes of lumps. Each breaks off along cracks, so its sides are steep and its top is uneven.
    vec3 clod = cells(uv + warp * 0.030, 27, 73), lump = cells(uv + warp * 0.014, 66, 79), crumb = cells(uv + warp * 0.005, 158, 83);
    float clods = smoothstep(0.03, 0.26, clod.y - clod.x) * (0.35 + 0.65 * clod.z), lumps = smoothstep(0.03, 0.30, lump.y - lump.x) * (0.15 + 0.85 * lump.z * lump.z);
    float crumbs = smoothstep(0.02, 0.34, crumb.y - crumb.x) * crumb.z * crumb.z;
    float h = base * 0.30 + fine * 0.17 + grain * 0.035 + clods * mix(0.05, 0.20, loose) + lumps * mix(0.03, 0.17, loose) + crumbs * mix(0.05, 0.12, loose);
    // Stones have broken outlines and nearly flat tops that lean a little.
    vec3 stone = cells(uv + warp * 0.05, 17, 87), chip = cells(uv + warp * 0.03, 47, 93);
    float rough = (fbm(uv, 70, 3, 91) - 0.5);
    float big = smoothstep(0.31, 0.25, stone.x + rough * 0.22) * step(0.82, stone.z), small = smoothstep(0.31, 0.22, chip.x + rough * 0.20) * step(0.80, chip.z);
    h = mix(h, max(h, 0.56 + rough * 0.16 + (stone.z - 0.9) * 1.0), big);
    h = mix(h, max(h, 0.50 + rough * 0.14 + (chip.z - 0.9) * 0.8), small);
    // High crumbs have dried and are lighter than the damp earth in the cracks.
    float dry = clamp(base * 0.55 + clods * 0.22 + lumps * 0.20 + crumbs * 0.20 + fine * 0.18 - 0.10, 0.0, 1.0);
    vec3 col = mix(vec3(0.255, 0.190, 0.128), vec3(0.500, 0.398, 0.285), dry);
    col *= 0.93 + 0.14 * clod.z + (grain - 0.5) * 0.10;
    col = mix(col, mix(vec3(0.385, 0.350, 0.305), vec3(0.565, 0.525, 0.465), fract(stone.z * 37.0)) * (0.92 + rough * 0.5), big * 0.92);
    col = mix(col, mix(vec3(0.360, 0.315, 0.265), vec3(0.580, 0.530, 0.460), fract(chip.z * 41.0)) * (0.94 + rough * 0.4), small * 0.85);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  // Stone that broke along flat faces, large ones first and smaller ones on them, and weathered since.
  vec4 rock(vec2 uv) {
    vec2 warp = vec2(softer(uv, 5, 4, 83), softer(uv, 5, 4, 89)) - 0.5;
    vec2 p = uv + warp * 0.07;
    vec3 wall = faces(p, 4, 1.5, 97), block = faces(p + warp * 0.03, 10, 1.3, 101), chip = faces(p + warp * 0.012, 27, 1.1, 105);
    float broad = softer(uv, 3, 4, 107), grain = fbm(uv, 120, 4, 103), pit = smoothstep(0.62, 0.80, softer(uv, 46, 3, 109)), stain = softer(uv, 6, 5, 113);
    // Only some of the cracks are open.
    float open = smoothstep(0.46, 0.64, softer(uv, 7, 3, 119)), crack = (1.0 - smoothstep(0.0, 0.035, wall.y)) * open, seam = (1.0 - smoothstep(0.0, 0.05, block.y)) * (0.25 + open * 0.5);
    float h = 0.02 + broad * 0.20 + wall.x * 0.38 + block.x * 0.26 + chip.x * 0.10 + grain * 0.022 - pit * 0.016 - crack * 0.16 - seam * 0.035;
    vec3 col = mix(vec3(0.395, 0.380, 0.358), vec3(0.600, 0.580, 0.545), clamp(broad * 0.45 + grain * 0.45 + block.z * 0.22, 0.0, 1.0));
    // Iron in it runs down as rust, and lichen settles on its faces.
    col = mix(col, col * vec3(1.16, 0.98, 0.78), smoothstep(0.54, 0.74, stain) * 0.7);
    float lichen = smoothstep(0.60, 0.70, softer(uv, 15, 5, 127) * 0.75 + chip.z * 0.25);
    col = mix(col, mix(vec3(0.56, 0.57, 0.46), vec3(0.45, 0.46, 0.30), chip.z), lichen * 0.45);
    col *= (0.93 + chip.z * 0.10 + block.z * 0.05) * (1.0 - crack * 0.50 - seam * 0.18 - pit * 0.14);
    return vec4(col, clamp(h, 0.0, 1.0));
  }
  // Folds and gullies without small cracks, for rock that is seen from so far away that one tile covers half a mountain.
  vec4 massif(vec2 uv) {
    vec2 warp = vec2(fbm(uv, 4, 5, 83), fbm(uv, 4, 5, 89)) - 0.5;
    vec2 p = uv + warp * 0.20;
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
  // Wind leaves ripples that are steep on one side, split and join again. Each grain has its own colour.
  vec4 sand(vec2 uv) {
    float drift = softer(uv, 4, 3, 127), bend = softer(uv, 3, 4, 131) - 0.5, calm = smoothstep(0.34, 0.60, softer(uv, 4, 3, 133));
    float wave = fract(uv.y * 16.0 + bend * 4.6), ripple = smoothstep(0.0, 0.70, wave) * smoothstep(1.0, 0.72, wave);
    float second = fract(uv.y * 31.0 + bend * 7.5 + 0.3), small = smoothstep(0.0, 0.65, second) * smoothstep(1.0, 0.68, second);
    vec2 one = vec2(soft(uv, 410, 137), soft(uv, 330, 138));
    float grain = one.x * 0.5 + softer(uv, 150, 2, 139) * 0.5;
    float h = drift * 0.34 + mix(0.12, ripple * 0.30 + small * 0.05, calm) + grain * 0.030;
    vec3 col = mix(vec3(0.655, 0.550, 0.395), vec3(0.835, 0.740, 0.570), drift * 0.35 + ripple * calm * 0.25 + (grain - 0.5) * 0.75 + 0.22);
    // Dark and glassy grains gather in the troughs.
    col = mix(col, vec3(0.46, 0.38, 0.29), smoothstep(0.70, 0.78, one.y + (1.0 - ripple) * calm * 0.03) * 0.55);
    return vec4(mix(col, vec3(0.93, 0.89, 0.80), smoothstep(0.27, 0.20, one.y) * 0.45), clamp(h, 0.0, 1.0));
  }
  // Snow that the wind packed: soft drifts, a few low ridges, and crystals that are seen one by one.
  vec4 snow(vec2 uv) {
    vec2 warp = vec2(softer(uv, 4, 3, 155), softer(uv, 4, 3, 156)) - 0.5;
    float drift = softer(uv + warp * 0.06, 3, 4, 151), crust = softer(uv, 34, 4, 157), edge = 1.0 - abs(softer(uv + warp * 0.10, 6, 3, 159) * 2.0 - 1.0);
    float h = drift * 0.60 + crust * 0.045 + smoothstep(0.80, 1.0, edge) * 0.045;
    return vec4(mix(vec3(0.815, 0.860, 0.925), vec3(0.965, 0.975, 0.990), drift * 0.55 + crust * 0.45) * (0.97 + soft(uv, 380, 161) * 0.06), clamp(h, 0.0, 1.0));
  }
  // Under trees: leaves over leaves, flat and curled, old ones that have gone dark, with twigs and needles between them.
  vec4 litter(vec2 uv) {
    vec4 ground = soil(uv + 0.21);
    vec2 twig = strokes(uv + 0.43, 11, 1.0, 0.032, 0.9, 173), needle = strokes(uv + 0.17, 46, 0.95, 0.05, 0.3, 181);
    vec3 col = ground.rgb * vec3(0.66, 0.64, 0.60);
    float h = ground.a * 0.30;
    for (int k = 0; k < 3; k++) {
      vec3 leaf = leaves(uv + float(k) * 0.317, k == 0 ? 21 : k == 1 ? 18 : 15, 1.05, 163 + k * 5);
      if (leaf.x <= 0.0) continue;
      float high = leaf.x * 0.55 + float(k) * 0.12;
      if (high < h) continue;
      // The deeper it lies, the longer it has been there.
      vec3 tone = leaf.y < 0.40 ? vec3(0.395, 0.265, 0.155) : leaf.y < 0.72 ? vec3(0.505, 0.345, 0.190) : leaf.y < 0.90 ? vec3(0.585, 0.430, 0.225) : vec3(0.455, 0.225, 0.130);
      col = tone * mix(0.56, 1.0, float(k) * 0.5) * (0.90 + fract(leaf.y * 23.0) * 0.22) * mix(1.0, 1.28, leaf.z * 0.8);
      h = high;
    }
    col = mix(col, mix(vec3(0.34, 0.235, 0.125), vec3(0.50, 0.38, 0.21), needle.y), smoothstep(0.08, 0.5, needle.x) * 0.75);
    float stick = smoothstep(0.10, 0.45, twig.x);
    col = mix(col, mix(vec3(0.235, 0.185, 0.145), vec3(0.37, 0.315, 0.265), twig.y), stick);
    return vec4(col, clamp(max(h + needle.x * 0.05, stick * (0.62 + twig.x * 0.25)), 0.0, 1.0));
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
    if (layer == 7) return massif(uv);
    return paving(uv);
  }
`;

// How deep each surface looks, and how rough it is before its height is taken into account.
const RELIEF = [0.085, 0.060, 0.20, 0.050, 0.12, 0.055, 0.035, 0.24];
const ROUGHNESS = [0.96, 0.99, 0.90, 0.97, 0.62, 0.99, 0.84, 0.90];

/** Draw every ground surface once on the graphics card. */
export function createGroundTextures(renderer: THREE.WebGLRenderer, size: number): GroundTextures {
  return drawSurfaces(renderer, size, { layers: LAYERS, relief: RELIEF, roughness: ROUGHNESS });
}
