import * as THREE from "three";
import { readNow } from "../picture";
import { CLEAR } from "./photograph";

/** How many metres out on its limb a place is when its weight is 1. Further out a limb swings no more (forest.ts). */
export const LIMB = 5;

/**
 * A part of a tree as other programs read it: without what only the studio's shaders use, and with its weights for the wind
 * in two more sets of picture places, which every game engine keeps. The first says how far the whole tree carries this place
 * and how loosely it hangs, the second how far out on its limb it is and the limb's own beat.
 */
export function withWind(part: THREE.BufferGeometry, width: number, height: number): THREE.BufferGeometry {
  const plain = new THREE.BufferGeometry(), { position: at, sway, hinge } = part.attributes;
  for (const name of ["position", "normal", "uv", "color"]) if (part.hasAttribute(name)) plain.setAttribute(name, part.getAttribute(name));
  plain.setIndex(part.index);
  if (!sway || !hinge) return plain;
  const whole = new Float32Array(at.count * 2), limb = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    whole[i * 2] = Math.min(1, sway.getX(i));
    whole[i * 2 + 1] = Math.min(1, sway.getY(i));
    const out = Math.hypot((at.getX(i) - hinge.getX(i)) * width, (at.getY(i) - hinge.getY(i)) * height, (at.getZ(i) - hinge.getZ(i)) * width);
    limb[i * 2] = Math.min(1, out / LIMB);
    limb[i * 2 + 1] = hinge.getW(i) % 1;
  }
  plain.setAttribute("uv1", new THREE.BufferAttribute(whole, 2));
  plain.setAttribute("uv2", new THREE.BufferAttribute(limb, 2));
  return plain;
}

const VERTEX = /* glsl */ `
  in vec3 color;
  uniform mat3 facing;
  out vec2 vAt; out vec3 vTone, vFace;
  void main() {
    vAt = uv; vFace = normalize(mat3(viewMatrix) * facing * normal);
    vTone = TONED;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = /* glsl */ `
  precision highp float;
  layout(location = 0) out vec4 tone;
  layout(location = 1) out vec4 bump;
  in vec2 vAt; in vec3 vTone, vFace;
  uniform sampler2D skin;
  uniform vec3 tint;
  uniform float cut;
  void main() {
    vec4 seen = PICTURED;
    if (seen.a < cut) discard;
    // Like a screen's own colours, which spend more of their steps on the dark ones.
    tone = vec4(pow(clamp(seen.rgb * tint * vTone, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
    bump = vec4(normalize(vec3(vFace.xy, max(vFace.z, 0.15))) * 0.5 + 0.5, 1.0);
  }`;

/** The sides that a far tree is photographed from: each picture faces the way its card does. */
const WAYS = [0, 1, 2, 3].map((side) => side * Math.PI / 2);
/** How much of its quarter a tree fills, so that smaller copies of the picture don't mix it with the next one. */
const RIM = 0.96;

/** Half as wide as some parts are around the middle, and how low and high they reach. */
function boundsOf(parts: readonly THREE.Mesh[]) {
  const at = new THREE.Vector3(), found = { wide: 0.01, low: Infinity, high: -Infinity };
  for (const part of parts) {
    part.updateMatrix();
    const position = part.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(part.matrix);
      found.wide = Math.max(found.wide, Math.abs(at.x), Math.abs(at.z));
      found.low = Math.min(found.low, at.y);
      found.high = Math.max(found.high, at.y);
    }
  }
  return found;
}

/** Two cards that cross in a tree's trunk. Each has a picture on both faces, in quarters of one picture. */
export function crossed({ wide, low, high }: { wide: number; low: number; high: number }): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = [];
  WAYS.forEach((way, side) => {
    const right = [Math.cos(way), -Math.sin(way)], out = [Math.sin(way), Math.cos(way)], start = position.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      position.push(right[0] * (u * 2 - 1) * wide, low + (high - low) * v, right[1] * (u * 2 - 1) * wide);
      normal.push(out[0], 0, out[1]);
      uv.push((side % 2 + 0.5 + (u - 0.5) * RIM) / 2, (Math.floor(side / 2) + 0.5 + (v - 0.5) * RIM) / 2);
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Gives the edges back their full colour, which the smoothing mixed with nothing, and lets what is empty go on in the tree's
 * own mean colour. Otherwise smaller copies of the picture have dark edges.
 */
export function settle(pixels: Uint8Array, bumps: boolean) {
  const mean = [0, 0, 0];
  let covered = 0;
  for (let i = 0; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) { mean[c] += pixels[i + c]; if (!c) covered += pixels[i + 3]; }
  const empty = bumps || !covered ? [128, 128, 255] : mean.map((sum) => Math.min(255, sum * 255 / covered));
  for (let i = 0; i < pixels.length; i += 4) {
    const cover = pixels[i + 3];
    for (let c = 0; c < 3; c++) pixels[i + c] = cover ? Math.min(255, pixels[i + c] * 255 / cover) : empty[c];
    pixels[i + 3] = bumps ? 255 : Math.max(CLEAR * 255, cover);
  }
}

/** What stands for a tree far away: two crossed cards with pictures of it from four sides, 512 dots each. */
export function farCards(renderer: THREE.WebGLRenderer, name: string, parts: readonly THREE.Mesh[], cell = 512): THREE.Mesh {
  const bounds = boundsOf(parts), { wide, low, high } = bounds, scene = new THREE.Scene(), rubbish: { dispose: () => void }[] = [];
  for (const part of parts) {
    const from = part.material as THREE.MeshStandardMaterial, toned = part.geometry.hasAttribute("color") && from.vertexColors;
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, side: THREE.DoubleSide,
      vertexShader: VERTEX.replace("TONED", toned ? "color" : "vec3(1.0)").replace("in vec3 color;", toned ? "in vec3 color;" : ""),
      fragmentShader: FRAGMENT.replace("PICTURED", from.map ? "texture(skin, vAt)" : "vec4(1.0)"),
      uniforms: { skin: { value: from.map }, tint: { value: from.color }, cut: { value: from.alphaTest }, facing: { value: new THREE.Matrix3().getNormalMatrix(part.matrix) } },
    }), mesh = new THREE.Mesh(part.geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(part.matrix);
    mesh.frustumCulled = false;
    scene.add(mesh);
    rubbish.push(material);
  }
  const side = cell * 2, target = new THREE.WebGLRenderTarget(side, side, { count: 2, samples: 4, generateMipmaps: false });
  rubbish.push(target);
  const before = { target: renderer.getRenderTarget(), clears: renderer.autoClear, shadows: renderer.shadowMap.needsUpdate, colour: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
  renderer.shadowMap.needsUpdate = false;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(target);
  renderer.clear();
  WAYS.forEach((way, k) => {
    const camera = new THREE.OrthographicCamera(-wide / RIM, wide / RIM, (high - low) / 2 / RIM, -(high - low) / 2 / RIM, 0.01, wide * 4 + 0.02), out = new THREE.Vector3(Math.sin(way), 0, Math.cos(way));
    camera.position.copy(out).multiplyScalar(wide * 2).setY((high + low) / 2);
    camera.lookAt(0, (high + low) / 2, 0);
    target.viewport.set(k % 2 * cell, Math.floor(k / 2) * cell, cell, cell);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  });
  const pictures = [0, 1].map((k) => { const pixels = new Uint8Array(side * side * 4); readNow(renderer, target, pixels, k); return pixels; });
  renderer.setRenderTarget(before.target);
  renderer.autoClear = before.clears;
  renderer.setClearColor(before.colour, before.alpha);
  renderer.shadowMap.needsUpdate = before.shadows;
  for (const item of rubbish) item.dispose();
  const [map, normalMap] = pictures.map((pixels, k) => {
    settle(pixels, k > 0);
    const texture = new THREE.DataTexture(pixels, side, side, THREE.RGBAFormat);
    texture.name = `T_${name}_Far_${k ? "Normal" : "BaseColor"}`;
    texture.colorSpace = k ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  const mesh = new THREE.Mesh(crossed(bounds), new THREE.MeshStandardMaterial({ name: "Far", map, normalMap, alphaTest: CLEAR + 0.4 * (1 - CLEAR), roughness: 0.85 }));
  mesh.name = "Far";
  return mesh;
}
