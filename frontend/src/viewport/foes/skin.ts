import * as THREE from "three";
import { DYED } from "../magic/dye";

/** Smooth noise from 0 to 1, for anything made of stone. */
export const STONE_NOISE = /* glsl */ `
      float stoneHash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float stoneNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(stoneHash(i), stoneHash(i + vec3(1, 0, 0)), f.x), mix(stoneHash(i + vec3(0, 1, 0)), stoneHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(stoneHash(i + vec3(0, 0, 1)), stoneHash(i + vec3(1, 0, 1)), f.x), mix(stoneHash(i + vec3(0, 1, 1)), stoneHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
`;

/** A surface that can freeze over: frost creeps across it, and what glows in it goes out. Fire leaves soot on it, with embers in the cracks. */
export function feels(source: THREE.MeshStandardMaterial): { material: THREE.MeshStandardMaterial; ice: { value: THREE.Vector3 }; fire: { value: THREE.Vector3 }; frost: { value: number }; heat: { value: number }; glow: { value: THREE.Vector4 }; soot: { value: number }; time: { value: number } } {
  const material = source.clone(), ice = { value: new THREE.Vector3(0, 1, 1) }, fire = { value: new THREE.Vector3(0, 1, 1) }, frost = { value: 0 }, heat = { value: 1 }, glow = { value: new THREE.Vector4() }, soot = { value: 0 }, time = { value: 0 };
  material.emissiveIntensity = 1;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { foeIce: ice, foeFire: fire, foeFrost: frost, foeHeat: heat, foeGlow: glow, foeSoot: soot, foeTime: time });
    shader.vertexShader = "varying vec3 vStone;\nvarying vec3 vStoneUp;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vStone = position;")
      .replace("#include <defaultnormal_vertex>", "#include <defaultnormal_vertex>\n  vStoneUp = objectNormal;");
    shader.fragmentShader = `uniform float foeFrost, foeHeat, foeSoot, foeTime;
      uniform vec3 foeIce, foeFire;
      uniform vec4 foeGlow;
      ${DYED}
      varying vec3 vStone, vStoneUp;
      ${STONE_NOISE}
      float stoneIced = 0.0;\n` + shader.fragmentShader
      .replace("#include <color_fragment>", `#include <color_fragment>
        // Turned and bent, or the squares that the noise is made of would show.
        vec3 iceAt = mat3(0.36, 0.48, -0.80, -0.80, 0.60, 0.0, 0.48, 0.64, 0.60) * vStone;
        iceAt += 0.16 * vec3(stoneNoise(iceAt * 4.7), stoneNoise(iceAt * 4.7 + 13.0), stoneNoise(iceAt * 4.7 + 29.0));
        float iceBroad = stoneNoise(iceAt * 3.1) * 0.6 + stoneNoise(iceAt * 8.3) * 0.4, iceFine = stoneNoise(iceAt * 27.0) * 0.6 + stoneNoise(iceAt * 61.0) * 0.4;
        float iceLine = 1.0 - smoothstep(0.0, 0.05, abs(stoneNoise(iceAt * 7.0 + 40.0) * 0.7 + stoneNoise(iceAt * 17.0) * 0.3 - 0.5));
        stoneIced = foeFrost < 0.01 ? 0.0 : smoothstep(1.02 - foeFrost * 1.25, 1.22 - foeFrost * 1.05, iceBroad + 0.10 * iceFine + 0.12 * vStoneUp.y + 0.10 * iceLine);
        diffuseColor.rgb = mix(diffuseColor.rgb, dyed(mix(vec3(0.045, 0.145, 0.235), vec3(0.42, 0.62, 0.76), 0.22 * iceFine + 0.60 * iceLine * iceLine + 0.26 * smoothstep(0.45, 0.98, vStoneUp.y)), vec3(foeIce.xy, 1.0)), stoneIced * 0.90);
        float stoneBurnt = foeSoot * smoothstep(0.25, 0.75, iceBroad + 0.35 * foeSoot);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.16, 0.13, 0.12) + 0.14 * iceFine, stoneBurnt * (1.0 - stoneIced));`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.20 + 0.40 * iceFine, stoneIced);")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        // Whatever it was painted in, it glows in the colour that somebody gave it.
        totalEmissiveRadiance = mix(totalEmissiveRadiance, foeGlow.rgb * max(totalEmissiveRadiance.r, max(totalEmissiveRadiance.g, totalEmissiveRadiance.b)), foeGlow.a);
        totalEmissiveRadiance *= foeHeat * (1.0 - 0.88 * stoneIced) * (1.0 - 0.55 * foeFrost);
        totalEmissiveRadiance += dyed(vec3(0.05, 0.22, 0.38), foeIce) * stoneIced * iceLine * 0.7;
        totalEmissiveRadiance += dyed(vec3(2.6, 0.62, 0.08), foeFire) * pow(iceLine, 6.0) * stoneBurnt * (0.35 + 0.65 * stoneNoise(iceAt * 5.0 + vec3(0.0, foeTime * 1.6, 0.0))) * smoothstep(0.45, 0.72, stoneNoise(iceAt * 2.3 + 7.0));`);
  };
  material.customProgramCacheKey = () => "foe-stone";
  return { material, ice, fire, frost, heat, glow, soot, time };
}
