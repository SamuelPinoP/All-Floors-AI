import * as THREE from "three";
import { dice } from "../dice";

/**
 * Leaf pictures that are photographs of modelled leaves.
 *
 * One square holds four cells: two sprigs (a twig with some fifty leaves) below, and two boughs
 * (a branch with many sprigs) above. Trees close by are built from sprigs, trees further away
 * from boughs, so both show the same leaves.
 */
export const SPRIG = 0, BOUGH = 2;
/** Different pictures of each. */
export const LOOKS = 2;
/** Colours are stored at half their strength, so that a leaf in the sun can be brighter than its tree's own colour. */
const LIGHT = 2;

/** Where a cell's picture lies, from its lower left corner. */
export const cellAt = (cell: number, u: number, v: number): [number, number] => [(cell % 2 + 0.004 + u * 0.992) / 2, (Math.floor(cell / 2) + 0.002 + v * 0.994) / 2];

/** Collects the corners of leaves and twigs. */
class Cut {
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

  /** Joins this row of corners to the one before it. */
  join(before: number[], row: number[]) {
    for (let k = 0; k < row.length - 1; k++) this.index.push(before[k], before[k + 1], row[k + 1], before[k], row[k + 1], row[k]);
  }
}

const ACROSS = [-1, -0.55, 0, 0.55, 1], ALONG = 9, STILL = new THREE.Vector3();

/** One leaf: folded along its middle, wavy at its edge and bent down at its tip. */
function leaf(cut: Cut, base: THREE.Vector3, way: THREE.Vector3, face: THREE.Vector3, long: number, wide: number, random: () => number) {
  const side = way.clone().cross(face).normalize(), up = side.clone().cross(way).normalize();
  const light = 0.62 + random() * 0.42, warm = random(), fold = 0.18 + random() * 0.30, bend = 0.10 + random() * 0.38, wave = random() * 6;
  let before: number[] | null = null;
  for (let i = 0; i <= ALONG; i++) {
    const t = i / ALONG, half = wide / 2 * Math.sin(Math.PI * Math.min(1, t * 0.985 + 0.015) ** 0.78) ** 0.85;
    const row = ACROSS.map((x) => {
      const lift = Math.abs(x) * half * fold - bend * long * t * t + Math.sin(t * 9 + wave + x * 1.5) * Math.abs(x) * long * 0.018;
      return cut.point(base.clone().addScaledVector(way, long * t * (1 - bend * 0.18 * t)).addScaledVector(side, x * half).addScaledVector(up, lift), way, x, t, light, warm);
    });
    if (before) cut.join(before, row);
    before = row;
  }
}

function twig(cut: Cut, points: THREE.Vector3[], thick: number) {
  let before: number[] | null = null;
  points.forEach((point, i) => {
    const way = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize(), side = new THREE.Vector3(way.y, -way.x, 0).normalize();
    const radius = thick * (1 - 0.7 * i / (points.length - 1));
    const row = [-1, 0, 1].map((x) => cut.point(point.clone().addScaledVector(side, x * radius).setZ(point.z + (1 - Math.abs(x)) * radius), STILL, x, 0, 0.8, -1));
    if (before) cut.join(before, row);
    before = row;
  });
}

/** Leaves on both sides of a twig, from `from` on, with one at its end. */
function leaves(cut: Cut, at: (t: number) => THREE.Vector3, from: number, count: number, size: number, first: number, random: () => number) {
  for (let i = 0; i < count; i++) {
    const t = from + (1 - from) * (i / (count - 1)), here = at(t), way = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02))).normalize();
    const turn = i === count - 1 ? (random() - 0.5) * 0.5 : ((i + first) % 2 ? 1 : -1) * (0.75 + random() * 0.55);
    way.applyAxisAngle(new THREE.Vector3(0, 0, 1), turn).add(new THREE.Vector3(0, -0.10, (random() - 0.45) * 0.9)).normalize();
    // Most leaves show their face, but each one is turned its own way.
    const face = new THREE.Vector3((random() - 0.5) * 1.3, (random() - 0.35) * 1.1, 1).normalize(), long = size * (0.78 + random() * 0.44);
    const base = here.clone().addScaledVector(way, long * 0.16);
    twig(cut, [here, base], 0.0028);
    leaf(cut, base, way, face, long, long * (0.52 + random() * 0.14), random);
  }
}

/** A sprig from (0, 0) upwards, one tall and at most one wide: a stem with side shoots, and leaves on all of them. */
export function sprigShape(look: number): THREE.BufferGeometry {
  const cut = new Cut(), random = dice(977 + look * 31), lean = (random() - 0.5) * 0.16;
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.6), t * 0.84, Math.sin(t * 3) * 0.05);
  twig(cut, Array.from({ length: 9 }, (_, i) => stem(i / 8)), 0.0085);
  for (let shoot = 0; shoot < 9; shoot++) {
    const t = 0.10 + shoot * 0.092, side = shoot % 2 ? 1 : -1, from = stem(t), long = (0.47 - Math.abs(t - 0.30) * 0.42) * (0.86 + random() * 0.24), angle = 1.12 + random() * 0.25 - t * 0.5;
    const away = new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), (random() - 0.5) * 0.9), bow = side * -0.08;
    const at = (s: number) => from.clone().addScaledVector(away, long * s).add(new THREE.Vector3(bow * s * s, 0.05 * s * s, 0));
    twig(cut, [0, 0.25, 0.5, 0.75, 1].map(at), 0.0048);
    leaves(cut, at, 0.18, 7, 0.130, shoot, random);
  }
  leaves(cut, stem, 0.40, 8, 0.135, 0, random);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(cut.position, 3));
  geometry.setAttribute("run", new THREE.Float32BufferAttribute(cut.run, 3));
  geometry.setAttribute("grain", new THREE.Float32BufferAttribute(cut.grain, 4));
  geometry.setIndex(cut.index);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox as THREE.Box3, fit = Math.min(0.485 / Math.max(max.x, -min.x), 0.985 / max.y);
  return geometry.scale(fit, fit, fit);
}

/** Where the sprigs of a bough grow, in a square of one by one whose lower middle is (0, 0), and the branch that carries them. */
function boughShape(look: number): { wood: THREE.BufferGeometry; sprigs: THREE.Matrix4[] } {
  const cut = new Cut(), random = dice(411 + look * 57), lean = (random() - 0.5) * 0.2, sprigs: THREE.Matrix4[] = [], size = 0.40;
  const stem = (t: number) => new THREE.Vector3(lean * Math.sin(t * 2.4), t * 0.66, -0.12 + Math.sin(t * 2.6) * 0.08);
  const grow = (at: THREE.Vector3, turn: number) => {
    const tilt = new THREE.Euler((random() - 0.5) * 0.9, (random() - 0.5) * 1.3, turn, "ZXY"), scale = size * (0.82 + random() * 0.3);
    // Every other one is mirrored, so that the same sprig doesn't show twice.
    sprigs.push(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(scale * (sprigs.length % 2 ? -1 : 1), scale, scale)));
  };
  twig(cut, Array.from({ length: 9 }, (_, i) => stem(i / 8)), 0.0095);
  for (let shoot = 0; shoot < 8; shoot++) {
    const t = 0.10 + shoot * 0.108, side = shoot % 2 ? 1 : -1, from = stem(t), long = (0.34 - Math.abs(t - 0.35) * 0.26) * (0.85 + random() * 0.3), angle = 1.12 + random() * 0.3 - t * 0.45;
    const away = new THREE.Vector3(side * Math.sin(angle), Math.cos(angle), (random() - 0.35) * 0.9), at = (s: number) => from.clone().addScaledVector(away, long * s);
    twig(cut, [0, 0.33, 0.66, 1].map(at), 0.0052);
    for (const s of [0.25, 0.62, 0.95]) grow(at(s), -side * (angle * (0.35 + random() * 0.75)) + (random() - 0.5) * 0.5);
  }
  for (const t of [0.45, 0.7, 1]) grow(stem(t), (random() - 0.5) * 0.7);
  // Keep all of it inside the square.
  const box = new THREE.Box3(), leafy = new THREE.Box3(new THREE.Vector3(-0.40, 0, 0), new THREE.Vector3(0.40, 0.94, 0));
  for (const sprig of sprigs) box.union(leafy.clone().applyMatrix4(sprig));
  const fit = Math.min(0.49 / Math.max(box.max.x, -box.min.x), 0.985 / box.max.y), smaller = new THREE.Matrix4().makeScale(fit, fit, 1);
  for (const sprig of sprigs) sprig.premultiply(smaller);
  const wood = new THREE.BufferGeometry();
  wood.setAttribute("position", new THREE.Float32BufferAttribute(cut.position, 3));
  wood.setAttribute("run", new THREE.Float32BufferAttribute(cut.run, 3));
  wood.setAttribute("grain", new THREE.Float32BufferAttribute(cut.grain, 4));
  wood.setIndex(cut.index);
  wood.applyMatrix4(smaller);
  wood.computeVertexNormals();
  return { wood, sprigs };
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
  // How high the ribs of a leaf stand: one along its middle, and pairs that run to its edge.
  float ribs(vec2 p) {
    float middle = smoothstep(0.12, 0.0, abs(p.x)), pair = fract((p.y * 1.05 - abs(p.x) * 0.24) * 8.0) - 0.5;
    return max(middle, smoothstep(0.20, 0.0, abs(pair)) * 0.6 * smoothstep(1.0, 0.7, abs(p.x)));
  }
  void main() {
    bool leaf = vGrain.w >= 0.0;
    // A finely toothed edge.
    if (leaf && abs(vGrain.x) > 0.985 - 0.10 * fract(vGrain.y * 17.0)) discard;
    vec3 face = normalize(vFace);
    if (face.z < 0.0) face = -face;
    vec3 colour = vec3(0.62, 0.42, 0.30);
    if (leaf) {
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

/** Turns what the colour picture holds back into a colour. */
export const LEAF_COLOUR = `sampledDiffuseColor.rgb *= sampledDiffuseColor.rgb * ${LIGHT.toFixed(1)};`;

/**
 * Photographs the four cells into two pictures: their colour, and which way every spot faces.
 *
 * The colour picture holds the square root of half the colour. Where no leaf is, both go on with
 * an average leaf, so that smaller copies get no dark or bright edges.
 */
export function drawSprigs(renderer: THREE.WebGLRenderer, side: number, anisotropy: number): THREE.WebGLRenderTarget {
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
  const sprigs = Array.from({ length: LOOKS }, (_, look) => keep(sprigShape(look)));
  const place = (geometry: THREE.BufferGeometry, cell: number, depths: [number, number], at: THREE.Matrix4[]) => {
    const material = keep(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide, vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { cell: { value: new THREE.Vector2(cell % 2, Math.floor(cell / 2)) }, depths: { value: new THREE.Vector2(...depths) } },
    }));
    const mesh = keep(new THREE.InstancedMesh(geometry, material, at.length));
    at.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.frustumCulled = false;
    scene.add(mesh);
  };
  for (let look = 0; look < LOOKS; look++) {
    place(sprigs[look], SPRIG + look, [-0.16, 0.10], [new THREE.Matrix4()]);
    const { wood, sprigs: grown } = boughShape(look);
    place(keep(wood), BOUGH + look, [-0.24, 0.10], [new THREE.Matrix4()]);
    for (let other = 0; other < LOOKS; other++) place(sprigs[other], BOUGH + look, [-0.24, 0.10], grown.filter((_, i) => (i >> 1) % LOOKS === other));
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

/** The same pictures for a model file: colours as bright as `peak` allows, and bumps, both with leaves cut out. */
export function sprigPictures(renderer: THREE.WebGLRenderer, side: number, peak: number): { map: THREE.Texture; normalMap: THREE.Texture } {
  const target = drawSprigs(renderer, side, 1), pixels = new Uint8Array(side * side * 4), shades = Uint8Array.from({ length: 256 }, (_, value) => 255 * Math.min(1, (value / 255) ** 2 * LIGHT / peak) ** (1 / 2.2));
  const [map, normalMap] = ["BaseColor", "Normal"].map((name, k) => {
    renderer.readRenderTargetPixels(target, 0, 0, side, side, pixels, undefined, k);
    const data = pixels.slice();
    for (let i = 0; i < data.length; i += 4) {
      if (!k) for (let c = 0; c < 3; c++) data[i + c] = shades[data[i + c]];
      // A picture file forgets the colour of what is fully clear, which would draw dark edges round the leaves.
      data[i + 3] = Math.max(k ? 255 : 48, data[i + 3]);
    }
    const texture = new THREE.DataTexture(data, side, side, THREE.RGBAFormat);
    texture.name = `T_leaves_broadleaf_${name}`;
    texture.colorSpace = k ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  target.dispose();
  return { map, normalMap };
}
