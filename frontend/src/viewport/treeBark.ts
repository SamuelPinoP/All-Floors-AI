import * as THREE from "three";
import { drawPictures } from "./surfacePictures";
import type { BarkKind } from "./treeShapes";

/** The bark a tree has when nobody chose a colour for it. */
export const NATURAL_BARK: Record<BarkKind, string> = { pine: "#8a7363", broadleaf: "#81766a", palm: "#7f6f5e", dead: "#9c9388", oak: "#7b7166", birch: "#d8d3c6" };

/** How far a kind's bark stands out, in shares of its picture's width, and how bright its brightest part is. */
const DEEP: Record<BarkKind, number> = { pine: 0.030, broadleaf: 0.038, palm: 0.016, dead: 0.018, oak: 0.046, birch: 0.010 }, PEAK = 1.8;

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
    tone = mix(vec3(0.40, 0.31, 0.26), face * (0.72 + 0.34 * step2 + 0.24 * grain), furrow * (0.55 + 0.45 * lip));`,
  // Ridges that split and join on their way up, cracked across, with lichen on the crowns.
  broadleaf: `
    vec2 sway = vec2(clouds(at, vec2(3.0, 3.0)) - 0.5, clouds(at + 0.4, vec2(3.0, 3.0)) - 0.5), stir = vec2(clouds(at, vec2(11.0, 7.0)) - 0.5, clouds(at + 0.6, vec2(11.0, 7.0)) - 0.5);
    vec3 ridge = cells(at * vec2(12.0, 3.0) + sway * vec2(1.1, 0.4) + stir * vec2(1.0, 0.4), vec2(12.0, 3.0));
    vec3 split = cells(at * vec2(22.0, 10.0) + sway * vec2(2.0, 1.4) + stir * vec2(2.2, 1.8), vec2(22.0, 10.0));
    float torn = clouds(at, vec2(34.0, 14.0)) - 0.5, deep = smoothstep(-0.02, 0.34, ridge.x + torn * 0.22), fine = smoothstep(-0.02, 0.20, split.x + torn * 0.16);
    float grain = clouds(at, vec2(56.0, 20.0)), crumbs = clouds(at, vec2(40.0, 40.0));
    float high = deep * (0.44 + 0.20 * fine + 0.12 * split.z) + 0.16 * grain * (0.4 + 0.6 * deep) + 0.12 * crumbs;
    float lichen = smoothstep(0.55, 0.72, clouds(at + 0.71, vec2(4.0, 3.0)) * 0.62 + crumbs * 0.38) * deep;
    tone = mix(vec3(0.50, 0.42, 0.35), mix(vec3(0.94, 0.86, 0.78), vec3(1.16, 1.13, 1.09), split.z * 0.6 + ridge.z * 0.4), deep * (0.70 + 0.30 * fine)) * (0.56 + 0.42 * grain + 0.42 * crumbs);
    tone = mix(tone, vec3(1.02, 1.16, 0.88) * (0.62 + 0.72 * crumbs), lichen * 0.55);`,
  // Deep furrows between blocks that are longer than wide, each cracked across.
  oak: `
    vec2 sway = vec2(clouds(at, vec2(2.0, 2.0)) - 0.5, clouds(at + 0.4, vec2(2.0, 2.0)) - 0.5), stir = vec2(clouds(at, vec2(8.0, 6.0)) - 0.5, clouds(at + 0.6, vec2(8.0, 6.0)) - 0.5);
    vec3 block = cells(at * vec2(9.0, 3.0) + sway * vec2(1.5, 0.7) + stir * vec2(1.1, 0.7), vec2(9.0, 3.0));
    vec3 crack = cells(at * vec2(13.0, 11.0) + sway * vec2(1.6, 1.2) + stir * vec2(1.8, 2.2), vec2(13.0, 11.0));
    float torn = clouds(at, vec2(26.0, 16.0)) - 0.5, deep = smoothstep(0.0, 0.40, block.x + torn * 0.24), fine = smoothstep(-0.03, 0.16, crack.x + torn * 0.16);
    float grain = clouds(at, vec2(48.0, 22.0)), crumbs = clouds(at, vec2(36.0, 36.0));
    float high = deep * (0.46 + 0.24 * fine + 0.14 * crack.z) + 0.14 * grain * (0.3 + 0.7 * deep) + 0.10 * crumbs;
    float lichen = smoothstep(0.58, 0.74, clouds(at + 0.31, vec2(3.0, 3.0)) * 0.62 + crumbs * 0.38) * deep;
    tone = mix(vec3(0.36, 0.30, 0.25), mix(vec3(0.90, 0.84, 0.77), vec3(1.18, 1.16, 1.12), crack.z * 0.6 + block.z * 0.4), deep * (0.62 + 0.38 * fine)) * (0.54 + 0.44 * grain + 0.44 * crumbs);
    tone = mix(tone, vec3(1.05, 1.18, 0.98) * (0.64 + 0.74 * crumbs), lichen * 0.5);`,
  // White paper with short dark lines across it, loose curls, and black rough scars.
  birch: `
    float torn = clouds(at, vec2(22.0, 18.0)) - 0.5, silk = clouds(at, vec2(5.0, 40.0)), wide = clouds(at + 0.2, vec2(2.0, 3.0));
    vec2 rows = at * vec2(5.0, 26.0) + vec2(0.0, (clouds(at, vec2(4.0, 3.0)) - 0.5) * 1.6), cell = floor(rows), spot = fract(rows);
    cell = mod(cell, vec2(5.0, 26.0));
    float luck = hash(cell + 3.0), long2 = 0.10 + 0.36 * hash(cell + 9.0), middle = 0.5 + (hash(cell + 21.0) - 0.5) * 0.5;
    float line = step(0.56, luck) * smoothstep(long2, long2 * 0.7, abs(spot.x - middle)) * smoothstep(0.26, 0.10, abs(spot.y - 0.5) + torn * 0.10);
    vec2 wave = at + vec2(0.0, 0.10 * (abs(fract(at.x * 2.0) - 0.5) - 0.25));
    float scar = smoothstep(0.60, 0.68, clouds(wave + 0.57, vec2(2.0, 3.0)) * 0.72 + clouds(at, vec2(9.0, 14.0)) * 0.28 + torn * 0.10);
    float curl = smoothstep(0.60, 0.66, clouds(at + 0.83, vec2(4.0, 9.0)) + torn * 0.06) * (1.0 - scar), lip = curl * (1.0 - smoothstep(0.66, 0.72, clouds(at + 0.83, vec2(4.0, 9.0)) + torn * 0.06));
    float high = 0.50 + 0.10 * silk - 0.30 * line + 0.16 * curl + scar * (0.5 * clouds(at, vec2(18.0, 24.0)) - 0.16);
    tone = mix(vec3(0.94, 0.92, 0.88), vec3(1.16, 1.15, 1.13), silk * 0.7 + wide * 0.3) * mix(vec3(1.0), vec3(1.0, 0.90, 0.80), smoothstep(0.55, 0.75, wide) * 0.5);
    tone = mix(tone, vec3(0.84, 0.66, 0.52), curl * 0.35 + lip * 0.3);
    tone = mix(tone, vec3(0.20, 0.17, 0.15), line * 0.85);
    tone = mix(tone, vec3(0.13, 0.115, 0.10) * (0.6 + 0.9 * clouds(at, vec2(20.0, 26.0))), scar * 0.92);`,
  // The scars of old fronds, one ring above the other, with fibres hanging between them.
  palm: `
    float wavy = (clouds(at, vec2(3.0, 5.0)) - 0.5) * 0.9 + (clouds(at, vec2(16.0, 9.0)) - 0.5) * 0.35;
    float up = at.y * 9.0 + wavy, row = mod(floor(up), 9.0), t = fract(up), each = hash(vec2(row, 3.0));
    float fibre = clouds(at, vec2(64.0, 7.0)), pits = clouds(at, vec2(22.0, 26.0)), torn = clouds(at, vec2(34.0, 12.0)) - 0.5;
    float lip = smoothstep(0.0, 0.16 + each * 0.16, t + torn * 0.12) * smoothstep(1.02, 0.80, t + torn * 0.10), worn = smoothstep(0.35, 0.65, clouds(at + 0.44, vec2(5.0, 6.0)));
    float crack = smoothstep(0.58, 0.74, clouds(at + 0.27, vec2(30.0, 4.0)));
    float high = mix(0.55, 0.30 + 0.55 * lip, 0.45 + 0.55 * worn) - 0.22 * t * lip + 0.22 * fibre - 0.22 * crack;
    tone = mix(vec3(0.58, 0.50, 0.42), mix(vec3(0.94, 0.88, 0.80), vec3(1.16, 1.14, 1.10), each * 0.6 + pits * 0.4), mix(0.7, lip, 0.35 + 0.65 * worn));
    tone *= (0.62 + 0.42 * fibre + 0.22 * pits) * mix(1.0, 0.70, crack);`,
  // Bare wood gone silver: long grain, splits, and a little bark that hasn't fallen yet.
  dead: `
    vec2 sway = vec2(clouds(at, vec2(3.0, 2.0)) - 0.5, clouds(at + 0.4, vec2(3.0, 2.0)) - 0.5);
    float grain = clouds(vec2(at.x + sway.x * 0.03, at.y), vec2(60.0, 3.0)), wide = clouds(vec2(at.x + sway.x * 0.03, at.y), vec2(14.0, 2.0));
    vec3 crack = cells(at * vec2(12.0, 1.0) + sway * vec2(1.0, 0.3), vec2(12.0, 1.0)), flake = cells(at * vec2(9.0, 7.0) + sway * 1.5, vec2(9.0, 7.0));
    float split = smoothstep(0.0, 0.09, crack.x + (grain - 0.5) * 0.10), torn = clouds(at, vec2(20.0, 16.0)) - 0.5;
    float left = smoothstep(0.60, 0.68, clouds(at + 0.5, vec2(4.0, 3.0)) + torn * 0.22), plate = smoothstep(0.0, 0.14, flake.x + torn * 0.10);
    float high = split * (0.30 + 0.22 * grain + 0.10 * wide) + left * (0.18 + 0.24 * plate);
    tone = mix(vec3(0.46, 0.42, 0.38), mix(vec3(0.80, 0.74, 0.67), vec3(1.18, 1.16, 1.13), grain * 0.7 + wide * 0.4), split);
    tone = mix(tone, vec3(0.62, 0.52, 0.43) * (0.55 + 0.45 * plate + 0.35 * grain), left * 0.85);`,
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
    return clamp(1.0 - over / 12.0 * 1.5, 0.42, 1.0);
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
