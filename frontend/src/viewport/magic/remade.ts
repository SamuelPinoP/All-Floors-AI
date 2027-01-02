import * as THREE from "three";
import type { Shown } from "../../engine/things";
import { AROUND, type Around } from "./light";
import type { Tones } from "./ghost";

/** What the surfaces of one thing share: how much of it is there, and where it is. */
export interface Worn {
  /** 0 is nothing of it, and 1 is all of it. In between it comes or goes in shreds with glowing edges. */
  thingThere: { value: number };
  /** The light at those edges. */
  thingEdge: { value: THREE.Color };
  /** From the world to the thing itself, in metres. */
  thingFrom: { value: THREE.Matrix4 };
  /** How many metres one unit is, for a body that bends. */
  thingUnit: { value: number };
  /** Metres of its longest side, so that large things come apart in large shreds. */
  thingLong: { value: number };
  thingSeed: { value: number };
  thingTime: { value: number };
  /** How bright the day is, for what shines by the light that goes into it. */
  thingDay: { value: number };
  thingTone: { value: THREE.Color };
}

export const wornBy = (long: number, seed: number, unit = 1): Worn => ({
  thingThere: { value: 0 }, thingEdge: { value: new THREE.Color(0) }, thingFrom: { value: new THREE.Matrix4() }, thingUnit: { value: unit }, thingLong: { value: long }, thingSeed: { value: seed },
  thingTime: { value: 0 }, thingDay: { value: 1 }, thingTone: { value: new THREE.Color(1, 1, 1) },
});

const NOISE = /* glsl */ `
  float thingHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float thingNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(thingHash(i), thingHash(i + vec3(1, 0, 0)), f.x), mix(thingHash(i + vec3(0, 1, 0)), thingHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(thingHash(i + vec3(0, 0, 1)), thingHash(i + vec3(1, 0, 1)), f.x), mix(thingHash(i + vec3(0, 1, 1)), thingHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  /** Turned, or the squares that the noise is made of would show. */
  const mat3 THING_TURN = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60);
  /** How much of it is left at a place: below 0 there is nothing. */
  float thingLeft(vec3 p) {
    vec3 at = THING_TURN * p / thingLong + thingSeed * 7.0;
    return thingThere * 1.32 - 0.16 - thingNoise(at * 5.0) * 0.55 - thingNoise(at * 17.0) * 0.30 - thingNoise(at * 47.0) * 0.15;
  }`;

/** What a surface made of something else looks like. Each has the colours and the bumps of what it was still in it, and says how high it is at a place, in metres. */
const MADE: Record<"ice" | "fire" | "stone", { high: string; look: string }> = {
  stone: {
    high: "thingNoise(p * 7.0) * 0.016 + thingNoise(p * 19.0 + 7.0) * 0.008 + thingNoise(p * 47.0 + 3.0) * 0.004 - 0.02 * (1.0 - smoothstep(0.0, 0.03, abs(thingNoise(p * 4.2 + 0.5 * thingNoise(p * 8.0) + 40.0) - 0.5)))",
    look: `
      float broad = thingNoise(at * 2.6), middle = thingNoise(at * 8.0 + 5.0), fine = thingNoise(at * 34.0), grain = thingNoise(at * 120.0);
      float layer = thingNoise(vec3(at.y * 7.0 + broad * 4.0, at.xz * 2.4)), crack = 1.0 - smoothstep(0.0, 0.035, abs(thingNoise(at * 4.2 + 0.5 * middle + 40.0) - 0.5));
      float lichen = smoothstep(0.60, 0.70, thingNoise(at * 5.0 + 31.0) + 0.14 * thingUp) * smoothstep(0.45, 0.60, fine);
      diffuseColor.rgb = vec3(0.235, 0.228, 0.215) * thingTone * (0.45 + 0.75 * kept) * (0.66 + 0.42 * broad + 0.26 * (middle - 0.5) + 0.22 * (layer - 0.5)) * (0.84 + 0.30 * fine) * (0.88 + 0.24 * grain);
      diffuseColor.rgb *= 1.0 - 0.60 * crack * smoothstep(0.35, 0.6, broad);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.26, 0.15), 0.45 * lichen);
      roughnessFactor = 0.94 - 0.10 * grain;
      metalnessFactor = 0.0;
      totalEmissiveRadiance = vec3(0.0);`,
  },
  ice: {
    high: "thingNoise(p * 5.0) * 0.010 + thingNoise(p * 130.0) * 0.0006 * smoothstep(0.35, 0.7, thingNoise(p * 2.7 + 9.0))",
    look: `
      // Deeper in it, white planes where it has split, and clouds. They move against its surface as the eye goes by.
      float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), thin = pow(1.0 - facing, 2.2), cloud = 0.0, split = 0.0;
      vec3 into = normalize(vThing - vThingEye);
      for (int i = 1; i <= 3; i++) {
        vec3 deep = THING_TURN * (vThing + into * float(i) * 0.055 * min(1.6, thingLong));
        float here = thingNoise(deep * 3.1 + float(i) * 5.0), fade = 1.0 - 0.24 * float(i);
        split += (1.0 - smoothstep(0.0, 0.022, abs(thingNoise(deep * vec3(4.4, 2.1, 4.4) + float(i) * 9.0) - 0.5))) * smoothstep(0.42, 0.64, here) * fade;
        cloud += smoothstep(0.45, 0.85, here) * 0.33;
      }
      float frost = smoothstep(0.56, 0.86, 0.46 * thingNoise(at * 2.7 + 9.0) + 0.24 * thingNoise(at * 11.0) + 0.10 * thingNoise(at * 90.0) + 0.34 * max(0.0, thingUp)) * 0.9;
      vec3 deepest = vec3(0.012, 0.075, 0.150), pale = vec3(0.30, 0.56, 0.72);
      diffuseColor.rgb = mix(mix(deepest, pale, clamp(0.12 + 0.34 * kept + 0.42 * cloud + 0.35 * thin, 0.0, 1.0)), vec3(0.80, 0.90, 0.97), clamp(0.55 * split + frost, 0.0, 0.94)) * thingTone;
      roughnessFactor = mix(0.07 + 0.10 * cloud, 0.72, max(frost, 0.3 * split));
      metalnessFactor = 0.0;
      // Light that went in elsewhere comes out at its thin rims.
      totalEmissiveRadiance = thingTone * vec3(0.10, 0.34, 0.60) * (0.05 + 0.62 * thin + 0.10 * split) * (1.0 - frost) * thingDay;`,
  },
  fire: {
    high: "thingNoise(p * 9.0) * 0.012 + thingNoise(p * 31.0) * 0.006 - 0.018 * (1.0 - smoothstep(0.0, 0.05, thingSplit(p)))",
    look: `
      float size = 1.0 / max(0.5, thingLong * 0.6), broad = thingNoise(at * 1.7 * size + vec3(0.0, -thingTime * 0.30, 0.0)) * 0.65 + thingNoise(at * 4.3 * size + vec3(thingTime * 0.2)) * 0.35, lines = thingSplit(at), ash = thingNoise(at * 40.0);
      // Here it still burns inside and its cracks gape, and there it is nearly out.
      float burns = smoothstep(0.34, 0.68, broad), crack = 1.0 - smoothstep(0.0, 0.010 + 0.060 * burns * burns, lines), fine_ = 1.0 - smoothstep(0.0, 0.05, abs(thingNoise(at * 21.0 + 8.0) - 0.5)), pulse = 0.78 + 0.22 * sin(thingTime * 3.0 + broad * 14.0);
      // Coal with ash on it, and under its crust it still burns.
      diffuseColor.rgb = mix(vec3(0.016, 0.013, 0.012), vec3(0.11, 0.10, 0.095), ash * smoothstep(0.3, 0.9, thingUp * 0.5 + 0.5) * 0.7) * (0.5 + 0.8 * kept);
      roughnessFactor = 0.95;
      metalnessFactor = 0.0;
      float heat = clamp((0.34 + 0.50 * burns) * crack + 0.24 * burns * burns * fine_ + 0.20 * burns * smoothstep(0.12, 0.0, lines), 0.0, 1.0) * pulse;
      totalEmissiveRadiance = thingTone * (vec3(2.5, 0.36, 0.02) * pow(heat, 1.5) + vec3(3.4, 1.55, 0.13) * pow(heat, 4.0) + vec3(0.8, 1.7, 1.5) * pow(heat, 12.0)) * 1.5;`,
  },
};

/** A surface that can come and go, and that can be made of something else. What it did before, it goes on doing. */
export function remade<M extends THREE.Material>(material: M, shown: Shown, worn: Worn): M {
  const before = material.onBeforeCompile, key = Object.hasOwn(material, "customProgramCacheKey") ? material.customProgramCacheKey() : "plain", made = shown !== "itself" && shown !== "ghost" && material instanceof THREE.MeshStandardMaterial ? MADE[shown] : null;
  if (made && material instanceof THREE.MeshPhysicalMaterial) material.clearcoat = material.transmission = 0;
  // Windows are of it, too.
  if (made) { material.transparent = false; material.opacity = 1; material.depthWrite = true; material.alphaTest = Math.max(material.alphaTest, 0); }
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, worn);
    shader.vertexShader = `uniform mat4 thingFrom;
      uniform float thingUnit;
      varying vec3 vThing, vThingEye;
      varying float vThingUp;\n${shader.vertexShader}`.replace("#include <project_vertex>", `#include <project_vertex>
        #ifdef USE_SKINNING
          vThing = position * thingUnit;
        #else
          vec4 thingAt = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            thingAt = instanceMatrix * thingAt;
          #endif
          vThing = (thingFrom * modelMatrix * thingAt).xyz;
        #endif
        vThingEye = (thingFrom * vec4(cameraPosition, 1.0)).xyz;
        vThingUp = 0.0;
        #if !defined(FLAT_SHADED) && (defined(PHYSICAL) || defined(STANDARD))
          vThingUp = (vec4(vNormal, 0.0) * viewMatrix).y;
        #endif`);
    shader.fragmentShader = `uniform float thingThere, thingLong, thingSeed, thingTime, thingDay;
      uniform vec3 thingEdge, thingTone;
      varying vec3 vThing, vThingEye;
      varying float vThingUp;
      float thingRim = 0.0;
      ${NOISE}
      /** How far it is from a split: lines that meet, like those in drying mud. */
      float thingSplit(vec3 p) {
        float size = 1.0 / max(0.5, thingLong * 0.6);
        vec3 q = p * 4.6 * size + 0.35 * vec3(thingNoise(p * 9.0), thingNoise(p * 9.0 + 5.0), thingNoise(p * 9.0 + 11.0)), i = floor(q), f = fract(q);
        float one = 9.0, two = 9.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 g = vec3(x, y, z), o = g + 0.1 + 0.8 * vec3(thingHash(i + g), thingHash(i + g + 31.7), thingHash(i + g + 74.3)) - f;
          float d = dot(o, o);
          if (d < one) { two = one; one = d; } else if (d < two) two = d;
        }
        return sqrt(two) - sqrt(one);
      }
      ${made ? `float thingHigh(vec3 p) { return ${made.high}; }` : ""}\n${shader.fragmentShader}`
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        if (thingThere < 1.0) {
          float left = thingLeft(vThing);
          if (left < 0.0) discard;
          thingRim = smoothstep(0.085, 0.0, left);
        }`)
      .replace("#include <lights_physical_fragment>", `${made ? `
        {
          vec3 at = THING_TURN * vThing + thingSeed * 7.0;
          float seen = dot(diffuseColor.rgb, vec3(0.30, 0.59, 0.11)), kept = seen / (seen + 0.16), thingUp = vThingUp;
          // Its bumps, as far away as they can be seen.
          float near = smoothstep(34.0, 8.0, length(vViewPosition)), high = thingHigh(at);
          vec3 across = dFdx(-vViewPosition), down = dFdy(-vViewPosition), side = cross(down, normal), other = cross(normal, across);
          float bent = dot(across, side);
          vec2 slope = vec2(thingHigh(THING_TURN * (vThing + dFdx(vThing)) + thingSeed * 7.0) - high, thingHigh(THING_TURN * (vThing + dFdy(vThing)) + thingSeed * 7.0) - high) * near;
          normal = normalize(abs(bent) * normal - sign(bent) * (slope.x * side + slope.y * other));
          ${made.look}
        }` : ""}
        #include <lights_physical_fragment>`)
      .replace("#include <opaque_fragment>", "outgoingLight += thingEdge * thingRim;\n#include <opaque_fragment>");
  };
  material.customProgramCacheKey = () => `${key}|thing-${shown}`;
  material.needsUpdate = true;
  return material;
}

const VERTEX = `
  #include <common>
  #include <skinning_pars_vertex>
  uniform mat4 thingFrom;
  uniform float thingUnit;
  varying vec3 vThing, vWorld, vTurned;
  varying vec2 vSkin;
  varying vec3 vPaint;
  #ifdef PAINTED
    attribute vec3 color;
  #endif
  #ifdef COATED
    attribute vec4 coatColor;
  #endif
  void main() {
    vSkin = uv;
    vPaint = vec3(1.0);
    #ifdef PAINTED
      vPaint = color;
    #endif
    #ifdef COATED
      vPaint = coatColor.rgb;
    #endif
    vec3 objectNormal = normal;
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    vec4 world = modelMatrix * vec4(transformed, 1.0);
    vWorld = world.xyz;
    #ifdef USE_SKINNING
      vThing = position * thingUnit;
    #else
      vThing = (thingFrom * world).xyz;
    #endif
    vTurned = mat3(modelMatrix) * objectNormal;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

/** Something that isn't quite there, as the ghost ship is: it glows where it turns away from the eye. What was painted on it still shows. */
const FRAGMENT = `
  ${AROUND}
  uniform float thingThere, thingLong, thingSeed;
  uniform vec3 pale, wood, tint;
  #ifdef PICTURED
    uniform sampler2D skin;
  #endif
  varying vec3 vThing, vWorld, vTurned, vPaint;
  varying vec2 vSkin;
  ${NOISE}
  void main() {
    float left = thingThere < 1.0 ? thingLeft(vThing) : 1.0;
    if (left < 0.0) discard;
    vec3 look = normalize(vWorld - cameraPosition), n = dot(vTurned, vTurned) > 1e-8 ? normalize(vTurned) : -look, paint = tint * vPaint;
    if (dot(n, look) > 0.0) n = -n;
    #ifdef PICTURED
      paint *= texture2D(skin, vSkin).rgb;
    #endif
    float turned = 1.0 - clamp(-dot(n, look), 0.0, 1.0), rim = pow(turned, 2.2), seen = dot(paint, vec3(0.30, 0.59, 0.11)), day = dot(skyLight, vec3(0.3333)), sun = max(0.0, dot(n, sunWay));
    // Mist drifts through it.
    vec3 at = THING_TURN * vThing / max(1.0, thingLong * 0.35);
    float drifts = noise(at * 3.0 + vec3(0.0, -time * 0.5, time * 0.2)) * 0.6 + noise(at * 9.0 + vec3(time * 0.3, -time * 0.9, 0.0)) * 0.4;
    vec3 body = mix(wood * (0.35 + 1.5 * seen), paint * 0.75 + 0.03, 0.42);
    vec3 colour = body * (skyLight * 0.9 + sunLight * sun * 0.16) + pale * (0.04 + 0.62 * rim) * (0.35 + day * 0.9);
    colour += pale * 0.34 * smoothstep(0.42, 0.85, drifts) * (0.4 + day);
    colour += pale * 1.6 * smoothstep(0.10, 0.0, left) * (0.5 + day);
    float solid = min(0.97, 0.66 + 0.16 * seen + 0.30 * rim + 0.10 * drifts) * smoothstep(0.0, 0.16, left);
    gl_FragColor = vec4(colour * solid, solid);
    #ifndef PICTURE
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    #endif
  }`;

/** The two surfaces of a ghost: one for its shape alone, so its far side doesn't shine through, and one for its light. */
export function ghostly(source: THREE.Material, shape: THREE.BufferGeometry, worn: Worn, around: Around, pictured: boolean, { pale, wood }: Tones, bright: number): [shape: THREE.ShaderMaterial, light: THREE.ShaderMaterial] {
  const { map = null, color, vertexColors } = source as THREE.MeshStandardMaterial, painted = vertexColors && shape.getAttribute("color");
  const made = (light: boolean) => new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...around, ...worn, pale: { value: pale.clone().multiplyScalar(bright) }, wood: { value: wood }, tint: { value: color ?? new THREE.Color(0.5, 0.5, 0.5) }, skin: { value: map } },
    defines: { ...(pictured ? { PICTURE: "" } : {}), ...(map ? { PICTURED: "" } : {}), ...(painted ? { PAINTED: "" } : {}), ...(shape.getAttribute("coatColor") ? { COATED: "" } : {}) }, side: THREE.DoubleSide,
    transparent: true, colorWrite: light, depthWrite: !light, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  return [made(false), made(true)];
}
