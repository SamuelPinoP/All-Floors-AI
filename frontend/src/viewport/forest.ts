import * as THREE from "three";
import type { Preview, SceneObject } from "../types";
import { trunkOf } from "../lib/trees";
import { seated } from "./ground/shape";
import type { Quality } from "./quality";
import { firNeedles } from "./foliage/needles";
import { closeBark } from "./closeBark";
import { FarTrees, type FarModel, type FarTree } from "./foliage/farTrees";
import { CloseLeaves, GIVES_WAY, type NearTree, type SprigKind } from "./foliage/closeLeaves";
import { farCards, withWind } from "./foliage/leave";
import { palmLeaves } from "./foliage/palms";
import { CLEAR, LEAF_COLOUR, leafPictures, photograph, type Foliage } from "./foliage/photograph";
import { broadLeaves } from "./foliage/sprigs";
import { pictureMaps, type SurfacePictures } from "./surfacePictures";
import { GROUND_NOISE } from "./terrainSurface";
import { BARK_PEAK, barkTiles, NATURAL_BARK, type BarkTiles } from "./treeBark";
import type { Post } from "./wild/places";
import { ageOf, AGES, EACH, isNamed, NAMED_TREES } from "./treeHabits";
import { treeShape, type BarkKind, type LeafKind, type TreeDetail, type TreeKind, type TreeShape } from "./treeShapes";
import { Trodden, TRODDEN_GLSL } from "./meadow/trodden";
import { WIND_GLSL, type Wind } from "./wind";

const KINDS: Record<string, TreeKind> = { pine_tree: "pine", broadleaf_tree: "broadleaf", palm_tree: "palm", dead_tree: "dead", shrub: "bush", moss_patch: "bush" };
const SPECIES: Record<string, TreeKind> = { palm: "palm", broadleaf: "broadleaf", dead: "dead" };
for (const kind of NAMED_TREES) KINDS[`${kind}_tree`] = SPECIES[kind] = kind;
/** Different trees of each kind, the same ones close by and far away. */
const SHAPES = 5;

/** Metres along one side of a square of trees that are looked at together. */
const PLOT = 48;

/** The kind of tree to draw, or null for objects that are not trees or have a material of their own. */
export function treeKind(object: Pick<SceneObject, "kind" | "asset" | "material" | "species">): TreeKind | null {
  if (object.kind !== "tree" || object.material) return null;
  if (object.asset) return KINDS[object.asset.archetype] ?? null;
  return SPECIES[object.species ?? ""] ?? "pine";
}

/** Which of its kind's few shapes a tree has, so that alike trees can share one model. */
export const treeModel = (object: SceneObject, kind: TreeKind) => `${kind}-${growingShape(treeOf(object, kind))}`;
/** Which of its kind's shapes something that grows has. */
export const growingShape = ({ kind, shape, height, width }: Pick<Growing, "kind" | "shape" | "height" | "width">) => isNamed(kind) ? AGES.indexOf(ageOf(kind, height, width)) * EACH + shape % EACH : shape % SHAPES;

const treeKey = (tree: Growing) => `${tree.kind}-${growingShape(tree)}`;

/** Something with bark or leaves that stands in the world without being one of its objects. */
export interface Growing {
  kind: TreeKind;
  shape: number;
  at: THREE.Vector3;
  height: number;
  width: number;
  turn: number;
  leaf: THREE.Color;
  bark: THREE.Color;
}

interface Tree extends Growing {
  id: string | null;
  /** It stands on the hills around the land. */
  scenery?: boolean;
}

/** Whose bark and leaves a kind has. */
const BARK_OF: Record<TreeKind, BarkKind> = { pine: "pine", broadleaf: "broadleaf", palm: "palm", dead: "dead", bush: "broadleaf", scrub: "dead", oak: "oak", birch: "birch", willow: "oak", poplar: "broadleaf", apple: "broadleaf" };
/** The colour of a kind's bark where it isn't that of its pictures. */
const BARK_TONE: Partial<Record<TreeKind, string>> = { willow: "#7f745f", poplar: "#8d8b7c", apple: "#7e7066" };
const LEAF_OF: Record<TreeKind, LeafKind | null> = { pine: "pine", broadleaf: "broadleaf", palm: "palm", dead: null, bush: "broadleaf", scrub: "broadleaf", oak: "oak", birch: "birch", willow: "willow", poplar: "poplar", apple: "apple" };
/** The modelled leaves of each kind, to be photographed. */
const FOLIAGE: Record<LeafKind, () => Foliage> = {
  pine: firNeedles, palm: palmLeaves, broadleaf: broadLeaves(), oak: broadLeaves("oak"), birch: broadLeaves("birch"), willow: broadLeaves("willow"), poplar: broadLeaves("poplar"), apple: broadLeaves("apple"),
};
/** A palm's leaflets are its own, and bare trees have none. */
const hasSprigs = (kind: LeafKind | null): kind is SprigKind => kind !== null && kind !== "palm";
export const isLow = (kind: TreeKind) => kind === "bush" || kind === "scrub";

const WHITE = new THREE.Color(1, 1, 1);
/** What a tree is drawn with when it is a picture of itself. */
const FAR = "far";
/** After how many metres the trees are looked at again. */
const LOOK_AGAIN = 3;
/** Over how much of the way there a shape goes over into the next, before and after its edge. */
const FADE_SHARE = 0.09;

/** One shape that a tree is drawn with, and the distances between which it comes and goes. */
interface Look { key: string; shape: number; detail: TreeDetail; close: boolean; fades: [number, number, number, number] }

interface Batch { wood: THREE.InstancedMesh; leaves: THREE.InstancedMesh | null; fruit: THREE.InstancedMesh | null }

function hash(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return (value ^ (value >>> 15)) >>> 0;
}

/** What the planner calls every tree's bark. It means that nobody chose a colour, so each kind has its own. */
const PLAIN_BARK = "#4a3628";

/** The colour of a kind's bark as it grows. */
export const barkOf = (kind: TreeKind) => new THREE.Color(BARK_TONE[kind] ?? NATURAL_BARK[BARK_OF[kind]]);

function treeOf(planted: SceneObject, kind: TreeKind, terrain?: Preview["terrain"]): Tree {
  const object = terrain ? seated(planted, terrain) : planted;
  const mark = hash(object.id), vary = (shift: number, by: number) => 1 + (((mark >>> shift) & 255) / 255 - 0.5) * by;
  const leaf = new THREE.Color(object.asset?.materials.trim ?? object.accent), body = object.asset?.materials.body ?? PLAIN_BARK;
  const bark = new THREE.Color(body === PLAIN_BARK ? BARK_TONE[kind] ?? NATURAL_BARK[BARK_OF[kind]] : body).multiplyScalar(vary(14, 0.24));
  leaf.setRGB(leaf.r * vary(2, 0.34), leaf.g * vary(6, 0.16), leaf.b * vary(10, 0.30));
  return {
    id: object.id, kind, shape: mark % 60, at: new THREE.Vector3(...object.position),
    height: object.size[1], width: Math.max(object.size[0], object.size[2]), turn: object.rotation_y, leaf, bark,
  };
}

const SWAYING = /* glsl */ `
  uniform float treeTime, treeWind;
  uniform vec2 treeWay;
  ${GROUND_NOISE}
  ${WIND_GLSL}
  ${TRODDEN_GLSL}
  // sway: how far the whole tree carries this place, and how loosely it hangs. hinge: where its limb is joined, and its own beat.
  vec3 swayed(vec3 at, mat4 placed, vec2 sway, vec4 hinge) {
    vec2 root = placed[3].xz, here = (placed * vec4(at, 1.0)).xz;
    float tall = length(placed[1].xyz), wide = length(placed[0].xyz), gust = windGust(here, treeTime, treeWay);
    // The trunk leans with the gust and rocks back on its own time.
    float rock = sin(treeTime * 1.05 + dot(root, vec2(0.083, 0.061)));
    vec3 push = vec3(treeWay.x, 0.0, treeWay.y) * treeWind * sway.x * tall * (0.004 + gust * 0.030 + rock * (0.003 + gust * 0.007));
    // Each limb swings around the place where it's joined: along the wind, up and down, a little to the side.
    float reach = length((at - hinge.xyz) * vec3(wide, tall, wide)), beat = hinge.w * 6.283, swing = treeWind * (0.18 + gust) * min(reach, 5.0);
    push += vec3(treeWay.x, 0.0, treeWay.y) * swing * (0.022 * reach + 0.030 * sin(treeTime * (1.3 + hinge.w * 0.7) + beat));
    push += vec3(-treeWay.y, 0.0, treeWay.x) * swing * 0.022 * sin(treeTime * (1.0 + hinge.w * 0.9) + beat * 1.7);
    push.y += swing * 0.045 * sin(treeTime * (1.6 + hinge.w * 0.8) + beat * 2.3) - swing * 0.010 * reach;
    // A bush gives way to whoever brushes past, and swings back.
    if (tall < 3.2) {
      vec4 past = troddenAt(here);
      push += vec3(past.x, -0.3, past.y) * past.w * past.w * (0.34 + 0.06 * sin(treeTime * 9.0 + beat)) * smoothstep(0.05, 0.6, at.y * tall);
    }
    // Leaves tremble on their twigs, each a little later than the next.
    vec3 late = at * vec3(61.0, 83.0, 71.0);
    push += vec3(sin(treeTime * 7.3 + late.x + late.y), sin(treeTime * 6.1 + late.y + late.z), sin(treeTime * 6.7 + late.z + late.x)) * treeWind * (0.25 + gust) * sway.y * 0.040;
    // The instance matrix turns and scales, so undo both before adding metres.
    vec2 east = placed[0].xz / wide, north = placed[2].xz / wide;
    return at + vec3(dot(push.xz, east) / wide, push.y / tall, dot(push.xz, north) / wide);
  }
`;
const SWAY = /* glsl */ `
  attribute vec2 sway;
  attribute vec4 hinge;
  ${SWAYING}
  vec3 swayed(vec3 at, mat4 placed) { return swayed(at, placed, sway, hinge); }
`;

/**
 * How a tree goes over into its simpler shape and back: both stand there for a few metres, one of them point by point in
 * place of the other. `fades` holds the distances between which this shape comes, and those between which it goes.
 */
const FADES = /* glsl */ `
  attribute vec4 fades;
  uniform vec3 treeEye;
  varying vec2 vFades;
  void fadeAt(mat4 placed) { float away = distance(placed[3].xyz, treeEye); vFades = vec2(smoothstep(fades.x, fades.y, away), smoothstep(fades.z, fades.w, away)); }
`;
/** Cards of leaves do the same one by one, each on its own: they grow out of their middle, or shrink into it. */
const CARDS = /* glsl */ `
  attribute vec3 heart;
  attribute vec4 fades;
  uniform vec3 treeEye;
  vec3 grown(vec3 at, mat4 placed) {
    float away = distance(placed[3].xyz, treeEye), turn = fract(sin(dot(heart, vec3(127.1, 311.7, 74.7))) * 4375.85);
    vec2 come = clamp((vec2(smoothstep(fades.x, fades.y, away), smoothstep(fades.z, fades.w, away)) * 1.3 - turn) / 0.3, 0.0, 1.0);
    return mix(heart, at, come.x * (1.0 - come.y));
  }
`;
const FADED = "varying vec2 vFades;\n";
const FADE_OUT = /* glsl */ `
  if (vFades.x < 1.0 || vFades.y > 0.0) {
    float grit = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
    if (grit >= vFades.x || grit < vFades.y) discard;
  }
`;

/** A card seen from its edge is a streak of squashed leaves, so it fades out before that. */
const LEAF_EDGE = "vec3 cardFace = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\n sampledDiffuseColor.a *= smoothstep(0.06, 0.34, abs(dot(cardFace, normalize(vViewPosition))));";

/** Turns the surface of a leafy card into that of the leaf that is seen there. */
const LEAF_FACES = /* glsl */ `
  vec3 leafSide = normal;
  float leafNear = 1.0 - smoothstep(1.0, 4.5, leafBlur);
  if (leafNear > 0.0) {
    vec3 cardX = dFdx(-vViewPosition), cardY = dFdy(-vViewPosition);
    vec2 pictureX = dFdx(vMapUv), pictureY = dFdy(vMapUv);
    float turned = pictureX.x * pictureY.y - pictureY.x * pictureX.y < 0.0 ? -1.0 : 1.0;
    vec3 across = normalize((cardX * pictureY.y - cardY * pictureX.y) * turned), along = normalize((cardY * pictureX.x - cardX * pictureY.x) * turned);
    vec3 shape = texture2D(leafShape, vMapUv).xyz * 2.0 - 1.0;
    vec3 leafFace = normalize(across * shape.x + along * shape.y + normalize(cross(across, along)) * shape.z);
    // The upper side is waxy, the underside dull.
    if (dot(leafFace, vViewPosition) < 0.0) leafFace = -leafFace;
    else roughnessFactor = mix(roughnessFactor, 0.52, leafNear);
    leafSide = normalize(mix(normal, leafFace, leafNear));
    normal = normalize(mix(normal, leafFace, 0.55 * leafNear));
  }
`;

const BARK: Record<BarkKind, string> = {
  pine: `float ridge = barkNoise(vec2(p.x * 9.0, p.y * 2.6)) * 0.6 + barkNoise(vec2(p.x * 21.0, p.y * 9.0)) * 0.4;
    ridge = smoothstep(0.28, 0.72, ridge); tone = mix(vec3(0.55, 0.53, 0.54), vec3(1.40, 1.22, 1.12), ridge);`,
  broadleaf: `float bend = barkNoise(p * vec2(6.0, 1.4)) * 1.3;
    float ridge = abs(fract(p.x * 9.0 + bend) - 0.5) * 2.0 * 0.75 + barkNoise(vec2(p.x * 26.0, p.y * 8.0)) * 0.35;
    ridge = smoothstep(0.15, 0.85, ridge); tone = mix(vec3(0.55, 0.60, 0.66), vec3(1.30, 1.42, 1.58), ridge);
    tone = mix(tone, vec3(0.85, 1.15, 0.55), smoothstep(0.55, 0.8, barkNoise(p * vec2(3.0, 0.8) + 7.0)) * 0.35);`,
  palm: `float ring = fract(p.y * 5.2 + barkNoise(vec2(p.x * 6.0, p.y * 3.0)) * 0.35);
    float ridge = smoothstep(0.0, 0.16, ring) * smoothstep(1.0, 0.90, ring) * (1.0 - ring * 0.35) * (0.8 + barkNoise(vec2(p.x * 30.0, p.y * 6.0)) * 0.3);
    tone = mix(vec3(0.70, 0.76, 0.82), vec3(1.75, 1.95, 2.15), ridge);`,
  dead: `float ridge = barkNoise(vec2(p.x * 16.0, p.y * 1.8)) * 0.65 + barkNoise(vec2(p.x * 40.0, p.y * 6.0)) * 0.35;
    ridge = smoothstep(0.25, 0.75, ridge); tone = mix(vec3(1.0, 0.98, 0.96), vec3(2.6, 2.55, 2.45), ridge);`,
  oak: `float bend = barkNoise(p * vec2(5.0, 1.8)) * 1.5;
    float ridge = abs(fract(p.x * 7.0 + bend) - 0.5) * 2.0 * 0.7 + barkNoise(vec2(p.x * 20.0, p.y * 11.0)) * 0.42;
    ridge = smoothstep(0.18, 0.82, ridge); tone = mix(vec3(0.46, 0.50, 0.54), vec3(1.28, 1.38, 1.50), ridge);
    tone = mix(tone, vec3(0.85, 1.15, 0.55), smoothstep(0.5, 0.8, barkNoise(p * vec2(3.0, 0.8) + 7.0)) * 0.45);`,
  birch: `float dash = step(0.55, barkHash(floor(vec2(p.x * 7.0, p.y * 30.0)))) * smoothstep(0.35, 0.15, abs(fract(p.y * 30.0) - 0.5)) * smoothstep(0.48, 0.30, abs(fract(p.x * 7.0) - 0.5));
    float ridge = 0.6 + 0.25 * barkNoise(vec2(p.x * 6.0, p.y * 40.0)) - 0.4 * dash; tone = mix(vec3(2.0, 2.15, 2.35), vec3(0.4), dash);
    tone = mix(tone, vec3(0.30), smoothstep(0.62, 0.72, barkNoise(p * vec2(3.0, 2.2) + 3.0)));`,
};

/** `barkAt(place, tone)`: how high the bark is at a place on a limb, and its colour next to the tree's own. */
export const barkGrain = (kind: BarkKind) => /* glsl */ `
  float barkHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float barkNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(barkHash(i), barkHash(i + vec2(1, 0)), f.x), mix(barkHash(i + vec2(0, 1)), barkHash(i + vec2(1, 1)), f.x), f.y);
  }
  float barkAt(vec2 p, out vec3 tone) { ${BARK[kind]} return ridge; }
`;

/** Noise that matches the ground shader's, to know where its far woods are. */
function groundNoise(x: number, y: number) {
  const fract = (v: number) => v - Math.floor(v);
  const cell = (cx: number, cy: number) => {
    let a = fract(cx * 0.1031), b = fract(cy * 0.1031), c = a;
    const add = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
    a += add; b += add; c += add;
    return fract((a + b) * c);
  };
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), lerp = THREE.MathUtils.lerp;
  return lerp(lerp(cell(ix, iy), cell(ix + 1, iy), u), lerp(cell(ix, iy + 1), cell(ix + 1, iy + 1), u), v);
}

/** Where a kind's crown is: its middle, half its width and half its height, next to the tree's own size. */
const CROWNS: Record<TreeKind, [number, number, number]> = {
  pine: [0.52, 0.40, 0.45], broadleaf: [0.66, 0.50, 0.35], palm: [0.84, 0.62, 0.14], dead: [0.62, 0.40, 0.36], bush: [0.5, 0.5, 0.5], scrub: [0.5, 0.5, 0.5],
  oak: [0.60, 0.50, 0.38], birch: [0.60, 0.46, 0.38], willow: [0.54, 0.50, 0.42], poplar: [0.54, 0.48, 0.45], apple: [0.60, 0.50, 0.36],
};

/** A tree's crown in shares of its width and height (see CROWNS), or null when it has no leaves to speak of. */
export function crownOf(object: SceneObject): [number, number, number] | null {
  const kind = treeKind(object);
  return kind && kind !== "dead" ? CROWNS[kind] : null;
}

/** How many square metres a tree of a dense wood has for itself. */
const WOOD_ROOM = 64;

/** The trees of the world's own land, which the woods around it are like. Those of a floor stay on it. */
function ownTrees(trees: readonly Tree[]): Tree[] {
  const own = trees.filter(({ id }) => !/^f\d+_/.test(id ?? ""));
  return own.length ? own : trees.slice();
}

/**
 * Every tree of the world: branches, bark and leaves that move in the wind.
 *
 * Trees are drawn as copies of a few shapes per kind, with fewer and larger leaves further away.
 * They stay single objects: `raycast` tells which one a click hits.
 */
export class Forest extends THREE.Object3D {
  private trees: Tree[] = [];
  private batches = new Map<string, Batch>();
  private leafMaterials = new Map<LeafKind, THREE.MeshStandardMaterial>();
  private leafShadows = new Map<LeafKind, THREE.MeshDepthMaterial>();
  private barkMaterials = new Map<string, THREE.MeshStandardMaterial>();
  private barks = new Map<BarkKind, BarkTiles | null>();
  private fruitSkin: THREE.MeshStandardMaterial | null = null;
  private disposables: { dispose: () => void }[] = [];
  private seenFrom = new THREE.Vector3(Infinity, 0, 0);
  private uniforms;
  /** Leaves with a shape, on the trees next to the camera, and the trees that may be asked for them. */
  private closeLeaves: CloseLeaves | null = null;
  private around: { tree: Tree; key: string }[] = [];
  private changed = false;
  /** Trees far away, as pictures of their models, and the shapes that are still to be photographed. */
  private far: FarTrees | null = null;
  private unpictured: [string, Tree][] = [];
  /** Which card stands for which tree, and whether all of them have to be laid out again. */
  private cards = new Map<Tree, number>();
  private moved = false;
  /** Shapes have to be photographed again while somebody sees their cards. */
  private again = false;

  /** Without a renderer, leaves have no picture. */
  constructor(private quality: Quality, wind: Wind, private anisotropy: number, private renderer: THREE.WebGLRenderer | null = null, trodden: Trodden["uniforms"] = new Trodden(false).uniforms) {
    super();
    this.name = "forest";
    this.uniforms = { treeTime: wind.time, treeWind: wind.strength, treeWay: wind.direction, treeEye: { value: new THREE.Vector3(0, 1e5, 0) }, ...trodden };
    const [reach, most] = quality.closeLeaves;
    if (renderer && quality.farPictures) {
      const { treeTime, treeWind, treeWay, treeEye, ...past } = this.uniforms, [most, megabytes] = quality.farPictures;
      this.far = new FarTrees(renderer, most, megabytes, { sway: SWAYING, fades: FADES, fadeOut: FADE_OUT, moves: { treeTime, treeWind, treeWay, treeEye, ...past } }, quality.antialias);
    }
    if (reach) this.add(this.closeLeaves = new CloseLeaves(reach, most, `attribute vec4 hinge;\n${SWAYING}`, this.uniforms, quality.leafSize, quality.antialias));
  }

  private terrain: Preview["terrain"] | undefined;
  /** What was made of each kind, variant and detail, and what is still to be made. */
  private shapes = new Map<string, TreeShape>();
  private coming: [string, TreeKind, number, TreeDetail, boolean][] = [];

  /** Replace all trees. `wild` ones are scenery that can't be picked. Returns the objects that are drawn here. */
  plant(objects: SceneObject[], preview: Preview, outside: ((x: number, z: number) => number) | null, wild: Growing[] = [], wet: (x: number, z: number) => boolean = () => false): Set<string> {
    const drawn = new Set<string>();
    this.trees = [];
    this.terrain = preview.terrain;
    for (const object of objects) {
      const kind = treeKind(object);
      if (!kind) continue;
      this.trees.push(treeOf(object, kind, preview.terrain));
      drawn.add(object.id);
    }
    if (outside && drawn.size >= 12) this.trees.push(...this.beyond(preview, outside, wet));
    this.trees.push(...wild.map((plant) => ({ ...plant, id: null })));
    this.moved = true;
    const seen = this.cards.size > 0;
    this.unpictured = this.unseen();
    this.again = seen && this.waiting;
    this.fill();
    const wanted = new Map<string, Forest["coming"][number]>();
    for (const { kind, shape } of this.trees.map((tree) => ({ kind: tree.kind, shape: growingShape(tree) }))) for (const detail of [0, 1, 2] as const) for (const close of detail || isLow(kind) || !this.quality.barkReach ? [false] : [true, false]) {
      const key = `${kind}-${shape}-${close ? "close" : detail}`;
      if (!this.shapes.has(key)) wanted.set(key, [key, kind, shape, detail, close]);
    }
    this.coming = [...wanted.values()];
    this.closeLeaves?.ready(new Set(this.trees.map(({ kind }) => LEAF_OF[kind]).filter(hasSprigs)));
    return drawn;
  }

  /** The trunks in the woods around the terrain that stand no further from its middle than somebody can walk. */
  posts(far: number): Post[] {
    return this.trees.filter(({ scenery, kind, at }) => scenery && !isLow(kind) && Math.max(Math.abs(at.x), Math.abs(at.z)) < far + 2).map(({ kind, at, width }) => ({ x: at.x, z: at.z, reach: trunkOf({ species: kind, foliage: undefined, size: [width, 0, 0] }), tall: Infinity }));
  }

  has(id: string): boolean {
    return this.trees.some((tree) => tree.id === id);
  }

  /** Shows one tree as this object describes it. Returns false when the object isn't a tree drawn here. */
  show(object: SceneObject): boolean {
    const index = this.trees.findIndex((tree) => tree.id === object.id), kind = treeKind(object);
    if (index < 0 || !kind) return false;
    const before = this.trees[index], after = this.trees[index] = treeOf(object, kind, this.terrain), card = this.cards.get(before);
    if (!isLow(kind) && !this.far?.knows(treeKey(after))) { this.unpictured.push(...this.unseen()); this.again = true; }
    // While a tree is dragged about, the thousands around it stay as they are.
    if (this.far && card !== undefined && !isLow(kind) && this.far.has(treeKey(after))) {
      this.cards.delete(before);
      this.cards.set(after, card);
      this.far.change(card, this.card(after));
    } else this.moved = true;
    this.fill();
    return true;
  }

  /** Woods on the hills around the terrain, of the kinds that grow in it. They are scenery and can't be picked. */
  private beyond(preview: Preview, outside: (x: number, z: number) => number, wet: (x: number, z: number) => boolean): Tree[] {
    const size = preview.terrain.size_m, inside = ownTrees(this.trees), dry = ["canyon", "plateau"].includes(preview.terrain.preset);
    const sea = preview.water.visible && preview.water.kind.startsWith("sea") ? preview.water.level_m + 2.5 : -Infinity;
    const cold = !["island", "coastal", "lake", "flat", "canyon", "plateau"].includes(preview.terrain.preset);
    const treeline = cold ? Math.max(180, preview.terrain.relief_m * 0.62) * 0.8 : Infinity;
    const found: { i: number; x: number; y: number; z: number; out: number; edge: number; worth: number }[] = [], reach = size * 1.7;
    const along = Math.min(0.5, inside.length / (size * size) * WOOD_ROOM), tries = Math.min(300_000, (2 * reach) ** 2 / WOOD_ROOM);
    // The same scattering every time: one try per point of a sequence that fills a square evenly.
    for (let i = 1; i < tries; i++) {
      const x = ((i * 0.7548776662) % 1 - 0.5) * 2 * reach, z = ((i * 0.5698402910) % 1 - 0.5) * 2 * reach;
      const beyond = Math.max(Math.abs(x), Math.abs(z)) / size - 0.5;
      if (beyond < 0.004) continue;
      const broad = groundNoise(x * 0.011, z * 0.011) * 0.6 + groundNoise(x * 0.034 + 7, z * 0.034 + 7) * 0.4;
      const wooded = groundNoise(x * 0.0052 + 31, z * 0.0052 + 31) * 0.6 + broad * 0.4, woods = THREE.MathUtils.smoothstep(wooded, 0.40, 0.56);
      // Next to the terrain they stand as far apart as in it. Further out they gather in woods, with a few by themselves between them.
      const out = THREE.MathUtils.smoothstep(beyond * size, 8, Math.max(130, size * 0.16)), chance = THREE.MathUtils.lerp(along, dry ? 0.04 : Math.max(woods, along * 0.14), out), luck = (i * 0.6180339887) % 1;
      if (luck > chance) continue;
      const y = outside(x, z);
      if (y < sea || y > treeline * (0.85 + broad * 0.3) || wet(x, z)) continue;
      if (Math.hypot(outside(x + 4, z) - y, outside(x, z + 4) - y) / 4 > 0.75) continue;
      // Those by themselves and next to the terrain always count.
      found.push({ i, x, y, z, out, edge: 1 - woods, worth: !this.far ? (i * 0.2360679775) % 1 : luck < along * (1 - out * 0.86) ? 2 : wooded - Math.abs(beyond - 0.25) * 0.12 - ((i * 0.2360679775) % 1) * 0.04 });
    }
    // Where there is room for more trees than may be drawn, there are fewer woods, not thinner ones. Without pictures they are so few that they stand by themselves.
    return found.sort((one, other) => other.worth - one.worth).slice(0, this.quality.sceneryTrees).map(({ i, x, y, z, out, edge }) => {
      // The edge of a wood is young. Far out crowns are wider, so that they close over the wood with fewer trees.
      const like = inside[(i * 7919) % inside.length], scale = (0.8 + ((i * 0.381966) % 1) * 0.5) * (1 - 0.4 * out * edge * ((i * 0.7236) % 1));
      return { ...like, id: null, shape: i % 60, at: new THREE.Vector3(x, y - 0.1, z), height: like.height * scale * (1 + 0.1 * out), width: like.width * scale * (1 + 0.35 * out), turn: i * 2.4, scenery: true };
    });
  }

  /** The bark of a kind. `close` is for wood that says how far bark lifts it (`closeBark`). */
  private bark(kind: BarkKind, close = false): THREE.MeshStandardMaterial {
    const name = `${kind}-${close}`, existing = this.barkMaterials.get(name);
    if (existing) return existing;
    // A tree is looked at again after three metres of walking, so its bark may only stand out nearer than that.
    const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 }), damp = kind === "pine" || kind === "broadleaf" || kind === "oak", stands = Math.max(1, this.quality.barkReach - 3);
    if (!this.barks.has(kind)) this.barks.set(kind, this.renderer ? barkTiles(this.renderer, kind, this.quality.surfaceSize, this.anisotropy) : null);
    const tiles = this.barks.get(kind)!;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms, { barkTone: { value: tiles?.tone }, barkRelief: { value: tiles?.relief } });
      shader.vertexShader = `${SWAY}${FADES}\nvarying vec2 vBark;\nvarying float vBarkUp;\nvarying vec3 vBarkOut;\n${close ? "attribute vec3 bulge;\nuniform sampler2D barkTone;\nvarying float vBarkStands;\n" : ""}` + shader.vertexShader.replace("#include <begin_vertex>", `
        ${close ? `// It rises while the camera walks the last metres to the trunk, so nobody sees it start.
        vBarkStands = 1.0 - smoothstep(${(stands * 0.55).toFixed(2)}, ${stands.toFixed(2)}, distance(cameraPosition.xz, (modelMatrix * instanceMatrix[3]).xz));
        vec3 barkAt = position + bulge * vBarkStands * (textureLod(barkTone, uv, ${Math.max(0, Math.log2(this.quality.surfaceSize / 72)).toFixed(1)}).a - 0.45);` : "vec3 barkAt = position;"}
        vec3 transformed = swayed(barkAt, instanceMatrix);
        fadeAt(instanceMatrix);
        vBark = uv;
        vBarkUp = position.y * length(instanceMatrix[1].xyz);
        vBarkOut = mat3(instanceMatrix) * normal;`);
      shader.fragmentShader = `
        ${FADED}varying vec2 vBark;
        varying float vBarkUp;
        varying vec3 vBarkOut;
        ${close ? "varying float vBarkStands;" : ""}
        uniform sampler2D barkTone, barkRelief;
        ` + shader.fragmentShader
        .replace("#include <map_fragment>", `${FADE_OUT}
          vec4 barkSeen = texture2D(barkTone, vBark), barkShape = texture2D(barkRelief, vBark);
          // Nearer than the picture is sharp, the same bark carries on in small.
          vec2 barkWide = vec2(length(vec2(dFdx(vBark.x), dFdy(vBark.x))), length(vec2(dFdx(vBark.y), dFdy(vBark.y)))) * ${this.quality.surfaceSize.toFixed(1)};
          float barkNear = 1.0 - smoothstep(0.25, 1.1, max(barkWide.x, barkWide.y));
          vec2 barkSmall = vBark * vec2(${FINE[kind].map((n) => n.toFixed(1)).join(", ")}) + 0.37;
          vec4 barkGrain = texture2D(barkTone, barkSmall);
          barkSeen.rgb *= mix(1.0, 0.50 + 1.0 * barkGrain.a, barkNear);
          barkShape.xy += (texture2D(barkRelief, barkSmall).xy - 0.5) * 0.8 * barkNear;
          ${close ? `// Shadow maps are too coarse for the shade that ridges throw into the furrows beside them.
          barkSeen.rgb *= mix(1.0, mix(0.62, 1.04, smoothstep(0.12, 0.55, barkSeen.a)), vBarkStands);` : ""}
          vec3 barkColour = diffuseColor.rgb * barkSeen.rgb * barkSeen.rgb * ${BARK_PEAK.toFixed(1)};
          ${damp ? `// Moss likes the damp foot of a trunk and its northern side.
          float barkMoss = smoothstep(0.55, 1.0, barkSeen.a * 0.45 + 0.55 * exp(-max(0.0, vBarkUp) * 1.1) + 0.30 * smoothstep(0.2, 1.0, -normalize(vBarkOut).z) * exp(-max(0.0, vBarkUp) * 0.35));
          barkColour = mix(barkColour, mix(vec3(0.030, 0.050, 0.010), vec3(0.115, 0.155, 0.030), barkSeen.a), barkMoss * 0.75);` : ""}
          diffuseColor.rgb = barkColour * mix(vec3(0.44, 0.38, 0.32), vec3(1.0), smoothstep(-0.05, 0.22, vBarkUp + (barkSeen.a - 0.5) * 0.12));`)
        .replace("#include <normal_fragment_maps>", `
          vec3 barkX = dFdx(-vViewPosition), barkY = dFdy(-vViewPosition), barkA = cross(barkY, normal), barkB = cross(normal, barkX);
          vec2 barkU = dFdx(vBark), barkV = dFdy(vBark), barkTilt = barkShape.xy * 2.0 - 1.0;
          vec3 barkAcross = barkA * barkU.x + barkB * barkV.x, barkAlong = barkA * barkU.y + barkB * barkV.y;
          float barkSize = max(dot(barkAcross, barkAcross), dot(barkAlong, barkAlong));
          if (barkSize > 0.0) normal = normalize((barkAcross * barkTilt.x + barkAlong * barkTilt.y) * inversesqrt(barkSize) + normal * sqrt(max(0.05, 1.0 - dot(barkTilt, barkTilt))));`)
        .replace("#include <aomap_fragment>", `#include <aomap_fragment>
          reflectedLight.indirectDiffuse *= barkShape.z;
          reflectedLight.indirectSpecular *= barkShape.z * barkShape.z;`);
    };
    material.customProgramCacheKey = () => `tree-bark-${damp}-${close}`;
    this.barkMaterials.set(name, material);
    this.disposables.push(material);
    return material;
  }

  private leaf(kind: LeafKind): THREE.MeshStandardMaterial {
    const existing = this.leafMaterials.get(kind);
    if (existing) return existing;
    const side = this.quality.leafSize, sharp = Math.min(8, this.renderer?.capabilities.getMaxAnisotropy() ?? 1);
    const drawn = this.renderer ? photograph(this.renderer, FOLIAGE[kind](), side, sharp) : null, map = drawn?.textures[0] ?? new THREE.Texture(), faces = drawn?.textures[1] ?? null;
    const material = new THREE.MeshStandardMaterial({
      map, alphaTest: 0.42, alphaToCoverage: this.quality.antialias, side: THREE.DoubleSide, vertexColors: true, roughness: 0.80, metalness: 0,
    });
    // Smaller copies of a picture blur its leaves away; make up for it so far crowns stay full.
    const picture = `
      vec4 sampledDiffuseColor = texture2D(map, vMapUv);
      vec2 leafStep = vMapUv * ${side.toFixed(1)};
      float leafBlur = max(0.0, 0.5 * log2(max(dot(dFdx(leafStep), dFdx(leafStep)), dot(dFdy(leafStep), dFdy(leafStep)))));
      sampledDiffuseColor.a *= 1.0 + leafBlur * ${kind === "pine" ? "0.08" : "0.30"};`;
    const close = kind === "palm" ? null : this.closeLeaves;
    // A palm's leaflets aren't cards.
    const cards = kind !== "palm";
    const move = (shader: THREE.WebGLProgramParametersWithUniforms, givesWay = false, fades = false) => {
      Object.assign(shader.uniforms, this.uniforms, givesWay ? close!.uniforms : {});
      const placed = cards ? "grown(swayed(position, instanceMatrix), instanceMatrix)" : "swayed(position, instanceMatrix)";
      shader.vertexShader = `${SWAY}${cards ? CARDS : fades ? FADES : ""}${givesWay ? GIVES_WAY : ""}${shader.vertexShader.replace("#include <begin_vertex>", `vec3 transformed = ${givesWay ? `givesWay(${placed}, instanceMatrix)` : placed};${fades && !cards ? "\nfadeAt(instanceMatrix);" : ""}`)}`;
    };
    material.onBeforeCompile = (shader) => {
      move(shader, !!close, true);
      shader.uniforms.leafShape = { value: faces };
      shader.vertexShader = `varying float vDeep;\n${shader.vertexShader.replace("#include <color_vertex>", "#include <color_vertex>\nvDeep = color.g;")}`;
      shader.fragmentShader = `#define LEAF_THROUGH ${kind === "pine" ? "0.35" : "0.75"}\n#define LEAF_SIDE leafSide\n#define LEAF_OPEN vDeep\nuniform sampler2D leafShape;\nvarying float vDeep;\n${cards ? "" : FADED}` + shader.fragmentShader
        // A palm's leaflets are cut out one by one, so they aren't cards that show their edge.
        .replace("#include <map_fragment>", `${cards ? "" : FADE_OUT}${picture}\n ${LEAF_COLOUR}\n${kind === "palm" ? "" : LEAF_EDGE}\n diffuseColor *= sampledDiffuseColor;`)
        // Both sides of a leaf use the crown's own shape, so a crown is lit as one soft mass. Close by, each leaf also shows which way it faces.
        .replace("#include <normal_fragment_begin>", `vec3 normal = normalize(vNormal);\n vec3 nonPerturbedNormal = normal;\n${LEAF_FACES}`)
        // Inside the crown, little of the sky is in sight.
        .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.42, 1.0, vDeep);\n reflectedLight.indirectSpecular *= 0.6 * vDeep * vDeep;");
    };
    material.customProgramCacheKey = () => `tree-leaf-${kind}`;
    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42, side: THREE.DoubleSide });
    shadow.onBeforeCompile = (shader) => {
      move(shader);
      shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `${picture}\n diffuseColor *= sampledDiffuseColor;`);
    };
    shadow.customProgramCacheKey = () => `tree-shadow-${side}-${kind === "pine"}-${cards}`;
    this.leafMaterials.set(kind, material);
    this.leafShadows.set(kind, shadow);
    this.disposables.push(drawn ?? map, material, shadow);
    return material;
  }

  /** The skin of fruit: smooth, a little waxy, and in the colours that each fruit brings. */
  private skin(): THREE.MeshStandardMaterial {
    if (this.fruitSkin) return this.fruitSkin;
    const material = this.fruitSkin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = `${SWAY}${FADES}${shader.vertexShader.replace("#include <begin_vertex>", "vec3 transformed = swayed(position, instanceMatrix);\n fadeAt(instanceMatrix);")}`;
      shader.fragmentShader = `${FADED}${shader.fragmentShader.replace("#include <map_fragment>", FADE_OUT)}`;
    };
    material.customProgramCacheKey = () => "tree-fruit";
    this.disposables.push(material);
    return material;
  }

  private shape(key: string, kind: TreeKind, shape: number, detail: TreeDetail, close: boolean): TreeShape {
    const known = this.shapes.get(key);
    if (known) return known;
    const made = treeShape(kind, shape, detail);
    if (close) made.wood = closeBark(made.wood, kind, BARK_OF[kind], shape);
    this.shapes.set(key, made);
    return made;
  }

  /**
   * Make one shape that this world's trees need sooner or later. A fine one takes as long as two pictures, so somebody
   * who flies up to a wood would see the world stop at each of them. One a picture, and they are there before that.
   */
  private prepare() {
    const next = this.again ? undefined : this.coming.pop();
    if (next) { this.shape(...next); return; }
    const photo = this.unpictured.pop();
    if (!this.far || !photo) return;
    this.far.photograph(photo[0], this.farModel(photo[1]), !this.unpictured.length);
    if (!this.unpictured.length) { this.moved = true; this.fill(); }
  }

  /** The shapes that have no picture for far away yet, each with a tree that has it. */
  private unseen(): [string, Tree][] {
    const one = new Map(this.far ? this.trees.filter(({ kind }) => !isLow(kind)).map((tree) => [treeKey(tree), tree]) : []);
    return this.far?.want([...one.keys()]).map((key) => [key, one.get(key)!]) ?? [];
  }

  /** Makes everything that is still to come at once, for a picture that shouldn't wait. */
  finish() { while (this.coming.length || this.unpictured.length) this.prepare(); }

  /** What a tree is photographed from: the model that it goes over into, in its plain colours. */
  private farModel({ kind, height, width, shape }: Tree): FarModel {
    const which = growingShape({ kind, shape, height, width }), { wood, leaves } = this.shape(`${kind}-${which}-1`, kind, which, 1, false), leafy = LEAF_OF[kind];
    this.bark(BARK_OF[kind]);
    return { wood, leaves, bark: this.barks.get(BARK_OF[kind])?.tone ?? null, barkPeak: BARK_PEAK, leaf: leafy && this.leaf(leafy).map, leafSide: this.quality.leafSize, blurred: kind === "pine" ? 0.08 : 0.30 };
  }

  private batch(key: string, kind: TreeKind, shape: number, detail: TreeDetail, close: boolean, room: number): Batch {
    const existing = this.batches.get(key);
    if (existing && existing.wood.instanceMatrix.count >= room) return existing;
    const parts = this.shape(key, kind, shape, detail, close);
    for (const mesh of existing ? [existing.wood, existing.leaves, existing.fruit] : []) {
      mesh?.removeFromParent();
      mesh?.dispose();
    }
    const copies = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.ceil(room * 1.25) + 4);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute("fades", new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 4), 4).setUsage(THREE.DynamicDrawUsage));
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.raycast = () => {};
      this.add(mesh);
      return mesh;
    };
    const wood = copies(parts.wood, this.bark(BARK_OF[kind], close)), leafy = LEAF_OF[kind];
    let leaves: THREE.InstancedMesh | null = null;
    if (parts.leaves && leafy) {
      leaves = copies(parts.leaves, this.leaf(leafy));
      leaves.customDepthMaterial = this.leafShadows.get(leafy);
    }
    const batch = { wood, leaves, fruit: parts.fruit ? copies(parts.fruit, this.skin()) : null };
    this.batches.set(key, batch);
    return batch;
  }

  /** The trees that aren't objects, by squares of land, each with how far from it one of them is still a model. */
  private plots: { x: number; z: number; reach: number; trees: Tree[] }[] = [];

  /** Sorts them into their squares, whenever there are others or more of them have pictures. */
  private plot() {
    const plots = new Map<string, Forest["plots"][number]>(), { treeReach: [, middle] } = this.quality;
    for (const tree of this.trees) {
      if (tree.id) continue;
      const x = Math.floor(tree.at.x / PLOT), z = Math.floor(tree.at.z / PLOT), key = `${x},${z}`, pictured = this.far && (tree.scenery || this.cards.has(tree));
      let plot = plots.get(key);
      if (!plot) plots.set(key, plot = { x: x * PLOT, z: z * PLOT, reach: 0, trees: [] });
      plot.trees.push(tree);
      plot.reach = Math.max(plot.reach, isLow(tree.kind) ? middle * 4 / 2.2 + tree.height : pictured ? this.edge(tree, 1)[1] + LOOK_AGAIN : Infinity);
    }
    this.plots = [...plots.values()];
  }

  /** Every tree that may be a model from here. Most trees of a wide world are nothing but a card, and looking at each would take long. */
  private *nearby(): Generator<Tree> {
    const { x, z } = this.seenFrom;
    for (const tree of this.trees) if (tree.id) yield tree;
    for (const plot of this.plots) {
      if (Math.hypot(Math.max(plot.x - x, 0, x - plot.x - PLOT), Math.max(plot.z - z, 0, z - plot.z - PLOT)) <= plot.reach) yield* plot.trees;
    }
  }

  /** Choose each tree's detail for where the camera is now. */
  private fill() {
    const groups = new Map<string, { kind: TreeKind; shape: number; detail: TreeDetail; close: boolean; trees: { tree: Tree; fades: Look["fades"] }[] }>(), reach = this.quality.closeLeaves[0] + 4;
    this.around = [];
    this.changed = true;
    if (this.moved) {
      this.moved = false;
      if (this.far) {
        // All of them, whatever is near now: each one's card comes when its model goes.
        if (this.far.mesh.parent !== this) this.add(this.far.mesh);
        const pictured = this.trees.filter((tree) => !isLow(tree.kind) && this.far!.has(treeKey(tree)));
        this.cards = new Map(pictured.map((tree, i) => [tree, i]));
        this.far.show(pictured.map((tree) => this.card(tree)));
      }
      this.plot();
    }
    for (const tree of this.nearby()) {
      // Most trees of a wide world are nothing but a card from here.
      if (this.cards.has(tree) && tree.at.distanceTo(this.seenFrom) > (this.quality.treeReach[1] * this.share(tree, 1) + tree.height * 0.5) * (1 + FADE_SHARE) + LOOK_AGAIN) continue;
      for (const { key, shape, detail, close, fades } of this.looks(tree)) {
        if (key === FAR) continue;
        let group = groups.get(key);
        if (!group) groups.set(key, group = { kind: tree.kind, shape, detail, close, trees: [] });
        group.trees.push({ tree, fades });
        if (this.closeLeaves && !detail && Math.hypot(tree.at.x - this.seenFrom.x, tree.at.z - this.seenFrom.z) < reach + tree.width * 0.75) this.around.push({ tree, key });
      }
    }
    for (const [key, batch] of this.batches) if (!groups.has(key)) for (const mesh of [batch.wood, batch.leaves, batch.fruit]) if (mesh) mesh.visible = false;
    const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3();
    for (const [key, { kind, shape, detail, close, trees }] of groups) {
      const { wood, leaves, fruit } = this.batch(key, kind, shape, detail, close, trees.length);
      trees.forEach(({ tree, fades }, i) => {
        matrix.compose(tree.at, turn.setFromAxisAngle(up, tree.turn), scale.set(tree.width, tree.height, tree.width));
        wood.setMatrixAt(i, matrix);
        wood.setColorAt(i, tree.bark);
        leaves?.setMatrixAt(i, matrix);
        leaves?.setColorAt(i, tree.leaf);
        fruit?.setMatrixAt(i, matrix);
        fruit?.setColorAt(i, WHITE);
        for (const mesh of [wood, leaves, fruit]) (mesh?.geometry.getAttribute("fades") as THREE.InstancedBufferAttribute | undefined)?.setXYZW(i, ...fades);
      });
      for (const mesh of [wood, leaves, fruit]) if (mesh) {
        mesh.count = trees.length;
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.geometry.getAttribute("fades").needsUpdate = true;
      }
    }
  }

  /** A tree as a card far away. */
  private card(tree: Tree): FarTree {
    const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), tree.turn);
    return {
      key: treeKey(tree), placed: new THREE.Matrix4().compose(tree.at, turned, new THREE.Vector3(tree.width, tree.height, tree.width)),
      leaf: tree.leaf, bark: tree.bark, comes: this.edge(tree, 1), through: tree.kind === "pine" ? 0.35 : 0.75,
    };
  }

  /** How many triangles each tree has from where the camera is. */
  weights(): Array<{ id: string; triangles: number }> {
    const each = new Map<string, number>([[FAR, 2]]), sizeOf = (mesh: THREE.InstancedMesh | null) => mesh ? (mesh.geometry.index ?? mesh.geometry.getAttribute("position")).count / 3 : 0;
    for (const [key, { wood, leaves, fruit }] of this.batches) each.set(key, sizeOf(wood) + sizeOf(leaves) + sizeOf(fruit));
    return this.trees.flatMap((tree) => tree.id ? [{ id: tree.id, triangles: this.looks(tree).reduce((sum, { key }) => sum + (each.get(key) ?? 0), 0) }] : []);
  }

  /** The shapes a tree has from where the camera is: none when it's too far away to be drawn, and two where one goes over into the next. */
  private looks(tree: Tree): Look[] {
    // A bush is a few pixels where a tree is still a tree.
    const [near, middle] = this.quality.treeReach, far = tree.at.distanceTo(this.seenFrom), smaller = isLow(tree.kind) ? 2.2 : 1, shape = growingShape(tree);
    const end = isLow(tree.kind) ? middle * 4 / smaller + tree.height * 0.5 : Infinity, found: Look[] = [];
    if (far > end) return found;
    // Where each shape begins and ends, and over how many metres.
    const edges = [near, middle].map((metres, k) => metres * this.share(tree, k as 0 | 1) / smaller + (metres ? tree.height * 0.5 : 0)), wide = edges.map((metres) => metres * FADE_SHARE);
    for (const detail of [0, 1, 2] as const) {
      const from = detail ? edges[detail - 1] : -Infinity, to = detail < 2 ? edges[detail] : Infinity, [soft, softer] = [wide[detail - 1] ?? 0, wide[detail] ?? 0];
      // This is asked again after three metres, and the other shape has to be there by then.
      if (far < from - soft - LOOK_AGAIN || far > to + softer + LOOK_AGAIN || (detail < 2 && !to)) continue;
      // Next to a trunk, its bark stands out at its edges.
      const close = detail === 0 && !isLow(tree.kind) && Math.abs(this.seenFrom.y - tree.at.y) < 6 && Math.hypot(this.seenFrom.x - tree.at.x, this.seenFrom.z - tree.at.z) < this.quality.barkReach;
      const pictured = detail === 2 && !isLow(tree.kind) && this.far?.has(treeKey(tree));
      // Thousands of them as models would be too much, so they wait for their pictures.
      if (detail === 2 && !pictured && tree.scenery && this.far) continue;
      found.push({ key: pictured ? FAR : `${tree.kind}-${shape}-${close ? "close" : detail}`, shape, detail, close, fades: [from > 0 ? from - soft : -2, from > 0 ? from + soft : -1, to < Infinity ? to - softer : 1e6, to < Infinity ? to + softer : 1e6 + 1] });
    }
    return found;
  }

  /**
   * How much nearer than usual a tree becomes a model: the woods around the land stand very close, and a young tree looks small from a
   * few steps away. A large one becomes a picture later, because its picture is no finer.
   */
  private share({ id, kind, width, height, scenery }: Tree, detail: 0 | 1) {
    if (id || !this.far || isLow(kind)) return 1;
    if (!scenery) return THREE.MathUtils.clamp(height / 9, 0.3, 1);
    return detail ? THREE.MathUtils.clamp(Math.max(width, height) * 6.5 / this.quality.treeReach[1], 0.4, 0.8) : 0.4;
  }

  /** Between which distances a tree goes over from its shape of this detail into the next. */
  private edge(tree: Tree, detail: 0 | 1): [number, number] {
    const metres = this.quality.treeReach[detail] * this.share(tree, detail) + tree.height * 0.5;
    return [metres * (1 - FADE_SHARE), metres * (1 + FADE_SHARE)];
  }

  /** Some trees have no pictures for far away yet. */
  get waiting() { return this.unpictured.length > 0; }

  /** Call once per frame. Returns true when trees changed their detail. With `hurry`, nobody sees the world yet, so there is time to get more ready. */
  update(camera: THREE.Vector3, hurry = false): boolean {
    if (!this.trees.length) return false;
    const until = performance.now() + (hurry ? 120 : 0);
    // When shapes have to be photographed again, all of it happens at once, so that no wood is gone for a moment.
    do this.prepare(); while (this.waiting && (this.again || performance.now() < until));
    this.again = false;
    this.uniforms.treeEye.value.copy(camera);
    const moved = camera.distanceToSquared(this.seenFrom) >= LOOK_AGAIN * LOOK_AGAIN;
    if (moved) {
      this.seenFrom.copy(camera);
      this.fill();
    }
    this.closeLeaves?.update(camera, (metres) => this.nearTrees(camera, metres), this.changed);
    this.changed = false;
    return moved;
  }

  /** The trees whose crowns reach within some metres of a place, with all their sprigs. */
  private nearTrees(from: THREE.Vector3, metres: number): NearTree[] {
    return this.around.flatMap(({ tree, key }) => {
      const kind = LEAF_OF[tree.kind], sprigs = this.shapes.get(key)?.sprigs;
      if (!sprigs || !hasSprigs(kind)) return [];
      if (Math.hypot(tree.at.x - from.x, tree.at.z - from.z) > metres + tree.width * 0.75 || from.y - tree.at.y > metres + tree.height * 1.2 || tree.at.y - from.y > metres) return [];
      return [{ kind, at: tree.at, turn: tree.turn, width: tree.width, height: tree.height, leaf: tree.leaf, sprigs }];
    });
  }

  override raycast(raycaster: THREE.Raycaster, hits: THREE.Intersection[]) {
    const { origin, direction } = raycaster.ray, from = new THREE.Vector3(), way = new THREE.Vector3(), at = new THREE.Vector3();
    /** Distance to a stretched ball, or null. */
    const ball = (tree: Tree, middle: number, wide: number, tall: number) => {
      from.copy(origin).sub(tree.at); from.y -= middle;
      from.set(from.x / wide, from.y / tall, from.z / wide);
      way.set(direction.x / wide, direction.y / tall, direction.z / wide);
      const a = way.lengthSq(), b = from.dot(way), c = from.lengthSq() - 1, inside = b * b - a * c;
      return inside < 0 || (-b - Math.sqrt(inside)) / a < 0 ? null : (-b - Math.sqrt(inside)) / a;
    };
    for (const tree of this.trees) {
      if (!tree.id) continue;
      const { height: h, width: w } = tree, crown = CROWNS[tree.kind];
      const reach = [ball(tree, h * crown[0], w * crown[1], h * crown[2]), ball(tree, h * 0.4, Math.max(0.3, w * 0.07), h * 0.42)].filter((value) => value !== null);
      if (!reach.length) continue;
      const distance = Math.min(...reach);
      hits.push({ distance, point: at.copy(origin).addScaledVector(direction, distance).clone(), object: this, instanceId: this.trees.indexOf(tree) });
    }
  }

  /** The tree that a raycast's `instanceId` stands for. */
  idOf(instance: number | undefined): string | null {
    return instance === undefined ? null : this.trees[instance]?.id ?? null;
  }

  clearTrees() {
    this.trees = [];
    this.cards.clear();
    this.far?.show([]);
    for (const { wood, leaves, fruit } of this.batches.values()) for (const mesh of [wood, leaves, fruit]) if (mesh) mesh.visible = false;
  }

  dispose() {
    this.removeFromParent();
    for (const { wood, leaves, fruit } of this.batches.values()) for (const mesh of [wood, leaves, fruit]) {
      mesh?.dispose();
    }
    for (const { wood, leaves, fruit } of this.shapes.values()) { wood.dispose(); leaves?.dispose(); fruit?.dispose(); }
    this.shapes.clear();
    this.coming = [];
    this.around = [];
    this.batches.clear();
    this.closeLeaves?.dispose();
    this.far?.dispose();
    this.unpictured = [];
    for (const item of [...this.disposables, ...this.barks.values()]) item?.dispose();
  }
}

/** How many times finer a kind's bark is drawn again for a close look: round the trunk and along it. Long grain stays long. */
const FINE: Record<BarkKind, [number, number]> = { pine: [5, 5], broadleaf: [4, 5], palm: [5, 1], dead: [5, 2], oak: [4, 4], birch: [3, 4] };

/** How bright the brightest corner of a crown is, next to its leaves' own colour. */
const LEAF_PEAK = 1.25;


/** What exported trees wear. Trees that share one share its pictures, and trees of nearly the same colour a whole surface. */
export class TreeLooks {
  private made = new Map<string, THREE.MeshStandardMaterial>();
  private leaves = new Map<LeafKind, { map?: THREE.Texture; normalMap?: THREE.Texture }>();
  private barks = new Map<BarkKind, ReturnType<typeof pictureMaps>>();

  /** `draw` makes the pictures of a kind's bark, `renderer` those of its leaves. Without them, both are one colour. */
  constructor(private draw: ((kind: BarkKind) => SurfacePictures) | null = null, private renderer: THREE.WebGLRenderer | null = null) {}

  readonly fruit = new THREE.MeshStandardMaterial({ name: "Fruit", vertexColors: true, roughness: 0.42 });

  private surface(key: string, tint: THREE.Color, make: (shade: THREE.Color) => THREE.MeshStandardMaterial) {
    const step = (value: number) => Math.round(value * 24) / 24, shade = new THREE.Color(step(tint.r), step(tint.g), step(tint.b)), name = `${key}-${shade.getHexString()}`;
    if (!this.made.has(name)) this.made.set(name, make(shade));
    return this.made.get(name)!;
  }

  bark(kind: BarkKind, tint: THREE.Color) {
    return this.surface(`bark-${kind}`, tint, (shade) => {
      if (this.draw && !this.barks.has(kind)) this.barks.set(kind, pictureMaps(`bark_${kind}`, this.draw(kind)));
      return new THREE.MeshStandardMaterial({ name: "Bark", color: this.draw ? shade.multiplyScalar(BARK_PEAK) : shade, roughness: 0.92, ...this.barks.get(kind) });
    });
  }

  /** A tree for far away, as pictures on two cards. Null without a graphics card to draw them. */
  far(name: string, parts: readonly THREE.Mesh[]) { return this.renderer && farCards(this.renderer, name, parts); }

  leaf(kind: LeafKind, tint: THREE.Color) {
    return this.surface(`leaf-${kind}`, tint, (shade) => {
      if (!this.leaves.has(kind)) this.leaves.set(kind, this.renderer ? leafPictures(this.renderer, kind, FOLIAGE[kind](), 1024, LEAF_PEAK) : {});
      return new THREE.MeshStandardMaterial({ name: "Leaves", color: shade.multiplyScalar(LEAF_PEAK), ...this.leaves.get(kind), alphaTest: LEAF_CUT, side: THREE.DoubleSide, vertexColors: true, roughness: 0.75 });
    });
  }
}

/**
 * Where a leaf ends in a file's picture. What is clear there keeps a little of its cover (`leafPictures`), so
 * the studio's own 0.42 lies higher. With less, smaller copies of the picture fill the gaps between leaves
 * and a tree further away is one solid mass.
 */
const LEAF_CUT = CLEAR + 0.42 * (1 - CLEAR);

/** Trees for a model file: one node each, all copies of the studio's own shapes, so a forest stays a small file. */
export function exportTrees(objects: SceneObject[], looks = new TreeLooks(), detail: TreeDetail = 1): THREE.Object3D[] {
  return exportGrowing(objects.flatMap((object) => {
    const kind = treeKind(object);
    return kind ? [{ ...treeOf(object, kind), name: object.label }] : [];
  }), looks, detail);
}

/** Shapes that were made for a file, to share them. */
export type GrownShapes = Map<string, ReturnType<typeof treeShape>>;

/** The same for what grows without being an object, like bushes. */
export function exportGrowing(trees: (Growing & { name: string })[], looks: TreeLooks, detail: TreeDetail, shapes: GrownShapes = new Map()): THREE.Group[] {
  return trees.map((tree) => {
    const { kind } = tree, shape = growingShape(tree), key = `${kind}-${shape}-${detail}`;
    if (!shapes.has(key)) {
      const made = treeShape(kind, shape, detail);
      made.wood = withWind(made.wood, tree.width, tree.height);
      if (made.leaves) made.leaves = withWind(made.leaves, tree.width, tree.height);
      if (made.fruit) made.fruit = withWind(made.fruit, tree.width, tree.height);
      const lit = made.leaves?.getAttribute("color");
      // A file's corners can't be brighter than white, so the leaves' own colour takes that part.
      if (lit) for (let i = 0; i < lit.count; i++) for (let k = 0; k < 3; k++) lit.setComponent(i, k, Math.min(1, lit.getComponent(i, k) / LEAF_PEAK));
      shapes.set(key, made);
    }
    const parts = shapes.get(key)!, group = new THREE.Group(), leafy = LEAF_OF[kind];
    group.name = tree.name;
    group.position.copy(tree.at);
    group.rotation.y = tree.turn;
    group.scale.set(tree.width, tree.height, tree.width);
    const wood = new THREE.Mesh(parts.wood, looks.bark(BARK_OF[kind], tree.bark));
    wood.name = "Trunk";
    group.add(wood);
    if (parts.leaves && leafy) {
      const leaves = new THREE.Mesh(parts.leaves, looks.leaf(leafy, tree.leaf));
      leaves.name = "Leaves";
      group.add(leaves);
    }
    if (parts.fruit) {
      const fruit = new THREE.Mesh(parts.fruit, looks.fruit);
      fruit.name = "Fruit";
      group.add(fruit);
    }
    return group;
  });
}
