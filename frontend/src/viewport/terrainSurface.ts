import * as THREE from "three";
import type { Preview } from "../types";
import { BANK_REACH, groundUse } from "./groundUse";
import { SURFACE_METRES, type GroundTextures } from "./groundTextures";
import { canvasOf } from "./picture";
import { rocksOf } from "./scenery/rockPlaces";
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

const VERTEX = `varying vec3 vGroundAt;
varying vec3 vGroundUp;
`;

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
  uniform sampler2D groundMasks, groundWear;
  uniform vec4 groundLake; // centre x and z, radius, level
  uniform float groundSize, groundCell, groundBare, groundWater, groundLayers, groundSnowLine, groundWoods, groundShore, groundFresh;
  uniform vec4 groundEdge;
  uniform int groundBase;

  ${GROUND_NOISE}
  ${GROUND_VARIES}
  // How much of the ground is grass, soil, rock, sand, snow, litter and paving.
  // How high the water stands at this spot. A lake's level counts only at the lake.
  float groundWaterAt(vec2 at) {
    return distance(at, groundLake.xy) < groundLake.z ? max(groundWater, groundLake.w) : groundWater;
  }
  // Metres from a river's edge, below 0 in the river.
  float groundBank(float mark) { return (mark - 0.5) * ${(BANK_REACH * 2).toFixed(1)}; }
  void groundWeights(vec3 at, vec3 up, out float weight[7], out float broad, out float local, out float beyond, out float woods) {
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
    // A river's bed is sand and its banks are bare soil, both with an uneven edge.
    float bank = groundBank(wear.a);
    mask.g = mix(smoothstep(0.7, -0.5, bank - groundShore + (local - 0.5) * 3.2), mask.g, smoothstep(5.0, 7.5, bank));
    wear.g = max(wear.g, smoothstep(2.4, 0.4, bank + (groundNoise(at.xz * 0.11 + 50.0) - 0.45) * 5.0) * step(bank, 7.9));
    woods = groundWoods * smoothstep(0.02, 0.35, beyond) * smoothstep(0.40, 0.56, groundNoise(at.xz * 0.0052 + 31.0) * 0.6 + broad * 0.4);

    for (int i = 0; i < 7; i++) weight[i] = 0.0;
    float cliff = max(smoothstep(0.55, 0.95, mask.b + (local - 0.5) * 0.5) * 0.8, smoothstep(0.17, 0.33, steep + (local - 0.5) * 0.10));
    if (groundBase == 6) cliff = smoothstep(0.25, 0.4, steep);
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
    bare = max(bare * float(groundBase != 6), smoothstep(0.25, 0.75, wear.g + (local - 0.5) * 0.7) * float(groundBase != 6));
    float litter = smoothstep(0.30, 0.95, wear.r * 0.9 + (local - 0.5) * 0.9) * 0.8 * float(groundBase != 6);
    weight[5] = rest * litter;
    rest *= 1.0 - litter;
    weight[1] = rest * bare;
    rest *= 1.0 - bare;
    if (groundBase == 3) {
      float tuft = smoothstep(0.52, 0.72, local * 0.6 + broad * 0.4) * mask.r;
      weight[0] = rest * tuft;
      rest *= 1.0 - tuft;
    }
    weight[groundBase] += rest;
  }
  ${GROUND_MEADOW}
`;

/** Colour, bumps and finish of every ground surface at any place in the world, for materials that lie on it. */
export const GROUND_SURFACES = /* glsl */ `
  precision highp sampler2DArray;
  uniform sampler2DArray groundColour, groundShape;
  uniform vec3 groundTint[7];
  uniform float groundRain;
  ${RINGS_GLSL}
  varying vec3 vGroundAt;
  varying vec3 vGroundUp;
  const float GROUND_METRES[7] = float[7](${SURFACE_METRES.map((metres) => metres.toFixed(2)).join(", ")});
  float groundRough = 1.0, groundShade = 1.0, groundGloss = 0.0, groundPool = 0.0;
  vec3 groundNormal = vec3(0.0, 1.0, 0.0);
  ${GROUND_RULES}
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
      groundTap(layer, at.zy * 0.16, dx.zy * 0.16, dy.zy * 0.16, cx, sx);
      groundTap(layer, at.xz * 0.16, dx.xz * 0.16, dy.xz * 0.16, cy, sy);
      groundTap(layer, at.xy * 0.16, dx.xy * 0.16, dy.xy * 0.16, cz, sz);
      vec4 broad = cx * side.x + cy * side.y + cz * side.z;
      colour.rgb = mix(colour.rgb, broad.rgb, 0.35 + far * 0.35);
      bump += (vec3(0.0, sx.y, sx.x) * side.x + vec3(sy.x, 0.0, sy.y) * side.y + vec3(sz.x, sz.y, 0.0) * side.z) * 0.9;
      finish = shape.zw;
    #else
      groundFlat(layer, at, dx, dy, far, 0.0, colour, bump, finish);
    #endif
  }
  vec3 groundSurface(float distance) {
    vec3 at = vGroundAt, up = normalize(vGroundUp), dx = dFdx(at), dy = dFdy(at);
    float far = smoothstep(12.0, 110.0, distance), patchwork = smoothstep(0.38, 0.62, groundNoise(at.xz * 0.31 + 21.0));
    float weight[7], broad, local, beyond, woods;
    groundWeights(at, up, weight, broad, local, beyond, woods);

    // Where two surfaces meet, the higher parts of each show through the other.
    vec4 colour; vec3 bump; vec2 finish;
    vec3 sum = vec3(0.0), bumps = vec3(0.0); vec2 finishes = vec2(0.0); float total = 0.0;
    for (int i = 0; i < 7; i++) {
      if (weight[i] < 0.02) continue;
      if (i == 2) groundSteep(i, at, dx, dy, up, far, colour, bump, finish);
      else groundFlat(i, at, dx, dy, far, patchwork, colour, bump, finish);
      float w = pow(weight[i], 1.5) * (0.12 + pow(colour.a, 2.0) * 3.0 * (1.0 - weight[i]) + weight[i]);
      vec3 shown = colour.rgb * groundTint[i];
      if (i == 0) shown *= groundMeadow(broad, local);
      // Woods on far hills: darker, cooler and rough like treetops.
      if (i == 0) shown *= mix(vec3(1.0), vec3(0.44, 0.56, 0.42) * (0.75 + 0.5 * groundNoise(at.xz * 0.16)), woods);
      if (i == 2) shown *= mix(1.0, 0.70 + 0.55 * groundNoise(vec2(at.y * 0.34 + local * 1.3 + broad * 2.0, 0.5)), groundLayers);
      sum += shown * shown * w;
      bumps += bump * w; finishes += finish * w; total += w;
    }
    sum /= total; bumps /= total; finishes /= total;
    sum *= 0.88 + broad * 0.24;
    float water = groundWaterAt(at.xz), wet = 1.0 - smoothstep(water + 0.05, water + 0.7 + local * 0.5, at.y);
    if (beyond < 0.001) wet = max(wet, smoothstep(0.4, -1.4, groundBank(texture2D(groundWear, at.xz / groundSize + 0.5).a) + (local - 0.5) * 1.6));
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
  /** Redraw what trees, roads and buildings do to the ground after an edit. */
  update: (preview: Preview) => void;
  dispose: () => void;
}

export function createTerrainSurface(
  preview: Preview, masks: Record<"grass" | "sand" | "rock" | "snow", Uint8Array | null>,
  textures: GroundTextures, quality: Quality, street?: { film: { value: number }; mirror: MirrorUniforms }, weather: WeatherUniforms = DRY,
): TerrainSurface {
  const { resolution: n, size_m: size } = preview.terrain;
  const look = groundLook(preview.theme, preview.terrain.preset);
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
  const cold = !["island", "coastal", "lake", "flat", "canyon", "plateau"].includes(preview.terrain.preset);
  const image = (data: Uint8Array, side: number) => {
    const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  };
  const lake = preview.water.bodies?.find((body) => body.kind === "lake");
  const maskMap = image(cover, n), wearMap = image(groundUse(preview, 512, rocksOf(preview)), 512);
  const uniforms = {
    groundColour: { value: textures.colour }, groundShape: { value: textures.shape },
    groundMasks: { value: maskMap }, groundWear: { value: wearMap },
    groundTint: { value: look.tints.map((tint) => {
      const shade = new THREE.Color().setStyle(tint, THREE.LinearSRGBColorSpace);
      return new THREE.Vector3(shade.r, shade.g, shade.b);
    }) },
    groundSize: { value: size }, groundCell: { value: size / (n - 1) },
    groundBare: { value: look.bare }, groundLayers: { value: look.layers }, groundBase: { value: look.base },
    // The same snow line as the terrain engine's own.
    groundSnowLine: { value: cold ? Math.max(180, preview.terrain.relief_m * 0.62) : 1e5 },
    groundWoods: { value: look.base === 0 && preview.theme !== "post_apocalyptic" ? 0.85 : 0 },
    groundEdge: { value: new THREE.Vector4(...rim) },
    // Warm rivers have beaches.
    groundShore: { value: cold ? -1.6 : 1.2 },
    groundWater: { value: hasSeaSurface(preview.water) ? preview.water.level_m : -1e5 },
    groundLake: { value: lake ? new THREE.Vector4(...lake.center, lake.radius_m, lake.level_m) : new THREE.Vector4() },
  };
  Object.assign(uniforms, weather);
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), wet = Boolean(street) && look.base === 6 && quality.detailedGround;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, wet ? { ...street!.mirror, groundFilm: street!.film } : {});
    shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vGroundAt = (modelMatrix * vec4(position, 1.0)).xyz;
      vGroundUp = mat3(modelMatrix) * normal;`);
    shader.fragmentShader = "#define OWN_WEATHER\n" + (quality.detailedGround ? "#define GROUND_DETAILED\n" : "") + (wet ? "#define WET_GROUND\nuniform float groundFilm;\n" : "") + GROUND_SURFACES + shader.fragmentShader
      .replace("#include <common>", wet ? `#include <common>\n${WET_GLSL}` : "#include <common>")
      .replace("#include <opaque_fragment>", wet ? `
        if (groundGloss > 0.01) outgoingLight = wetStreet(outgoingLight, getIBLRadiance(geometryViewDir, normal, 0.25), vGroundAt, groundNormal, groundGloss);
        #include <opaque_fragment>` : "#include <opaque_fragment>")
      .replace("#include <map_fragment>", "diffuseColor.rgb *= groundSurface(length(vViewPosition));")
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
    update: (next) => {
      (wearMap.image.data as Uint8Array).set(groundUse(next, 512, rocksOf(next)));
      wearMap.needsUpdate = true;
    },
    dispose: () => { material.dispose(); maskMap.dispose(); wearMap.dispose(); },
  };
}
