import * as THREE from "three";
import type { Preview } from "../../types";
import { barkGrain, type Growing } from "../forest";
import type { Quality } from "../quality";
import { GROUND_HEAD, type TerrainSurface } from "../terrainSurface";
import type { BarkKind, TreeDetail, TreeKind } from "../treeShapes";
import { WildBlocks, wildThings, type WildThing } from "./places";
import { LOG, RIBS, wildShape } from "./shapes";

type Body = Parameters<typeof wildShape>[0];
/** Different shapes of each kind, close by and far away. */
const SHAPES: Record<Body, [number, number, number]> = { boulder: [6, 6, 4], log: [4, 4, 2], palm: [2, 2, 1], stump: [4, 4, 2], driftwood: [4, 4, 2], cactus: [5, 5, 3], barrel: [2, 2, 1] };
const BARK: Record<TreeKind, BarkKind> = { pine: "pine", broadleaf: "broadleaf", palm: "palm", dead: "dead", bush: "broadleaf", scrub: "dead" };

interface Item { body: Body; skin: string; shape: number; at: THREE.Vector3; matrix: THREE.Matrix4; tint: THREE.Color; wide: number }

const VERTEX = /* glsl */ `
  attribute float cut;
  varying float vCut, vHigh;
  varying vec2 vSkin;
  varying vec3 vGroundAt;
  varying vec3 vGroundUp;
`;
const PLACE = /* glsl */ `#include <begin_vertex>
  vec4 wildAt = instanceMatrix * vec4(position, 1.0);
  vGroundAt = (modelMatrix * wildAt).xyz;
  // The matrix may stretch a log, so its normals shrink where its points spread.
  vec3 wildScale = vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2]));
  vGroundUp = mat3(instanceMatrix) * (normal / wildScale);
  vHigh = position.y * length(instanceMatrix[1].xyz);
  vCut = cut;
`;

/** Rock like the cliffs it broke from: the same picture, bands and colour, with moss, lichen or snow on top. */
const STONE = /* glsl */ `
  varying float vCut, vHigh;
  uniform float wildMoss;
  vec3 wildSurface(float distance, vec3 tint) {
    vec3 at = vGroundAt, up = normalize(vGroundUp), dx = dFdx(at), dy = dFdy(at);
    float far = smoothstep(12.0, 110.0, distance);
    vec4 colour; vec3 bump; vec2 finish;
    groundSteep(2, at * 1.7, dx * 1.7, dy * 1.7, up, far * 0.4, colour, bump, finish);
    vec3 shown = colour.rgb * groundTint[2];
    float broad = groundNoise(at.xz * 0.011) * 0.6 + groundNoise(at.xz * 0.034 + 7.0) * 0.4, fine = groundNoise(at.xz * 3.1 + at.y * 2.3) * 0.6 + groundNoise(at.zy * 7.7 + at.x) * 0.4;
    shown *= mix(1.0, 0.70 + 0.55 * groundNoise(vec2(at.y * 0.9 + broad * 2.0, 0.5)), groundLayers);
    shown *= mix(0.80, 1.08, vCut);
    // Rings of pale lichen.
    float spots = groundNoise(at.xy * 8.7 + 11.0) * 0.55 + groundNoise(at.zy * 17.3 + 3.0) * 0.45;
    shown = mix(shown, mix(shown * 1.2, vec3(0.72, 0.74, 0.62), 0.55), smoothstep(0.64, 0.76, spots) * wildMoss * (1.0 - far));
    // Sun and sand bleach stone in dry country.
    shown *= mix(1.16, 1.0, wildMoss);
    shown *= shown;
    // Moss keeps to the top and to the side away from the sun.
    float moss = wildMoss * smoothstep(0.42, 0.86, up.y * 0.72 + dot(up.xz, vec2(-0.25, -0.35)) + (fine - 0.5) * 0.9 + (groundNoise(at.xz * 0.05 + 80.0) - 0.45) * 0.9);
    vec3 green = mix(vec3(0.045, 0.072, 0.014), vec3(0.125, 0.165, 0.035), fine);
    shown = mix(shown, green, moss);
    float snow = smoothstep(0.92, 1.12, at.y / groundSnowLine + (broad - 0.5) * 0.3) * smoothstep(0.35, 0.65, up.y + (fine - 0.5) * 0.3);
    shown = mix(shown, vec3(0.86, 0.89, 0.94), snow);
    // Splashed soil and shade where it meets the ground.
    shown *= mix(vec3(0.62, 0.55, 0.48), vec3(1.0), smoothstep(-0.02, 0.15, vHigh + (fine - 0.5) * 0.10));
    float water = groundWaterAt(at.xz), wet = max(1.0 - smoothstep(water + 0.05, water + 0.9, at.y),
      smoothstep(0.2, -1.6, groundBank(texture2D(groundWear, at.xz / groundSize + 0.5).a)) * smoothstep(0.45, 0.15, vHigh));
    shown *= mix(1.0, 0.45, wet);
    groundRough = mix(mix(finish.x, 0.97, max(moss, snow)), 0.3, wet * 0.8);
    groundShade = mix(finish.y, 1.0, max(moss, far) * 0.6);
    // Dry stone hardly mirrors the sky.
    groundGloss = wet * 0.65;
    bump -= up * dot(bump, up);
    groundNormal = normalize(up + bump * mix(1.15, 0.25, max(moss, snow)) * mix(1.0, 0.5, far));
    return shown;
  }
`;

/** Bark with moss above, and the rings of the wood where it broke. */
const wood = (kind: BarkKind) => /* glsl */ `
  #define BARK_MIDDLE ${kind === "dead" || kind === "palm" ? "1.6" : "1.0"}
  varying float vCut, vHigh;
  varying vec2 vSkin;
  uniform float wildMoss;
  ${barkGrain(kind)}
  vec3 wildSurface(float distance, vec3 tint) {
    vec3 at = vGroundAt, up = normalize(vGroundUp), tone;
    float high, rough = 0.92, wide = length(fwidth(vSkin));
    if (vCut > 0.5) {
      float out2 = length(vSkin), rings = 0.5 + 0.5 * sin(out2 * 46.0 + barkNoise(vSkin * 5.0) * 5.0), cracks = smoothstep(0.55, 0.9, barkNoise(vec2(atan(vSkin.y, vSkin.x) * 7.0, out2 * 1.6)));
      high = rings * 0.4 - cracks;
      tone = mix(vec3(1.7, 1.55, 1.35), vec3(2.6, 2.4, 2.05), rings * 0.6 + out2 * 0.3) * (1.0 - cracks * 0.55) * mix(0.75, 1.0, barkNoise(at.zy * 6.0));
      tone = mix(tone, vec3(0.9), smoothstep(0.92, 0.99, out2));
    } else {
      high = barkAt(vec2(abs(vSkin.x), vSkin.y), tone);
      // Grain finer than a pixel would sparkle.
      tone = mix(tone, vec3(BARK_MIDDLE), smoothstep(0.010, 0.05, wide));
    }
    // Long weathered streaks, wide enough to see from a few steps away.
    tone *= mix(0.74, 1.08, smoothstep(0.25, 0.7, barkNoise(vec2(abs(vSkin.x) * 8.0, vSkin.y * 0.55 + 4.0)))) * (vCut > 0.5 ? 1.05 : 1.0);
    vec3 shown = tint * tone;
    float fine = groundNoise(at.xz * 4.7 + at.y * 3.1), patches = groundNoise(at.xz * 0.9 + 17.0);
    float moss = wildMoss * (1.0 - vCut * 0.7) * smoothstep(0.45, 0.95, max(up.y * 0.85, 0.62 * smoothstep(0.55, 0.0, vHigh)) + (fine - 0.5) * 0.7 + (patches - 0.4) * 0.9);
    shown = mix(shown, mix(vec3(0.040, 0.066, 0.012), vec3(0.135, 0.180, 0.035), fine * 0.7 + high * 0.3), moss);
    shown *= mix(vec3(0.42, 0.38, 0.33), vec3(1.0), smoothstep(-0.02, 0.16, vHigh + (fine - 0.5) * 0.1));
    groundRough = mix(rough, 0.98, moss);
    groundShade = mix(0.72, 1.0, smoothstep(0.0, 0.5, high));
    groundNormal = up;
    if (wide < 0.013) {
      vec3 bx = dFdx(at), by = dFdy(at), ba = cross(by, up), bb = cross(up, bx);
      float turn = dot(bx, ba);
      vec3 tilt = sign(turn) * (dFdx(high) * ba + dFdy(high) * bb) * mix(0.022, 0.006, moss);
      vec3 rougher = abs(turn) * up - tilt * (1.0 - smoothstep(0.003, 0.013, wide));
      if (dot(rougher, rougher) > 0.0) groundNormal = normalize(rougher);
    }
    return shown;
  }
`;

/** Waxy skin with rows of pale spines along the ribs. */
const CACTUS = /* glsl */ `
  varying float vCut, vHigh;
  varying vec2 vSkin;
  vec3 wildSurface(float distance, vec3 tint) {
    vec3 at = vGroundAt, up = normalize(vGroundUp);
    // How far round the body, from 0 to 1: cut carries it here.
    float ribAt = vCut;
    float rib = cos(ribAt * ${(RIBS * Math.PI * 2).toFixed(4)}), wide = length(fwidth(vec2(ribAt, vSkin.y))) * 14.0, fine = groundNoise(at.xz * 9.0 + at.y * 7.0);
    vec3 shown = tint * mix(0.42, 1.12, smoothstep(-1.0, 0.7, rib)) * mix(0.85, 1.1, fine);
    shown = mix(shown, vec3(0.24, 0.20, 0.12), smoothstep(0.35, 0.0, vHigh) * 0.55);
    vec2 spine = vec2(fract(ribAt * ${RIBS}.0 + 0.5) - 0.5, fract(vSkin.y * 26.0) - 0.5);
    float spines = smoothstep(0.17, 0.04, length(spine * vec2(1.0, 0.8))) * (1.0 - smoothstep(0.15, 0.7, wide));
    shown = mix(shown, vec3(0.72, 0.63, 0.42), max(spines, smoothstep(0.86, 1.0, rib) * 0.22));
    groundRough = 0.62;
    groundShade = mix(0.6, 1.0, smoothstep(-1.0, 0.4, rib));
    groundNormal = up;
    return shown;
  }
`;

/**
 * Boulders, fallen trunks, stumps, driftwood and cacti: solid things that lie about in nature.
 *
 * They are drawn as copies of a few shapes, simpler ones further away, and shrink out of sight
 * at the end of their reach. Bushes are handed to the forest, which already moves leaves in the wind.
 */
export class Wild extends THREE.Object3D {
  private items: Item[] = [];
  private batches = new Map<string, THREE.InstancedMesh>();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  /** Bushes for the forest to draw. */
  growing: Growing[] = [];
  /** What stands in a walker's way. */
  blocks = new WildBlocks([]);

  constructor(private quality: Quality) {
    super();
    this.name = "wild";
  }

  /** Fill a world. `surface` is its ground, whose pictures and rules the stones share. */
  fill(preview: Preview, surface: TerrainSurface) {
    const things = wildThings(preview, surface), dry = ["canyon", "plateau"].includes(preview.terrain.preset), ruin = preview.theme === "post_apocalyptic";
    if (surface !== this.surface) this.empty();
    this.blocks = new WildBlocks(things);
    this.growing = things.filter((thing) => thing.kind === "bush").map((thing) => growingOf(thing, dry || ruin, preview.theme));
    this.items = things.filter((thing) => thing.kind !== "bush").map(itemOf);
    this.surface = surface;
    this.moss.value = dry ? 0 : ruin ? 0.35 : 0.9;
    this.arrange();
  }

  private surface: TerrainSurface | null = null;
  private moss = { value: 0 };

  private material(skin: string): THREE.MeshStandardMaterial {
    const existing = this.materials.get(skin);
    if (existing) return existing;
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), { surface, quality, moss } = this;
    const code = skin === "stone" ? STONE : skin === "cactus" ? CACTUS : wood(skin === "drift" ? "dead" : skin as BarkKind);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, surface?.uniforms, { wildMoss: skin === "drift" ? { value: 0 } : moss });
      shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <begin_vertex>", `${PLACE} vSkin = uv;`);
      shader.fragmentShader = (quality.detailedGround ? "#define GROUND_DETAILED\n" : "") + GROUND_HEAD + code + shader.fragmentShader
        .replace("#include <map_fragment>", "diffuseColor.rgb = wildSurface(length(vViewPosition), vColor);")
        .replace("#include <color_fragment>", "")
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = groundRough;")
        .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(groundNormal, 0.0)).xyz);")
        .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= groundShade;\n reflectedLight.indirectSpecular *= groundShade * (0.35 + groundGloss);");
    };
    material.customProgramCacheKey = () => `wild-${skin}-${quality.detailedGround}`;
    this.materials.set(skin, material);
    return material;
  }

  private batch(item: Item, detail: TreeDetail, shape: number, room: number): THREE.InstancedMesh {
    const key = `${item.body}-${item.skin}-${shape}-${detail}`, existing = this.batches.get(key);
    if (existing && existing.instanceMatrix.count >= room) return existing;
    const mesh = new THREE.InstancedMesh(existing?.geometry ?? wildShape(item.body, shape, detail), this.material(item.skin), Math.ceil(room * 1.3) + 4);
    if (existing) { existing.removeFromParent(); existing.dispose(); }
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    // Thin arms are narrower than a point of the shadow map and would shade themselves in stripes.
    mesh.receiveShadow = item.skin !== "drift";
    mesh.raycast = () => {};
    this.add(mesh);
    this.batches.set(key, mesh);
    return mesh;
  }

  /** Choose each thing's detail for where the camera is now. */
  private arrange() {
    const groups = new Map<string, { items: { item: Item; shrink: number }[]; detail: TreeDetail; shape: number }>(), coarse = { low: 3.2, medium: 1.4, high: 1, ultra: 0.7 }[this.quality.level];
    for (const item of this.items) {
      // What counts is how large it looks, not how far it is.
      const away = item.at.distanceTo(this.seenFrom) / item.wide * coarse, detail: TreeDetail = away < 13 ? 0 : away < 42 ? 1 : 2;
      const shrink = 1 - THREE.MathUtils.smoothstep(away, 210, 260);
      if (shrink <= 0) continue;
      // Fewer different shapes mean fewer draw calls for a weak graphics card.
      const shape = item.shape % (this.quality.level === "low" ? 1 + (detail < 2 ? 1 : 0) : SHAPES[item.body][detail]), key = `${item.body}-${item.skin}-${shape}-${detail}`;
      let group = groups.get(key);
      if (!group) groups.set(key, group = { items: [], detail, shape });
      group.items.push({ item, shrink });
    }
    for (const [key, mesh] of this.batches) if (!groups.has(key)) mesh.visible = false;
    const matrix = new THREE.Matrix4(), scale = new THREE.Vector3();
    for (const { items, detail, shape } of groups.values()) {
      const mesh = this.batch(items[0].item, detail, shape, items.length);
      items.forEach(({ item, shrink }, i) => {
        mesh.setMatrixAt(i, shrink === 1 ? item.matrix : matrix.copy(item.matrix).scale(scale.setScalar(shrink)));
        mesh.setColorAt(i, item.tint);
      });
      mesh.count = items.length;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Call once per frame. Returns true when things changed their detail. */
  update(camera: THREE.Vector3): boolean {
    if (!this.items.length || camera.distanceToSquared(this.seenFrom) < 6) return false;
    this.seenFrom.copy(camera);
    this.arrange();
    return true;
  }

  /** Leave the ground bare. */
  empty() {
    for (const mesh of this.batches.values()) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    for (const material of this.materials.values()) material.dispose();
    this.batches.clear();
    this.materials.clear();
    this.items = [];
    this.growing = [];
    this.blocks = new WildBlocks([]);
  }

  dispose() {
    this.empty();
    this.removeFromParent();
  }
}

const TINTS: Record<BarkKind, string> = { pine: "#66503f", broadleaf: "#655749", palm: "#6b5c4b", dead: "#6d6358" };
const Y = new THREE.Vector3(0, 1, 0);

function itemOf(thing: WildThing): Item {
  const { kind, size, tone, turn } = thing, up = new THREE.Vector3(...thing.up), at = new THREE.Vector3(thing.x, thing.y, thing.z), tint = new THREE.Color("#ffffff"), scale = new THREE.Vector3(size, size, size);
  // A trunk lies along the ground, a stump and a cactus grew straight up, and a boulder does a little of both.
  const lean = kind === "log" || kind === "driftwood" ? 1 : kind === "boulder" ? 0.7 : 0.15;
  const place = new THREE.Quaternion().setFromUnitVectors(Y, up.clone().lerp(Y, 1 - lean).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn));
  const skin = kind === "boulder" ? "stone" : kind === "cactus" ? "cactus" : kind === "driftwood" ? "drift" : BARK[thing.tree];
  let body: Body = kind === "bush" ? "boulder" : kind, wide = size;
  if (kind === "boulder") {
    at.addScaledVector(up, -size * 0.05);
    scale.set(size, size * (0.85 + tone * 0.35), size);
  } else if (kind === "log") {
    const thick = 0.8 + tone * 0.5;
    scale.set(size / LOG.length, thick, thick);
    if (thing.tree === "palm") body = "palm";
    wide = size * 0.35;
  } else if (kind === "stump") {
    const thick = 0.6 + tone * 0.35;
    scale.set(thick, size, thick);
    wide = 0.8;
  } else if (kind === "cactus") {
    if (thing.shape === 59) { body = "barrel"; scale.multiplyScalar(0.9); }
    tint.set("#5d7a45").lerp(new THREE.Color("#7d8f5a"), tone);
    wide = body === "barrel" ? size : size * 0.4;
  } else wide = size * 0.4;
  if (kind === "log" || kind === "stump") tint.set(TINTS[BARK[thing.tree]]).multiplyScalar(0.8 + tone * 0.4);
  if (kind === "driftwood") tint.set("#8d8172").lerp(new THREE.Color("#a59a8b"), tone);
  return { body, skin, shape: thing.shape, at, matrix: new THREE.Matrix4().compose(at, place, scale), tint, wide };
}

const GREENS = ["#7d9c4e", "#8fae52", "#6f9450", "#a2b45a"];

function growingOf(thing: WildThing, dry: boolean, theme: string): Growing {
  const leaf = new THREE.Color(dry ? "#a39560" : theme === "fantasy" ? "#6d8f86" : GREENS[thing.shape % GREENS.length]).multiplyScalar(0.82 + thing.tone * 0.4);
  return {
    kind: dry ? "scrub" : "bush", shape: thing.shape, at: new THREE.Vector3(thing.x, thing.y - 0.03, thing.z),
    height: thing.size, width: thing.size * (1.1 + thing.tone * 0.5), turn: thing.turn, leaf, bark: new THREE.Color("#4a3a2c"),
  };
}
