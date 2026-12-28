import * as THREE from "three";
import type { MirrorUniforms } from "../reflections";
import { RINGS_GLSL } from "../weather";
import { BED_GLSL } from "./bed";

export interface WaterLook {
  /** The colour of deep water. */
  colour: string;
  /** How much of the ground shows through: 1 is murky, 0 is glass. */
  murk: number;
  roughness: number;
  speed: number;
  foam: number;
  /** Height of the waves next to the sea's. */
  waves: number;
  /** Water that runs down its course, instead of rolling with the wind. */
  running: boolean;
}

/** What all water shares: the time, the ground below and the mirrored picture of what stands around it. */
export function createWaterUniforms(mirror: MirrorUniforms, weather = { rainfall: { value: 0 }, rainClock: { value: 0 } }) {
  return {
    ...mirror, rainfall: weather.rainfall, rainClock: weather.rainClock,
    waterTime: { value: 0 },
    wavePicture: { value: null as THREE.Texture | null },
    bedNear: { value: null as THREE.Texture | null },
    bedFar: { value: null as THREE.Texture | null },
    bedSize: { value: new THREE.Vector2(1, 1) },
  };
}
export type WaterUniforms = ReturnType<typeof createWaterUniforms>;

/**
 * Clear water over the real ground.
 *
 * The bed's height gives the depth at every pixel, and depth decides how much ground shows, how
 * green or blue the water is and where foam gathers. What it reflects is the sky, and near the
 * viewer the mirrored picture of the land.
 */
export function createWaterMaterial(look: WaterLook, shared: WaterUniforms, fine: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: look.colour, roughness: 0.1, metalness: 0, transparent: true, side: THREE.DoubleSide });
  // The shader works out how clear the water is at every pixel. This is for an exported world, which has no shader.
  material.opacity = Math.min(0.95, 0.76 + look.murk * 0.2);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, {
      waterStyle: { value: new THREE.Vector4(look.murk, look.speed, look.foam, look.waves) },
      waterRough: { value: look.roughness },
    });
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute vec4 course;
      attribute float rush;
      attribute float deep;
      varying float vDeep;
      varying vec4 vCourse;
      varying vec3 vWaterAt;
      varying vec3 vWaterUp;
      varying float vRush;`).replace("#include <begin_vertex>", `#include <begin_vertex>
      vCourse = course; vRush = rush; vDeep = deep; vWaterUp = normal;
      vWaterAt = (modelMatrix * vec4(position, 1.0)).xyz;`);
    shader.fragmentShader = "#define OWN_WEATHER\n" + shader.fragmentShader.replace("#include <common>", `#include <common>
      ${BED_GLSL}
      ${RINGS_GLSL}
      uniform float waterTime, waterRough;
      uniform vec4 waterStyle;
      uniform vec2 mirrorPlane;
      uniform mat4 mirrorMatrix;
      uniform sampler2D wavePicture, mirrorPicture;
      varying vec4 vCourse;
      varying vec3 vWaterAt;
      varying vec3 vWaterUp;
      varying float vRush;
      varying float vDeep;
      float waterDepth, waterFoam, waterAway;
      vec2 waterSlope;
      vec3 waterNormal;
      vec4 wave(vec2 at, float size, float turn, vec2 drift) {
        float c = cos(turn), s = sin(turn);
        mat2 spin = mat2(c, s, -s, c);
        vec4 tile = texture2D(wavePicture, spin * at / size + drift) * 2.0 - 1.0;
        return vec4(tile.xy * spin, tile.z, tile.w * 0.5 + 0.5);
      }`)
      .replace("#include <map_fragment>", `
      {
        float t = waterTime * waterStyle.y;
        waterAway = distance(cameraPosition, vWaterAt);
        waterDepth = max(vWaterAt.y - bedAt(vWaterAt.xz), 0.0);
        #ifdef RUNNING
        // Past the edge of the world the map of the ground is too coarse for a bed, so the river brings its own depth.
        if (vDeep > 1.5 && any(greaterThan(abs(vWaterAt.xz), vec2(bedSize.x * 0.5)))) waterDepth = vDeep - 2.0;
        #endif
        vec3 up = normalize(vWaterUp);
        up *= sign(up.y + 0.0001);
        vec3 side = normalize(vec3(vCourse.w, 0.0, -vCourse.z)), on = normalize(cross(side, up));
        float calm = smoothstep(0.0, 1.2, waterDepth), high = 0.0, bubbles;
        #ifdef RUNNING
        // Everything travels down the course, faster in the middle and where it is steep.
        float pace = mix(0.7, 3.4, vRush);
        vec2 p = vCourse.xy - vec2(0.0, t * pace);
        vec4 a = wave(p * vec2(1.0, 0.55), 5.3, 1.35, vec2(0.0)), b = wave(p * vec2(1.0, 0.7) - vec2(0.0, t * pace * 0.35), 2.1, 1.9, vec2(0.37));
        vec4 c = wave(vCourse.xy - vec2(t * 0.12, t * pace * 0.55), 13.0, 0.4, vec2(0.11));
        waterSlope = (a.xy * 0.24 + b.xy * 0.16 + c.xy * 0.10) * mix(0.8, 2.6, vRush);
        high = a.z * 0.5 + c.z * 0.5; bubbles = max(a.w, b.w);
        #else
        vec4 a = wave(vCourse.xy, 7.0, 0.55, vec2(-t * 0.050, t * 0.006)), b = wave(vCourse.xy, 23.0, 0.22, vec2(-t * 0.028, -t * 0.003));
        waterSlope = a.xy * 0.16 + b.xy * 0.17;
        high = b.z; bubbles = a.w;
        #ifdef FINE_WATER
        vec4 c = wave(vCourse.xy, 2.3, 0.95, vec2(-t * 0.085, t * 0.021)), d = wave(vCourse.xy, 97.0, -0.18, vec2(-t * 0.012, t * 0.002));
        waterSlope += c.xy * 0.10 * smoothstep(70.0, 10.0, waterAway) + d.xy * 0.12;
        high = b.z * 0.55 + d.z * 0.6; bubbles = max(a.w, c.w * 0.9);
        #endif
        #endif
        waterSlope *= waterStyle.w * mix(0.35, 1.0, calm);
        waterSlope += rainRings(vWaterAt.xz, waterAway);
        waterNormal = normalize(up - side * waterSlope.x - on * waterSlope.y);

        // Foam: a fringe that comes and goes along the shore, crests at sea, and white water in rapids.
        float lap = 0.5 + 0.5 * sin(waterTime * 0.9 + vCourse.x * 0.05 + vCourse.y * 0.043 + high * 2.0);
        float fringe = smoothstep(0.32 + 0.30 * lap, 0.02, waterDepth) * smoothstep(0.0, 0.035, waterDepth);
        #ifdef RUNNING
        waterFoam = fringe * 0.35 + smoothstep(0.25, 0.9, vRush + high * 0.35) * 0.85;
        #else
        float roll = sin(waterDepth * 5.2 + waterTime * 1.1 + high * 2.6);
        // Only the sea breaks on its shore: a lake or a pond just wets its edge.
        waterFoam = fringe * mix(0.30, 0.95, smoothstep(0.6, 0.95, waterStyle.w)) + smoothstep(0.80, 1.0, roll) * smoothstep(1.15, 0.35, waterDepth) * 0.65 * waterStyle.w + smoothstep(0.52, 0.95, high) * step(0.9, waterStyle.w) * 0.5 * smoothstep(1.0, 4.0, waterDepth);
        #endif
        // Foam is a net with holes: the less of it there is, the wider they are.
        #ifdef RUNNING
        // Drawn out along the flow.
        vec2 streak = vec2(vCourse.x, (vCourse.y - t * pace) * mix(0.6, 0.16, vRush));
        bubbles = max(wave(streak, 1.9, 0.0, vec2(0.0)).w, wave(streak * vec2(1.0, 0.7), 4.7, 0.0, vec2(0.4)).w * 0.9);
        #elif defined(FINE_WATER)
        bubbles = max(bubbles * 0.7, max(wave(vCourse.xy, 1.7, 0.3, vec2(-t * 0.03, t * 0.012)).w, wave(vCourse.xy + waterSlope, 4.1, 1.2, vec2(t * 0.011, -t * 0.016)).w));
        #endif
        waterFoam = clamp(waterFoam * waterStyle.z, 0.0, 1.2);
        waterFoam = clamp(smoothstep(1.02 - waterFoam, 1.30 - waterFoam * 0.8, bubbles) * min(1.0, waterFoam * 1.6), 0.0, 1.0);
        vec3 foamTone = vec3(0.86, 0.91, 0.92);
        #ifdef RUNNING
        // White water is thick and thin rather than there or not: it folds over itself and shows its own shade.
        float folds = high * 0.35 + wave(vCourse.xy * vec2(1.0, 0.45) - vec2(0.0, t * pace * 0.6), 3.4, 0.25, vec2(0.21)).z * 0.45, thick = clamp(0.62 + folds * 0.7, 0.0, 1.0);
        waterFoam = mix(waterFoam, clamp(thick * 1.15 * min(1.0, waterStyle.z), 0.0, 1.0), smoothstep(0.35, 0.9, vRush));
        foamTone = mix(foamTone, mix(vec3(0.50, 0.63, 0.68), vec3(0.92, 0.955, 0.965), thick), smoothstep(0.2, 0.8, vRush));
        #endif

        // Shallow water takes on a lighter, greener tone of its own colour.
        float down = waterDepth / max(0.30, abs(dot(normalize(cameraPosition - vWaterAt), up)));
        vec3 shallow = mix(diffuseColor.rgb, vec3(0.10, 0.46, 0.42), 0.55) * 1.35;
        diffuseColor.rgb = mix(shallow, diffuseColor.rgb, 1.0 - exp(-waterDepth * 0.42));
        diffuseColor.a = 1.0 - exp(-down * waterStyle.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, foamTone, waterFoam);
        diffuseColor.a = max(diffuseColor.a, waterFoam);
      }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(clamp(waterRough + 0.20 * smoothstep(30.0, 700.0, waterAway), 0.04, 1.0), 0.95, waterFoam);")
      .replace("#include <normal_fragment_maps>", "normal = normalize(mat3(viewMatrix) * waterNormal);")
      .replace("#include <opaque_fragment>", `
      vec3 waterLook = normalize(vWaterAt - cameraPosition);
      // Far away only the wave sides that face the viewer are seen, so the reflection flattens out.
      float facing = clamp(dot(-waterLook, waterNormal), 0.0, 1.0), graze = mix(facing, max(facing, 0.16), smoothstep(20.0, 300.0, waterAway));
      float shine = (0.02 + 0.98 * pow(1.0 - graze, 5.0)) * (1.0 - waterFoam);
      vec3 body = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
      #ifdef USE_ENVMAP
        vec3 above = getIBLRadiance(geometryViewDir, normal, max(roughnessFactor, 0.12));
      #else
        vec3 above = vec3(0.3);
      #endif
      #ifdef FINE_WATER
      float sameHeight = mirrorPlane.y * smoothstep(1.6, 0.35, abs(vWaterAt.y - mirrorPlane.x));
      if (sameHeight > 0.0) {
        vec4 seen = mirrorMatrix * vec4(vWaterAt, 1.0);
        vec2 spot = seen.xy / seen.w + waterNormal.xz * vec2(0.10, 0.22) / (1.0 + waterAway * 0.012);
        vec4 land = texture2D(mirrorPicture, clamp(spot, 0.002, 0.998));
        above = mix(above, land.rgb, sameHeight);
      }
      #endif
      float cover = 1.0 - (1.0 - diffuseColor.a) * (1.0 - shine);
      outgoingLight = (body * diffuseColor.a * (1.0 - shine) + above * shine + reflectedLight.directSpecular) / max(cover, 0.02);
      // The very edge fades, so water never ends in a hard line.
      gl_FragColor = vec4(outgoingLight, cover * smoothstep(0.0, 0.05, waterDepth));`);
  };
  (material as unknown as { defines: Record<string, string> }).defines = { STANDARD: "", ...(look.running ? { RUNNING: "" } : {}), ...(fine ? { FINE_WATER: "" } : {}) };
  material.customProgramCacheKey = () => `water-${look.running}-${fine}`;
  return material;
}
