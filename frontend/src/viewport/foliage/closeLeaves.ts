import * as THREE from "three";
import type { SprigPlace } from "../treeShapes";
import { LEAVES, outlineGlsl, type BroadLeaf } from "./leafPlans";
import { firSpray } from "./needles";
import { LOOKS } from "./photograph";
import { sprigShape } from "./sprigs";

/**
 * Leaves with a shape of their own, on the trees that somebody stands next to (#538).
 *
 * A tree is hung with cards that show a photographed sprig. Close by, the very leaves that were photographed take a
 * card's place: at the edge of `reach` they lie flat on it, so nobody sees them come, and they rise out of it as one
 * walks up to them. Only the nearest sprigs get them, however many there are.
 */

/** The kinds that are hung with sprigs. A palm's leaflets have a shape everywhere. */
export type SprigKind = BroadLeaf | "pine";
const shapeOf = (kind: SprigKind, look: number) => kind === "pine" ? firSpray(look, true) : sprigShape(look, true, kind);
/** How far back and forward a sprig's leaves reach, to shade the ones behind, as in its photograph. */
const depths = (kind: SprigKind) => kind === "pine" ? "-0.09, 0.03" : "-0.16, 0.10";
/** How much of its colour a card keeps where its leaves are a few points small, as measured beside these leaves. */
const small = (kind: SprigKind) => kind === "pine" ? "0.58, 0.70, 0.98" : "0.76, 0.76, 0.70";
/** Half the width of a needle with three corners. */
const NEEDLE = 0.0045;
/** How far somebody walks before the nearest sprigs are looked for again, in metres. */
const STEP = 0.4;

/** A tree near enough to be asked for its sprigs. */
export interface NearTree { kind: SprigKind; at: THREE.Vector3; turn: number; width: number; height: number; leaf: THREE.Color; sprigs: readonly SprigPlace[] }

export interface CloseUniforms {
  leafEye: { value: THREE.Vector3 };
  leafReach: { value: number };
  /** How large a point of the screen is on something one metre away, in metres. */
  leafPixel: { value: number };
}

/** For a card: it is gone, all of it at once, where its leaves have a shape. `heart` is its middle. */
export const GIVES_WAY = /* glsl */ `
  uniform vec3 leafEye;
  uniform float leafReach;
  vec3 givesWay(vec3 at, mat4 placed) { return leafReach > 0.0 && distance((placed * vec4(heart, 1.0)).xyz, leafEye) < leafReach ? heart : at; }
`;

const ATTRIBUTES = [["sprigBase", 4], ["sprigAcross", 4], ["sprigWay", 3], ["sprigUp", 3], ["hinge", 4], ["crown", 3]] as const;

const VERTEX = /* glsl */ `
  attribute vec4 grain, sprigBase, sprigAcross;
  attribute vec3 run, sprigWay, sprigUp, crown;
  uniform vec3 leafEye;
  uniform float leafReach, leafPixel;
  varying vec4 vGrain;
  varying vec3 vLeafFace, vLeafRun;
  varying vec2 vSprig;
  varying float vDeep, vShadeOf;
`;

const BEGIN = (kind: SprigKind) => /* glsl */ `
  // Where the middle of the card is that these leaves take the place of.
  vec3 heart = sprigBase.xyz + sprigWay * 0.5;
  float near = distance((instanceMatrix * vec4(heart, 1.0)).xyz, leafEye), risen = 1.0 - smoothstep(leafReach * 0.45, leafReach, near);
  vec3 place = position;
  ${kind === "pine" ? `// Thinner than a point of the screen, needles would flicker and let the sky through, so there each stands for its neighbours too.
  if (grain.w >= 0.0) place += cross(run, normal) * grain.x * max(0.0, near * leafPixel * 0.8 / length(mat3(instanceMatrix) * sprigWay) - ${NEEDLE.toFixed(4)});` : ""}
  // Flat on the card at first, which is folded along its stem.
  float lift = place.z * risen + abs(place.x) * sprigAcross.w - (sprigAcross.w == 0.0 ? 0.0 : place.y * 0.10);
  vec3 onTree = sprigBase.xyz + sprigAcross.xyz * place.x + sprigWay * place.y + sprigUp * lift;
  vec3 transformed = near < leafReach ? swayed(onTree, instanceMatrix, vec2(onTree.y * onTree.y, position.y), hinge) : heart;
  mat3 turned = mat3(viewMatrix) * mat3(instanceMatrix) * mat3(sprigAcross.xyz, sprigWay, sprigUp);
  vLeafFace = turned * normal;
  vLeafRun = turned * run;
  vGrain = grain;
  vSprig = position.xy;
  vDeep = sprigBase.w;
  vShadeOf = smoothstep(${depths(kind)}, position.z);
`;

/** The colour and the outline of a leaf, as in `photograph`, for leaves with few corners. */
const LEAF = (kind: SprigKind, side: number) => /* glsl */ `
  vec2 leafStep = vSprig * ${(side / 2).toFixed(1)};
  float leafBlur = max(0.0, 0.5 * log2(max(dot(dFdx(leafStep), dFdx(leafStep)), dot(dFdy(leafStep), dFdy(leafStep)))));
  bool isLeaf = vGrain.w >= 0.0;
  vec3 leafFlat = normalize(vLeafFace), leafTint = vec3(0.62, 0.42, 0.30);
  bool upperSide = dot(leafFlat, vViewPosition) > 0.0;
  float leafCover = 1.0;
  if (isLeaf) {
    ${kind === "pine" ? `leafTint = vGrain.z * mix(0.82, 1.18, vGrain.y) * vec3(0.92 + vGrain.w * 0.34, 1.02, 0.80 - vGrain.w * 0.26);` : `
    // As wide as a leaf is there, with a finely toothed edge.
    float wide = leafWide(vGrain.y), across = vGrain.x / max(0.02, wide);
    float edge = (0.985 - ${LEAVES[kind].teeth[0].toFixed(3)} * fract(vGrain.y * ${LEAVES[kind].teeth[1].toFixed(1)}) * (1.0 - smoothstep(1.0, 3.0, leafBlur))) * wide;
    leafCover = clamp((edge - abs(vGrain.x)) / max(1e-4, fwidth(vGrain.x)) + 0.5, 0.0, 1.0);
    vec2 leafSpot = vec2(clamp(across, -1.0, 1.0), vGrain.y);
    float rib = leafRibs(leafSpot), light = vGrain.z * mix(1.0, 1.18, rib) * mix(0.90, 1.08, abs(leafSpot.x)), warm = vGrain.w;
    vec2 slope = vec2(leafRibs(leafSpot + vec2(0.05, 0.0)) - leafRibs(leafSpot - vec2(0.05, 0.0)), leafRibs(leafSpot + vec2(0.0, 0.012)) - leafRibs(leafSpot - vec2(0.0, 0.012)));
    vec3 along = normalize(vLeafRun), side = normalize(cross(along, leafFlat));
    leafFlat = normalize(leafFlat - (side * slope.x * 0.30 + along * slope.y * 0.28) * (1.0 - smoothstep(0.5, 2.5, leafBlur)));
    if (!upperSide) { light *= 1.06; warm *= 0.4; }
    leafTint = light * vec3(1.04 + warm * 0.30, 1.06, 0.70 - warm * 0.24);`}
  }
  // The smaller copies of a picture are darker than the leaves in it. So are these where they are as small, or a tree would light up as one walks to it.
  leafTint *= mix(vec3(1.0), vec3(${small(kind)}), smoothstep(${kind === "pine" ? "2.1, 3.7" : "1.6, 3.2"}, leafBlur));
  diffuseColor *= vec4(leafTint * mix(0.52, 1.36, vShadeOf), leafCover);
`;

const RIBS = /* glsl */ `
  float leafRibs(vec2 p) {
    float middle = smoothstep(0.12, 0.0, abs(p.x)), pair = fract((p.y * 1.05 - abs(p.x) * 0.24) * 8.0) - 0.5;
    return max(middle, smoothstep(0.20, 0.0, abs(pair)) * 0.6 * smoothstep(1.0, 0.7, abs(p.x)));
  }
`;

/** The same light on a leaf as a card has: mostly the crown's, and close by more and more its own. */
const FACES = /* glsl */ `
  vec3 normal = normalize(vNormal);
  vec3 nonPerturbedNormal = normal;
  float leafNear = 1.0 - smoothstep(1.0, 4.5, leafBlur);
  vec3 leafFace = upperSide ? leafFlat : -leafFlat;
  if (upperSide) roughnessFactor = mix(roughnessFactor, 0.52, leafNear);
  vec3 leafSide = normalize(mix(normal, leafFace, leafNear));
  normal = normalize(mix(normal, leafFace, 0.55 * leafNear));
`;

const SIZE = new THREE.Vector2();

interface Found { away: number; tree: NearTree; sprig: SprigPlace }

export class CloseLeaves extends THREE.Object3D {
  readonly uniforms: CloseUniforms = { leafEye: { value: new THREE.Vector3(0, -1e6, 0) }, leafReach: { value: 0 }, leafPixel: { value: 0.0026 } };
  private meshes = new Map<string, THREE.InstancedMesh>();
  private materials = new Map<SprigKind, THREE.MeshStandardMaterial>();
  private lookedFrom = new THREE.Vector3(Infinity, 0, 0);

  /** `sway` moves a place on a tree in the wind (see `forest.ts`), `wind` are its uniforms, and `picture` is how fine the leaf pictures are. */
  constructor(private reach: number, private most: number, private sway: string, private wind: Record<string, THREE.IUniform>, private picture: number, private antialias: boolean) {
    super();
    this.name = "close-leaves";
  }

  private material(kind: SprigKind): THREE.MeshStandardMaterial {
    let material = this.materials.get(kind);
    if (material) return material;
    material = new THREE.MeshStandardMaterial({ alphaTest: 0.42, alphaToCoverage: this.antialias, side: THREE.DoubleSide, roughness: 0.80, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.wind, this.uniforms);
      shader.vertexShader = `${this.sway}\n${VERTEX}${shader.vertexShader
        // Both sides of a leaf are lit as the crown is.
        .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\nobjectNormal = crown;`)
        .replace("#include <begin_vertex>", BEGIN(kind))}`;
      shader.fragmentShader = `#define LEAF_THROUGH ${kind === "pine" ? "0.35" : "0.75"}\n#define LEAF_SIDE leafSide\n#define LEAF_OPEN vDeep\nvarying vec4 vGrain;\nvarying vec3 vLeafFace, vLeafRun;\nvarying vec2 vSprig;\nvarying float vDeep, vShadeOf;\n${RIBS}${kind === "pine" ? "" : outlineGlsl(LEAVES[kind])}${shader.fragmentShader
        .replace("#include <map_fragment>", LEAF(kind, this.picture))
        .replace("#include <normal_fragment_begin>", FACES)
        .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.42, 1.0, vDeep);\n reflectedLight.indirectSpecular *= 0.6 * vDeep * vDeep;")}`;
    };
    material.customProgramCacheKey = () => `close-leaf-${kind}`;
    this.materials.set(kind, material);
    return material;
  }

  private mesh(kind: SprigKind, look: number): THREE.InstancedMesh {
    const key = `${kind}-${look}`, existing = this.meshes.get(key);
    if (existing) return existing;
    const geometry = shapeOf(kind, look), mesh = new THREE.InstancedMesh(geometry, this.material(kind), this.most);
    mesh.name = `close-${key}`;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 3), 3);
    for (const [name, size] of ATTRIBUTES) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(this.most * size), size).setUsage(THREE.DynamicDrawUsage));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    // The card still throws the shadow, so that light doesn't jump when leaves take its place.
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    mesh.onBeforeRender = (renderer, _, camera) => {
      const height = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(SIZE).y;
      this.uniforms.leafPixel.value = 2 / (camera.projectionMatrix.elements[5] * height);
    };
    this.meshes.set(key, mesh);
    this.add(mesh);
    return mesh;
  }

  /** Makes what these kinds need, so that nothing is made when somebody walks up to the first tree. */
  ready(kinds: Iterable<SprigKind>) {
    for (const kind of kinds) for (let look = 0; look < LOOKS; look++) this.mesh(kind, look);
  }

  /** Call once per frame. `near` gives the trees whose crowns reach within `metres` of the eye, and is only asked after a few steps. */
  update(eye: THREE.Vector3, near: (metres: number) => NearTree[], again = false) {
    this.uniforms.leafEye.value.copy(eye);
    if (!again && eye.distanceToSquared(this.lookedFrom) < STEP * STEP) return;
    this.lookedFrom.copy(eye);
    const within = this.reach + STEP, found: Found[] = [], heart = new THREE.Vector3();
    for (const tree of near(within)) {
      const cos = Math.cos(tree.turn), sin = Math.sin(tree.turn);
      for (const sprig of tree.sprigs) {
        heart.copy(sprig.way).multiplyScalar(0.5).add(sprig.base);
        const x = heart.x * tree.width, z = heart.z * tree.width;
        const away = Math.hypot(tree.at.x + cos * x + sin * z - eye.x, tree.at.y + heart.y * tree.height - eye.y, tree.at.z - sin * x + cos * z - eye.z);
        if (away < within) found.push({ away, tree, sprig });
      }
    }
    let reach = this.reach;
    if (found.length > this.most) {
      found.sort((a, b) => a.away - b.away);
      // The ones that are left out stay cards.
      reach = Math.min(reach, Math.max(0.01, found[this.most].away - STEP));
      found.length = this.most;
    }
    this.uniforms.leafReach.value = found.length ? reach : 0;
    this.place(found);
  }

  private place(found: Found[]) {
    const counts = new Map<THREE.InstancedMesh, number>(), matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), scale = new THREE.Vector3(), color = new THREE.Color();
    for (const { tree, sprig } of found) {
      const mesh = this.mesh(tree.kind, sprig.cell % LOOKS), i = counts.get(mesh) ?? 0, of = (name: string) => mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
      counts.set(mesh, i + 1);
      mesh.setMatrixAt(i, matrix.compose(tree.at, turn.setFromAxisAngle(up, tree.turn), scale.set(tree.width, tree.height, tree.width)));
      mesh.setColorAt(i, color.setRGB(tree.leaf.r * sprig.shade * sprig.tone[0], tree.leaf.g * sprig.shade * sprig.tone[1], tree.leaf.b * sprig.shade * sprig.tone[2]));
      of("sprigBase").setXYZW(i, sprig.base.x, sprig.base.y, sprig.base.z, sprig.shade);
      of("sprigAcross").setXYZW(i, sprig.across.x, sprig.across.y, sprig.across.z, sprig.fold);
      of("sprigWay").setXYZ(i, sprig.way.x, sprig.way.y, sprig.way.z);
      of("sprigUp").setXYZ(i, sprig.up.x, sprig.up.y, sprig.up.z);
      of("hinge").setXYZW(i, sprig.hinge.x, sprig.hinge.y, sprig.hinge.z, sprig.hinge.w);
      of("crown").setXYZ(i, sprig.crown.x, sprig.crown.y, sprig.crown.z);
    }
    for (const mesh of this.meshes.values()) {
      const count = counts.get(mesh) ?? 0;
      if (!count && !mesh.count) continue;
      mesh.count = count;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!, ...ATTRIBUTES.map(([name]) => mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute)]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
  }

  dispose() {
    for (const mesh of this.meshes.values()) { mesh.geometry.dispose(); mesh.dispose(); }
    for (const material of this.materials.values()) material.dispose();
    this.meshes.clear();
    this.materials.clear();
  }
}
