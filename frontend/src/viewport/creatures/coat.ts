import * as THREE from "three";
import { feels } from "../foes/skin";

/** What a creature is covered in. */
export const SKINS = ["fur", "hide", "scales", "bone", "shell", "metal", "bark", "jelly", "stone", "ice"] as const;
export type SkinKind = (typeof SKINS)[number];

const NOISE = /* glsl */ `
  float coatHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1130, 0.1377)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float coatNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(coatHash(i), coatHash(i + vec3(1, 0, 0)), f.x), mix(coatHash(i + vec3(0, 1, 0)), coatHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(coatHash(i + vec3(0, 0, 1)), coatHash(i + vec3(1, 0, 1)), f.x), mix(coatHash(i + vec3(0, 1, 1)), coatHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float coatRough(vec3 p) { return coatNoise(p) * 0.5 + coatNoise(p * 2.13 + 7.1) * 0.3 + coatNoise(p * 4.41 + 3.7) * 0.2; }
  // The nearest point of a cell, how far the next one is, and the cell's own number.
  vec3 coatCells(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    float one = 9.0, two = 9.0, own = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(x, y, z), c = i + g, o = g + 0.15 + 0.7 * vec3(coatHash(c), coatHash(c + 31.7), coatHash(c + 74.3)) - f;
      float d = dot(o, o);
      if (d < one) { two = one; one = d; own = coatHash(c + 11.9); } else if (d < two) two = d;
    }
    return vec3(sqrt(one), sqrt(two), own);
  }`;

const VERTEX_HEAD = `
  attribute vec4 coatColor, coat;
  attribute vec3 way, eyeAt;
  attribute float coatGlow;
  uniform float unit;
  varying vec4 vCoatColor, vCoat;
  varying vec3 vWay, vEyeAt, vRest, vRestUp;
  varying float vCoatGlow;
  #ifdef SHELLS
    uniform float shells;
    varying float vShell;
    uniform vec3 sway;
  #endif
`;
const FRAGMENT_HEAD = `
  varying vec4 vCoatColor, vCoat;
  varying vec3 vWay, vEyeAt, vRest, vRestUp;
  varying float vCoatGlow;
  uniform vec3 iris;
  uniform vec4 eyeLight;
  uniform float pupil, grain, strand;
  #ifdef SHELLS
    varying float vShell;
  #endif
  ${NOISE}
  float coatTall = 0.0, coatWet = 1.0, coatMetal = 0.0, coatDeep = 1.0, isEye = 0.0;
  vec3 coatShine = vec3(0.0), coatLean = vec3(0.0);
  // Its lean is how the height changes along each way of the body at rest.
  vec3 coatBump(vec3 at, vec3 n, float tall, vec3 lean, float side) {
    vec3 sx = dFdx(at), sy = dFdy(at), a = cross(sy, n), b = cross(n, sx);
    float det = dot(sx, a) * side;
    return normalize(abs(det) * n - sign(det) * ((dFdx(tall) + dot(lean, dFdx(vRest))) * a + (dFdy(tall) + dot(lean, dFdy(vRest))) * b));
  }
`;

/** What the surface of each kind is like: its colour, its height in metres, how wet and how much of it is metal. */
const SURFACE: Record<SkinKind, string> = {
  fur: `
    float thin = smoothstep(0.012, 0.002, vCoat.x);
    float wrinkle = coatRough(vRest * 90.0);
    coatTall = vCoat.z * thin * 0.0012 * wrinkle;
    coatBase *= mix(0.42, 0.86 + 0.28 * wrinkle, thin);`,
  hide: `
    vec3 bump_ = coatCells(vRest / grain * 1.5);
    float folds = coatRough(vRest / grain * vec3(0.55, 0.95, 0.55)), pores = coatNoise(vRest / grain * 8.0), broad = coatRough(vRest * 9.0), blotch = coatRough(vRest * 31.0 + 5.0);
    float crease = smoothstep(0.72, 1.0, 1.0 - abs(folds * 2.0 - 1.0)), pebble = smoothstep(0.05, 0.45, bump_.y - bump_.x);
    coatTall = vCoat.z * grain * (0.10 * folds - 0.10 * crease + 0.055 * pebble + 0.02 * pores);
    coatBase *= 0.66 + 0.40 * broad + 0.24 * blotch - vCoat.z * (0.16 * crease + 0.14 * (1.0 - pebble));
    coatWet = 1.06 - 0.30 * pebble;`,
  scales: `
    vec3 cells = coatCells(vRest / grain), fine = coatCells(vRest / grain * 2.6 + 5.0);
    float plate = smoothstep(0.02, 0.34, cells.y - cells.x), small = smoothstep(0.02, 0.4, fine.y - fine.x), broad = coatRough(vRest * 7.0);
    coatTall = vCoat.z * grain * (0.20 * plate + 0.10 * plate * (1.0 - cells.x) + 0.03 * small);
    float shown = clamp(vCoat.z, 0.0, 1.0);
    coatBase *= mix(1.0, (0.30 + 0.70 * plate) * (0.72 + 0.42 * cells.z), shown) * (0.70 + 0.55 * broad);
    coatWet = mix(1.0, mix(1.3, 0.72 + 0.3 * cells.z, plate), shown);`,
  bone: `
    float stain = coatRough(vRest * 11.0), pit = smoothstep(0.62, 0.80, coatNoise(vRest * 210.0)), crack = 1.0 - smoothstep(0.0, 0.05, abs(coatRough(vRest * vec3(34.0, 11.0, 34.0)) - 0.5));
    coatBase = mix(coatBase, coatBase * vec3(0.50, 0.38, 0.24), smoothstep(0.42, 0.75, stain + 0.55 * (1.0 - vCoatColor.a)));
    coatBase *= 1.0 - 0.35 * pit - 0.30 * crack;
    coatTall = vCoat.z * (0.0016 * stain - 0.0009 * pit - 0.0012 * crack);`,
  shell: `
    float broad = coatRough(vRest * 13.0), dot_ = coatNoise(vRest * 240.0), ridge = coatRough(vRest * 46.0);
    coatTall = vCoat.z * (0.0020 * ridge + 0.0005 * dot_);
    coatBase *= 0.62 + 0.55 * broad;
    coatWet = 0.75 + 0.6 * broad;`,
  metal: `
    float eaten = coatRough(vRest * 8.0), flake = coatRough(vRest * 42.0), line_ = coatNoise(vRest * vec3(310.0, 14.0, 310.0));
    float rust = smoothstep(0.46, 0.60, eaten * 0.72 + flake * 0.28 + 0.34 * (1.0 - vCoatColor.a) + vCoat.z * 0.20 - 0.20), worn = coatRough(vRest * 21.0 + 9.0);
    coatBase = mix(coatBase * (0.74 + 0.22 * line_ + 0.24 * worn), mix(vec3(0.105, 0.040, 0.018), vec3(0.34, 0.135, 0.045), flake), rust);
    coatTall = 0.0022 * rust * flake + 0.0003 * line_;
    coatWet = mix(0.66 + 0.25 * line_ + 0.45 * worn, 1.9, rust);
    coatMetal = 1.0 - rust;`,
  bark: `
    vec3 long_ = vRest / grain;
    float warp = coatNoise(long_ * 0.8) * 1.6, ridge = abs(coatRough(vec3(long_.x * 1.5 + warp, long_.y * 0.34, long_.z * 1.5 - warp)) * 2.0 - 1.0), grainy = coatRough(vRest * 120.0);
    float gap = smoothstep(0.26, 0.02, ridge), moss = smoothstep(0.52, 0.70, coatRough(vRest * 6.0) + 0.26 * vRestUp.y - 0.10) * smoothstep(0.5, 1.0, vCoat.z);
    coatTall = vCoat.z * grain * (0.55 * smoothstep(0.0, 0.4, ridge) + 0.05 * grainy);
    coatBase *= (1.0 - 0.72 * gap * clamp(vCoat.z, 0.0, 1.0)) * (0.70 + 0.5 * grainy);
    coatBase = mix(coatBase, vec3(0.060, 0.105, 0.022) * (0.6 + 0.9 * grainy), moss * 0.85);`,
  stone: `
    float broad = coatRough(vRest * 6.0), grainy = coatRough(vRest * 90.0), chips = coatRough(vRest * 24.0 + 2.0), vein = abs(coatRough(vRest * vec3(9.0, 7.0, 9.0) + 11.0) * 2.0 - 1.0);
    float split = 1.0 - smoothstep(0.0, 0.035, vein), lichen = smoothstep(0.60, 0.70, coatRough(vRest * 11.0 + 31.0) + 0.14 * vRestUp.y) * smoothstep(0.45, 0.60, grainy);
    coatTall = vCoat.z * (0.0032 * chips + 0.0010 * grainy - 0.0040 * split);
    coatBase *= (0.62 + 0.42 * broad + 0.24 * grainy) * (1.0 - 0.55 * split);
    coatBase = mix(coatBase, vec3(0.30, 0.31, 0.16), 0.55 * lichen);`,
  ice: `
    // Cut by flat faces, each leaning its own way.
    vec3 at_ = vRest / grain * vec3(1.0, 0.62, 1.0) + 0.9 * vec3(coatNoise(vRest * 21.0), coatNoise(vRest * 21.0 + 9.0), coatNoise(vRest * 21.0 + 17.0)); float near = 9.0, next_ = 9.0, own_ = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(x, y, z), c = floor(at_) + g, o = fract(at_) - g - 0.15 - 0.7 * vec3(coatHash(c), coatHash(c + 31.7), coatHash(c + 74.3));
      float d = dot(o, o);
      if (d < near) { next_ = near; near = d; own_ = coatHash(c + 11.9); coatLean = vec3(coatHash(c + 3.3), coatHash(c + 5.1), coatHash(c + 8.7)) - 0.5; } else if (d < next_) next_ = d;
    }
    float rim = 1.0 - smoothstep(0.0, 0.05, sqrt(next_) - sqrt(near)), broad = coatRough(vRest * 8.0), fog = coatRough(vRest * 19.0 + 4.0), fine = coatNoise(vRest * 330.0);
    // White planes where it has split inside, and frost on what looks up.
    float split = smoothstep(0.060, 0.0, abs(coatRough(vRest * vec3(12.0, 7.0, 12.0) + 2.0) - 0.5)) * smoothstep(0.45, 0.70, broad), frost = smoothstep(0.62, 0.92, 0.42 * fog + 0.22 * broad + 0.42 * vRestUp.y + 0.12 * fine);
    float facing = abs(dot(normalize(vNormal), normalize(vViewPosition))), thin = pow(1.0 - facing, 1.6);
    coatLean *= vCoat.z * 0.9 * (1.0 - 0.8 * frost);
    coatTall = 0.0004 * fine * frost;
    vec3 deep = coatBase * vec3(0.03, 0.15, 0.36), pale = coatBase * vec3(0.36, 0.72, 0.95);
    coatBase = mix(mix(deep, pale, clamp(-0.06 + 0.07 * own_ + 1.05 * smoothstep(0.30, 0.72, 0.6 * fog + 0.4 * broad) * 0.6 + 0.75 * thin, 0.0, 1.0)), vec3(0.84, 0.92, 0.98), clamp(0.42 * split + 0.05 * rim + 0.85 * frost, 0.0, 0.92));
    // Light that went in elsewhere comes out at its thin rims.
    coatShine = vCoatColor.rgb * vec3(0.16, 0.52, 0.95) * (0.02 + 0.20 * thin) * (1.0 - frost);
    coatWet = mix(0.45 + 0.6 * own_, 5.0, max(frost, 0.35 * split));`,
  jelly: `
    float cloud = coatRough(vRest * 7.0 + vec3(0.0, -0.1, 0.0)), lump = coatNoise(vRest * 26.0);
    vec3 bubble = coatCells(vRest * 15.0);
    float ring = smoothstep(0.10, 0.03, abs(bubble.x - 0.16 - 0.12 * bubble.z)) * step(0.55, bubble.z);
    coatTall = vCoat.z * (0.0030 * lump + 0.0012 * ring);
    // Thin at its rim, where light comes through, and deep in the middle.
    float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    coatDeep = mix(0.90, 0.50, smoothstep(0.15, 0.95, facing)) + 0.12 * cloud;
    coatShine = coatBase * (0.10 + 0.55 * pow(1.0 - facing, 2.0) + 0.25 * ring);
    coatBase *= 0.55 + 0.6 * cloud + 0.5 * ring;`,
};

/** An eye, looked at from where it looks to. */
const EYE = `
    vec3 e = normalize(vEyeAt);
    float out_ = length(e.xy), round_ = mix(out_, length(e.xy * vec2(3.4, 0.92)), pupil), turn = atan(e.y, e.x);
    // The rim of the lids is dark and wet.
    float ray = coatNoise(vec3(cos(turn) * 7.0, sin(turn) * 7.0, out_ * 3.0)) * 0.6 + coatNoise(vec3(cos(turn) * 19.0, sin(turn) * 19.0, 2.0)) * 0.4;
    vec3 ring = iris * (0.35 + 0.95 * ray) * (1.25 - 0.9 * smoothstep(0.30, 0.66, out_));
    coatBase = mix(ring, vec3(0.030, 0.018, 0.014), smoothstep(0.62, 0.70, out_));
    coatBase = mix(vec3(0.004), coatBase, smoothstep(0.24, 0.29, round_));
    coatShine = eyeLight.rgb * (eyeLight.a > 1.5 ? 1.6 - out_ : eyeLight.a * smoothstep(0.24, 0.32, round_) * (1.0 - smoothstep(0.60, 0.72, out_)) * (0.5 + ray));`;

/** What draws a coat, for whoever draws it flat on a picture instead of on the body. */
export const COAT_GLSL = { head: FRAGMENT_HEAD, surface: SURFACE, eye: EYE };

export interface Coat { base: THREE.MeshStandardMaterial; shells: THREE.MeshStandardMaterial | null; look: ReturnType<typeof feels>; eyes: { value: THREE.Vector4 }; sway: { value: THREE.Vector3 } }

/** The skin of one creature: what lies on its body, and for hair the strands over it. */
export function coatOf(kind: SkinKind, { grain, iris, glow, orbs = false, slit, strand = 0.0042, unit = 1 }: { grain: number; iris: THREE.Color; glow: THREE.Color | null; orbs?: boolean; slit: boolean; strand?: number; /** How many metres one unit of the mesh is, next to the size it was modelled in. */ unit?: number }): Coat {
  const look = feels(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })), frozen = look.material.onBeforeCompile, sway = { value: new THREE.Vector3() };
  const eyes = { value: glow ? new THREE.Vector4(glow.r, glow.g, glow.b, orbs ? 2 : 1) : new THREE.Vector4() };
  const own = { iris: { value: iris }, eyeLight: eyes, pupil: { value: slit ? 1 : 0 }, grain: { value: grain }, strand: { value: strand }, sway, unit: { value: unit } };
  const dress = (material: THREE.MeshStandardMaterial, hair: boolean) => {
    material.onBeforeCompile = (shader, renderer) => {
      Object.assign(shader.uniforms, own, { shells: { value: 1 } });
      shader.defines = { ...shader.defines, ...(hair ? { SHELLS: "", SHELL_COUNT } : {}) };
      frozen.call(material, shader, renderer);
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader
        .replace("#include <skinnormal_vertex>", "#include <skinnormal_vertex>\n  vWay = way;\n  #ifdef USE_SKINNING\n    vWay = (skinMatrix * vec4(way, 0.0)).xyz;\n  #endif\n  #ifdef USE_INSTANCING\n    vWay = mat3(instanceMatrix) * vWay;\n  #endif\n  vWay = normalize(normalMatrix * vWay);")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          vCoatColor = coatColor; vCoat = coat; vEyeAt = eyeAt; vRest = position * unit; vRestUp = normal; vCoatGlow = coatGlow;
          #ifdef SHELLS
            // Of many copies, each is drawn so many times over itself.
            vShell = (float(gl_InstanceID % SHELL_COUNT) + 1.0) / float(SHELL_COUNT);
            // Hair stands up at its root and lies down towards its tip, and hangs a little.
            float bends = vShell * vShell;
            transformed += coat.x / unit * (normal * (vShell * 0.72 - bends * 0.22) + way * (vShell * 0.28 + bends * 0.62) + (vec3(0.0, -0.16, 0.0) + sway) * bends);
          #endif`);
      shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader
        .replace("#include <color_fragment>", `
          vec3 coatBase = vCoatColor.rgb;
          #ifdef SHELLS
            if (vCoat.x < 0.0016) discard;
            vec3 face_ = abs(vRestUp) + 0.12 * (coatHash(floor(vRest * 400.0)) - 0.5);
            vec2 flat_ = face_.x > face_.y && face_.x > face_.z ? vRest.zy + 3.1 : face_.y > face_.z ? vRest.xz + 7.7 : vRest.xy;
            float tuft = coatNoise(vRest * 46.0), streak = coatNoise(vRest * 17.0 + 4.0);
            // Short hair is finer than long hair.
            float fine_ = vCoat.x + 0.004 * (coatHash(floor(vRest * 500.0) + 3.0) - 0.5) < 0.011 ? 0.42 : 1.0;
            vec2 spot = flat_ / (strand * fine_), cell = floor(spot), in_ = fract(spot) - 0.5;
            float own_ = coatHash(vec3(cell, 1.7)), other = coatHash(vec3(cell, 9.2));
            float long_ = (0.50 + 0.50 * own_) * (0.62 + 0.55 * tuft), up = vShell / long_;
            vec2 off = (vec2(own_, other) - 0.5) * 0.45;
            if (up > 1.0 || length(in_ - off) > 0.62 * (1.0 - up * up) + 0.04) discard;
            coatBase *= (0.30 + 0.85 * vShell) * (0.78 + 0.44 * other) * (0.82 + 0.36 * streak);
            coatTall = 0.0;
          #else
            ${SURFACE[kind]}
          #endif
          isEye = step(0.5, dot(vEyeAt, vEyeAt));
          if (isEye > 0.5) {
            ${EYE}
            coatTall = 0.0; coatWet = 1.0; coatMetal = 0.0; coatDeep = 1.0;
          }
          diffuseColor.a *= mix(coatDeep, 1.0, isEye);
          diffuseColor.rgb = coatBase * mix(0.38 + 0.62 * vCoatColor.a, 1.0, isEye);
          #include <color_fragment>`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          roughnessFactor = isEye > 0.5 ? 0.06 : clamp(vCoat.y * coatWet, 0.05, 1.0);
          #ifdef SHELLS
            roughnessFactor = 0.62;
          #endif`)
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n  metalnessFactor = coatMetal;")
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          #ifdef SHELLS
            // Strands shine along their side, and each leans a little another way.
            vec3 lies = normalize(vWay);
            normal = normalize(normal * 0.85 + lies * (0.10 + 0.5 * vShell) + 0.55 * cross(normal, lies) * (own_ - 0.5));
          #else
            // What is smaller than a dot of the picture would only flicker.
            vec3 dot_w = fwidth(vRest);
            if (isEye < 0.5) normal = coatBump(-vViewPosition, normal, coatTall * (1.0 - smoothstep(0.10, 0.45, max(dot_w.x, max(dot_w.y, dot_w.z)) / max(0.004, grain))), coatLean, faceDirection);
          #endif`)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance = coatShine + vCoatColor.rgb * vCoatGlow;\n  #include <emissivemap_fragment>");
    };
    material.customProgramCacheKey = () => `creature-${kind}-${hair ? SHELL_COUNT : 0}`;
  };
  const base = look.material;
  if (kind === "jelly") base.transparent = true;
  dress(base, false);
  let shells: THREE.MeshStandardMaterial | null = null;
  if (kind === "fur") {
    shells = base.clone();
    dress(shells, true);
  }
  return { base, shells, look, eyes, sway };
}

/** How many layers of hair there are. */
export const SHELL_COUNT = 16;
