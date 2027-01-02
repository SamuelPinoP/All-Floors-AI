import * as THREE from "three";
import type { Preview } from "../../types";
import { LITTER, TRUNK_REACH } from "../groundUse";
import { GROUND_RULES } from "../terrainSurface";
import type { LandAhead } from "./landAhead";

/** What can grow or lie on the ground. The number picks its rule below. */
export const PLANTS = { grass: 0, thatch: 1, clover: 2, stalk: 3, flower: 4, fern: 5, stone: 6, reed: 7, mushroom: 8, shell: 9, daisy: 10, dandelion: 11, poppy: 12, bellflower: 13, lavender: 14, leaf: 15, needles: 16, twig: 17, cone: 18, seedling: 19, crumb: 20, verge: 21, moss: 22 } as const;
export type Plant = keyof typeof PLANTS;

/** Parts of footpaths that the places near you know exactly: the map of what people did to the ground is too coarse for their edges. */
export const NEAR_PATHS = 40;
/** Plants that need to know where a path runs. */
const BESIDE: readonly Plant[] = ["crumb", "verge"];

/** Four random numbers for a slot. The same in the places' own pass and where plants are drawn. */
export const DICE_GLSL = /* glsl */ `
  vec4 coverRandom(vec2 id) {
    vec4 p = fract(id.xyxy * vec4(0.1031, 0.1030, 0.0973, 0.1099));
    p += dot(p, p.wzxy + 33.33);
    return fract((p.xxyz + p.yzzw) * p.zywx);
  }
`;

/** The middle of the greens that blades are drawn in (plants.ts). */
export const BLADE = ["0.49", "0.60", "0.23"];

const FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp int;
  precision highp sampler2D;
  layout(location = 0) out highp vec4 placeRoot;
  layout(location = 1) out highp vec4 placeLie;
  layout(location = 2) out highp vec4 placeKind;
  layout(location = 3) out highp vec4 placeTint;
  ${GROUND_RULES}
  ${DICE_GLSL}
  uniform sampler2D coverHeights;
  // Whose leaves fall where, and how near a trunk is (groundUse.ts).
  uniform sampler2D groundFallen;
  // Corner in metres, metres per point, and points per side of the height map.
  uniform vec3 coverMap;
  // The land around somebody who walked past the end of that map (landAhead.ts): corner, metres per point, points per side.
  uniform sampler2D coverAhead;
  uniform vec4 coverAheadMap;
  uniform ivec2 placeFirst;
  uniform int placeSide, placePlant;
  uniform float coverGap, coverSalt, coverAmount;
  // What each kind of land has of this plant, how dry its grass is and how tall.
  uniform vec3 placeKinds[KINDS];
  // Which surface's colour the plant takes: grass, or rock for stones.
  uniform vec3 groundTints[KINDS * 7];
  uniform int placeLayer;

  // Straight parts of footpaths around here, from one end to the other, and half their width.
  uniform vec4 placePaths[${NEAR_PATHS}];
  uniform float placeHalf[${NEAR_PATHS}];
  uniform int placePathCount;
  // Metres from the edge of the nearest path, below 0 on it, and which way it lies.
  vec3 pathAt(vec2 at) {
    vec3 found = vec3(99.0, 0.0, 0.0);
    for (int i = 0; i < ${NEAR_PATHS}; i++) {
      if (i >= placePathCount) break;
      vec4 part = placePaths[i];
      vec2 along = part.zw - part.xy, to = part.xy + along * clamp(dot(at - part.xy, along) / max(dot(along, along), 0.0001), 0.0, 1.0) - at;
      float off = length(to) - placeHalf[i];
      if (off < found.x) found = vec3(off, to / max(length(to), 0.001));
    }
    return found;
  }

  // The height of the very triangles the terrain is drawn with, so nothing floats or sinks.
  bool mapped(vec2 p) { vec2 g = (p - coverMap.x) / coverMap.y; return min(g.x, g.y) >= 0.0 && max(g.x, g.y) <= coverMap.z - 1.0; }
  // Whether anything says how high the ground is here.
  bool known(vec2 p) {
    vec2 g = (p - coverAheadMap.xy) / coverAheadMap.z;
    return mapped(p) || coverAheadMap.w > 0.0 && min(g.x, g.y) >= 0.0 && max(g.x, g.y) <= coverAheadMap.w - 1.0;
  }
  float coverHeight(vec2 p, out vec3 up) {
    if (coverAheadMap.w > 0.0 && !mapped(p)) {
      vec2 h = clamp((p - coverAheadMap.xy) / coverAheadMap.z, vec2(0.0), vec2(coverAheadMap.w - 1.001));
      ivec2 k = ivec2(h);
      h -= vec2(k);
      float e = texelFetch(coverAhead, k, 0).r, q = texelFetch(coverAhead, k + ivec2(1, 0), 0).r, r = texelFetch(coverAhead, k + ivec2(0, 1), 0).r, s = texelFetch(coverAhead, k + ivec2(1, 1), 0).r;
      up = normalize(vec3(-mix(q - e, s - r, h.y), coverAheadMap.z, -mix(r - e, s - q, h.x)));
      return mix(mix(e, q, h.x), mix(r, s, h.x), h.y);
    }
    vec2 g = clamp((p - coverMap.x) / coverMap.y, vec2(0.0), vec2(coverMap.z - 1.001));
    ivec2 i = ivec2(g);
    vec2 f = g - vec2(i);
    float a = texelFetch(coverHeights, i, 0).r, d = texelFetch(coverHeights, i + ivec2(1, 0), 0).r;
    float b = texelFetch(coverHeights, i + ivec2(0, 1), 0).r, c = texelFetch(coverHeights, i + ivec2(1, 1), 0).r;
    up = normalize(vec3(-mix(d - a, c - b, f.y), coverMap.y, -mix(b - a, c - d, f.x)));
    return f.x + f.y <= 1.0 ? a + f.x * (d - a) + f.y * (b - a) : c + (1.0 - f.x) * (b - c) + (1.0 - f.y) * (d - c);
  }

  // How much lower the ground is here than a step or two away, from 0 to 1. Wind leaves there what it carries.
  float hollowAt(vec2 at, float high) {
    vec3 up;
    float around = coverHeight(at + vec2(1.6, 0.0), up) + coverHeight(at - vec2(1.6, 0.0), up) + coverHeight(at + vec2(0.0, 1.6), up) + coverHeight(at - vec2(0.0, 1.6), up);
    return clamp((around * 0.25 - high) * 9.0, 0.0, 1.0);
  }
  // Metres from the nearest trunk, as far as TRUNK_REACH.
  float trunkAway(vec2 at) { return (1.0 - texture2D(groundFallen, at / groundSize + 0.5).g) * ${TRUNK_REACH.toFixed(1)}; }

  // Grass grows in bunches: every tuft belongs to the nearest one, and shares its height, lean and tone.
  vec4 bunch(vec2 at, float metres) {
    vec2 p = at / metres, home = floor(p);
    float nearest = 9.0; vec2 owner = home;
    for (int x = -1; x <= 1; x++) for (int z = -1; z <= 1; z++) {
      vec2 cell = home + vec2(x, z), middle = cell + coverRandom(cell * 1.31 + 7.0).xy;
      float gap = distance(p, middle);
      if (gap < nearest) { nearest = gap; owner = cell; }
    }
    return vec4(coverRandom(owner * 2.17 + 3.0).xyz, nearest);
  }

  void main() {
    // Slots keep their place in the picture while the camera moves, so only their ids are worked out from it.
    ivec2 spot = ivec2(gl_FragCoord.xy), cell = placeFirst + (spot - placeFirst + placeSide * 1024) % placeSide;
    vec2 id = vec2(cell);
    vec4 roll = coverRandom(id + coverSalt);
    vec2 at = (id + roll.xy) * coverGap;
    vec3 up; vec3 root = vec3(at.x, coverHeight(at, up), at.y);
    float w[7], broad, local, beyond, woods;
    groundWeights(root, up, w, broad, local, beyond, woods);
    float taken = texture2D(groundWear, at / groundSize + 0.5).b * step(beyond, 0.0);
    float room = known(at) ? (1.0 - smoothstep(0.08, 0.5, taken)) * smoothstep(0.1, 0.5, root.y - groundWaterAt(at)) : 0.0;
    float share = 0.0;
    vec4 kind = vec4(0.0);
    vec3 likes = vec3(0.0), tint = vec3(0.0);
    for (int k = 0; k < KINDS; k++) { likes += placeKinds[k] * groundShares[k]; tint += groundTints[k * 7 + placeLayer] * groundShares[k]; }
    // What somebody chose for the grass here. Without it, everything is as the land has it.
    vec4 own = vec4(0.0), grows = vec4(1.0, 1.0, 0.0, 1.0);
    if (groundGrown > 0.5 && placeLayer == 0) groundGrassAt(at, own, grows);
    float chosen = 0.0;
    if (placePlant == ${PLANTS.grass}) {
      vec4 tuft = bunch(at, 0.62);
      share = (w[0] + w[1] * 0.10) * room * grows.y;
      // Which grass: soft meadow grass, broad blades in damp hollows, fine bunches where it is dry.
      float damp = groundNoise(at * 0.043 + 5.0) * 0.6 + groundNoise(at * 0.16 + 60.0) * 0.4 + (tuft.x - 0.5) * 0.34;
      // The part after the point is how much wider its blades are, where it was made thicker than the land can hold.
      kind.x = (damp > 0.60 ? 1.0 : damp < 0.36 ? 2.0 : 0.0) + clamp(grows.y - 1.0, 0.0, 1.0) * 0.4;
      kind.y = mix(0.70, 1.18, tuft.y) * (1.0 - smoothstep(0.35, 0.95, tuft.w) * 0.30) * likes.z / max(likes.x, 0.01) * grows.x;
      kind.z = tuft.z * 6.2831;
      // How dry it is: whole parts of a meadow, and single bunches.
      kind.w = max(likes.y / max(likes.x, 0.01), smoothstep(0.55, 0.85, groundNoise(at * 0.021 + 90.0) * 0.7 + groundNoise(at * 0.09 + 33.0) * 0.3) * 0.7 + smoothstep(0.80, 1.0, tuft.x) * 0.5);
      kind.w = clamp(kind.w + grows.z, 0.0, 1.0);
      chosen = own.a;
    } else if (placePlant == ${PLANTS.thatch}) {
      share = (w[0] + w[1] * 0.18 + w[5] * 0.10) * room * min(grows.y, 1.0);
      kind.x = groundNoise(at * 0.35 + 12.0);
    } else if (placePlant == ${PLANTS.clover}) {
      float patches = groundNoise(at * 0.21 + 140.0) * 0.62 + groundNoise(at * 0.74 + 8.0) * 0.38;
      share = (w[0] * mix(0.06, 1.0, smoothstep(0.52, 0.64, patches)) + w[5] * 0.10) * room * min(grows.y, 1.0);
      chosen = own.a;
      kind.x = patches;
    } else if (placePlant == ${PLANTS.stalk}) {
      float drift = groundNoise(at * 0.055 + 200.0) * 0.65 + groundNoise(at * 0.24 + 77.0) * 0.35;
      share = w[0] * room * mix(0.05, 1.0, smoothstep(0.46, 0.66, drift)) * min(grows.y, 1.0);
      kind.y = grows.x;
      // Its straw takes the hue and keeps how light it is.
      if (own.a > 0.0) tint = mix(tint, own.rgb / max(max(own.r, own.g), max(own.b, 0.05)), own.a);
      kind.x = groundNoise(at * 0.07 + 310.0) + (roll.w - 0.5) * 0.25;
    } else if (placePlant == ${PLANTS.flower} || placePlant >= ${PLANTS.daisy} && placePlant <= ${PLANTS.lavender}) {
      float field = groundNoise(at * 0.06 + 71.0) * 0.65 + groundNoise(at * 0.23 + 17.0) * 0.35;
      // Land that has no flowers of its own only gets the ones that were asked for. More of them also grow in more places.
      float wanted = mix(max(grows.w - 1.0, 0.0), grows.w, likes.z / max(likes.x, 0.01)), more = max(wanted - 1.0, 0.0);
      share = w[0] * room * smoothstep(0.43 - more * 0.16, 0.62 - more * 0.12, field) * min(wanted, 1.0);
      if (groundGrown > 0.5) {
        // The colour somebody chose for them, in one number, or 0 for each flower's own.
        vec4 petals = textureLod(groundGrass, vec3(clamp(at / groundSize + 0.5, 0.0, 1.0), 2.0), 0.0);
        if (petals.a > 0.5) { ivec3 parts = ivec3(petals.rgb / petals.a * 255.0 + 0.5); kind.y = float(parts.r + parts.g * 256 + parts.b * 65536) + 1.0; }
      }
// Each kind has its own parts of a meadow, with some of the others in between.
      float whose = groundNoise(at * 0.075 + 40.0) * 0.72 + groundNoise(at * 0.33 + 9.0) * 0.28 + (roll.w - 0.5) * 0.16;
      kind.x = clamp(floor((whose - 0.24) / 0.52 * 5.0), 0.0, 4.0);
      // Which way it turns, in 64ths, and after the point its size, as plants.ts and flowers.ts have them: for who visits it (blossoms.ts).
      vec2 build = coverRandom(id * 2.3 + coverSalt * 1.9).xy;
      kind.z = floor(build.x * 64.0) + build.y * 0.999;
      if (placePlant >= ${PLANTS.daisy}) share *= step(abs(kind.x - float(placePlant - ${PLANTS.daisy})), 0.5);
    } else if (placePlant >= ${PLANTS.leaf} && placePlant <= ${PLANTS.cone}) {
      // Under trees, thicker in some places than in others, and a few that the wind took further.
      float fallen = texture2D(groundWear, at / groundSize + 0.5).r * step(beyond, 0.0), heaps = groundNoise(at * 0.55 + 19.0) * 0.6 + groundNoise(at * 1.9 + 3.0) * 0.4;
      bool small = placePlant <= ${PLANTS.needles};
      share = max(w[5] * (small ? mix(0.35, 1.0, smoothstep(0.30, 0.62, heaps)) : 0.8), (w[0] + w[1]) * fallen * (small ? 0.42 : 0.30)) * room;
      // Whose they are: mostly those of the tree above, and some that the wind brought from the next one.
      ivec2 under = textureSize(groundFallen, 0);
      vec2 blown = (coverRandom(id * 1.7 + coverSalt).xy - 0.5) * 3.4;
      float whose = floor(texelFetch(groundFallen, clamp(ivec2((at + blown) / groundSize * vec2(under)) + under / 2, ivec2(0), under - 1), 0).r * 255.0 / 16.0 + 0.5);
      bool fir = abs(whose - ${LITTER.pine}.0) < 0.5, bare = whose > ${LITTER.palm}.0 - 0.5;
      if (placePlant != ${PLANTS.twig}) share *= (placePlant == ${PLANTS.leaf}) == fir || bare ? 0.0 : 1.0;
      kind.x = whose;
      // They gather against trunks and in hollows, and lie higher there.
      if (small && share > 0.0) {
        kind.y = max(smoothstep(1.7, 0.2, trunkAway(at)), hollowAt(at, root.y) * 0.8) * mix(0.5, 1.0, heaps);
        share *= 1.0 + kind.y * 1.6;
      }
    } else if (placePlant == ${PLANTS.moss}) {
      float shade = texture2D(groundWear, at / groundSize + 0.5).r * step(beyond, 0.0);
      // Cushions stand on the carpet (terrainSurface.ts), and up on the roots of the trees, on the side that the sun never sees.
      float roots = smoothstep(1.3, 0.5, trunkAway(at)) * smoothstep(-0.05, 0.15, trunkAway(at - vec2(0.0, 0.5)) - trunkAway(at + vec2(0.0, 0.5)));
      share = max(groundMoss(at, up, shade), roots * step(0.05, shade)) * (w[5] + w[0] * 0.7 + w[1]) * room;
      kind.x = groundNoise(at * 0.9 + 15.0);
    } else if (placePlant == ${PLANTS.seedling}) {
      // Young trees grow where seeds fell and some light still gets in: at the rim of a crown, in groups.
      float fallen = texture2D(groundWear, at / groundSize + 0.5).r * step(beyond, 0.0), rim = smoothstep(0.02, 0.20, fallen) * smoothstep(0.85, 0.45, fallen);
      share = (w[0] + w[1] + w[5]) * max(rim, woods * 0.5) * smoothstep(0.46, 0.66, groundNoise(at * 0.30 + 47.0)) * room;
    } else if (placePlant == ${PLANTS.fern}) {
      share = (w[5] * 0.9 + w[0] * woods * 0.5 + w[0] * 0.02) * room;
    } else if (placePlant == ${PLANTS.stone}) {
      // How damp and shady it is, which moss likes.
      kind.x = max(texture2D(groundWear, at / groundSize + 0.5).r * step(beyond, 0.0), woods);
      share = (w[1] * 0.55 + w[2] * 0.40 + w[3] * 0.05 + w[5] * 0.10 + w[0] * 0.022) * room;
    } else if (placePlant == ${PLANTS.crumb}) {
      // Crumbs of soil and small stones: in the joints of a path, spilled over its edge, and here and there on bare soil.
      vec3 path = pathAt(at);
      float spill = groundNoise(at * 2.3 + 31.0) * 0.6 + groundNoise(at * 0.8 + 7.0) * 0.4;
      float beside = path.x < 0.0 ? mix(0.5, 1.0, spill) : 0.9 * smoothstep(mix(0.10, 0.62, spill), 0.0, path.x);
      share = max(beside * (1.0 - w[4]) * smoothstep(0.1, 0.5, root.y - groundWaterAt(at)), (w[1] * 0.75 + w[5] * 0.12) * room * smoothstep(0.40, 0.66, spill));
      kind.x = spill;
    } else if (placePlant == ${PLANTS.verge}) {
      // Grass at the edge of a path that leans out over it, in tufts with gaps between them.
      vec3 path = pathAt(at);
      float stands = groundNoise(at * 2.1 + 87.0) * 0.62 + groundNoise(at * 0.47 + 15.0) * 0.38;
      share = smoothstep(-0.05, 0.03, path.x) * smoothstep(0.34, 0.12, path.x) * smoothstep(0.40, 0.58, stands) * (w[0] + w[1] + w[5] * 0.6) * min(grows.y, 1.0);
      vec4 own2 = bunch(at, 0.34);
      kind.x = own2.x > 0.5 ? 1.0 : 0.0;
      kind.y = mix(0.55, 1.0, own2.y) * grows.x;
      kind.z = atan(path.z, path.y);
      kind.w = clamp(max(likes.y / max(likes.x, 0.01), smoothstep(0.75, 1.0, own2.z) * 0.6) + grows.z, 0.0, 1.0);
      chosen = own.a;
    } else if (placePlant == ${PLANTS.reed}) {
      // Along a river's edge and around a lake, in groups. Not by the sea.
      vec4 pond = groundLakeAt(at);
      float bank = groundBank(texture2D(groundWear, at / groundSize + 0.5).a), deep = root.y - pond.w;
      float river = smoothstep(-2.6, -1.4, bank) * smoothstep(2.4, 0.2, bank);
      float lake = pond.z > 0.0 ? smoothstep(-0.55, -0.2, deep) * smoothstep(0.5, 0.15, deep) : 0.0;
      float group = smoothstep(0.50, 0.66, groundNoise(at * 0.07 + 23.0) * 0.7 + groundNoise(at * 0.31) * 0.3);
      float inside = step(max(abs(at.x), abs(at.y)), groundSize * 0.5 - 1.0);
      share = max(river, lake) * group * inside * (1.0 - w[2] - w[4]);
    } else if (placePlant == ${PLANTS.mushroom}) {
      share = (w[5] + w[0] * woods * 0.3) * smoothstep(0.60, 0.72, groundNoise(at * 0.42 + 91.0)) * room;
    } else {
      float rise = root.y - groundWater, line = smoothstep(0.25, 0.5, rise) * smoothstep(1.9, 0.9, rise);
      share = w[3] * line * smoothstep(0.35, 0.65, groundNoise(at * 0.25 + 61.0)) * room;
    }
    // Other plants know how much grass stands around them, and so keeps the sun from them.
    if (placePlant != ${PLANTS.grass} && placePlant != ${PLANTS.verge}) kind.w = min(1.0, w[0] * room * 1.4);
    // Blades are drawn in their own greens times this colour.
    if (chosen > 0.0) tint = tint * (1.0 - chosen) + own.rgb / vec3(${BLADE.join(", ")});
    // How much room this plant needs to grow, from 0 to 1. With less, it shrinks away.
    placeRoot = vec4(root, min(max(roll.z, 0.002) / max(share * likes.x * coverAmount, 0.0001), 9.0));
    placeLie = vec4(up.x, up.z, broad, local);
    placeKind = kind;
    placeTint = vec4(tint, placeLayer == 0 && (placePlant <= ${PLANTS.clover} || placePlant == ${PLANTS.verge}) ? chosen : 1.0 - groundPaved - groundSandy);
  }
`;

/** Metres from a place to a straight part of a path. */
export function awayFrom({ x: ax, y: az, z: bx, w: bz }: THREE.Vector4, x: number, z: number): number {
  const dx = bx - ax, dz = bz - az, t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / Math.max(1e-6, dx * dx + dz * dz), 0, 1);
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** One plant's slots around the camera: `side` squares each way, `gap` metres apart. `amount` is how many of them it fills, `kinds` what each kind of land has of it, and `layer` the surface whose colour it takes. */
export interface Slots { plant: Plant; gap: number; side: number; salt: number; amount: number; target: THREE.WebGLRenderTarget; layer: number; kinds: THREE.Vector3[] }

/**
 * Works out where plants stand, once for each slot instead of once for each corner of each leaf.
 *
 * Every slot of ground is one point in four pictures: where the plant's foot is and how much room
 * it needs to grow, how the ground lies, what kind it is, and the colour of the land it grows on. They are drawn again only when the
 * camera has walked on or the ground has changed.
 */
export class Places {
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private material: THREE.ShaderMaterial;
  private sheet: THREE.Mesh;

  constructor(private ground: Record<string, THREE.IUniform>, tints: THREE.IUniform, private heights: THREE.IUniform, map: THREE.IUniform, private ahead: LandAhead) {
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
      uniforms: {
        ...ground, coverHeights: heights, coverMap: map, coverAhead: { value: ahead.texture }, coverAheadMap: ahead.map, placeFirst: { value: new THREE.Vector2() },
        placeSide: { value: 1 }, placePlant: { value: 0 }, coverGap: { value: 1 }, coverSalt: { value: 0 }, coverAmount: { value: 1 },
        placePaths: { value: Array.from({ length: NEAR_PATHS }, () => new THREE.Vector4()) }, placeHalf: { value: new Float32Array(NEAR_PATHS) }, placePathCount: { value: 0 },
        groundTints: tints, placeLayer: { value: 0 }, placeKinds: { value: [] },
      },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: FRAGMENT,
    });
    this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.sheet.frustumCulled = false;
    this.scene.add(this.sheet);
  }

  private parts: { ends: THREE.Vector4; half: number }[] = [];
  /** The footpaths of the world, cut into their straight parts. */
  set paths(paths: NonNullable<Preview["paths"]>) {
    this.parts = paths.flatMap(({ points, width_m }) => points.slice(1).map(([x, , z], i) => ({ ends: new THREE.Vector4(points[i][0], points[i][2], x, z), half: width_m / 2 })));
  }

  /** The parts of paths nearest to a square, as many as the graphics card is told of. */
  private near(x: number, z: number, wide: number) {
    const { placePaths, placeHalf, placePathCount } = this.material.uniforms;
    const close = this.parts.map((part) => ({ part, away: awayFrom(part.ends, x, z) })).filter(({ away }) => away < wide * Math.SQRT1_2 + 2).sort((a, b) => a.away - b.away).slice(0, NEAR_PATHS);
    close.forEach(({ part }, i) => { (placePaths.value as THREE.Vector4[])[i].copy(part.ends); (placeHalf.value as Float32Array)[i] = part.half; });
    placePathCount.value = close.length;
  }

  static slots(plant: Plant, gap: number, side: number, salt: number, amount: number, layer: number, kinds: THREE.Vector3[]): Slots {
    const target = new THREE.WebGLRenderTarget(side, side, {
      count: 4, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthBuffer: false, generateMipmaps: false,
    });
    return { plant, gap, side, salt, amount, target, layer, kinds };
  }

  /** Changes whenever what grows where may have changed: paint, roads, fresh snow, the water's level, and the ground itself. */
  stamp(): string {
    return [...Object.values(this.ground), this.heights, { value: this.ahead.texture }, this.ahead.map].map(({ value }) => value?.isTexture ? `${value.id}.${value.version}`
      : typeof value === "number" ? value.toFixed(2) : Array.isArray(value) || value === null ? "" : (value.toArray?.() ?? []).map((part: number) => part.toFixed(2)).join()).join("|");
  }

  /** Draw the places of the slots from `first` on, counted in gaps from the middle of the world. */
  draw(renderer: THREE.WebGLRenderer, { plant, gap, side, salt, amount, target, layer, kinds }: Slots, first: THREE.Vector2) {
    const { uniforms } = this.material, before = renderer.getRenderTarget(), clears = renderer.autoClear;
    (uniforms.placeFirst.value as THREE.Vector2).copy(first);
    uniforms.placeSide.value = side;
    uniforms.placePlant.value = PLANTS[plant];
    uniforms.coverGap.value = gap;
    uniforms.coverSalt.value = salt;
    uniforms.coverAmount.value = amount;
    uniforms.placeLayer.value = layer;
    uniforms.placeKinds.value = kinds;
    if (BESIDE.includes(plant)) this.near((first.x + side / 2) * gap, (first.y + side / 2) * gap, side * gap);
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = clears;
    renderer.setRenderTarget(before);
  }

  dispose() {
    this.sheet.geometry.dispose();
    this.material.dispose();
  }
}
