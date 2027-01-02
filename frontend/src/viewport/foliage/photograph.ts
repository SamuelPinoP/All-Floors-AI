import * as THREE from "three";
import { readNow } from "../picture";

/**
 * Leaf pictures that are photographs of modelled leaves.
 *
 * One square holds four cells: two sprigs (a twig with its leaves) below, and two boughs (a branch
 * with many sprigs) above. Trees close by are built from sprigs, trees further away from boughs,
 * so both show the same leaves.
 */
export const SPRIG = 0, BOUGH = 2;
/** Different pictures of each. */
export const LOOKS = 2;
/** Colours are stored at half their strength, so that a leaf in the sun can be brighter than its tree's own colour. */
export const LIGHT = 2;
const STILL = new THREE.Vector3();

/** Where a cell's picture lies, from its lower left corner. */
export const cellAt = (cell: number, u: number, v: number): [number, number] => [(cell % 2 + 0.004 + u * 0.992) / 2, (Math.floor(cell / 2) + 0.002 + v * 0.994) / 2];

/** Collects the corners of leaves and twigs. */
export class Cut {
  position: number[] = [];
  /** Which way a leaf runs, how long it is and half its width. */
  run: number[] = [];
  /** A place on a leaf (across, along), how light and how warm it is. Twigs are the ones with a warmth below 0. */
  grain: number[] = [];
  index: number[] = [];

  point(at: THREE.Vector3, run: THREE.Vector3, across: number, along: number, light: number, warm: number) {
    this.position.push(at.x, at.y, at.z);
    this.run.push(run.x, run.y, run.z);
    this.grain.push(across, along, light, warm);
    return this.position.length / 3 - 1;
  }

  finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("run", new THREE.Float32BufferAttribute(this.run, 3));
    geometry.setAttribute("grain", new THREE.Float32BufferAttribute(this.grain, 4));
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }

  /** Joins this row of corners to the one before it. */
  join(before: number[], row: number[]) {
    for (let k = 0; k < row.length - 1; k++) this.index.push(before[k], before[k + 1], row[k + 1], before[k], row[k + 1], row[k]);
  }
}

export function twig(cut: Cut, points: THREE.Vector3[], thick: number) {
  let before: number[] | null = null;
  points.forEach((point, i) => {
    const way = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize(), side = new THREE.Vector3(way.y, -way.x, 0).normalize();
    const radius = thick * (1 - 0.7 * i / (points.length - 1));
    const row = [-1, 0, 1].map((x) => cut.point(point.clone().addScaledVector(side, x * radius).setZ(point.z + (1 - Math.abs(x)) * radius), STILL, x, 0, 0.8, -1));
    if (before) cut.join(before, row);
    before = row;
  });
}

const VERTEX = /* glsl */ `
  in vec4 grain; in vec3 run;
  uniform vec2 cell;
  out vec4 vGrain; out vec3 vFace, vRun; out float vHigh;
  void main() {
    vGrain = grain;
    vec4 at = instanceMatrix * vec4(position, 1.0);
    // A mirrored sprig turns its faces over.
    float turned = determinant(mat3(instanceMatrix)) < 0.0 ? -1.0 : 1.0;
    vFace = mat3(instanceMatrix) * normal; vRun = mat3(instanceMatrix) * run; vHigh = at.z;
    gl_Position = vec4(at.x + cell.x + 0.5 - 1.0, at.y + cell.y - 1.0, -at.z * 0.5, 1.0);
    vGrain.x *= turned;
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out vec4 leafColour;
  layout(location = 1) out vec4 leafShape;
  in vec4 vGrain; in vec3 vFace, vRun; in float vHigh;
  uniform vec2 depths;
  uniform bool ribbed;
  uniform vec2 teeth;
  // How high the ribs of a leaf stand: one along its middle, and pairs that run to its edge.
  float ribs(vec2 p) {
    float middle = smoothstep(0.12, 0.0, abs(p.x)), pair = fract((p.y * 1.05 - abs(p.x) * 0.24) * 8.0) - 0.5;
    return max(middle, smoothstep(0.20, 0.0, abs(pair)) * 0.6 * smoothstep(1.0, 0.7, abs(p.x)));
  }
  void main() {
    bool leaf = vGrain.w >= 0.0;
    // A finely toothed edge.
    if (leaf && ribbed && abs(vGrain.x) > 0.985 - teeth.x * fract(vGrain.y * teeth.y)) discard;
    vec3 face = normalize(vFace);
    if (face.z < 0.0) face = -face;
    vec3 colour = vec3(0.62, 0.42, 0.30);
    if (leaf && !ribbed) {
      // Needles are lighter and yellower at their tips, where they grew this year.
      colour = vGrain.z * mix(0.82, 1.18, vGrain.y) * vec3(0.92 + vGrain.w * 0.34, 1.02, 0.80 - vGrain.w * 0.26);
    } else if (leaf) {
      float rib = ribs(vGrain.xy), light = vGrain.z, warm = vGrain.w;
      vec2 slope = vec2(ribs(vGrain.xy + vec2(0.05, 0.0)) - ribs(vGrain.xy - vec2(0.05, 0.0)), ribs(vGrain.xy + vec2(0.0, 0.012)) - ribs(vGrain.xy - vec2(0.0, 0.012)));
      vec3 along = normalize(vRun), side = normalize(cross(along, face));
      face = normalize(face - side * slope.x * 0.30 - along * slope.y * 0.28);
      // Undersides are paler and duller, edges a little lighter, ribs lighter still.
      light *= mix(1.0, 1.18, rib) * mix(0.90, 1.08, abs(vGrain.x));
      if (!gl_FrontFacing) { light *= 1.06; warm *= 0.4; }
      colour = light * vec3(1.04 + warm * 0.30, 1.06, 0.70 - warm * 0.24);
    }
    // Leaves further back stand in the shade of those before them.
    colour *= mix(0.52, 1.36, smoothstep(depths.x, depths.y, vHigh));
    leafColour = vec4(sqrt(clamp(colour / ${LIGHT.toFixed(1)}, 0.0, 1.0)), 1.0);
    leafShape = vec4(face * 0.5 + 0.5, 1.0);
  }
`;

/** What a kind of leaf is photographed from. Each shape stands on (0, 0), one tall and at most one wide. */
export interface Foliage {
  /** Broad leaves have ribs and a toothed edge, needles don't. */
  ribbed: boolean;
  /** How deep the teeth of a broad leaf are, and how many there are. */
  teeth?: [number, number];
  sprigs: THREE.BufferGeometry[];
  boughs: { wood: THREE.BufferGeometry; sprigs: THREE.Matrix4[] }[];
  /** How far back and forward the leaves of a sprig and of a bough reach, to shade the ones behind. */
  depths: [[number, number], [number, number]];
}

/** Turns what the colour picture holds back into a colour. */
export const LEAF_COLOUR = `sampledDiffuseColor.rgb *= sampledDiffuseColor.rgb * ${LIGHT.toFixed(1)};`;

/**
 * Photographs the four cells into two pictures: their colour, and which way every spot faces.
 *
 * The colour picture holds the square root of half the colour. Where no leaf is, both go on with
 * an average leaf, so that smaller copies get no dark or bright edges.
 */
export function photograph(renderer: THREE.WebGLRenderer, foliage: Foliage, side: number, anisotropy: number): THREE.WebGLRenderTarget {
  // Drawn with soft edges first and copied then, because soft edges take four times the memory for as long as they are kept.
  const soft = new THREE.WebGLRenderTarget(side, side, { count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, samples: 4 });
  const target = new THREE.WebGLRenderTarget(side, side, { count: 2, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy, depthBuffer: false });
  const scene = new THREE.Scene(), rubbish: { dispose: () => void }[] = [], keep = <T extends { dispose: () => void }>(item: T) => { rubbish.push(item); return item; };
  const sheet = new THREE.Mesh(keep(new THREE.PlaneGeometry(2, 2)), keep(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `precision highp float; layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
      void main() { a = vec4(sqrt(vec3(0.74, 0.70, 0.46) / ${LIGHT.toFixed(1)}), 0.0); b = vec4(0.5, 0.5, 1.0, 0.0); }`,
  })));
  sheet.frustumCulled = false;
  sheet.renderOrder = -1;
  scene.add(sheet);
  for (const sprig of foliage.sprigs) keep(sprig);
  const place = (geometry: THREE.BufferGeometry, cell: number, depths: [number, number], at: THREE.Matrix4[]) => {
    if (!at.length) return;
    const material = keep(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { ribbed: { value: foliage.ribbed }, teeth: { value: new THREE.Vector2(...foliage.teeth ?? [0.10, 17]) }, cell: { value: new THREE.Vector2(cell % 2, Math.floor(cell / 2)) }, depths: { value: new THREE.Vector2(...depths) } },
    }));
    const mesh = keep(new THREE.InstancedMesh(geometry, material, at.length));
    at.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  const [near, far] = foliage.depths;
  for (let look = 0; look < LOOKS; look++) {
    place(foliage.sprigs[look], SPRIG + look, near, [new THREE.Matrix4()]);
    const { wood, sprigs: grown } = foliage.boughs[look];
    place(keep(wood), BOUGH + look, far, [new THREE.Matrix4()]);
    for (let other = 0; other < LOOKS; other++) place(foliage.sprigs[other], BOUGH + look, far, grown.filter((_, i) => (i >> 1) % LOOKS === other));
  }
  const copy = new THREE.Scene(), copied = new THREE.Mesh(sheet.geometry, keep(new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms: { colour: { value: soft.textures[0] }, shape: { value: soft.textures[1] } },
    vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `precision highp float; uniform sampler2D colour, shape; layout(location = 0) out vec4 a; layout(location = 1) out vec4 b;
      void main() { ivec2 at = ivec2(gl_FragCoord.xy); a = texelFetch(colour, at, 0); b = texelFetch(shape, at, 0); }`,
  })));
  copied.frustumCulled = false;
  copy.add(copied);
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate, clears = renderer.autoClear;
  renderer.autoClear = true;
  for (const [to, what] of [[soft, scene], [target, copy]] as const) {
    renderer.setRenderTarget(to);
    renderer.render(what, new THREE.Camera());
  }
  renderer.setRenderTarget(before);
  renderer.autoClear = clears;
  renderer.shadowMap.needsUpdate = shadows;
  for (const item of [...rubbish, soft]) item.dispose();
  return target;
}

/** How much cover a file's picture keeps where there is no leaf. */
export const CLEAR = 48 / 255;

/** The same pictures for a model file: colours as bright as `peak` allows, and bumps, both with leaves cut out. */
export function leafPictures(renderer: THREE.WebGLRenderer, name: string, foliage: Foliage, side: number, peak: number): { map: THREE.Texture; normalMap: THREE.Texture } {
  const target = photograph(renderer, foliage, side, 1), pixels = new Uint8Array(side * side * 4), shades = Uint8Array.from({ length: 256 }, (_, value) => 255 * Math.min(1, (value / 255) ** 2 * LIGHT / peak) ** (1 / 2.2));
  const [map, normalMap] = ["BaseColor", "Normal"].map((what, k) => {
    readNow(renderer, target, pixels, k);
    const data = pixels.slice();
    for (let i = 0; i < data.length; i += 4) {
      if (!k) for (let c = 0; c < 3; c++) data[i + c] = shades[data[i + c]];
      // A picture file forgets the colour of what is fully clear, which would draw dark edges round the leaves.
      data[i + 3] = Math.max(k ? 255 : CLEAR * 255, data[i + 3]);
    }
    const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
    texture.name = `T_leaves_${name}_${what}`;
    texture.colorSpace = k ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  target.dispose();
  return { map, normalMap };
}
