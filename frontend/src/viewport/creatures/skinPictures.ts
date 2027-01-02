import * as THREE from "three";
import { readNow } from "../picture";
import { COAT_GLSL, type SkinKind } from "./coat";
import type { Flat } from "./unwrap";

/** What a creature wears in a file: its colour, its bumps, its roughness and metal, and where it has them, its light and its hair. */
export interface SkinPictures {
  BaseColor: HTMLCanvasElement; Normal: HTMLCanvasElement; ORM: HTMLCanvasElement;
  /** A quarter as bright as it shines. */
  Emissive: HTMLCanvasElement | null;
  /** The colour of its hair, and as how clear it is, how far up each hair reaches: what is cut off below a height shows the hairs that are still there. */
  Hair: HTMLCanvasElement | null;
}
export interface CoatLook { grain: number; iris: THREE.Color; glow: THREE.Color | null; orbs: boolean; slit: boolean; strand?: number }

const VERTEX = `
  attribute vec4 coatColor, coat;
  attribute vec3 way, eyeAt, flatU, flatN;
  attribute float coatGlow;
  varying vec4 vCoatColor, vCoat;
  varying vec3 vWay, vEyeAt, vRest, vRestUp, vFlatU, vFlatN;
  varying float vCoatGlow;
  void main() {
    vCoatColor = coatColor; vCoat = coat; vWay = way; vEyeAt = eyeAt; vRest = position; vRestUp = normal; vCoatGlow = coatGlow; vFlatU = flatU; vFlatN = flatN;
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

const LOOKS = {
  BaseColor: "encoded(coatBase * mix(0.38 + 0.62 * vCoatColor.a, 1.0, isEye))",
  Normal: "lies * 0.5 + 0.5",
  ORM: "vec3(1.0, isEye > 0.5 ? 0.06 : clamp(vCoat.y * coatWet, 0.05, 1.0), isEye > 0.5 ? 0.0 : coatMetal)",
  Emissive: "encoded((coatShine + vCoatColor.rgb * vCoatGlow) * 0.25)",
  Hair: "encoded(vCoatColor.rgb * (0.74 + 0.50 * tone) * (0.82 + 0.36 * streak) * (0.38 + 0.62 * vCoatColor.a))",
  Height: "vec3(vCoat.x < 0.0016 || isEye > 0.5 ? 0.0 : tall)",
} as const;

/** Single hairs, each in a square of its own on a grid through the body. A spot belongs to the one that reaches highest there, so no grid shows. */
const HAIRS = `
    float tuft = coatNoise(vRest * 46.0), streak = coatNoise(vRest * 17.0 + 4.0), tall = 0.0, tone = 0.5;
    vec3 side_ = abs(up_);
    vec2 flat_ = side_.x > side_.y && side_.x > side_.z ? vRest.zy + 3.1 : side_.y > side_.z ? vRest.xz + 7.7 : vRest.xy;
    // A hair is a few dots wide. Short hair is finer than long hair.
    vec2 spot = flat_ / max(2.7 * dot_, strand * mix(0.42, 1.0, smoothstep(0.009, 0.013, vCoat.x))), cell = floor(spot);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
      vec2 at = cell + vec2(x, y);
      float own = coatHash(vec3(at, 1.7)), other = coatHash(vec3(at, 9.2)), away = length(spot - at - vec2(own, other));
      float high = (0.50 + 0.50 * coatHash(vec3(at, 5.1))) * (0.62 + 0.55 * tuft) * sqrt(clamp(1.0 - (away - 0.06) / 0.76, 0.0, 1.0));
      if (high > tall) { tall = high; tone = coatHash(vec3(at, 3.3)); }
    }
    tall = clamp(tall, 0.0, 1.0);`;

const fragment = (kind: SkinKind, look: keyof typeof LOOKS) => {
  const hair = look === "Hair" || look === "Height";
  return `
  varying vec3 vFlatU, vFlatN;
  uniform float dot_;
  ${COAT_GLSL.head}
  vec3 encoded(vec3 light) { light = clamp(light, 0.0, 1.0); return mix(light * 12.92, 1.055 * pow(light, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, light)); }
  // Nobody looks at a picture from the side. Ice and jelly are drawn as they look a little from the side.
  #define vNormal vRestUp
  #define vViewPosition (normalize(vRestUp) * 0.8 + normalize(cross(vRestUp, vec3(0.31, 0.90, 0.20))) * 0.6)
  void main() {
    vec3 coatBase = vCoatColor.rgb, up_ = normalize(vRestUp);
    isEye = step(0.5, dot(vEyeAt, vEyeAt));
    ${hair ? HAIRS : `
    { ${COAT_GLSL.surface[kind]} }
    if (isEye > 0.5) { ${COAT_GLSL.eye} coatTall = 0.0; coatWet = 1.0; coatMetal = 0.0; }
    // What is smaller than a few dots would only flicker.
    vec3 leans = isEye > 0.5 ? up_ : coatBump(vRest, up_, coatTall * (1.0 - smoothstep(0.20, 0.60, dot_ / max(0.004, grain))), coatLean, 1.0);
    // Right and up on the picture, along the body there: that is how other programs read bumps.
    float front = dot(up_, vFlatN);
    vec3 right = normalize(vFlatU - vFlatN * dot(up_, vFlatU) / (front < 0.0 ? min(front, -0.05) : max(front, 0.05))), lies = normalize(vec3(dot(leans, right), dot(leans, cross(up_, right)), dot(leans, up_)));`}
    gl_FragColor = vec4(${LOOKS[look]}, 1.0);
  }`;
};

/** Carries the colours at the rim of each piece outwards, so that no seam shows when the picture is made smaller. */
const SPREAD = `
  uniform sampler2D from;
  uniform int reach;
  void main() {
    ivec2 here = ivec2(gl_FragCoord.xy), size = textureSize(from, 0);
    vec4 own = texelFetch(from, here, 0), sum = vec4(0.0);
    if (own.a < 0.5) {
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        vec4 one = texelFetch(from, clamp(here + reach * ivec2(x, y), ivec2(0), size - 1), 0);
        if (one.a > 0.5) sum += vec4(one.rgb, 1.0) * (x == 0 || y == 0 ? 1.0 : 0.7);
      }
      if (sum.a > 0.0) own = vec4(sum.rgb / sum.a, 1.0);
    }
    gl_FragColor = own;
  }`;

/** Draws the pictures of a creature's skin on the graphics card, from the same words that draw it on the screen. */
export function skinPictures(renderer: THREE.WebGLRenderer, { geometry, dot }: Flat, kind: SkinKind, side: number, { grain, iris, glow, orbs, slit, strand = 0.0042 }: CoatLook, hairy = kind === "fur"): SkinPictures {
  const uniforms = {
    iris: { value: iris }, eyeLight: { value: glow ? new THREE.Vector4(glow.r, glow.g, glow.b, orbs ? 2 : 1) : new THREE.Vector4() }, pupil: { value: slit ? 1 : 0 },
    grain: { value: grain }, strand: { value: strand }, dot_: { value: dot },
  };
  const options = { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
  const targets = [new THREE.WebGLRenderTarget(side, side, options), new THREE.WebGLRenderTarget(side, side, options)];
  const body = new THREE.Mesh(geometry), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), eye = new THREE.Camera();
  body.frustumCulled = quad.frustumCulled = false;
  const from = { value: targets[0].texture }, reach = { value: 1 };
  const spread = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { from, reach }, vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: SPREAD });
  const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate, clear = renderer.autoClear, colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  renderer.autoClear = true;
  const draw = (look: keyof typeof LOOKS): Uint8Array => {
    const material = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms, vertexShader: VERTEX, fragmentShader: fragment(kind, look) });
    body.material = material;
    scene.clear().add(body);
    renderer.setClearColor(0x000000, 0);
    let now = 0;
    renderer.setRenderTarget(targets[now]);
    renderer.render(scene, eye);
    material.dispose();
    quad.material = spread;
    scene.clear().add(quad);
    for (const far of [1, 1, 1, 1, 1, 1, 2, 4, 8, 16, 32, 64, 128, 256]) {
      from.value = targets[now].texture; reach.value = far;
      now = 1 - now;
      renderer.setRenderTarget(targets[now]);
      renderer.render(scene, eye);
    }
    const pixels = new Uint8Array(side * side * 4);
    readNow(renderer, targets[now], pixels);
    return pixels;
  };
  const base = draw("BaseColor"), normal = draw("Normal"), finish = draw("ORM"), light = draw("Emissive"), hair = hairy ? draw("Hair") : null, height = hairy ? draw("Height") : null;
  // Every hair has a colour and a height of its own, which makes a large file. Coarser steps halve it, and nobody sees them.
  if (hair && height) for (let i = 0; i < hair.length; i += 4) { for (let k = 0; k < 3; k++) hair[i + k] = hair[i + k] & 0xf8 | 4; hair[i + 3] = height[i] & 0xf0 | 8; }
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  renderer.autoClear = clear;
  renderer.setClearColor(colour, alpha);
  for (const target of targets) target.dispose();
  quad.geometry.dispose();
  spread.dispose();
  let shines = false;
  for (let i = 0; i < light.length && !shines; i += 4) shines = light[i] > 12 || light[i + 1] > 12 || light[i + 2] > 12;
  return { BaseColor: painted(base, side), Normal: painted(normal, side), ORM: painted(finish, side), Emissive: shines ? painted(light, side) : null, Hair: hair && painted(hair, side) };
}

/** The graphics card starts at the bottom row, a picture at the top. */
function painted(pixels: Uint8Array, side: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  const context = canvas.getContext("2d")!, image = context.createImageData(side, side);
  for (let y = 0; y < side; y++) image.data.set(pixels.subarray((side - 1 - y) * side * 4, (side - y) * side * 4), y * side * 4);
  context.putImageData(image, 0, 0);
  return canvas;
}
