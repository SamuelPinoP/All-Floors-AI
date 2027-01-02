import type * as THREE from "three";
import { drawSurfaces, type SurfaceTextures } from "../surfaceTextures";

/** What buildings are made of, in the order the pictures are stored. */
export const WALLS = ["plain", "plaster", "brick", "siding", "stone", "concrete", "tiles", "slate", "seam", "planks", "gravel", "enamel", "asphalt", "slabs", "parquet", "cloth", "tile", "wood", "dressed"] as const;
export type Wall = (typeof WALLS)[number];
/** Metres one tile of each covers. */
export const WALL_METRES = [2, 3.2, 1.8, 2.4, 2.6, 3.6, 1.6, 2, 2, 1.2, 1.6, 2, 2.6, 3.2, 1.6, 0.4, 1.2, 1.4, 1.6] as const;
/** How much of a wall's shine is metal. The others have none. */
export const WALL_METAL: Partial<Record<Wall, number>> = { seam: 0.45, enamel: 0.35 };

// Colours are next to 1: the building's own colour is multiplied in later. A height under 0.2
// is a joint, which keeps the colour of mortar.
const LAYERS = /* glsl */ `
  // There and back along a tile. Grain that is drawn out along it has to come back to where it began, or every tile ends in a line.
  float back(float along) { return abs(along * 2.0 - 1.0) * 0.5; }
  vec4 plain(vec2 uv) {
    float grain = fbm(uv, 90, 3, 3);
    return vec4(vec3(0.985 + grain * 0.03), 0.6 + grain * 0.05);
  }
  vec4 plaster(vec2 uv) {
    float trowel = fbm(uv + vec2(fbm(uv, 5, 3, 5), fbm(uv, 5, 3, 7)) * 0.12, 9, 4, 11), grit = fbm(uv, 170, 2, 13);
    float stain = fbm(uv, 3, 4, 17);
    return vec4(vec3(0.90 + trowel * 0.12 + stain * 0.06) + (grit - 0.5) * 0.05, 0.45 + trowel * 0.35 + grit * 0.12);
  }
  vec4 brick(vec2 uv) {
    vec2 p = uv * vec2(8.0, 24.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    ivec2 id = ivec2(floor(p));
    vec2 f = fract(p), h = hash2(ivec2(id.x % 8, id.y), 24, 23), k = hash2(ivec2(id.x % 8, id.y), 24, 29);
    float chipped = (fbm(uv, 60, 3, 31) - 0.5) * 0.012;
    vec2 edge = min(f, 1.0 - f) * vec2(0.225, 0.075) + chipped;
    float face = smoothstep(0.004, 0.011, min(edge.x, edge.y));
    float grain = fbm(uv, 70, 4, 37);
    vec3 fired = mix(vec3(0.72, 0.66, 0.64), vec3(1.12, 1.06, 1.0), h.x);
    fired = mix(fired, vec3(0.58, 0.56, 0.60), step(0.90, h.y) * 0.7);
    fired *= 0.86 + grain * 0.28;
    return vec4(mix(vec3(0.92 + grain * 0.16), fired, face), face * (0.62 + k.x * 0.16) + grain * 0.14);
  }
  vec4 siding(vec2 uv) {
    float row = uv.y * 15.0, f = fract(row);
    vec2 h = hash2(ivec2(0, int(floor(row))), 15, 41);
    float seam = smoothstep(0.0, 0.0015, abs(fract(uv.x + h.x) - 0.5));
    float grain = fbm(vec2(back(uv.x) * 0.25, uv.y) + h.y, 60, 4, 43);
    // Each board leans out over the one below it.
    float lap = smoothstep(0.0, 0.10, f);
    return vec4(vec3((0.93 + h.y * 0.08 + (grain - 0.5) * 0.10) * mix(0.62, 1.0, lap) * mix(0.8, 1.0, seam)), 0.25 + (1.0 - f) * 0.6 * lap + grain * 0.05);
  }
  vec4 stone(vec2 uv) {
    vec2 warp = vec2(fbm(uv, 6, 3, 47), fbm(uv, 6, 3, 53)) - 0.5;
    vec2 p = uv + warp * 0.05;
    vec3 big = cells(p, 11, 59);
    float joint = big.y - big.x, face = smoothstep(0.03, 0.10, joint);
    float rough = fbm(uv, 40, 4, 61), broad = fbm(uv + big.z, 12, 3, 67);
    vec3 col = mix(vec3(0.70, 0.69, 0.68), vec3(1.12, 1.07, 0.98), big.z * 0.7 + broad * 0.3);
    col = mix(col, vec3(0.95, 0.82, 0.62), step(0.8, fract(big.z * 7.0)) * 0.5);
    col *= 0.80 + rough * 0.4;
    return vec4(mix(vec3(0.72 + rough * 0.2), col, face), face * (0.40 + smoothstep(0.05, 0.6, joint) * 0.28 + rough * 0.2) + rough * 0.06);
  }
  vec4 concrete(vec2 uv) {
    vec2 p = uv * vec2(2.0, 2.0), f = fract(p), h = hash2(ivec2(floor(p)), 2, 71);
    vec2 edge = min(f, 1.0 - f) * 1.8;
    float joint = smoothstep(0.004, 0.014, min(edge.x, edge.y));
    vec2 hole = (abs(f - 0.5) - vec2(0.28)) * 1.8;
    float tie = smoothstep(0.012, 0.020, length(hole));
    float cloud = fbm(uv, 5, 5, 73), pore = smoothstep(0.16, 0.08, cells(uv, 70, 79).x) * step(0.72, cells(uv, 70, 79).z);
    float run = fbm(vec2(uv.x, back(uv.y) * 0.12), 40, 3, 83);
    float tone = 0.84 + cloud * 0.22 + (h.x - 0.5) * 0.06 - smoothstep(0.55, 0.8, run) * 0.06 - pore * 0.18;
    return vec4(vec3(tone) * mix(0.7, 1.0, joint * tie), 0.25 + 0.4 * joint * tie - pore * 0.25 + cloud * 0.08);
  }
  vec4 tiles(vec2 uv) {
    vec2 p = uv * vec2(8.0, 5.0);
    ivec2 id = ivec2(floor(p));
    vec2 f = fract(p), h = hash2(id, 40, 89);
    float roll = sin(f.x * 3.14159), lap = 1.0 - f.y;
    float valley = smoothstep(0.0, 0.16, min(f.x, 1.0 - f.x));
    float grain = fbm(uv, 48, 4, 97), moss = smoothstep(0.60, 0.80, fbm(uv, 4, 4, 101));
    vec3 col = mix(vec3(0.70, 0.66, 0.64), vec3(1.14, 1.08, 1.02), h.x) * (0.84 + grain * 0.3);
    col *= mix(0.45, 1.0, valley) * mix(0.55, 1.0, smoothstep(0.0, 0.12, f.y));
    col = mix(col, vec3(0.62, 0.66, 0.46), moss * 0.35);
    return vec4(col, 0.22 + roll * 0.45 + lap * 0.22 + grain * 0.04);
  }
  vec4 slate(vec2 uv) {
    vec2 p = uv * vec2(8.0, 10.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    ivec2 id = ivec2(floor(p));
    vec2 f = fract(p), h = hash2(ivec2(id.x % 8, id.y), 80, 103);
    float gap = smoothstep(0.0, 0.045, min(f.x, 1.0 - f.x)), under = smoothstep(0.0, 0.16, f.y - h.y * 0.06);
    float grain = fbm(uv, 40, 4, 107), moss = smoothstep(0.60, 0.80, fbm(uv, 3, 4, 109));
    vec3 col = mix(vec3(0.70, 0.71, 0.74), vec3(1.14, 1.12, 1.10), h.x) * (0.82 + grain * 0.34);
    col *= mix(0.45, 1.0, gap) * mix(0.5, 1.0, under);
    col = mix(col, vec3(0.70, 0.74, 0.52), moss * 0.3);
    return vec4(col, 0.22 + (1.0 - f.y) * 0.45 * gap + h.y * 0.12 + grain * 0.06);
  }
  vec4 seam(vec2 uv) {
    float f = fract(uv.x * 5.0), rib = smoothstep(0.055, 0.03, abs(f - 0.5));
    float panel = hash2(ivec2(int(floor(uv.x * 5.0 + 0.5)), 0), 5, 113).x, streak = fbm(vec2(uv.x, back(uv.y) * 0.1), 30, 3, 127);
    return vec4(vec3(0.93 + panel * 0.06 + streak * 0.05), 0.22 + rib * 0.7 + fbm(uv, 7, 3, 131) * 0.06);
  }
  vec4 planks(vec2 uv) {
    float col = uv.x * 8.0, f = fract(col);
    vec2 h = hash2(ivec2(int(floor(col)), 0), 8, 137);
    float grain = fbm(vec2(uv.x, back(uv.y) * 0.12) + h.x, 70, 4, 139), knot = smoothstep(0.14, 0.05, cells(vec2(uv.x, back(uv.y) * 0.5) + h, 9, 149).x) * step(0.8, cells(vec2(uv.x, back(uv.y) * 0.5) + h, 9, 149).z);
    float gap = smoothstep(0.0, 0.06, min(f, 1.0 - f));
    return vec4(vec3((0.78 + h.y * 0.22) * (0.80 + grain * 0.4) * mix(0.4, 1.0, gap) * (1.0 - knot * 0.35)), 0.2 + gap * 0.45 + grain * 0.2);
  }
  vec4 gravel(vec2 uv) {
    vec3 pebble = cells(uv, 44, 151), small = cells(uv + 0.3, 90, 157);
    float h = smoothstep(0.6, 0.1, pebble.x) * 0.6 + smoothstep(0.6, 0.1, small.x) * 0.25;
    return vec4(vec3(0.62 + pebble.z * 0.42) * (0.65 + h * 0.5), h);
  }
  vec4 asphalt(vec2 uv) {
    vec3 stone = cells(uv, 190, 163), fine = cells(uv + 0.37, 310, 167);
    float broad = fbm(uv, 4, 5, 173), h = smoothstep(0.62, 0.12, stone.x) * 0.55 + smoothstep(0.6, 0.1, fine.x) * 0.25;
    vec2 warp = uv + (vec2(fbm(uv, 7, 4, 179), fbm(uv, 7, 4, 181)) - 0.5) * 0.16;
    vec3 crazed = cells(warp, 5, 191);
    float crack = smoothstep(0.022, 0.0, crazed.y - crazed.x) * smoothstep(0.52, 0.66, fbm(uv, 3, 3, 193));
    vec3 col = vec3(0.70 + broad * 0.34) * (0.80 + stone.z * 0.34 * h + h * 0.16);
    // The stones are rolled in flat. Standing out further, they look like leather.
    return vec4(col * (1.0 - crack * 0.55), h * 0.42 * (1.0 - crack) + broad * 0.10);
  }
  vec4 slabs(vec2 uv) {
    vec2 p = uv * vec2(4.0, 4.0);
    p.x += mod(floor(p.y), 2.0) * 0.5;
    vec2 f = fract(p), id = hash2(ivec2(int(floor(p.x)) % 4, int(floor(p.y))), 4, 197), edge = min(f, 1.0 - f) * 0.8;
    float slab = smoothstep(0.004, 0.012, min(edge.x, edge.y)), wear = fbm(uv, 9, 5, 199), pit = fbm(uv, 120, 2, 211), gum = smoothstep(0.10, 0.06, cells(uv, 16, 223).x) * step(0.86, cells(uv, 16, 223).z);
    vec3 col = vec3(0.86 + id.x * 0.12 + (wear - 0.5) * 0.24) * (0.92 + pit * 0.16);
    return vec4(mix(col * 0.55, col, slab) * (1.0 - gum * 0.25), slab * (0.62 + id.y * 0.06) + pit * 0.08);
  }
  // Boards of a floor, end to end, each cut from its own part of the tree.
  vec4 parquet(vec2 uv) {
    float row = uv.x * 12.0, f = fract(row);
    int id = int(floor(row));
    vec2 h = hash2(ivec2(id, 0), 12, 227);
    float along = uv.y * 2.0 + h.x * 2.0, end = fract(along), part = hash2(ivec2(id, int(floor(along)) % 2), 12, 229).x;
    vec2 cut = vec2(uv.x + part * 0.37, end * 0.035 + part * 0.6);
    float rings = fbm(cut, 40, 5, 233), pore = fbm(vec2(uv.x + part, end * 0.05 + h.y), 160, 2, 239);
    float gap = smoothstep(0.0, 0.03, min(f, 1.0 - f)) * smoothstep(0.0, 0.004, min(end, 1.0 - end));
    float tone = (0.80 + part * 0.26) * (0.80 + rings * 0.40) * (0.95 + pore * 0.10);
    return vec4(vec3(tone, tone * mix(0.97, 1.02, part), tone * mix(0.92, 1.04, part)) * mix(0.45, 1.0, gap), gap * (0.72 + rings * 0.14));
  }
  // Threads that go over and under each other.
  vec4 cloth(vec2 uv) {
    vec2 p = uv * 64.0;
    ivec2 id = ivec2(floor(p));
    vec2 f = fract(p) - 0.5;
    bool over = (id.x + id.y) % 2 == 0;
    float thread = over ? 1.0 - f.x * f.x * 3.4 : 1.0 - f.y * f.y * 3.4, dip = over ? f.y : f.x;
    float h = thread * (1.0 - dip * dip * 1.6), tone = hash2(id, 64, 241).x, fuzz = fbm(uv, 24, 3, 251);
    return vec4(vec3((0.70 + h * 0.30) * (0.93 + tone * 0.10) * (0.90 + fuzz * 0.18)), 0.2 + h * 0.6);
  }
  vec4 tile(vec2 uv) {
    vec2 p = uv * 6.0, f = fract(p), edge = min(f, 1.0 - f) * 0.2;
    vec2 h = hash2(ivec2(floor(p)), 6, 257);
    float face = smoothstep(0.0025, 0.0055, min(edge.x, edge.y)), cloud = fbm(uv + h.x, 8, 3, 263);
    return vec4(mix(vec3(0.70, 0.69, 0.66), vec3(0.94 + h.y * 0.06 + (cloud - 0.5) * 0.05), face), face * 0.8);
  }
  // Planed wood in one piece, for furniture.
  vec4 wood(vec2 uv) {
    float bend = fbm(vec2(uv.x, uv.y), 3, 3, 269) * 0.05, rings = fbm(vec2(uv.x + bend, uv.y * 0.0 + floor(uv.y) + bend * 0.6), 26, 4, 271);
    float grain = fbm(vec2(uv.x * 3.0 + bend, back(uv.y) * 0.25), 36, 4, 277), pore = fbm(vec2(uv.x * 4.0, back(uv.y) * 0.5), 64, 2, 281);
    float tone = 0.80 + rings * 0.22 + grain * 0.20 - smoothstep(0.62, 0.80, pore) * 0.10;
    return vec4(tone, tone * 0.985, tone * 0.96, 0.6 + grain * 0.1);
  }
  // Limestone that was cut and tooled by hand: fine grain, small pits, and traces of the chisel.
  vec4 dressed(vec2 uv) {
    float broad = fbm(uv, 4, 5, 283), grain = fbm(uv, 110, 3, 293), lean = uv.x * 0.6 + uv.y + fbm(uv, 7, 3, 307) * 0.05;
    float chisel = sin(lean * 6.28318 * 90.0) * smoothstep(0.42, 0.62, fbm(uv, 9, 3, 311));
    vec3 hollow = cells(uv, 64, 313);
    float pit = smoothstep(0.22, 0.10, hollow.x) * step(0.80, hollow.z);
    float tone = 0.86 + broad * 0.16 + (grain - 0.5) * 0.12 + chisel * 0.018 - pit * 0.22;
    return vec4(tone, tone * mix(0.985, 1.0, broad), tone * mix(0.95, 1.0, broad), 0.55 + (grain - 0.5) * 0.22 + chisel * 0.06 - pit * 0.35);
  }
  vec4 surface(int layer, vec2 uv) {
    if (layer == 0) return plain(uv);
    if (layer == 1) return plaster(uv);
    if (layer == 2) return brick(uv);
    if (layer == 3) return siding(uv);
    if (layer == 4) return stone(uv);
    if (layer == 5) return concrete(uv);
    if (layer == 6) return tiles(uv);
    if (layer == 7) return slate(uv);
    if (layer == 8) return seam(uv);
    if (layer == 9) return planks(uv);
    if (layer == 10) return gravel(uv);
    if (layer == 11) return vec4(1.0, 1.0, 1.0, 0.6);
    if (layer == 12) return asphalt(uv);
    if (layer == 13) return slabs(uv);
    if (layer == 14) return parquet(uv);
    if (layer == 15) return cloth(uv);
    if (layer == 16) return tile(uv);
    if (layer == 17) return wood(uv);
    return dressed(uv);
  }
`;

const RELIEF = [0.004, 0.012, 0.022, 0.028, 0.05, 0.010, 0.075, 0.035, 0.022, 0.022, 0.05, 0.0, 0.004, 0.014, 0.003, 0.0016, 0.003, 0.0012, 0.005];
const ROUGHNESS = [0.62, 0.95, 0.95, 0.72, 0.97, 0.90, 0.86, 0.80, 0.48, 0.84, 0.98, 0.24, 0.93, 0.86, 0.42, 0.96, 0.22, 0.50, 0.88];

export function createWallTextures(renderer: THREE.WebGLRenderer, size: number, only?: Wall): SurfaceTextures {
  return drawSurfaces(renderer, size, { layers: LAYERS, relief: RELIEF, roughness: ROUGHNESS }, only && WALLS.indexOf(only));
}
