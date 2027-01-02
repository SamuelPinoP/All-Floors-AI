import * as THREE from "three";
import { LIGHT } from "./photograph";

/**
 * Trees far away, as pictures of the tree you would see from nearer by.
 *
 * Every shape is photographed from twelve sides at three heights, in two pictures: its colour, and which way each
 * spot faces, how deep in the crown it is and how far it stands out. So a far tree is lit by the sun and the sky of
 * the moment, and goes over into its model without a change. All of them are one drawing call, two triangles each.
 */
const SIDES = 12;
/** How high the eye is over the horizon in each row of pictures, in radians. */
const ROWS = [0.06, 0.56, 1.08];
/** How much of its cell a tree fills at most, so that small copies of the picture don't mix with the next cell. */
const RIM = 0.94;
const list = (values: readonly number[]) => values.map((value) => value.toFixed(3)).join(", ");

/** What both the photographs and the cards that show them agree on. */
const VIEWS = /* glsl */ `
  const float sides = ${SIDES.toFixed(1)}, rows = ${ROWS.length.toFixed(1)}, rim = ${RIM};
  const float rowUp[${ROWS.length}] = float[${ROWS.length}](${list(ROWS)});
  // frame: half as wide as the tree, the height of its middle, and half as high. Seen from above, its width counts as height too.
  vec2 cellSize(vec3 frame, float up) { return vec2(frame.x, frame.z * cos(up) + frame.x * sin(up)); }
  float cellDeep(vec3 frame) { return frame.x + frame.z; }
`;
const FACING = /* glsl */ `
  vec2 folded(vec3 n) {
    n /= abs(n.x) + abs(n.y) + abs(n.z);
    return (n.y >= 0.0 ? n.xz : (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0)) * 0.5 + 0.5;
  }
  vec3 unfolded(vec2 e) {
    e = e * 2.0 - 1.0;
    vec3 n = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
    if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
    return normalize(n);
  }
`;

const PHOTO_VERTEX = /* glsl */ `
  precision highp int;
  in vec3 tone;
  uniform vec3 frame;
  out vec3 vTone, vFace; out vec2 vAt; out float vDeep, vHigh;
  ${VIEWS}
  void main() {
    int side = gl_InstanceID % ${SIDES}, row = gl_InstanceID / ${SIDES};
    float turn = float(side) * 6.2831853 / sides, up = rowUp[row];
    vec3 way = vec3(sin(turn) * cos(up), sin(up), cos(turn) * cos(up)), right = vec3(cos(turn), 0.0, -sin(turn)), over = cross(way, right), at = position - vec3(0.0, frame.y, 0.0);
    vDeep = dot(at, way) / cellDeep(frame);
    vTone = tone; vFace = normal; vAt = uv; vHigh = position.y;
    vec2 cell = (vec2(side, row) + 0.5 + 0.5 * rim * vec2(dot(at, right), dot(at, over)) / cellSize(frame, up)) / vec2(sides, rows);
    gl_Position = vec4(cell * 2.0 - 1.0, -vDeep, 1.0);
  }
`;
const PHOTO_FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out vec4 colour;
  layout(location = 1) out vec4 shape;
  in vec3 vTone, vFace; in vec2 vAt; in float vDeep, vHigh;
  uniform sampler2D skin;
  uniform float leafy, side, blurred, peak;
  ${FACING}
  void main() {
    vec4 seen = texture(skin, vAt);
    vec3 light;
    if (leafy > 0.5) {
      // As the leaves of a model do it (forest.ts): smaller copies of their picture blur, which is made up for.
      vec2 wide = vAt * side;
      seen.a *= 1.0 + blurred * max(0.0, 0.5 * log2(max(dot(dFdx(wide), dFdx(wide)), dot(dFdy(wide), dFdy(wide)))));
      if (seen.a < 0.42) discard;
      light = seen.rgb * seen.rgb * ${LIGHT.toFixed(1)} * vTone;
    } else light = seen.rgb * seen.rgb * peak * mix(vec3(0.44, 0.38, 0.32), vec3(1.0), smoothstep(0.0, 0.03, vHigh));
    colour = vec4(sqrt(clamp(light / ${LIGHT.toFixed(1)}, 0.0, 1.0)), 1.0);
    shape = vec4(folded(normalize(vFace)), leafy > 0.5 ? 0.25 + 0.75 * clamp(vTone.g, 0.0, 1.0) : 0.0, vDeep * 0.5 + 0.5);
  }
`;
const COPY = /* glsl */ `
  precision highp float;
  uniform sampler2D from, cover; uniform vec3 empty;
  out vec4 colour;
  // One spot of the finer picture, or the four that lie under a coarser one, which count as much as they hold of the tree.
  void main() {
    ivec2 at = ivec2(gl_FragCoord.xy) * STEP;
    vec4 seen = vec4(0.0); float many = 0.0;
    for (int x = 0; x < STEP; x++) for (int y = 0; y < STEP; y++) { seen += texelFetch(from, at + ivec2(x, y), 0); many += texelFetch(cover, at + ivec2(x, y), 0).a; }
    colour = KEEP;
  }
`;

/** What one shape is photographed from: a tree that fills about one metre by one. */
export interface FarModel {
  wood: THREE.BufferGeometry; leaves: THREE.BufferGeometry | null;
  /** The pictures on them, how wide the leaves' picture is, and how much its smaller copies are helped. */
  bark: THREE.Texture | null; barkPeak: number; leaf: THREE.Texture | null; leafSide: number; blurred: number;
}
/** One far tree: where it stands, its colours, and the distances between which it comes. */
export interface FarTree { key: string; placed: THREE.Matrix4; leaf: THREE.Color; bark: THREE.Color; comes: [number, number]; through: number }

/** Half as wide, the height of the middle and half as high, around all sides. */
export function frameOf(parts: readonly (THREE.BufferGeometry | null)[]): THREE.Vector3 {
  let wide = 0.01, low = Infinity, high = -Infinity;
  for (const part of parts) {
    const at = part?.getAttribute("position");
    for (let i = 0; at && i < at.count; i++) { wide = Math.max(wide, Math.hypot(at.getX(i), at.getZ(i))); low = Math.min(low, at.getY(i)); high = Math.max(high, at.getY(i)); }
  }
  return high > low ? new THREE.Vector3(wide, (high + low) / 2, (high - low) / 2) : new THREE.Vector3(0.5, 0.5, 0.5);
}

/** How many dots a picture from one side gets, so that all shapes together stay within `megabytes`. The second picture is half as fine, and smaller copies of both take a third more. */
export const cellFor = (shapes: number, most: number, megabytes: number) =>
  Math.max(32, Math.min(most, Math.floor(Math.sqrt(megabytes * 1e6 / (Math.max(1, shapes) * SIDES * ROWS.length * 4 * 1.25 * 4 / 3)) / 8) * 8));

export class FarTrees {
  readonly mesh: THREE.InstancedMesh;
  private colour: THREE.WebGLArrayRenderTarget | null = null;
  private shape: THREE.WebGLArrayRenderTarget | null = null;
  private cell = 0;
  /** Which layer each shape has, its frame, and whether its pictures can be shown yet. */
  private layers = new Map<string, { layer: number; frame: THREE.Vector3; shown: boolean }>();
  private uniforms = { farColour: { value: null as THREE.Texture | null }, farShape: { value: null as THREE.Texture | null } };
  private materials: THREE.Material[];

  /** `glsl` moves a tree in the wind (`swayed`) and lets it come and go by its distance (`fadeAt`), with `moves` behind it. */
  constructor(private renderer: THREE.WebGLRenderer, private most: number, private megabytes: number, private glsl: { sway: string; fades: string; fadeOut: string; moves: Record<string, THREE.IUniform> }, antialias: boolean) {
    const material = new THREE.MeshStandardMaterial({ alphaTest: 0.42, alphaToCoverage: antialias, shadowSide: THREE.DoubleSide, roughness: 0.84, metalness: 0 });
    material.onBeforeCompile = (shader) => this.cards(shader, false);
    material.customProgramCacheKey = () => "far-trees";
    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaTest: 0.42, side: THREE.DoubleSide });
    shadow.onBeforeCompile = (shader) => this.cards(shader, true);
    shadow.customProgramCacheKey = () => "far-trees-shadow";
    this.materials = [material, shadow];
    this.mesh = this.room(4);
  }

  /** Whether a shape's pictures can be shown, or are at least on their way. */
  has(key: string) { return this.layers.get(key)?.shown ?? false; }
  knows(key: string) { return this.layers.has(key); }

  /** Makes room for these shapes. Returns those that have to be photographed, which are all of them when the room had to grow. */
  want(keys: readonly string[]): string[] {
    const missing = keys.filter((key) => !this.layers.has(key)), depth = this.colour?.depth ?? 0;
    if (!missing.length) return [];
    if (this.layers.size + missing.length <= depth) {
      for (const key of missing) this.layers.set(key, { layer: this.layers.size, frame: new THREE.Vector3(), shown: false });
      return missing;
    }
    // Shapes of worlds that were here before are let go.
    const room = Math.ceil(keys.length * 1.1) + 1;
    this.cell = cellFor(room, this.most, this.megabytes);
    this.layers = new Map(keys.map((key, layer) => [key, { layer, frame: new THREE.Vector3(), shown: false }]));
    for (const [which, cell] of [["colour", this.cell], ["shape", this.cell / 2]] as const) {
      this[which]?.dispose();
      const target = this[which] = new THREE.WebGLArrayRenderTarget(cell * SIDES, cell * ROWS.length, room, { depthBuffer: false });
      Object.assign(target.texture, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, anisotropy: 4 });
    }
    this.uniforms.farColour.value = this.colour!.texture;
    this.uniforms.farShape.value = this.shape!.texture;
    return [...keys];
  }

  /** Photographs one shape from all sides. With `last`, everything that was photographed can be shown from now on. */
  photograph(key: string, model: FarModel, last: boolean) {
    const known = this.layers.get(key);
    if (!known || !this.colour || !this.shape) return;
    const { renderer } = this, { width, height } = this.colour;
    known.frame.copy(frameOf([model.wood, model.leaves]));
    // Drawn with soft edges first and copied then, as the leaves are (photograph.ts).
    const soft = new THREE.WebGLRenderTarget(width, height, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples: 4 }), scene = new THREE.Scene(), rubbish: { dispose: () => void }[] = [soft];
    for (const [geometry, leafy] of [[model.wood, false], [model.leaves, true]] as const) {
      const skin = leafy ? model.leaf : model.bark;
      if (!geometry || !skin) continue;
      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: PHOTO_VERTEX, fragmentShader: PHOTO_FRAGMENT,
        uniforms: { skin: { value: skin }, leafy: { value: leafy ? 1 : 0 }, side: { value: model.leafSide }, blurred: { value: model.blurred }, peak: { value: model.barkPeak }, frame: { value: known.frame } },
      });
      const copy = new THREE.BufferGeometry();
      for (const name of ["position", "normal", "uv"]) copy.setAttribute(name, geometry.getAttribute(name));
      copy.setAttribute("tone", geometry.getAttribute("color") ?? new THREE.BufferAttribute(new Float32Array(geometry.getAttribute("position").count * 3).fill(1), 3));
      copy.setIndex(geometry.index);
      const mesh = new THREE.InstancedMesh(copy, material, SIDES * ROWS.length);
      mesh.frustumCulled = false;
      scene.add(mesh);
      rubbish.push(material, copy, mesh);
    }
    const before = { target: renderer.getRenderTarget(), clears: renderer.autoClear, shadows: renderer.shadowMap.needsUpdate, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }, camera = new THREE.Camera();
    renderer.shadowMap.needsUpdate = false;
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(soft);
    renderer.render(scene, camera);
    const sheet = new THREE.PlaneGeometry(2, 2);
    rubbish.push(sheet);
    // Where no tree is, its colour goes on, so that smaller copies get no dark edges.
    for (const [target, k, keep] of [[this.colour, 0, "vec4(seen.a > 0.0 ? seen.rgb / seen.a : empty, seen.a)"], [this.shape, 1, "many > 0.0 ? seen / many : vec4(0.5, 0.5, 0.7, 0.5)"]] as const) {
      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { from: { value: soft.textures[k] }, cover: { value: soft.textures[0] }, empty: { value: new THREE.Vector3(0.55, 0.54, 0.44) } },
        vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: COPY.replaceAll("STEP", k ? "2" : "1").replace("KEEP", keep),
      }), page = new THREE.Mesh(sheet, material);
      page.frustumCulled = false;
      target.texture.generateMipmaps = last;
      renderer.setRenderTarget(target, known.layer);
      renderer.render(page, camera);
      rubbish.push(material);
    }
    renderer.setRenderTarget(before.target);
    renderer.autoClear = before.clears;
    renderer.setClearColor(before.colour, before.alpha);
    renderer.shadowMap.needsUpdate = before.shadows;
    for (const item of rubbish) item.dispose();
    known.shown = false;
    this.fresh.push(key);
    if (last) { for (const one of this.fresh) this.layers.get(one)!.shown = true; this.fresh = []; }
  }
  private fresh: string[] = [];

  /** All trees that may be seen from far away. They stay here while somebody walks about: each card comes by itself. */
  show(trees: readonly FarTree[]) {
    const ready = trees.filter(({ key }) => this.has(key)), { mesh } = this;
    if (ready.length > mesh.instanceMatrix.count) {
      const { parent } = mesh, wider = this.room(ready.length);
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.dispose();
      (this as { mesh: THREE.InstancedMesh }).mesh = wider;
      parent?.add(wider);
    }
    ready.forEach((tree, i) => this.put(i, tree));
    this.mesh.count = ready.length;
    this.mesh.visible = ready.length > 0;
    for (const part of this.parts()) { part.clearUpdateRanges(); part.needsUpdate = true; }
  }

  /** Changes one of them and sends only that one to the graphics card. */
  change(i: number, tree: FarTree) {
    this.put(i, tree);
    for (const part of this.parts()) { part.addUpdateRange(i * part.itemSize, part.itemSize); part.needsUpdate = true; }
  }

  private parts(): THREE.InstancedBufferAttribute[] {
    const { far, wood, fades } = this.mesh.geometry.attributes as Record<string, THREE.InstancedBufferAttribute>;
    return [this.mesh.instanceMatrix, this.mesh.instanceColor!, far, wood, fades];
  }

  private put(i: number, { key, placed, leaf, bark, comes, through }: FarTree) {
    const { layer, frame } = this.layers.get(key)!, [, , far, wood, fades] = this.parts();
    this.mesh.setMatrixAt(i, placed);
    this.mesh.setColorAt(i, leaf);
    far.setXYZW(i, layer, frame.x, frame.y, frame.z);
    wood.setXYZW(i, bark.r, bark.g, bark.b, through);
    fades.setXYZW(i, ...comes, 1e6, 1e6 + 1);
  }

  private room(many: number): THREE.InstancedMesh {
    const room = Math.ceil(many * 1.2) + 4, card = new THREE.PlaneGeometry(2, 2), mesh = new THREE.InstancedMesh(card, this.materials[0], room);
    for (const name of ["far", "wood", "fades"]) card.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4));
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3);
    mesh.customDepthMaterial = this.materials[1];
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.raycast = () => {};
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = "far trees";
    return mesh;
  }

  /** Turns each card to whoever looks, be it the eye or the sun, and picks the pictures that were taken from there. */
  private cards(shader: THREE.WebGLProgramParametersWithUniforms, sun: boolean) {
    Object.assign(shader.uniforms, this.uniforms, this.glsl.moves);
    shader.vertexShader = `
      ${this.glsl.sway}
      ${this.glsl.fades}
      ${VIEWS}
      attribute vec4 far, wood;
      varying vec2 vFarAt;
      flat varying vec4 vFarPick, vFarWood;
      flat varying vec2 vFarMix;
      ${sun ? "" : `flat varying mat3 vFarTurn;
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        varying vec3 vFarStep[NUM_DIR_LIGHT_SHADOWS];
      #endif`}
      ` + shader.vertexShader.replace("#include <begin_vertex>", `
        vec3 farFrame = far.yzw, farSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vec3 farLook = ${sun ? "vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2])" : "cameraPosition - (modelMatrix * instanceMatrix * vec4(0.0, farFrame.y, 0.0, 1.0)).xyz"};
        // In the tree's own measure, where it is as it was photographed.
        vec3 farWay = vec3(dot(farLook, instanceMatrix[0].xyz), dot(farLook, instanceMatrix[1].xyz), dot(farLook, instanceMatrix[2].xyz)) / (farSize * farSize);
        farWay = normalize(vec3(farWay.x, max(farWay.y, 0.0), farWay.z));
        float farUp = asin(min(farWay.y, 0.999)), farSide = atan(farWay.x, farWay.z) / 6.2831853 * sides, farRow = farUp < rowUp[1] ? 0.0 : 1.0;
        farSide = farSide < 0.0 ? farSide + sides : farSide;
        vec3 farRight = normalize(vec3(farWay.z, 0.0, -farWay.x) + vec3(1e-5, 0.0, 0.0)), farOver = cross(farWay, farRight);
        vFarMix = smoothstep(vec2(0.2, 0.0), vec2(0.8, 1.0), vec2(fract(farSide), (farUp - rowUp[int(farRow)]) / (rowUp[int(farRow) + 1] - rowUp[int(farRow)])));
        vFarPick = vec4(mod(floor(farSide), sides), mod(floor(farSide) + 1.0, sides), farRow, far.x);
        vFarAt = 0.5 + 0.5 * rim * position.xy;
        vFarWood = wood;
        fadeAt(instanceMatrix);
        // One that isn't there yet takes no room on the screen.
        vec2 farOut = vFades.x > ${sun ? "0.5" : "0.0"} ? cellSize(farFrame, farUp) * position.xy : vec2(0.0);
        vec3 farAt = vec3(0.0, farFrame.y, 0.0) + farRight * farOut.x + farOver * farOut.y;
        vec3 transformed = swayed(farAt, instanceMatrix, vec2(pow(max(farAt.y, 0.0), 1.5), 0.0), vec4(farAt, 0.0));
        ${sun ? "" : "vFarTurn = mat3(viewMatrix) * mat3(instanceMatrix[0].xyz / (farSize.x * farSize.x), instanceMatrix[1].xyz / (farSize.y * farSize.y), instanceMatrix[2].xyz / (farSize.z * farSize.z));"}`)
      // How a step towards the viewer moves a place in the sun's maps.
      .replace("#include <shadowmap_vertex>", `#include <shadowmap_vertex>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          vec4 farStep = vec4(mat3(instanceMatrix) * farWay * cellDeep(farFrame), 0.0);
          #pragma unroll_loop_start
          for (int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++) { vFarStep[ i ] = (directionalShadowMatrix[ i ] * farStep).xyz; }
          #pragma unroll_loop_end
        #endif`);
    const look = `
      precision highp sampler2DArray;
      ${sun ? "" : "varying vec2 vFades;"}
      ${FACING}
      const float sides = ${SIDES.toFixed(1)}, rows = ${ROWS.length.toFixed(1)};
      uniform sampler2DArray farColour, farShape;
      varying vec2 vFarAt;
      flat varying vec4 vFarPick, vFarWood;
      flat varying vec2 vFarMix;
      vec4 farFour(sampler2DArray from, vec4 share, out vec4 own) {
        vec2 cells = vec2(sides, rows);
        vec4 a = texture(from, vec3((vec2(vFarPick.x, vFarPick.z) + vFarAt) / cells, vFarPick.w)), b = texture(from, vec3((vec2(vFarPick.y, vFarPick.z) + vFarAt) / cells, vFarPick.w));
        vec4 c = texture(from, vec3((vec2(vFarPick.x, vFarPick.z + 1.0) + vFarAt) / cells, vFarPick.w)), d = texture(from, vec3((vec2(vFarPick.y, vFarPick.z + 1.0) + vFarAt) / cells, vFarPick.w));
        own = vec4(a.a, b.a, c.a, d.a);
        return (a * share.x + b * share.y + c * share.z + d * share.w) / max(1e-4, share.x + share.y + share.z + share.w);
      }
      vec4 farShares() { return vec4((1.0 - vFarMix.x) * (1.0 - vFarMix.y), vFarMix.x * (1.0 - vFarMix.y), (1.0 - vFarMix.x) * vFarMix.y, vFarMix.x * vFarMix.y); }
    `;
    if (sun) {
      shader.fragmentShader = look + shader.fragmentShader.replace("#include <map_fragment>", "vec4 farOwn;\n farFour(farColour, farShares(), farOwn);\n diffuseColor.a *= dot(farOwn, farShares());");
      return;
    }
    shader.fragmentShader = `
      ${look}
      flat varying mat3 vFarTurn;
      float farThrough, farOpen, farOut, farLit;
      #define LEAF_THROUGH farThrough
      #define LEAF_SIDE normal
      #define LEAF_OPEN farOpen
      #define SUN_LEFT farLit
      #define SHADOW_STEP vFarStep
      #define SHADOW_OUT farOut
      #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        varying vec3 vFarStep[NUM_DIR_LIGHT_SHADOWS];
      #endif
      ` + shader.fragmentShader
      .replace("#include <map_fragment>", `${this.glsl.fadeOut}
        vec4 farOwn, farNone, farShare = farShares(), farSeen = farFour(farColour, farShare, farOwn);
        float farFull = dot(farOwn, farShare);
        // Each picture counts as much as it has a tree there.
        farShare *= farOwn;
        farSeen = farFour(farColour, farShare, farOwn);
        vec4 farKind = farFour(farShape, farShare, farNone);
        float farLeaf = smoothstep(0.06, 0.24, farKind.z);
        farOpen = clamp((farKind.z - 0.25) / 0.75, 0.0, 1.0);
        farThrough = vFarWood.w * farLeaf;
        farOut = farKind.w * 2.0 - 1.0;
        // Boughs throw shade on what lies behind them, which the sun's maps are too coarse for.
        float farAround = texture(farShape, vec3((vec2(vFarMix.x < 0.5 ? vFarPick.x : vFarPick.y, vFarPick.z + step(0.5, vFarMix.y)) + vFarAt) / vec2(sides, rows), vFarPick.w), 2.0).w;
        farLit = mix(1.0, mix(0.12, 1.2, smoothstep(-0.03, 0.05, farKind.w - farAround)) * mix(0.4, 1.0, farOpen), farLeaf);
        diffuseColor = vec4(farSeen.rgb * farSeen.rgb * ${LIGHT.toFixed(1)} * mix(vFarWood.rgb, vColor.rgb, farLeaf), farFull);`)
      .replace("#include <color_fragment>", "")
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vFarTurn * unfolded(farKind.xy));\n vec3 nonPerturbedNormal = normal;")
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= mix(0.8, mix(0.42, 1.0, farOpen), farLeaf);\n reflectedLight.indirectSpecular *= 0.6 * farOpen * farOpen;");
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    for (const item of [...this.materials, this.colour, this.shape]) item?.dispose();
  }
}
