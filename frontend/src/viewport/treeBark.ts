import * as THREE from "three";
import { drawPictures } from "./surfacePictures";
import type { BarkKind } from "./treeShapes";

/** The bark a tree has when nobody chose a colour for it. */
export const NATURAL_BARK: Record<BarkKind, string> = { pine: "#8d705c", broadleaf: "#83766a", palm: "#8c8073", dead: "#aba297" };

/** How far a kind's bark stands out, in shares of its picture's width, and how bright its brightest part is. */
const DEEP: Record<BarkKind, number> = { pine: 0.030, broadleaf: 0.045, palm: 0.014, dead: 0.020 }, PEAK = 1.8;

/** Bark in tiles that fit next to and on top of each other: `bark(at, tone)` is how high it is at `at`, and its colour next to the tree's own. */
const TILES: Record<BarkKind, string> = {
  // Thick plates of thin flakes, with dark furrows between them.
  pine: `
    vec2 bent = at * vec2(5.0, 3.0) + (vec2(clouds(at, vec2(4.0, 3.0)), clouds(at + 0.37, vec2(4.0, 3.0))) - 0.5) * 1.5;
    vec3 plate = cells(bent, vec2(5.0, 3.0));
    float torn = clouds(at, vec2(22.0, 14.0)) - 0.5, edge = plate.x + torn * 0.16;
    vec3 flake = cells(at * vec2(15.0, 11.0) + (vec2(clouds(at + 0.2, vec2(9.0, 7.0)), clouds(at + 0.6, vec2(9.0, 7.0))) - 0.5) * 2.4, vec2(15.0, 11.0));
    float furrow = smoothstep(0.02, 0.22, edge), step2 = floor(flake.z * 4.0) / 3.0, lip = smoothstep(0.0, 0.10, flake.x + torn * 0.08);
    float grain = clouds(at, vec2(30.0, 60.0));
    float high = furrow * (0.52 + 0.26 * step2 * lip + 0.10 * lip + 0.12 * grain) + 0.10 * clouds(at, vec2(16.0, 10.0));
    vec3 face = mix(vec3(1.22, 0.92, 0.74), vec3(1.08, 1.08, 1.10), clouds(at + 0.13, vec2(5.0, 3.0)) * 0.7 + plate.z * 0.45);
    tone = mix(vec3(0.24, 0.19, 0.17), face * (0.72 + 0.34 * step2 + 0.24 * grain), furrow * (0.55 + 0.45 * lip));`,
  // Ridges that split and join on their way up, cracked across, with lichen on the crowns.
  broadleaf: `
    vec2 sway = vec2(clouds(at, vec2(3.0, 3.0)) - 0.5, clouds(at + 0.4, vec2(3.0, 3.0)) - 0.5), stir = vec2(clouds(at, vec2(11.0, 7.0)) - 0.5, clouds(at + 0.6, vec2(11.0, 7.0)) - 0.5);
    vec3 ridge = cells(at * vec2(9.0, 3.0) + sway * vec2(1.5, 0.6) + stir * vec2(0.9, 0.5), vec2(9.0, 3.0));
    vec3 split = cells(at * vec2(15.0, 9.0) + sway * vec2(2.5, 1.8) + stir * vec2(1.6, 1.4), vec2(15.0, 9.0));
    float torn = clouds(at, vec2(30.0, 12.0)) - 0.5, deep = smoothstep(0.015, 0.27, ridge.x + torn * 0.13), fine = smoothstep(0.0, 0.16, split.x + torn * 0.10);
    float grain = clouds(at, vec2(52.0, 16.0)), high = deep * (0.52 + 0.24 * fine + 0.14 * split.z) + 0.12 * grain * deep + 0.05 * grain;
    float lichen = smoothstep(0.55, 0.70, clouds(at + 0.71, vec2(4.0, 3.0)) * 0.66 + clouds(at, vec2(30.0, 30.0)) * 0.34) * deep;
    tone = mix(vec3(0.19, 0.16, 0.14), mix(vec3(0.94, 0.84, 0.75), vec3(1.24, 1.22, 1.20), split.z * 0.7 + ridge.z * 0.3) * (0.66 + 0.52 * grain), deep * (0.55 + 0.45 * fine));
    tone = mix(tone, vec3(1.12, 1.32, 0.98) * (0.70 + 0.55 * grain), lichen * 0.5);`,
  // The scars of old fronds, one ring above the other, with fibres hanging between them.
  palm: `
    float wavy = (clouds(at, vec2(4.0, 6.0)) - 0.5) * 0.34 + (clouds(at, vec2(18.0, 6.0)) - 0.5) * 0.12;
    float up = at.y * 8.0 + wavy, row = mod(floor(up), 8.0), t = fract(up), each = hash(vec2(row, 3.0));
    float lip = smoothstep(0.0, 0.10 + each * 0.08, t) * smoothstep(1.0, 0.86, t), fibre = clouds(at, vec2(64.0, 7.0)), pits = clouds(at, vec2(20.0, 28.0));
    float crack = smoothstep(0.60, 0.72, clouds(at + 0.27, vec2(26.0, 3.0)));
    float high = lip * (0.80 - 0.34 * t) + 0.16 * fibre - 0.30 * crack * lip + 0.06;
    tone = mix(vec3(0.34, 0.28, 0.23), mix(vec3(1.02, 0.98, 0.93), vec3(1.26, 1.24, 1.20), each) * (0.72 + 0.34 * fibre + 0.16 * pits), lip) * mix(1.0, 0.62, crack * (0.5 + pits)) * mix(0.82, 1.08, smoothstep(0.1, 0.9, t));`,
  // Bare wood gone silver: long grain, splits, and a little bark that hasn't fallen yet.
  dead: `
    float drift = (clouds(at, vec2(3.0, 2.0)) - 0.5) * 0.30, grain = clouds(vec2(at.x + drift * 0.2, at.y), vec2(56.0, 3.0));
    vec2 along = vec2(at.x * 13.0 + (clouds(at, vec2(3.0, 2.0)) - 0.5) * 2.4, at.y * 2.0);
    vec3 crack = cells(along, vec2(13.0, 2.0));
    float split = smoothstep(0.0, 0.10, crack.x + (grain - 0.5) * 0.10), left = smoothstep(0.62, 0.66, clouds(at + 0.5, vec2(4.0, 3.0)) + (grain - 0.5) * 0.10);
    float high = split * (0.45 + 0.35 * grain) + left * 0.28;
    tone = mix(vec3(0.22, 0.20, 0.19), mix(vec3(0.86, 0.80, 0.74), vec3(1.22, 1.20, 1.18), grain), split);
    tone = mix(tone, vec3(0.52, 0.43, 0.36) * (0.6 + 0.7 * grain), left);`,
};

const tile = (kind: BarkKind, side: number) => /* glsl */ `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float waves(vec2 p, vec2 across) {
    vec2 i = floor(p), f = fract(p), a = mod(i, across), b = mod(i + 1.0, across);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(a), hash(vec2(b.x, a.y)), f.x), mix(hash(vec2(a.x, b.y)), hash(b), f.x), f.y);
  }
  /** Soft noise that starts again after one tile. */
  float clouds(vec2 at, vec2 across) {
    float sum = 0.0, part = 0.5;
    for (int i = 0; i < 4; i++) { sum += part * waves(at * across, across); across *= 2.0; part *= 0.5; }
    return sum / 0.9375;
  }
  /** The cell at a place: how far its edge is, how far its middle, and a number of its own. */
  vec3 cells(vec2 p, vec2 across) {
    vec2 i = floor(p), f = fract(p), nearest, away; float close = 9.0, id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y), c = mod(i + g, across), r = g + 0.12 + 0.76 * vec2(hash(c), hash(c + 57.0)) - f; float d = dot(r, r);
      if (d < close) { close = d; nearest = g; away = r; id = hash(c + 113.0); }
    }
    float edge = 9.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      vec2 g = nearest + vec2(x, y), c = mod(i + g, across), r = g + 0.12 + 0.76 * vec2(hash(c), hash(c + 57.0)) - f;
      if (dot(away - r, away - r) > 0.0001) edge = min(edge, dot(0.5 * (away + r), normalize(r - away)));
    }
    return vec3(edge, sqrt(close), id);
  }
  float bark(vec2 at, out vec3 tone) { ${TILES[kind]} return clamp(high, 0.0, 1.0); }
  vec3 toneAt(vec2 at) { vec3 tone; float high = bark(at, tone); return clamp(tone * mix(0.8, 1.08, high) / ${PEAK.toFixed(1)}, 0.0, 1.0); }
  float highAt(vec2 at) { vec3 tone; return bark(at, tone); }
  vec3 bumpsAt(vec2 at) {
    vec2 e = vec2(${(1 / side).toFixed(6)}, 0.0);
    vec2 slope = vec2(highAt(at + e.xy) - highAt(at - e.xy), highAt(at + e.yx) - highAt(at - e.yx)) / (2.0 * e.x) * ${DEEP[kind].toFixed(3)};
    return normalize(vec3(-slope, 1.0)) * 0.5 + 0.5;
  }
  /** Light that reaches a place between what stands higher around it. */
  float openAt(vec2 at) {
    float here = highAt(at), over = 0.0;
    for (int i = 0; i < 12; i++) {
      float turn = float(i) * 2.4, far = 0.006 + 0.004 * float(i);
      over += max(0.0, highAt(at + vec2(cos(turn), sin(turn)) * far) - here);
    }
    return clamp(1.0 - over / 12.0 * 2.2, 0.25, 1.0);
  }
`;

/** A kind's bark in pictures for a model file. They fit round any limb and on top of each other. */
export const barkPictures = (renderer: THREE.WebGLRenderer, kind: BarkKind, side: number) => drawPictures(renderer, side, tile(kind, side), {
  BaseColor: "pow(toneAt(at), vec3(1.0 / 2.2))",
  Normal: "bumpsAt(at)",
  ORM: "vec3(openAt(at), mix(0.97, 0.84, highAt(at)), 0.0)",
});

/** How bright the pictures' white is next to a tree's own colour. */
export const BARK_PEAK = PEAK;

export interface BarkTiles { tone: THREE.Texture; relief: THREE.Texture; deep: number; dispose: () => void }

/** A kind's bark for the 3D view: its colour with its height, and its bumps with its shade. Drawn once on the graphics card, where it stays. */
export function barkTiles(renderer: THREE.WebGLRenderer, kind: BarkKind, side: number, anisotropy: number): BarkTiles {
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene(), before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate;
  quad.frustumCulled = false;
  scene.add(quad);
  const [tone, relief] = ["vec4(sqrt(toneAt(at)), highAt(at))", "vec4(bumpsAt(at).xy, openAt(at), 1.0)"].map((look) => {
    const target = new THREE.WebGLRenderTarget(side, side, {
      depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy,
    });
    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
      vertexShader: "out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `in vec2 at; out vec4 result; ${tile(kind, side)} void main() { result = ${look}; }`,
    });
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(scene, new THREE.Camera());
    material.dispose();
    return target;
  });
  renderer.setRenderTarget(before);
  renderer.shadowMap.needsUpdate = shadows;
  quad.geometry.dispose();
  return { tone: tone.texture, relief: relief.texture, deep: DEEP[kind], dispose: () => { tone.dispose(); relief.dispose(); } };
}
