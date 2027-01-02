import * as THREE from "three";
import type { Preview } from "../../types";
import { barkGrain, barkOf, type Growing, type TreeLooks } from "../forest";
import type { Quality } from "../quality";
import { landsOf } from "../lands";
import type { SurfacePictures } from "../surfacePictures";
import { GROUND_SURFACES, type TerrainSurface } from "../terrainSurface";
import type { BarkKind, TreeDetail, TreeKind } from "../treeShapes";
import type { Copy } from "../models/copies";
import { Sculpted } from "../scenery/rocks";
import { fallenCopy, fallenModel, type FallenModel } from "./fallen";
import { WildModels, wildNodes, type WildModel } from "./wildModels";
import { LYING, WildBlocks, wildThings, type WildThing } from "./places";
import { LOG, RIBS, wildShape } from "./shapes";

type Body = Parameters<typeof wildShape>[0];
/** Different shapes of each kind, close by and far away. */
const SHAPES: Record<Body, [number, number, number]> = { log: [4, 4, 2], palm: [2, 2, 1], stump: [4, 4, 2], driftwood: [4, 4, 2], cactus: [5, 5, 3], barrel: [2, 2, 1] };
const BARK: Record<TreeKind, BarkKind> = { pine: "pine", broadleaf: "broadleaf", palm: "palm", dead: "dead", bush: "broadleaf", scrub: "dead", oak: "oak", birch: "birch", willow: "oak", poplar: "broadleaf", apple: "broadleaf" };

interface Item { sculpted?: { model: FallenModel; copy: Copy }; body: Body; skin: string; shape: number; at: THREE.Vector3; matrix: THREE.Matrix4; tint: THREE.Color; wide: number }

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
 * Fallen trunks, stumps, driftwood and cacti: solid things that lie about in nature.
 *
 * They are drawn as copies of a few shapes, simpler ones further away, and shrink out of sight
 * at the end of their reach. Sculpted models take the place of trunks and stumps once they arrive. Bushes are handed to the forest, which already moves leaves in the wind.
 */
export class Wild extends THREE.Object3D {
  private items: Item[] = [];
  private batches = new Map<string, THREE.InstancedMesh>();
  private materials = new Map<string, THREE.MeshStandardMaterial>();
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  /** Bushes and young trees for the forest to draw. */
  growing: Growing[] = [];
  /** What stands in a walker's way. */
  blocks = new WildBlocks([]);

  /** Sculpted trunks, stumps and branches. */
  private fallen: Sculpted<FallenModel> | null = null;

  constructor(private quality: Quality, private changed: () => void = () => {}) {
    super();
    this.name = "wild";
  }

  /** Fill a world. `surface` is its ground, whose rules for moss and damp they share. */
  fill(preview: Preview, surface: TerrainSurface) {
    const things = wildThings(preview, surface), dry = ["canyon", "plateau"].includes(preview.terrain.preset), ruin = preview.theme === "post_apocalyptic";
    if (surface !== this.surface) this.empty();
    this.blocks = new WildBlocks(things);
    const lands = landsOf(preview);
    this.growing = things.filter(({ kind }) => GROWS.includes(kind)).map((thing) => {
      if (thing.kind === "sapling") return saplingOf(thing);
      const { theme, preset } = lands.find((land) => land.holds(thing.x, thing.z)) ?? lands[0];
      return growingOf(thing, ["canyon", "plateau"].includes(preset) || theme === "post_apocalyptic", theme);
    });
    this.items = things.filter(({ kind }) => !GROWS.includes(kind)).map(itemOf);
    this.surface = surface;
    this.moss.value = dry ? 0 : ruin ? 0.35 : 0.9;
    const groups = new Map<FallenModel, Copy[]>();
    for (const { sculpted } of this.items) if (sculpted) groups.set(sculpted.model, [...groups.get(sculpted.model) ?? [], sculpted.copy]);
    if (!this.fallen && groups.size) this.add(this.fallen = new Sculpted<FallenModel>("wood", surface, this.quality, () => { this.arrange(); this.changed(); }));
    this.fallen?.show(groups);
    this.arrange();
  }

  /** Whether models are still on their way, and when they have arrived. */
  get waiting() { return this.fallen?.waiting ?? 0; }
  get ready() { return this.fallen?.ready; }

  private surface: TerrainSurface | null = null;
  private moss = { value: 0 };

  private material(skin: string): THREE.MeshStandardMaterial {
    const existing = this.materials.get(skin);
    if (existing) return existing;
    const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), { surface, quality, moss } = this;
    const code = skin === "cactus" ? CACTUS : wood(skin === "drift" ? "dead" : skin as BarkKind);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, surface?.uniforms, { wildMoss: skin === "drift" ? { value: 0 } : moss });
      shader.vertexShader = VERTEX + shader.vertexShader.replace("#include <begin_vertex>", `${PLACE} vSkin = uv;`);
      shader.fragmentShader = (quality.detailedGround ? "#define GROUND_DETAILED\n" : "") + GROUND_SURFACES + code + shader.fragmentShader
        .replace("#include <map_fragment>", "diffuseColor.rgb = wildSurface(length(vViewPosition), vColor.rgb);")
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
      if (item.sculpted && this.fallen?.has(item.sculpted.model)) continue;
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

  /** Everything that is drawn here and in the forest without a sculpted model, for a file. */
  models(looks: TreeLooks, wood: (kind: BarkKind) => SurfacePictures): WildModel[] {
    const made = new WildModels(looks, wood);
    return [
      ...this.items.filter(({ sculpted }) => !sculpted || !this.fallen?.has(sculpted.model)).map((item) => made.thing(item)),
      ...this.growing.map((bush) => made.bush(bush)),
    ];
  }

  /** Sculpted trunks, stumps and branches for a file, one node each. */
  sculpted(): THREE.Mesh[] { return this.fallen?.copies() ?? []; }

  /** Everything wild for a file that holds a whole world. */
  nodes(...looks: Parameters<Wild["models"]>): THREE.Object3D[] { return [...this.sculpted(), ...wildNodes(this.models(...looks))]; }

  /** Call once per frame. Returns true when things changed their detail. */
  update(camera: THREE.Vector3): boolean {
    const sculpted = this.fallen?.update(camera) ?? false;
    if (!this.items.length || camera.distanceToSquared(this.seenFrom) < 6) return sculpted;
    this.seenFrom.copy(camera);
    this.arrange();
    return true;
  }

  /** Leave the ground bare. */
  empty() {
    for (const mesh of this.batches.values()) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose(); }
    this.fallen?.dispose();
    this.fallen = null;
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

const TINTS: Record<BarkKind, string> = { pine: "#66503f", broadleaf: "#655749", palm: "#6b5c4b", dead: "#6d6358", oak: "#5f5347", birch: "#6a655b" };
const Y = new THREE.Vector3(0, 1, 0);

function itemOf(thing: WildThing): Item {
  const { kind, size, tone, turn } = thing, up = new THREE.Vector3(...thing.up), at = new THREE.Vector3(thing.x, thing.y, thing.z), tint = new THREE.Color("#ffffff"), scale = new THREE.Vector3(size, size, size);
  // A trunk lies along the ground, and a stump and a cactus grew straight up.
  const lean = LYING.includes(kind) ? 1 : 0.15;
  const place = new THREE.Quaternion().setFromUnitVectors(Y, up.clone().lerp(Y, 1 - lean).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(Y, turn));
  const skin = kind === "cactus" ? "cactus" : kind === "driftwood" ? "drift" : BARK[thing.tree];
  const drawn = fallenModel(thing), sculpted = drawn ? { model: drawn.model, copy: fallenCopy(drawn.scale, at, place) } : undefined;
  let body: Body = kind === "bush" || kind === "sapling" ? "log" : kind === "branch" ? "driftwood" : kind, wide: number;
  if (kind === "log") {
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
  if (kind === "log" || kind === "stump" || kind === "branch") tint.set(TINTS[BARK[thing.tree]]).multiplyScalar(0.8 + tone * 0.4);
  if (kind === "driftwood") tint.set("#8d8172").lerp(new THREE.Color("#a59a8b"), tone);
  return { sculpted, body, skin, shape: thing.shape, at, matrix: new THREE.Matrix4().compose(at, place, scale), tint, wide };
}

/** What the forest draws, because it has leaves. */
const GROWS: readonly WildThing["kind"][] = ["bush", "sapling"];
/** How wide a young tree is next to its height, and the green of its leaves. */
const YOUNG: Partial<Record<TreeKind, [number, string]>> = { pine: [0.52, "#4a6a45"], oak: [0.62, "#5f8046"], birch: [0.44, "#7a9a55"], willow: [0.66, "#88a058"], poplar: [0.30, "#64874c"], apple: [0.68, "#678c4b"] };

function saplingOf({ x, y, z, size, tone, turn, tree, shape }: WildThing): Growing {
  const [wide, green] = YOUNG[tree] ?? [0.56, "#567f4a"];
  return {
    kind: tree, shape, at: new THREE.Vector3(x, y - 0.03, z), height: size, width: size * wide * (0.88 + tone * 0.26), turn,
    leaf: new THREE.Color(green).multiplyScalar(0.85 + tone * 0.35), bark: barkOf(tree).multiplyScalar(0.9 + tone * 0.2),
  };
}

const GREENS = ["#7d9c4e", "#8fae52", "#6f9450", "#a2b45a"];

function growingOf(thing: WildThing, dry: boolean, theme: string): Growing {
  const leaf = new THREE.Color(dry ? "#a39560" : theme === "fantasy" ? "#6d8f86" : GREENS[thing.shape % GREENS.length]).multiplyScalar(0.82 + thing.tone * 0.4);
  return {
    kind: dry ? "scrub" : "bush", shape: thing.shape, at: new THREE.Vector3(thing.x, thing.y - 0.03, thing.z),
    height: thing.size, width: thing.size * (1.1 + thing.tone * 0.5), turn: thing.turn, leaf, bark: new THREE.Color("#4a3a2c"),
  };
}
