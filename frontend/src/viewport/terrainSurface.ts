import * as THREE from "three";
import type { Preview } from "../types";
import { BANK_REACH, fallenUnder, groundUse } from "./groundUse";
import { RIVERSIDE } from "./surroundings";
import { MASSIF, MASSIF_METRES, SURFACE_METRES, type GroundTextures } from "./groundTextures";
import { canvasOf } from "./picture";
import { rocksOf } from "./scenery/rockPlaces";
import { GrassPaint } from "./grassPaint";
import { SEAM_M, landsOf } from "./lands";
import type { Quality } from "./quality";
import { WET_GLSL, type MirrorUniforms } from "./reflections";
import { RINGS_GLSL } from "./weather";
import { hasSeaSurface } from "./water";

interface Look {
  /** What covers level ground: 0 grass, 3 sand, 6 paving. */
  base: number;
  /** Colour multipliers for grass, soil, rock, sand, snow, litter and paving. */
  tints: string[];
  /** How much level ground is bare soil, from 0 to 1. */
  bare: number;
  /** How clearly cliffs show level bands of rock, from 0 to 1. */
  layers: number;
}

const PLAIN = ["#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#ffffff"];

/** The ground cover that suits a theme and a landform. */
export function groundLook(theme: string, preset: string): Look {
  if (theme === "cyberpunk" || theme === "industrial") return { base: 6, bare: 0, layers: 0.2, tints: PLAIN };
  if (preset === "canyon" || preset === "plateau") {
    return { base: 3, bare: 0.5, layers: 1, tints: ["#e8d79a", "#ffc79a", "#ffb48a", "#ffc79c", "#ffffff", "#f0c89a", "#ffffff"] };
  }
  if (theme === "post_apocalyptic") {
    return { base: 0, bare: 0.75, layers: 0.4, tints: ["#d9c79a", "#d8cdbf", "#ddd6cc", "#d9cfc0", "#e6e4e0", "#d0c4b2", "#e0dcd4"] };
  }
  if (theme === "fantasy") {
    return { base: 0, bare: 0.25, layers: 0.3, tints: ["#b9e6d6", "#d9c9e6", "#cfc8ee", "#efe2ee", "#eef0ff", "#d6c2dc", "#e2dcf0"] };
  }
  // Fresh green, a little more so by the sea.
  return { base: 0, bare: 0.22, layers: 0.3, tints: [theme === "coastal" ? "#d6ffcf" : "#deffd9", ...PLAIN.slice(1)] };
}

/** Whether rivers here run cold: no beaches, and snow on high ground. */
const isCold = (preset: string) => !["island", "coastal", "lake", "flat", "canyon", "plateau"].includes(preset);

interface Kind { look: Look; cold: boolean; theme: string; preset: string }

/** The kinds of land in a world, its own first, and which one each of its floors is. A floor of the world's own kind needs no line. */
export function groundKinds(preview: Pick<Preview, "theme" | "terrain" | "floors">): { kinds: Kind[]; floors: Array<[x: number, z: number, half: number, kind: number]> } {
  const kinds: Kind[] = [], names: string[] = [], floors: Array<[number, number, number, number]> = [];
  landsOf(preview).forEach((land, index) => {
    const kind = { look: groundLook(land.theme, land.preset), cold: isCold(land.preset) }, name = JSON.stringify(kind);
    let at = names.indexOf(name);
    if (at < 0) at = kinds.length < KINDS ? names.push(name) && kinds.push({ ...kind, theme: land.theme, preset: land.preset }) - 1 : 0;
    const floor = preview.floors?.[index - 1];
    if (floor && at > 0 && floors.length < FLOORS) floors.push([floor.x, floor.z, floor.size_m / 2, at]);
  });
  return { kinds, floors };
}

const VERTEX = `varying vec3 vGroundAt;
varying vec3 vGroundUp;
`;

/** The most lakes, kinds of land and floors that the ground's shader knows. */
const LAKES = 16, FLOORS = 32;
export const KINDS = 5;

export const GROUND_NOISE = /* glsl */ `
  float groundHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float groundNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(groundHash(i), groundHash(i + vec2(1, 0)), f.x),
               mix(groundHash(i + vec2(0, 1)), groundHash(i + vec2(1, 1)), f.x), f.y);
  }
`;

/** How the ground varies from one part of a field to the next, and from one step to the next. */
export const GROUND_VARIES = /* glsl */ `
  float groundBroad(vec2 at) { return groundNoise(at * 0.011) * 0.6 + groundNoise(at * 0.034 + 7.0) * 0.4; }
  float groundLocal(vec2 at) { return groundNoise(at * 0.12 + 3.0) * 0.55 + groundNoise(at * 0.41 + 9.0) * 0.45; }
`;

export const GROUND_MEADOW = /* glsl */ `
  // Meadows run from cool dark green to warm light green.
  vec3 groundMeadow(float broad, float local) {
    return mix(vec3(0.84, 0.93, 0.80), vec3(1.16, 1.07, 0.92), smoothstep(0.25, 0.75, broad * 0.7 + local * 0.3));
  }
`;

/** What grows or lies where. The terrain draws it, and plants and stones follow it. */
export const GROUND_RULES = /* glsl */ `
  #define LAKES ${LAKES}
  #define KINDS ${KINDS}
  #define FLOORS ${FLOORS}
  uniform sampler2D groundMasks, groundWear;
  // Each lake: centre x and z, radius, level, and the area it can't leave as west, north, east and south.
  uniform vec4 groundLakes[LAKES], groundLakeAreas[LAKES];
  uniform int groundLakeCount;
  uniform float groundSize, groundCell, groundWater, groundSnowLine, groundWoods, groundFresh;
  uniform vec4 groundEdge;
  // What each kind of land here is like: how bare, how layered its cliffs are, how wide its rivers' beaches, and what covers level ground.
  // The first is the world's own. Floors that were brought in have theirs.
  uniform vec4 groundKinds[KINDS];
  uniform vec4 groundFloors[FLOORS]; // centre x and z, half its size, which kind
  uniform int groundFloorCount;

  ${GROUND_NOISE}
  ${GROUND_VARIES}
  // The grass that somebody chose for this spot: its colour and how much that counts, and how tall, thick, dry and flowery it is.
  uniform highp sampler2DArray groundGrass;
  uniform float groundGrown;
  void groundGrassAt(vec2 at, out vec4 colour, out vec4 grows) {
    // The rim of a brush stroke wanders a little, as grass does.
    vec2 spot = at + (vec2(groundNoise(at * 0.7), groundNoise(at * 0.7 + 40.0)) - 0.5) * 1.8, uv = clamp(spot / groundSize + 0.5, 0.0, 1.0);
    colour = textureLod(groundGrass, vec3(uv, 0.0), 0.0);
    grows = textureLod(groundGrass, vec3(uv, 1.0), 0.0) * vec4(3.0, 2.0, 2.0, 3.0) - vec4(0.0, 0.0, 1.0, 0.0);
  }
  // The lake at this spot: its centre, radius and level. No lake has no radius.
  vec4 groundLakeAt(vec2 at) {
    vec4 found = vec4(0.0);
    for (int i = 0; i < LAKES; i++) {
      if (i >= groundLakeCount) break;
      vec4 lake = groundLakes[i], area = groundLakeAreas[i];
      if (distance(at, lake.xy) < lake.z && all(greaterThan(at, area.xy)) && all(lessThan(at, area.zw)) && (found.z == 0.0 || lake.w > found.w)) found = lake;
    }
    return found;
  }
  // How much of the ground is grass, soil, rock, sand, snow, litter and paving.
  // How high the water stands at this spot. A lake's level counts only at the lake.
  float groundWaterAt(vec2 at) {
    vec4 lake = groundLakeAt(at);
    return lake.z > 0.0 ? max(groundWater, lake.w) : groundWater;
  }
  // How much of each kind of land this spot is, and what follows from that. The line between two of them wanders.
  float groundShares[KINDS], groundBare, groundLayers, groundShore, groundPaved, groundSandy;
  void groundKindAt(vec2 at, float slope) {
    float left = 1.0;
    for (int k = 0; k < KINDS; k++) groundShares[k] = 0.0;
    if (groundFloorCount > 0) {
      float wander = (groundNoise(at * 0.021 + 60.0) * 0.6 + groundNoise(at * 0.063 + 17.0) * 0.3 + groundNoise(at * 0.35) * 0.1 - 0.5) * 62.0;
      for (int i = 0; i < FLOORS; i++) {
        if (i >= groundFloorCount) break;
        vec2 gap = groundFloors[i].z - abs(at - groundFloors[i].xy);
        int kind = int(groundFloors[i].w);
        // Sand runs out further over the land around it than grass does, here more and there less.
        float drift = 0.0;
        for (int k = 1; k < KINDS; k++) if (k == kind && groundKinds[k].w > 2.5 && groundKinds[k].w < 3.5) drift = 34.0 + (groundNoise(at * 0.009 + 23.0) - 0.5) * 100.0;
        float share = left * smoothstep(-13.0, 13.0, min(gap.x, gap.y) - (${SEAM_M.toFixed(1)}) + wander + slope + drift);
        for (int k = 1; k < KINDS; k++) if (k == kind) groundShares[k] += share;
        left -= share;
      }
    }
    groundShares[0] = left;
    if (left > 0.999) {
      // Most ground is of one kind, and pays for no more than that.
      vec4 own = groundKinds[0];
      groundBare = own.x; groundLayers = own.y; groundShore = own.z;
      groundPaved = float(own.w > 5.5); groundSandy = float(own.w > 2.5 && own.w < 3.5);
      return;
    }
    groundBare = groundLayers = groundShore = groundPaved = groundSandy = 0.0;
    for (int k = 0; k < KINDS; k++) {
      float share = groundShares[k];
      if (share <= 0.0) continue;
      vec4 kind = groundKinds[k];
      groundBare += share * kind.x; groundLayers += share * kind.y; groundShore += share * kind.z;
      groundPaved += share * float(kind.w > 5.5); groundSandy += share * float(kind.w > 2.5 && kind.w < 3.5);
    }
  }
  // How near a river of the scenery is, from 0 to 16. Only the ground itself knows it.
  float groundSide = 0.0;
  // Metres from a river's edge, below 0 in the river.
  float groundBank(float mark) { return (mark - 0.5) * ${(BANK_REACH * 2).toFixed(1)}; }
  void groundWeights(vec3 at, vec3 up, out float weight[7], out float broad, out float local, out float beyond, out float woods) {
    // A steep side of a floor is its own rock, all the way down to the land around it.
    groundKindAt(at.xz, smoothstep(0.015, 0.09, 1.0 - up.y) * 85.0);
    broad = groundBroad(at.xz); local = groundLocal(at.xz);
    vec2 plan = at.xz / groundSize + 0.5;
    beyond = max(max(abs(at.x), abs(at.z)) / groundSize - 0.5, 0.0);
    // Far hills are drawn with few points, which rounds off how steep they are.
    float steep = (1.0 - up.y) * (1.0 + 0.8 * smoothstep(0.3, 2.0, beyond));
    vec2 shift = (vec2(groundNoise(at.xz * 0.17), groundNoise(at.zx * 0.17 + 5.0)) - 0.5) * (groundCell / groundSize + beyond * 0.7);
    vec4 mask = texture2D(groundMasks, plan + shift);
    vec4 wear = texture2D(groundWear, plan);
    // Past the edge there are no masks: the land's height and slope decide what covers it.
    float range = groundNoise(at.xz * 0.0031 + 11.0) * 0.5 + broad * 0.5, crag = groundNoise(at.xz * 0.019) * 0.55 + groundNoise(at.xz * 0.067 + 4.0) * 0.45;
    float climb = at.y / groundSnowLine + (range - 0.5) * 0.5 + (crag - 0.5) * 0.35;
    vec4 wild = vec4(groundEdge.r, 0.0, smoothstep(0.62, 1.0, climb) * 1.2, smoothstep(1.2, 1.85, climb));
    wild.g = smoothstep(4.5, 1.0, at.y - groundWaterAt(at.xz));
    mask = mix(mask, wild, smoothstep(0.0, 0.16, beyond));
    wear = mix(wear, vec4(0.0, 0.0, 0.0, 1.0), smoothstep(0.0, 0.012, beyond));
    if (beyond > 0.0) wear.a = min(wear.a, 1.0 - groundSide / 16.0);
    // A river's bed is sand and its banks are bare soil, both with an uneven edge.
    float bank = groundBank(wear.a);
    mask.g = mix(smoothstep(0.7, -0.5, bank - groundShore + (local - 0.5) * 3.2), mask.g, smoothstep(5.0, 7.5, bank));
    wear.g = max(wear.g, smoothstep(2.4, 0.4, bank + (groundNoise(at.xz * 0.11 + 50.0) - 0.45) * 5.0) * step(bank, 7.9));
    woods = groundWoods * smoothstep(0.02, 0.35, beyond) * smoothstep(0.40, 0.56, groundNoise(at.xz * 0.0052 + 31.0) * 0.6 + broad * 0.4);

    for (int i = 0; i < 7; i++) weight[i] = 0.0;
    float cliff = max(smoothstep(0.55, 0.95, mask.b + (local - 0.5) * 0.5) * 0.8, smoothstep(0.17, 0.33, steep + (local - 0.5) * 0.10));
    cliff = mix(cliff, smoothstep(0.25, 0.4, steep), groundPaved);
    float rest = 1.0 - cliff;
    weight[2] = cliff;
    float snow = smoothstep(0.30, 0.55, mask.a + (local - 0.5) * 0.35) * (1.0 - smoothstep(0.30, 0.46, steep + (local - 0.5) * 0.12));
    // Fresh snow lies on what faces up, first in patches.
    snow = max(snow, smoothstep(1.2 - groundFresh * 1.2, 1.5 - groundFresh * 1.2, up.y * 0.62 + local * 0.45 + broad * 0.12) * smoothstep(0.42, 0.68, up.y));
    weight[2] *= 1.0 - snow;
    weight[4] = snow;
    rest *= 1.0 - snow;
    float sand = smoothstep(0.30, 0.62, mask.g + (local - 0.5) * 0.45);
    weight[3] = rest * sand;
    rest *= 1.0 - sand;
    float bare = smoothstep(0.84 - groundBare * 0.45, 1.16 - groundBare * 0.45, local * 0.5 + broad * 0.5 + steep * 0.9) * 0.85;
    bare = max(bare, smoothstep(0.25, 0.75, wear.g + (local - 0.5) * 0.7)) * (1.0 - groundPaved);
    float litter = smoothstep(0.30, 0.95, wear.r * 0.9 + (local - 0.5) * 0.9) * 0.8 * (1.0 - groundPaved);
    weight[5] = rest * litter;
    rest *= 1.0 - litter;
    weight[1] = rest * bare;
    rest *= 1.0 - bare;
    float tuft = smoothstep(0.52, 0.72, local * 0.6 + broad * 0.4) * mask.r;
    weight[3] += rest * groundSandy * (1.0 - tuft);
    weight[6] = rest * groundPaved;
    weight[0] = rest * (1.0 - groundPaved - groundSandy * (1.0 - tuft));
  }
  // Moss likes shade and damp: patches of it under trees, more of them where the ground falls away from the sun.
  float groundMoss(vec2 at, vec3 up, float shade) {
    if (shade < 0.05) return 0.0;
    float patches = groundNoise(at * 0.38 + 70.0) * 0.62 + groundNoise(at * 1.5 + 21.0) * 0.38;
    return smoothstep(0.15, 0.6, shade) * smoothstep(0.56, 0.68, patches + clamp(-up.z * 0.45, -0.10, 0.12) + smoothstep(0.5, 1.0, shade) * 0.04);
  }
  ${GROUND_MEADOW}
`;

/** Colour, bumps and finish of every ground surface at any place in the world, for materials that lie on it. */
export const GROUND_SURFACES = /* glsl */ `
  precision highp sampler2DArray;
  ${GROUND_RULES}
  uniform sampler2DArray groundColour, groundShape;
  uniform vec3 groundTints[KINDS * 7];
  uniform float groundRain;
  ${RINGS_GLSL}
  uniform float groundAsMap, groundFaint;
  uniform vec3 groundReach; // the lowest and the highest ground, and how far apart lines of the same height are
  // Colours by height, as on a map, with a line every few metres and a thicker one every fifth.
  vec3 groundByHeight(float y) {
    float t = clamp((y - groundReach.x) / max(0.01, groundReach.y - groundReach.x), 0.0, 1.0);
    vec3 tint = mix(vec3(0.10, 0.27, 0.12), vec3(0.42, 0.50, 0.17), smoothstep(0.0, 0.3, t));
    tint = mix(tint, vec3(0.62, 0.42, 0.18), smoothstep(0.3, 0.55, t));
    tint = mix(tint, vec3(0.33, 0.17, 0.10), smoothstep(0.55, 0.8, t));
    tint = mix(tint, vec3(0.90), smoothstep(0.82, 1.0, t));
    float lines = y / groundReach.z, wide = max(1e-4, fwidth(lines)), off = abs(fract(lines + 0.5) - 0.5) / wide;
    float major = abs(fract(lines / 5.0 + 0.5) - 0.5) * 5.0 / wide;
    float ink = max((1.0 - smoothstep(0.4, 1.4, off)) * 0.45, (1.0 - smoothstep(0.9, 2.2, major)) * 0.75) * (1.0 - smoothstep(0.35, 0.8, wide));
    return tint * tint * (1.0 - ink);
  }
  // Seen from outside, the land past the world's edge is only there to show where the world lies.
  vec3 groundPastEdge(vec3 colour, vec2 at) {
    float past = max(abs(at.x), abs(at.y)) - groundSize * 0.5, line = groundSize * 0.004;
    colour = mix(colour, vec3(0.06) + dot(colour, vec3(0.2126, 0.7152, 0.0722)) * 0.5, step(0.0, past) * 0.85);
    return colour + vec3(0.5) * smoothstep(line, line * 0.4, abs(past));
  }
  varying vec3 vGroundAt;
  varying vec3 vGroundUp;
  #ifdef GROUND_RIVERS
  varying float vGroundRiver;
  #endif
  const float GROUND_METRES[8] = float[8](${[...SURFACE_METRES, MASSIF_METRES].map((metres) => metres.toFixed(2)).join(", ")});
  float groundRough = 1.0, groundShade = 1.0, groundGloss = 0.0, groundPool = 0.0, groundVast = 0.0, groundFar = 0.0;
  vec3 groundNormal = vec3(0.0, 1.0, 0.0);
  // A surface's colour here, between the kinds of land that meet.
  vec3 groundTint(int layer) {
    if (groundShares[0] > 0.999) return groundTints[layer];
    vec3 tint = groundTints[layer] * groundShares[0];
    for (int k = 1; k < KINDS; k++) if (groundShares[k] > 0.0) tint += groundTints[k * 7 + layer] * groundShares[k];
    return tint;
  }
  // One surface at one place: its colour and height, and its bumps, roughness and shade.
  void groundTap(int layer, vec2 at, vec2 dx, vec2 dy, out vec4 colour, out vec4 shape) {
    float metres = GROUND_METRES[layer];
    colour = textureGrad(groundColour, vec3(at / metres, float(layer)), dx / metres, dy / metres);
    shape = textureGrad(groundShape, vec3(at / metres, float(layer)), dx / metres, dy / metres);
    shape.xy = shape.xy * 2.0 - 1.0;
  }
  void groundFlat(int layer, vec3 at, vec3 dx, vec3 dy, float far, float patchwork, out vec4 colour, out vec3 bump, out vec2 finish) {
    vec4 shape;
    groundTap(layer, at.xz, dx.xz, dy.xz, colour, shape);
    #ifdef GROUND_DETAILED
      // A turned copy in random patches hides the tiles near you, a larger one hides them far away.
      const mat2 turn = mat2(0.8021, -0.5972, 0.5972, 0.8021);
      vec4 other, otherShape;
      groundTap(layer, turn * at.xz * 0.87 + 3.7, turn * dx.xz * 0.87, turn * dy.xz * 0.87, other, otherShape);
      otherShape.xy = otherShape.xy * turn;
      colour = mix(colour, other, patchwork);
      shape = mix(shape, otherShape, patchwork);
      groundTap(layer, at.xz * 0.13, dx.xz * 0.13, dy.xz * 0.13, other, otherShape);
      colour.rgb = mix(colour.rgb, other.rgb, far * 0.65);
      shape.xy = mix(shape.xy, otherShape.xy, far * 0.8);
    #endif
    // From high up even the larger copy shows as a grid, so only its own colour is left of it.
    if (groundVast > 0.0) {
      colour.rgb = mix(colour.rgb, textureLod(groundColour, vec3(0.5, 0.5, float(layer)), 12.0).rgb, groundVast * 0.9);
      shape.xy *= 1.0 - groundVast * 0.8;
    }
    bump = vec3(shape.x, 0.0, shape.y);
    finish = shape.zw;
  }
  void groundSteep(int layer, vec3 at, vec3 dx, vec3 dy, vec3 up, float far, out vec4 colour, out vec3 bump, out vec2 finish) {
    #ifdef GROUND_DETAILED
      vec3 side = pow(abs(up), vec3(5.0));
      side /= side.x + side.y + side.z;
      vec4 cx, cy, cz, sx, sy, sz;
      groundTap(layer, at.zy, dx.zy, dy.zy, cx, sx);
      groundTap(layer, at.xz, dx.xz, dy.xz, cy, sy);
      groundTap(layer, at.xy, dx.xy, dy.xy, cz, sz);
      colour = cx * side.x + cy * side.y + cz * side.z;
      vec4 shape = sx * side.x + sy * side.y + sz * side.z;
      bump = vec3(0.0, sx.y, sx.x) * side.x + vec3(sy.x, 0.0, sy.y) * side.y + vec3(sz.x, sz.y, 0.0) * side.z;
      // Broad faces and ledges, seen from far away.
      groundTap(${MASSIF}, at.zy * 0.16, dx.zy * 0.16, dy.zy * 0.16, cx, sx);
      groundTap(${MASSIF}, at.xz * 0.16, dx.xz * 0.16, dy.xz * 0.16, cy, sy);
      groundTap(${MASSIF}, at.xy * 0.16, dx.xy * 0.16, dy.xy * 0.16, cz, sz);
      vec4 broad = cx * side.x + cy * side.y + cz * side.z;
      // Close by this copy is only soft patches, because each of its points is as wide as a hand.
      float stands = smoothstep(3.0, 20.0, groundFar);
      colour.rgb = mix(colour.rgb, broad.rgb, mix(0.14, 0.35, stands) + far * 0.35);
      bump += (vec3(0.0, sx.y, sx.x) * side.x + vec3(sy.x, 0.0, sy.y) * side.y + vec3(sz.x, sz.y, 0.0) * side.z) * mix(0.22, 0.9, stands);
      finish = shape.zw;
      // A mountain seen from across the valley: gullies that run down its faces, buttresses between them, and broken ground on top.
      // Without them a cliff would be as smooth as plaster from there.
      float massive = smoothstep(25.0, 140.0, groundFar);
      if (massive > 0.0) {
        const vec2 fall = vec2(0.046, 0.017);
        groundTap(${MASSIF}, at.zy * fall, dx.zy * fall, dy.zy * fall, cx, sx);
        groundTap(${MASSIF}, at.xz * 0.034, dx.xz * 0.034, dy.xz * 0.034, cy, sy);
        groundTap(${MASSIF}, at.xy * fall, dx.xy * fall, dy.xy * fall, cz, sz);
        vec4 mass = cx * side.x + cy * side.y + cz * side.z;
        float deep = mass.a + 0.35 * (broad.a - 0.5);
        colour.rgb *= mix(1.0, mix(0.40, 1.16, smoothstep(0.14, 0.72, deep)), massive);
        bump = bump * (1.0 - 0.35 * massive) + (vec3(0.0, sx.y * 0.5, sx.x) * side.x + vec3(sy.x, 0.0, sy.y) * side.y + vec3(sz.x, sz.y * 0.5, 0.0) * side.z) * 2.7 * massive;
      }
    #else
      groundFlat(layer, at, dx, dy, far, 0.0, colour, bump, finish);
    #endif
  }
  float groundDrifts(vec2 at) {
    vec2 wind = mat2(0.80, -0.60, 0.60, 0.80) * at;
    wind.x += groundNoise(at * 0.13) * 5.0;
    float ridge = groundNoise(wind * vec2(0.34, 0.085)), fine = groundNoise(wind * vec2(1.7, 0.42) + 11.0);
    return ridge * 0.72 + pow(fine, 1.5) * 0.24 + groundNoise(at * 5.0) * 0.04;
  }
  vec3 groundSurface(float distance) {
    vec3 at = vGroundAt, up = normalize(vGroundUp), dx = dFdx(at), dy = dFdy(at);
    float far = smoothstep(12.0, 110.0, distance), patchwork = smoothstep(0.38, 0.62, groundNoise(at.xz * 0.31 + 21.0));
    groundVast = smoothstep(80.0, 380.0, distance);
    groundFar = distance;
    float weight[7], broad, local, beyond, woods;
    #ifdef GROUND_RIVERS
    groundSide = max(0.0, vGroundRiver - ${RIVERSIDE.toFixed(1)});
    #endif
    groundWeights(at, up, weight, broad, local, beyond, woods);

    // Where two surfaces meet, the higher parts of each show through the other.
    vec4 colour; vec3 bump; vec2 finish;
    vec3 sum = vec3(0.0), bumps = vec3(0.0); vec2 finishes = vec2(0.0); float total = 0.0;
    for (int i = 0; i < 7; i++) {
      if (weight[i] < 0.02) continue;
      if (i == 2) groundSteep(i, at, dx, dy, up, far, colour, bump, finish);
      else groundFlat(i, at, dx, dy, far, patchwork, colour, bump, finish);
      float w = pow(weight[i], 1.5) * (0.12 + pow(colour.a, 2.0) * 3.0 * (1.0 - weight[i]) + weight[i]);
      vec3 shown = colour.rgb * groundTint(i);
      if (i == 0) shown *= groundMeadow(broad, local);
      if (i == 0 && groundGrown > 0.5) {
        vec4 own, grows;
        groundGrassAt(at.xz, own, grows);
        // Its own light and dark, in the chosen colour.
        vec3 plain = colour.rgb / max(textureLod(groundColour, vec3(0.5, 0.5, 0.0), 12.0).rgb, vec3(0.02));
        shown = shown * (1.0 - own.a) + own.rgb * plain * 0.80;
        vec3 straw = mix(vec3(0.62, 0.54, 0.33), own.rgb * 0.75 + 0.12, own.a) * plain;
        shown = mix(shown, straw, max(grows.z, 0.0) * 0.65);
        shown *= mix(vec3(1.0), vec3(0.86, 1.05, 0.80), max(-grows.z, 0.0) * (1.0 - own.a));
      }
      #ifdef GROUND_DETAILED
      // Wind shapes snow: long low drifts with a steep side, and hollows that only the sky lights. Flat, it would be a white sheet.
      if (i == 4) {
        float here = groundDrifts(at.xz);
        vec2 slope = vec2(groundDrifts(at.xz + vec2(0.3, 0.0)), groundDrifts(at.xz + vec2(0.0, 0.3))) - here;
        bump -= vec3(slope.x, 0.0, slope.y) * 1.15 * (1.0 - 0.6 * groundVast);
        shown *= mix(vec3(0.84, 0.89, 0.96), vec3(0.98, 0.975, 0.965), smoothstep(0.25, 0.70, here)) * (0.95 + broad * 0.06);
      }
      #endif
      // Woods on far hills: darker, cooler and rough like treetops.
      if (i == 0) shown *= mix(vec3(1.0), vec3(0.44, 0.56, 0.42) * (0.75 + 0.5 * groundNoise(at.xz * 0.16)), woods);
      if (i == 2) shown *= mix(1.0, 0.70 + 0.55 * groundNoise(vec2(at.y * 0.34 + local * 1.3 + broad * 2.0, 0.5)), groundLayers);
      sum += shown * shown * w;
      bumps += bump * w; finishes += finish * w; total += w;
    }
    sum /= total; bumps /= total; finishes /= total;
    vec4 worn = texture2D(groundWear, at.xz / groundSize + 0.5);
    #ifdef GROUND_DETAILED
    float moss = beyond > 0.0 ? 0.0 : groundMoss(at.xz, up, worn.r) * (weight[5] + weight[0] * 0.7 + weight[1]);
    if (moss > 0.01) {
      // A soft carpet: small cushions with light tips and dark gaps, and hardly a glint on it.
      vec2 fine = at.xz * 17.0;
      float tips = groundNoise(fine) * 0.55 + groundNoise(at.xz * 6.0 + 9.0) * 0.45, near = 1.0 - smoothstep(4.0, 22.0, distance);
      vec3 carpet = mix(vec3(0.022, 0.040, 0.007), vec3(0.120, 0.170, 0.030), mix(0.45, smoothstep(0.25, 0.75, tips), 0.35 + 0.65 * near)) * (0.8 + 0.4 * local);
      moss *= smoothstep(0.0, 0.35, moss + (tips - 0.5) * 0.5);
      sum = mix(sum, carpet, moss * 0.9);
      bumps = mix(bumps, vec3(tips - groundNoise(fine + vec2(0.9, 0.0)), 0.0, tips - groundNoise(fine + vec2(0.0, 0.9))) * 0.9 * near, moss);
      finishes = mix(finishes, vec2(0.98, 0.9), moss);
    }
    #endif
    sum *= 0.88 + broad * 0.24;
    float water = groundWaterAt(at.xz), wet = 1.0 - smoothstep(water + 0.05, water + 0.7 + local * 0.5, at.y);
    float riverside = beyond < 0.001 ? worn.a : 1.0 - groundSide / 16.0;
    wet = max(wet, smoothstep(0.4, -1.4, groundBank(riverside) + (local - 0.5) * 1.6));
    sum *= mix(1.0, 0.46, wet);
    // Water fills the dips of damp ground, and from afar its glints are too small to see.
    groundRough = mix(finishes.x, mix(0.36, 0.75, far), wet * 0.85);
    bumps *= 1.0 - wet * 0.6;
    groundShade = mix(finishes.y, 1.0, far * 0.6);
    bumps -= up * dot(bumps, up);
    if (groundRain > 0.01) {
      // Rain soaks what is not snow or paving, and stands in hollows of level ground.
      float bare = 1.0 - weight[4] - weight[6], soaked = groundRain * bare;
      float pool = smoothstep(0.965, 0.995, up.y) * smoothstep(0.60 - groundRain * 0.16, 0.50 - groundRain * 0.16, local * 0.6 + broad * 0.4 + weight[0] * 0.10) * smoothstep(0.35, 0.8, soaked) * (1.0 - weight[2]);
      sum *= mix(1.0, 0.44, soaked * (1.0 - weight[0] * 0.55)) * mix(1.0, 0.62, pool);
      groundRough = mix(groundRough, 0.52, soaked * 0.7);
      groundRough = mix(groundRough, 0.05, pool);
      groundShade = mix(groundShade, 1.0, pool);
      groundPool = pool;
      bumps *= 1.0 - pool * 0.97;
      vec2 rings = pool > 0.02 ? rainRings(at.xz, distance * 1.8) * pool * 0.6 : vec2(0.0);
      bumps += vec3(rings.x, 0.0, rings.y);
    }
    #ifdef WET_GROUND
      // Rain stands on paving, deepest where the ground dips a little.
      groundGloss = groundFilm * smoothstep(0.55, 0.95, weight[6]) * mix(0.55, 1.0, smoothstep(0.52, 0.38, broad));
      sum *= 1.0 - groundGloss * 0.45;
      bumps *= 1.0 - groundGloss * 0.75;
    #endif
    groundNormal = normalize(up + bumps * mix(1.0, 0.55, far));
    return sum;
  }
`;

/** What the weather leaves on the ground (weather.ts), shared by all that show it. */
export interface WeatherUniforms { groundRain: THREE.IUniform<number>; groundFresh: THREE.IUniform<number>; rainfall: THREE.IUniform<number>; rainClock: THREE.IUniform<number> }
const DRY: WeatherUniforms = { groundRain: { value: 0 }, groundFresh: { value: 0 }, rainfall: { value: 0 }, rainClock: { value: 0 } };

/** The lowest and the highest ground, and how many metres apart lines of the same height are drawn. */
export function heightRange({ terrain: { heights } }: Pick<Preview, "terrain">): [number, number, number] {
  let low = Infinity, high = -Infinity;
  for (const height of heights) { low = Math.min(low, height); high = Math.max(high, height); }
  return [low, high, [1, 2, 5, 10, 20, 25, 50].find((step) => (high - low) / step <= 24) ?? 50];
}

export interface TerrainSurface {
  material: THREE.MeshStandardMaterial;
  /** What the ground's shader reads, for others that follow the same rules. */
  uniforms: Record<string, THREE.IUniform>;
  /** Grass, sand, rock and snow at each terrain point, and what groundUse() found, 0 to 255 each. */
  cover: Uint8Array;
  use: Uint8Array;
  /** What covers this kind of land, and its colours. */
  look: Look;
  /** A picture of the ground from straight above, for programs that can't draw it themselves. */
  picture: (renderer: THREE.WebGLRenderer, ground: THREE.BufferGeometry[], side: number, reach?: number) => HTMLCanvasElement;
  /** The grass that somebody chose or painted. */
  grow: (preview: Preview) => void;
  /** Redraw what trees, roads and buildings do to the ground after an edit. */
  update: (preview: Preview) => void;
  dispose: () => void;
}

export function createTerrainSurface(
  preview: Preview, masks: Record<"grass" | "sand" | "rock" | "snow", Uint8Array | null>,
  textures: GroundTextures, quality: Quality, street?: { film: { value: number }; mirror: MirrorUniforms }, weather: WeatherUniforms = DRY,
): TerrainSurface {
  const { resolution: n, size_m: size } = preview.terrain;
  const look = groundLook(preview.theme, preview.terrain.preset), { kinds, floors } = groundKinds(preview);
  const cover = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    cover[i * 4] = masks.grass?.[i] ?? 255;
    cover[i * 4 + 1] = masks.sand?.[i] ?? 0;
    cover[i * 4 + 2] = masks.rock?.[i] ?? 0;
    cover[i * 4 + 3] = masks.snow?.[i] ?? 0;
  }
  // The average cover along the edge carries on outside.
  const rim = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) for (const at of [i, (n - 1) * n + i, i * n, i * n + n - 1]) {
    for (let c = 0; c < 4; c++) rim[c] += cover[at * 4 + c] / (n * 4 * 255);
  }
  const cold = isCold(preview.terrain.preset);
  const image = (data: Uint8Array, side: number) => {
    const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const lakes = (preview.water.bodies ?? []).filter((body) => body.kind === "lake").sort((a, b) => b.radius_m - a.radius_m).slice(0, LAKES);
  const filled = <T,>(length: number, of: (index: number) => T) => Array.from({ length }, (_, index) => of(index));
  const grass = new GrassPaint(size);
  grass.set(preview.grass);
  const maskMap = image(cover, n), wearMap = image(groundUse(preview, 512, rocksOf(preview)), 512);
  const fallen = new THREE.DataTexture(fallenUnder(preview), 1024, 1024, THREE.RGFormat);
  fallen.minFilter = fallen.magFilter = THREE.LinearFilter;
  fallen.needsUpdate = true;
  const uniforms = {
    groundColour: { value: textures.colour }, groundShape: { value: textures.shape },
    groundGrass: grass.groundGrass, groundGrown: grass.groundGrown,
    groundMasks: { value: maskMap }, groundWear: { value: wearMap }, groundFallen: { value: fallen },
    groundTints: { value: filled(KINDS, (kind) => (kinds[kind] ?? kinds[0]).look.tints).flat().map((tint) => {
      const shade = new THREE.Color().setStyle(tint, THREE.LinearSRGBColorSpace);
      return new THREE.Vector3(shade.r, shade.g, shade.b);
    }) },
    // Warm rivers have beaches.
    groundKinds: { value: filled(KINDS, (index) => {
      const kind = kinds[index] ?? kinds[0];
      return new THREE.Vector4(kind.look.bare, kind.look.layers, kind.cold ? -1.6 : 1.2, kind.look.base);
    }) },
    groundFloors: { value: filled(FLOORS, (index) => new THREE.Vector4(...(floors[index] ?? [0, 0, 0, 0]))) },
    groundFloorCount: { value: floors.length },
    groundSize: { value: size }, groundCell: { value: size / (n - 1) },
    // The same snow line as the terrain engine's own.
    groundSnowLine: { value: cold ? Math.max(180, preview.terrain.relief_m * 0.62) : 1e5 },
    groundWoods: { value: look.base === 0 && preview.theme !== "post_apocalyptic" ? 0.85 : 0 },
    groundEdge: { value: new THREE.Vector4(...rim) },
    groundWater: { value: hasSeaSurface(preview.water) ? preview.water.level_m : -1e5 },
    groundAsMap: { value: 0 }, groundFaint: { value: 0 }, groundReach: { value: new THREE.Vector3(...heightRange(preview)) },
    groundLakes: { value: filled(LAKES, (index) => (lakes[index]
      ? new THREE.Vector4(...lakes[index].center, lakes[index].radius_m, lakes[index].level_m) : new THREE.Vector4())) },
    groundLakeAreas: { value: filled(LAKES, (index) => new THREE.Vector4(...(lakes[index]?.area ?? [-1e5, -1e5, 1e5, 1e5]))) },
    groundLakeCount: { value: lakes.length },
  };
  Object.assign(uniforms, weather);
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), wet = Boolean(street) && look.base === 6 && quality.detailedGround;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, wet ? { ...street!.mirror, groundFilm: street!.film } : {});
    shader.vertexShader = `${VERTEX}attribute float riverside;\nvarying float vGroundRiver;\n` + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vGroundRiver = riverside;
      vGroundAt = (modelMatrix * vec4(position, 1.0)).xyz;
      vGroundUp = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = "#define OWN_WEATHER\n#define GROUND_RIVERS\n" + (quality.detailedGround ? "#define GROUND_DETAILED\n" : "") + (wet ? "#define WET_GROUND\nuniform float groundFilm;\n" : "") + GROUND_SURFACES + shader.fragmentShader
      .replace("#include <common>", wet ? `#include <common>\n${WET_GLSL}` : "#include <common>")
      .replace("#include <opaque_fragment>", wet ? `
        if (groundGloss > 0.01) outgoingLight = wetStreet(outgoingLight, getIBLRadiance(geometryViewDir, normal, 0.25), vGroundAt, groundNormal, groundGloss);
        #include <opaque_fragment>` : "#include <opaque_fragment>")
      .replace("#include <map_fragment>", `diffuseColor.rgb *= groundSurface(length(vViewPosition));
        if (groundAsMap > 0.5) diffuseColor.rgb = groundByHeight(vGroundAt.y);
        if (groundFaint > 0.5) diffuseColor.rgb = groundPastEdge(diffuseColor.rgb, vGroundAt.xz);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = groundRough;")
      .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(groundNormal, 0.0)).xyz);")
      .replace("#include <aomap_fragment>", `
        reflectedLight.indirectDiffuse *= groundShade;
        reflectedLight.indirectSpecular *= groundShade;
        #ifdef USE_ENVMAP
          // Light from the sky is lifted to fill shade; standing water mirrors clouds, darker than that.
          reflectedLight.indirectSpecular *= mix(1.0, 0.55 / max(0.55, envMapIntensity), groundPool);
        #endif
        reflectedLight.directDiffuse *= mix(1.0, groundShade, 0.35);`);
  };
  material.customProgramCacheKey = () => `terrain-surface-${quality.detailedGround}-${wet}`;
  const picture = (renderer: THREE.WebGLRenderer, ground: THREE.BufferGeometry[], side: number, reach = size) => {
    const flat = new THREE.MeshStandardMaterial({ fog: false, toneMapped: false, side: THREE.DoubleSide });
    flat.onBeforeCompile = (shader, using) => {
      material.onBeforeCompile(shader, using);
      // The colour alone, without light, as seen from a little way off.
      shader.fragmentShader = shader.fragmentShader.replace("groundSurface(length(vViewPosition))", "groundSurface(45.0)")
        .replace("#include <opaque_fragment>", "gl_FragColor = sRGBTransferOETF(vec4(clamp(diffuseColor.rgb, 0.0, 1.0), 1.0));");
    };
    flat.customProgramCacheKey = () => `terrain-picture-${quality.detailedGround}-${wet}`;
    const scene = new THREE.Scene(), half = reach / 2, camera = new THREE.OrthographicCamera(-half, half, half, -half, 1, 20000);
    for (const piece of ground) scene.add(new THREE.Mesh(piece, flat));
    camera.up.set(0, 0, -1);
    camera.position.set(0, 10000, 0);
    camera.lookAt(0, 0, 0);
    const target = new THREE.WebGLRenderTarget(side, side), before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const canvas = canvasOf(renderer, target);
    renderer.setRenderTarget(before);
    target.dispose();
    flat.dispose();
    return canvas;
  };
  return {
    material, uniforms, picture, cover, look, use: wearMap.image.data as Uint8Array,
    grow: (next) => grass.set(next.grass),
    update: (next) => {
      (wearMap.image.data as Uint8Array).set(groundUse(next, 512, rocksOf(next)));
      wearMap.needsUpdate = true;
      (fallen.image.data as Uint8Array).set(fallenUnder(next));
      fallen.needsUpdate = true;
    },
    dispose: () => { material.dispose(); maskMap.dispose(); wearMap.dispose(); fallen.dispose(); grass.dispose(); },
  };
}
